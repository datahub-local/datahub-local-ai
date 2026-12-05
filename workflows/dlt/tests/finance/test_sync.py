"""Tests for the Sure budget sync.

No real Sure server: the API client is exercised over an ``httpx.MockTransport``
for the payload and status handling, and the orchestration runs against a fake
client. The silver read is a tmp DuckDB file. The contract under test is the
idempotency key (``external_id`` + ``source``), the account and category maps,
the dry-run boundary and fail-naming behaviour.
"""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal

import duckdb
import httpx
import pytest
from finance import sync
from finance.sync import SureAccountMapError, SureSettings, SureWriteError, _sync

_SETTINGS = SureSettings(base_url="http://sure.example", api_key="test-key")


class _FakeSure:
    def __init__(self):
        self.created = []

    def create(self, **kwargs):
        if any(c["external_id"] == kwargs["external_id"] for c in self.created):
            return False
        self.created.append(kwargs)
        return True


@contextmanager
def _fake_factory(client):
    yield client


def _rows(*specs):
    """(account, stable, date, payee, payee_clean, amount, remittance[, currency])"""
    return [
        {
            "account_id": account_id,
            "stable_id": stable_id,
            "booking_date": booking_date,
            "payee": payee,
            "payee_clean": payee_clean,
            "amount": Decimal(amount),
            "currency": currency,
            "remittance_info": remittance,
        }
        for account_id, stable_id, booking_date, payee, payee_clean, amount, remittance, currency in specs
    ]


def _categories(*pairs):
    return [{"payee_clean": payee, "category": category} for payee, category in pairs]


def _run_sync(
    rows,
    categories=None,
    client=None,
    account_map=None,
    category_map=None,
    dry_run=False,
):
    return _sync(
        rows,
        categories or [],
        account_map if account_map is not None else {"alias": "account-uuid"},
        category_map or {},
        _SETTINGS,
        dry_run=dry_run,
        client_factory=lambda s: _fake_factory(client or _FakeSure()),
    )


class TestWindow:
    def test_defaults_to_60_day_lookback(self, monkeypatch):
        for name in ("FINANCE_SYNC_FROM_DATE", "FINANCE_SYNC_TO_DATE", "FINANCE_SYNC_WINDOW_DAYS"):
            monkeypatch.delenv(name, raising=False)
        from_date, to_date = sync._window()
        assert to_date - from_date == timedelta(days=59)

    def test_window_days_env(self, monkeypatch):
        monkeypatch.delenv("FINANCE_SYNC_FROM_DATE", raising=False)
        monkeypatch.delenv("FINANCE_SYNC_TO_DATE", raising=False)
        monkeypatch.setenv("FINANCE_SYNC_WINDOW_DAYS", "10")
        from_date, to_date = sync._window()
        assert to_date - from_date == timedelta(days=9)

    def test_explicit_dates_win(self, monkeypatch):
        monkeypatch.setenv("FINANCE_SYNC_FROM_DATE", "2024-01-01")
        monkeypatch.setenv("FINANCE_SYNC_TO_DATE", "2024-01-31")
        assert sync._window() == (date(2024, 1, 1), date(2024, 1, 31))


