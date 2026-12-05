"""Sync step: push ``silver.finance.transactions`` into Sure exactly once.

It reads the curated silver rows for the sync window and creates each in the
budget app through Sure's HTTP API, keyed on ``external_id = stable_id`` and
``source = "enablebanking"``. Sure enforces that pair per account, so a re-run
answers ``200`` for a row it already holds and ``201`` for a new one; the
pipeline no longer pre-queries the app or commits a batch.

Three rules shape the code:

- **Identity is the server's.** `external_id` + `source` is the idempotency key,
  which is why a run interrupted mid-window is safe to repeat. A hand-entered row
  has no key and is never matched.
- **Accounts and categories are mapped, never created.** The API has no
  account-create endpoint, and root categories and rules are not writable. The
  ``finance-sure`` secret carries the alias -> account UUID and lake category ->
  category UUID maps. An unmapped alias fails the run naming it; an unmapped
  category leaves the row uncategorised and is reported, never fatal.
- **The app owns what happens after create.** Sure runs its immediate rules on
  the row, and the pipeline only ever creates, so an owner's edit is preserved on
  every later run.

``local`` is dry-run by default; ``FINANCE_SYNC_DRY_RUN=true`` makes the homelab
run a dry run too. A dry run cannot know which rows the server already holds, so
its ``would_add`` is an upper bound.
"""

from __future__ import annotations

import logging
from collections import Counter
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Protocol, Self

import httpx

from . import config

PIPELINE_NAME = "finance_sync"
SOURCE = "enablebanking"
DEFAULT_WINDOW_DAYS = 60
NOTES_MAX = 200
# Sure requires a non-empty name; silver's payee is normally present, but a row
# with no creditor, debtor or remittance still has to land.
FALLBACK_NAME = "Imported transaction"

logger = logging.getLogger(__name__)


class SureAccountMapError(Exception):
    """A transaction's account has no entry in the finance-sure map."""


class SureWriteError(Exception):
    """Sure rejected a transaction, or could not be reached."""


@dataclass(frozen=True)
class SureSettings:
    base_url: str
    api_key: str


class BudgetClient(Protocol):
    """The slice of the Sure API this pipeline needs, and nothing else."""

    def create(
        self,
        *,
        account_id: str,
        booking_date: date,
        amount: Decimal,
        name: str,
        nature: str,
        currency: str | None,
        external_id: str,
        notes: str | None,
        category_id: str | None,
    ) -> bool: ...


def _window() -> tuple[date, date]:
    """``[from_date, to_date]`` inclusive; ``FINANCE_SYNC_WINDOW_DAYS`` lookback."""
    from_date = config.sync_from_date()
    to_date = config.sync_to_date()
    if from_date is None:
        days = config.sync_window_days() or DEFAULT_WINDOW_DAYS
        from_date = (datetime.now(UTC).date() - timedelta(days=days - 1)).isoformat()
    if to_date is None:
        to_date = datetime.now(UTC).date().isoformat()
    return date.fromisoformat(from_date), date.fromisoformat(to_date)


def _read_transactions_local(silver_duckdb_path: str, from_date: date, to_date: date) -> list[dict]:
    """Curated silver rows for the window from DuckDB (local target)."""
    import duckdb

    con = duckdb.connect(silver_duckdb_path, read_only=True)
    try:
        exists = con.execute(
            "SELECT COUNT(*) FROM information_schema.tables "
            "WHERE table_schema='finance' AND table_name='transactions'"
        ).fetchone()[0]
        if not exists:
            return []
        rows = con.execute(
            "SELECT account_id, stable_id, booking_date, payee, payee_clean, amount, "
            "currency, remittance_info "
            "FROM finance.transactions "
            "WHERE booking_date >= ? AND booking_date <= ? "
            "ORDER BY booking_date, stable_id",
            [from_date, to_date],
        ).fetchall()
    finally:
        con.close()
    return [
        {
            "account_id": r[0],
            "stable_id": r[1],
            "booking_date": r[2],
            "payee": r[3],
            "payee_clean": r[4],
            "amount": r[5],
            "currency": r[6],
            "remittance_info": r[7],
        }
        for r in rows
    ]


def _read_transactions_homelab(trino_url: str, from_date: date, to_date: date) -> list[dict]:
    """Curated silver rows for the window from Trino/Iceberg (homelab target)."""
    from sqlalchemy import create_engine, text

    engine = create_engine(trino_url)
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT account_id, stable_id, booking_date, payee, payee_clean, amount, "
                "currency, remittance_info "
                "FROM silver.finance.transactions "
                "WHERE booking_date >= :from_date AND booking_date <= :to_date "
                "ORDER BY booking_date, stable_id"
            ),
            {"from_date": from_date, "to_date": to_date},
        ).fetchall()
    return [
        {
            "account_id": r.account_id,
            "stable_id": r.stable_id,
            "booking_date": r.booking_date,
            "payee": r.payee,
            "payee_clean": r.payee_clean,
            "amount": r.amount if isinstance(r.amount, Decimal) else Decimal(str(r.amount)),
            "currency": r.currency,
            "remittance_info": r.remittance_info,
        }
        for r in rows
    ]