class TestSureClient:
    def _client(self, handler):
        return sync._SureClient(
            _SETTINGS, client=httpx.Client(transport=httpx.MockTransport(handler))
        )

    def test_new_transaction_payload(self):
        captured = {}

        def handler(request):
            captured["url"] = str(request.url)
            captured["key"] = request.headers["X-Api-Key"]
            captured["body"] = json.loads(request.content)
            return httpx.Response(201, json={"id": "t1"})

        created = self._client(handler).create(
            account_id="account-uuid",
            booking_date=date(2024, 1, 15),
            amount=Decimal("-12.34"),
            name="MERCADONA",
            nature="expense",
            currency="EUR",
            external_id="hash-1",
            notes="card",
            category_id="category-uuid",
        )

        assert created is True
        assert captured["url"] == "http://sure.example/api/v1/transactions"
        assert captured["key"] == "test-key"
        assert captured["body"] == {
            "transaction": {
                "account_id": "account-uuid",
                "date": "2024-01-15",
                "amount": 12.34,
                "name": "MERCADONA",
                "nature": "expense",
                "currency": "EUR",
                "notes": "card",
                "external_id": "hash-1",
                "source": "enablebanking",
                "category_id": "category-uuid",
            }
        }

    def test_existing_transaction_is_not_created(self):
        def handler(request):
            return httpx.Response(200, json={"id": "t1"})

        created = self._client(handler).create(
            account_id="account-uuid",
            booking_date=date(2024, 1, 15),
            amount=Decimal("10.00"),
            name="ACME",
            nature="inflow",
            currency="EUR",
            external_id="hash-1",
            notes=None,
            category_id=None,
        )

        assert created is False

    def test_optional_fields_are_omitted(self):
        captured = {}

        def handler(request):
            captured["body"] = json.loads(request.content)
            return httpx.Response(201, json={})

        self._client(handler).create(
            account_id="account-uuid",
            booking_date=date(2024, 1, 15),
            amount=Decimal("10.00"),
            name="ACME",
            nature="inflow",
            currency=None,
            external_id="hash-1",
            notes=None,
            category_id=None,
        )

        transaction = captured["body"]["transaction"]
        assert "category_id" not in transaction
        assert "notes" not in transaction
        assert "currency" not in transaction

    def test_rejection_is_loud(self):
        def handler(request):
            return httpx.Response(422, text="Unknown category id")

        with pytest.raises(SureWriteError, match="422"):
            self._client(handler).create(
                account_id="account-uuid",
                booking_date=date(2024, 1, 15),
                amount=Decimal("10.00"),
                name="ACME",
                nature="inflow",
                currency="EUR",
                external_id="hash-1",
                notes=None,
                category_id="gone",
            )

    def test_transport_error_is_loud(self):
        def handler(request):
            raise httpx.ConnectError("refused")

        with pytest.raises(SureWriteError, match="refused"):
            self._client(handler).create(
                account_id="account-uuid",
                booking_date=date(2024, 1, 15),
                amount=Decimal("10.00"),
                name="ACME",
                nature="inflow",
                currency="EUR",
                external_id="hash-1",
                notes=None,
                category_id=None,
            )


class TestSync:
    def test_creates_every_row(self):
        rows = _rows(
            ("alias", "S1", date(2024, 1, 1), "SHOP A", "SHOP A", "-10.00", "card", "EUR"),
            ("alias", "S2", date(2024, 1, 2), "SHOP B", "SHOP B", "-20.00", "card", "EUR"),
        )
        sure = _FakeSure()
        counts = _run_sync(rows, client=sure)
        assert counts["read"] == 2
        assert counts["added"] == 2
        assert counts["skipped"] == 0
        assert counts["committed"] is True
        assert [c["external_id"] for c in sure.created] == ["S1", "S2"]

    def test_a_repeated_run_adds_nothing(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "SHOP", "SHOP", "-10.00", None, "EUR"))
        sure = _FakeSure()
        assert _run_sync(rows, client=sure)["added"] == 1
        counts = _run_sync(rows, client=sure)
        assert counts["added"] == 0
        assert counts["skipped"] == 1

    def test_payload_fields(self):
        long_note = "x" * 500
        rows = _rows(
            ("alias", "S1", date(2024, 1, 1), "MERCADONA SL", "MERCADONA", "-10.00", long_note, "EUR")
        )
        sure = _FakeSure()
        _run_sync(rows, _categories(("MERCADONA", "GROCERIES")), sure, category_map={"GROCERIES": "cat-1"})
        created = sure.created[0]
        assert created["account_id"] == "account-uuid"
        assert created["external_id"] == "S1"
        assert created["name"] == "MERCADONA"
        assert created["nature"] == "expense"
        assert created["amount"] == Decimal("-10.00")
        assert created["currency"] == "EUR"
        assert created["category_id"] == "cat-1"
        assert created["booking_date"] == date(2024, 1, 1)
        assert len(created["notes"]) == sync.NOTES_MAX

    def test_credit_is_an_inflow(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "ACME", "ACME", "2500.00", None, "EUR"))
        sure = _FakeSure()
        _run_sync(rows, client=sure)
        assert sure.created[0]["nature"] == "inflow"

    def test_name_falls_back_to_payee_then_remittance_then_default(self):
        rows = _rows(
            ("alias", "S1", date(2024, 1, 1), "RAW", None, "-1.00", "remittance", "EUR"),
            ("alias", "S2", date(2024, 1, 2), None, None, "-1.00", "remittance", "EUR"),
            ("alias", "S3", date(2024, 1, 3), None, None, "-1.00", "", "EUR"),
        )
        sure = _FakeSure()
        _run_sync(rows, client=sure)
        assert [c["name"] for c in sure.created] == ["RAW", "remittance", sync.FALLBACK_NAME]

    def test_unmapped_alias_fails_before_any_write(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "SHOP", "SHOP", "-10.00", None, "EUR"))
        sure = _FakeSure()
        with pytest.raises(SureAccountMapError, match="alias"):
            _run_sync(rows, client=sure, account_map={"other": "uuid"})
        assert sure.created == []

    def test_mapped_category_is_sent(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "MERCADONA", "MERCADONA", "-10.00", None, "EUR"))
        sure = _FakeSure()
        _run_sync(
            rows,
            _categories(("MERCADONA", "GROCERIES")),
            sure,
            category_map={"GROCERIES": "cat-1"},
        )
        assert sure.created[0]["category_id"] == "cat-1"

    def test_unmapped_category_leaves_the_row_uncategorised(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "MERCADONA", "MERCADONA", "-10.00", None, "EUR"))
        sure = _FakeSure()
        counts = _run_sync(rows, _categories(("MERCADONA", "GROCERIES")), sure)
        assert sure.created[0]["category_id"] is None
        assert counts["uncategorised"] == 1
        assert counts["added"] == 1

    def test_dry_run_writes_nothing(self):
        rows = _rows(("alias", "S1", date(2024, 1, 1), "SHOP", "SHOP", "-10.00", None, "EUR"))
        sure = _FakeSure()
        counts = _run_sync(
            rows,
            _categories(("SHOP", "SHOPPING")),
            sure,
            dry_run=True,
        )
        assert counts == {
            "read": 1,
            "added": 0,
            "skipped": 0,
            "would_add": 1,
            "uncategorised": 1,
            "committed": False,
        }
        assert sure.created == []

    def test_a_rejected_row_names_its_identity(self):
        class Rejecting:
            def create(self, **kwargs):
                raise SureWriteError("HTTP 422: Unknown category id")

        rows = _rows(("alias", "S1", date(2024, 1, 1), "SHOP", "SHOP", "-10.00", None, "EUR"))
        with pytest.raises(SureWriteError, match="S1 on alias: HTTP 422"):
            _run_sync(rows, client=Rejecting())