def _read_transactions(target: str, from_date: date, to_date: date) -> list[dict]:
    if target == "local":
        return _read_transactions_local(config.duckdb_path("silver"), from_date, to_date)
    return _read_transactions_homelab(config.trino_url(), from_date, to_date)


def _read_categories_local(silver_duckdb_path: str) -> list[dict]:
    """Merchant -> lake category rows from DuckDB (local target)."""
    import duckdb

    con = duckdb.connect(silver_duckdb_path, read_only=True)
    try:
        exists = con.execute(
            "SELECT COUNT(*) FROM information_schema.tables "
            "WHERE table_schema='finance' AND table_name='merchant_categories'"
        ).fetchone()[0]
        if not exists:
            return []
        rows = con.execute(
            "SELECT payee_clean, category FROM finance.merchant_categories "
            "WHERE subcategory != 'PARSE_ERROR'"
        ).fetchall()
    finally:
        con.close()
    return [{"payee_clean": r[0], "category": r[1]} for r in rows if r[0] and r[1]]


def _read_categories_homelab(trino_url: str) -> list[dict]:
    """Merchant -> lake category rows from Trino/Iceberg (homelab target)."""
    from sqlalchemy import create_engine, text

    engine = create_engine(trino_url)
    with engine.connect() as conn:
        try:
            rows = conn.execute(
                text(
                    "SELECT payee_clean, category FROM silver.finance.merchant_categories "
                    "WHERE subcategory != 'PARSE_ERROR'"
                )
            ).fetchall()
        except Exception:
            logger.debug(
                "silver.finance.merchant_categories not found; mapping no categories (first run?)",
                exc_info=True,
            )
            return []
    return [{"payee_clean": r.payee_clean, "category": r.category} for r in rows if r.payee_clean and r.category]


def _read_categories(target: str) -> list[dict]:
    if target == "local":
        return _read_categories_local(config.duckdb_path("silver"))
    return _read_categories_homelab(config.trino_url())


class _SureClient:
    """``BudgetClient`` over Sure's HTTP API."""

    def __init__(self, settings: SureSettings, client: httpx.Client | None = None):
        self._settings = settings
        self._client = client or httpx.Client(timeout=30)
        self._owns_client = client is None

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc_info) -> None:
        if self._owns_client:
            self._client.close()

    def create(
        self,
        *,
        account_id: str,
        booking_date: date,
        amount: Decimal,
        name: str,
        nature: str,
        currency: str | None,
        external_id: str,
        notes: str | None,
        category_id: str | None,
    ) -> bool:
        """Create the transaction; ``True`` when new, ``False`` when already held."""
        transaction: dict = {
            "account_id": account_id,
            "date": booking_date.isoformat(),
            "amount": float(abs(amount)),
            "name": name,
            "nature": nature,
            "external_id": external_id,
            "source": SOURCE,
        }
        if currency:
            transaction["currency"] = currency
        if notes:
            transaction["notes"] = notes
        if category_id:
            transaction["category_id"] = category_id

        url = f"{self._settings.base_url.rstrip('/')}/api/v1/transactions"
        try:
            response = self._client.post(
                url,
                json={"transaction": transaction},
                headers={"X-Api-Key": self._settings.api_key},
            )
        except httpx.HTTPError as exc:
            raise SureWriteError(f"{url}: {exc}") from exc

        if response.status_code == 201:
            return True
        if response.status_code == 200:
            return False
        raise SureWriteError(f"HTTP {response.status_code}: {response.text[:500]}")


@contextmanager
def _sure_client(settings: SureSettings) -> Iterator[_SureClient]:
    with _SureClient(settings) as client:
        yield client


def _unmapped_accounts(rows: list[dict], account_map: dict[str, str]) -> list[str]:
    return sorted({r["account_id"] for r in rows} - set(account_map))


def _prepare(
    rows: list[dict],
    account_map: dict[str, str],
    merchant_categories: dict[str, str],
    category_map: dict[str, str],
) -> tuple[list[dict], Counter]:
    """Resolve each row's account UUID and category UUID, and count the gaps."""
    unmapped_categories: Counter = Counter()
    prepared = []
    for row in rows:
        lake_category = merchant_categories.get(row["payee_clean"] or row["payee"])
        category_id = None
        if lake_category is not None:
            category_id = category_map.get(lake_category)
            if category_id is None:
                unmapped_categories[lake_category] += 1
        prepared.append(
            {
                **row,
                "sure_account_id": account_map[row["account_id"]],
                "sure_category_id": category_id,
            }
        )
    return prepared, unmapped_categories