class TestReadTransactionsLocal:
    def _write_silver(self, tmp_path, rows):
        db = tmp_path / "silver.duckdb"
        con = duckdb.connect(str(db))
        con.execute("CREATE SCHEMA finance")
        con.execute(
            "CREATE TABLE finance.transactions ("
            "account_id VARCHAR, stable_id VARCHAR, booking_date DATE, payee VARCHAR, "
            "payee_clean VARCHAR, amount DECIMAL(18,2), currency VARCHAR, remittance_info VARCHAR)"
        )
        for account_id, stable_id, booking_date, payee, payee_clean, amount, remittance in rows:
            con.execute(
                "INSERT INTO finance.transactions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    account_id,
                    stable_id,
                    date.fromisoformat(booking_date),
                    payee,
                    payee_clean,
                    Decimal(amount),
                    "EUR",
                    remittance,
                ],
            )
        con.close()
        return db

    def test_returns_only_rows_in_window(self, tmp_path):
        db = self._write_silver(
            tmp_path,
            [
                ("alias", "IN", "2024-01-15", "SHOP", "SHOP", "-12.34", "card"),
                ("alias", "OUT", "2023-12-01", "OLD", "OLD", "-1.00", None),
            ],
        )
        rows = sync._read_transactions_local(str(db), date(2024, 1, 1), date(2024, 1, 31))
        assert [r["stable_id"] for r in rows] == ["IN"]
        assert rows[0]["amount"] == Decimal("-12.34")
        assert rows[0]["currency"] == "EUR"
        assert rows[0]["payee_clean"] == "SHOP"

    def test_missing_table_is_empty(self, tmp_path):
        db = tmp_path / "silver.duckdb"
        duckdb.connect(str(db)).close()
        assert sync._read_transactions_local(str(db), date(2024, 1, 1), date(2024, 1, 31)) == []