def _name(row: dict) -> str:
    return (
        row["payee_clean"]
        or row["payee"]
        or (row["remittance_info"] or "")[:NOTES_MAX]
        or FALLBACK_NAME
    )


def _sync(
    rows: list[dict],
    categories: list[dict],
    account_map: dict[str, str],
    category_map: dict[str, str],
    settings: SureSettings,
    dry_run: bool,
    client_factory: Callable[[SureSettings], Iterator[BudgetClient]] | None = None,
) -> dict:
    """Push the rows into Sure. Returns the counts."""
    # Resolved here, not as a default argument, so a test can replace the global
    # `_sure_client` and have `run()` pick the fake up.
    factory = client_factory or _sure_client
    unmapped = _unmapped_accounts(rows, account_map)
    if unmapped:
        raise SureAccountMapError(
            f"{', '.join(unmapped)}: no Sure account in finance-sure accounts.json; "
            "create the account in Sure and map its UUID, never skip the row"
        )

    merchant_categories = {
        c["payee_clean"]: c["category"]
        for c in categories
        if c.get("payee_clean") and c.get("category")
    }
    prepared, unmapped_categories = _prepare(rows, account_map, merchant_categories, category_map)
    for lake_category, count in sorted(unmapped_categories.items()):
        logger.warning(
            "%s: lake category %r has no Sure category in finance-sure categories.json; "
            "%d row(s) will stay uncategorised",
            PIPELINE_NAME,
            lake_category,
            count,
        )

    if dry_run:
        counts = {
            "read": len(rows),
            "added": 0,
            "skipped": 0,
            "would_add": len(rows),
            "uncategorised": sum(unmapped_categories.values()),
            "committed": False,
        }
        logger.info("%s: dry run - %s (no write)", PIPELINE_NAME, counts)
        return counts

    added = 0
    skipped = 0
    with factory(settings) as client:
        for row in prepared:
            try:
                created = client.create(
                    account_id=row["sure_account_id"],
                    booking_date=row["booking_date"],
                    amount=row["amount"],
                    name=_name(row),
                    nature="inflow" if row["amount"] > 0 else "expense",
                    currency=row["currency"],
                    external_id=row["stable_id"],
                    notes=(row["remittance_info"] or "")[:NOTES_MAX] or None,
                    category_id=row["sure_category_id"],
                )
            except SureWriteError as exc:
                raise SureWriteError(
                    f"{row['stable_id']} on {row['account_id']}: {exc}"
                ) from exc
            if created:
                added += 1
            else:
                skipped += 1

    counts = {
        "read": len(rows),
        "added": added,
        "skipped": skipped,
        "uncategorised": sum(unmapped_categories.values()),
        "committed": True,
    }
    logger.info("%s: %s", PIPELINE_NAME, counts)
    return counts


def run(target: str) -> dict:
    config.validate_target(target)

    from_date, to_date = _window()
    rows = _read_transactions(target, from_date, to_date)
    categories = _read_categories(target)
    dry_run = target == "local" or config.sync_dry_run()
    logger.info(
        "%s: window=[%s..%s] rows=%d merchants=%d dry_run=%s",
        PIPELINE_NAME, from_date, to_date, len(rows), len(categories), dry_run,
    )

    if not rows:
        return {"read": 0, "added": 0, "skipped": 0, "committed": False}

    account_map = config.sure_account_map()
    unmapped = _unmapped_accounts(rows, account_map)
    if unmapped:
        raise SureAccountMapError(
            f"{', '.join(unmapped)}: no Sure account in finance-sure accounts.json; "
            "create the account in Sure and map its UUID, never skip the row"
        )

    configured = bool(config.env("FINANCE_SURE_BASE_URL") and config.env("FINANCE_SURE_API_KEY"))
    if not configured:
        if dry_run:
            logger.warning(
                "%s: Sure is not configured; reporting rows read without a write "
                "(set FINANCE_SURE_* to make the dry run real)", PIPELINE_NAME,
            )
            return {"read": len(rows), "added": 0, "skipped": 0, "would_add": len(rows), "committed": False}
        raise RuntimeError(
            f"{PIPELINE_NAME}: set FINANCE_SURE_BASE_URL and FINANCE_SURE_API_KEY"
        )

    settings = SureSettings(config.sure_base_url(), config.sure_api_key())
    return _sync(rows, categories, account_map, config.sure_category_map(), settings, dry_run)