class TestReadCategoriesLocal:
    def test_returns_merchants_skipping_parse_errors(self, tmp_path):
        db = tmp_path / "silver.duckdb"
        con = duckdb.connect(str(db))
        con.execute("CREATE SCHEMA finance")
        con.execute(
            "CREATE TABLE finance.merchant_categories ("
            "payee_clean VARCHAR, category VARCHAR, subcategory VARCHAR)"
        )
        con.execute("INSERT INTO finance.merchant_categories VALUES ('MERCADONA', 'GROCERIES', 'Supermarket')")
        con.execute("INSERT INTO finance.merchant_categories VALUES ('BROKEN', 'OTHER', 'PARSE_ERROR')")
        con.close()
        assert sync._read_categories_local(str(db)) == [
            {"payee_clean": "MERCADONA", "category": "GROCERIES"}
        ]

    def test_missing_table_is_empty(self, tmp_path):
        db = tmp_path / "silver.duckdb"
        duckdb.connect(str(db)).close()
        assert sync._read_categories_local(str(db)) == []


class TestRun:
    def _silver(self, tmp_path, rows):
        db = tmp_path / "silver.duckdb"
        con = duckdb.connect(str(db))
        con.execute("CREATE SCHEMA finance")
        con.execute(
            "CREATE TABLE finance.transactions ("
            "account_id VARCHAR, stable_id VARCHAR, booking_date DATE, payee VARCHAR, "
            "payee_clean VARCHAR, amount DECIMAL(18,2), currency VARCHAR, remittance_info VARCHAR)"
        )
        for account_id, stable_id, booking_date, payee, payee_clean, amount, remittance in rows:
            con.execute(
                "INSERT INTO finance.transactions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    account_id,
                    stable_id,
                    date.fromisoformat(booking_date),
                    payee,
                    payee_clean,
                    Decimal(amount),
                    "EUR",
                    remittance,
                ],
            )
        con.close()

    def _env(self, tmp_path, monkeypatch, accounts=None):
        monkeypatch.setenv("DBT_DUCKDB_DIR", str(tmp_path))
        for name in ("DBT_DUCKDB_PATH", "DBT_DUCKDB_SILVER_PATH", "DBT_DUCKDB_GOLD_PATH"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("FINANCE_SYNC_FROM_DATE", "2024-01-01")
        monkeypatch.setenv("FINANCE_SYNC_TO_DATE", "2024-12-31")
        monkeypatch.setenv("FINANCE_SURE_BASE_URL", "http://sure.example")
        monkeypatch.setenv("FINANCE_SURE_API_KEY", "key")
        monkeypatch.setenv("FINANCE_SURE_ACCOUNTS", accounts if accounts is not None else '{"alias": "account-uuid"}')
        monkeypatch.delenv("FINANCE_SURE_CATEGORIES", raising=False)

    def test_local_defaults_to_dry_run(self, tmp_path, monkeypatch):
        self._silver(tmp_path, [("alias", "S1", "2024-01-01", "SHOP", "SHOP", "-10.00", None)])
        self._env(tmp_path, monkeypatch)
        sure = _FakeSure()
        monkeypatch.setattr(sync, "_sure_client", lambda s: _fake_factory(sure))
        counts = sync.run("local")
        assert counts["would_add"] == 1
        assert counts["committed"] is False
        assert sure.created == []

    def test_unmapped_account_fails_naming_it(self, tmp_path, monkeypatch):
        self._silver(tmp_path, [("alias", "S1", "2024-01-01", "SHOP", "SHOP", "-10.00", None)])
        self._env(tmp_path, monkeypatch, accounts='{"other": "uuid"}')
        with pytest.raises(SureAccountMapError, match="alias"):
            sync.run("local")

    def test_unconfigured_sure_reports_rows_without_writing(self, tmp_path, monkeypatch):
        self._silver(tmp_path, [("alias", "S1", "2024-01-01", "SHOP", "SHOP", "-10.00", None)])
        self._env(tmp_path, monkeypatch)
        for name in ("FINANCE_SURE_BASE_URL", "FINANCE_SURE_API_KEY"):
            monkeypatch.delenv(name, raising=False)
        counts = sync.run("local")
        assert counts == {"read": 1, "added": 0, "skipped": 0, "would_add": 1, "committed": False}

    def test_no_rows_is_a_noop(self, tmp_path, monkeypatch):
        self._silver(tmp_path, [])
        self._env(tmp_path, monkeypatch)
        assert sync.run("local") == {"read": 0, "added": 0, "skipped": 0, "committed": False}
