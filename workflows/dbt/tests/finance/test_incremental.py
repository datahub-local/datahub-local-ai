"""Integration test: the finance silver and gold layers are incremental, not full rebuilds.

Seeds the bronze tables the first dlt load would produce plus the enrich-owned
`merchant_categories`, builds both layers without a full-refresh flag (they do not exist
yet), then appends a second and a third load and rebuilds incrementally. The loads are
the shapes the pipeline actually produces: a lone positional ordinal gains a hash twin
for the same payment, a settlement arrives with an old booking date, a transaction lands
in a month that is otherwise untouched, a categorised payee is recategorised, and an
account is relabelled. No external services; the warehouse is thrown away.
"""
import os
import subprocess
import sys
from pathlib import Path

import pytest

PROJECT_DIR = Path(__file__).parent.parent.parent / "projects" / "finance"

TRANSACTIONS_COLUMNS = {
    "provider": "VARCHAR", "account_id": "VARCHAR", "stable_id": "VARCHAR",
    "booking_date": "VARCHAR", "value_date": "VARCHAR", "amount": "DECIMAL(18, 2)",
    "currency": "VARCHAR", "remittance_info": "VARCHAR", "creditor_name": "VARCHAR",
    "debtor_name": "VARCHAR", "creditor_iban": "VARCHAR", "debtor_iban": "VARCHAR",
    "bank_transaction_code": "VARCHAR", "institution_id": "VARCHAR",
    "payload_json": "VARCHAR", "_ingested_at": "VARCHAR",
}
ACCOUNTS_COLUMNS = {
    "provider": "VARCHAR", "account_id": "VARCHAR", "institution_id": "VARCHAR",
    "iban": "VARCHAR", "currency": "VARCHAR", "owner_name": "VARCHAR",
    "status": "VARCHAR", "payload_json": "VARCHAR", "_ingested_at": "VARCHAR",
}
BALANCES_COLUMNS = {
    "account_id": "VARCHAR", "balance_type": "VARCHAR", "amount": "DECIMAL(18, 2)",
    "currency": "VARCHAR", "reference_date": "VARCHAR", "_ingested_at": "VARCHAR",
}
CATEGORY_COLUMNS = {
    "payee_clean": "VARCHAR", "category": "VARCHAR", "subcategory": "VARCHAR",
    "first_seen_institution": "VARCHAR", "categorized_at": "TIMESTAMPTZ",
}

# First load: a payment that only has a positional ordinal so far, an unrelated row, and
# two payees that will be touched by a later month.
FIRST_LOAD = [
    ("enablebanking", "acct_a", "2026-01-15.0", "2026-01-15", None, -12.34, "EUR",
     "SAMPLE SHOP", None, None, None, "ES0000000000000000000000", None,
     "Openbank", "{}", "2026-01-02T06:00:00+00:00"),
    ("enablebanking", "acct_a", "S2", "2026-01-20", None, 100.00, "EUR",
     "SALARY", None, "Sample Employer", None, "ES1111111111111111111111", None,
     "Openbank", "{}", "2026-01-02T06:00:00+00:00"),
    ("enablebanking", "acct_a", "OLD1", "2025-12-10", None, -5.00, "EUR",
     "OLD SHOP", "Old Shop", None, None, None, None,
     "Openbank", "{}", "2026-01-02T06:00:00+00:00"),
    ("enablebanking", "acct_a", "W1", "2025-12-15", None, -1.00, "EUR",
     "WEEKLY CAFE", "Weekly Cafe", None, None, None, None,
     "Openbank", "{}", "2026-01-02T06:00:00+00:00"),
    ("enablebanking", "acct_a", "N1", "2025-11-20", None, -2.00, "EUR",
     "WEEKLY CAFE", "Weekly Cafe", None, None, None, None,
     "Openbank", "{}", "2026-01-02T06:00:00+00:00"),
]
# Second load: the hash twin for the same payment (same booking date), a settlement
# posted for a booking date three months before the first load, a newer account
# snapshot with the same label, and a newer balance reading.
SECOND_LOAD = [
    ("enablebanking", "acct_a", "HASH15", "2026-01-15", None, -12.34, "EUR",
     "SAMPLE SHOP", None, None, None, "ES0000000000000000000000", None,
     "Openbank", "{}", "2026-02-01T06:00:00+00:00"),
    ("enablebanking", "acct_a", "LATE1", "2025-11-03", None, -7.77, "EUR",
     "LATE SETTLEMENT", None, None, None, None, None,
     "Openbank", "{}", "2026-02-01T06:00:00+00:00"),
]
# Third load: a transaction in December, a month no recent row touches, and a
# recategorisation of a payee that has rows in two older months.
THIRD_LOAD = [
    ("enablebanking", "acct_a", "NEW12", "2025-12-20", None, -3.50, "EUR",
     "OLD SHOP", "Old Shop", None, None, None, None,
     "Openbank", "{}", "2026-03-01T06:00:00+00:00"),
]
FIRST_CATEGORIES = [
    ("OLD SHOP", "SHOPPING", "RETAIL", "Openbank", "2026-01-02T06:00:00+00:00"),
    ("WEEKLY CAFE", "OTHER", "UNKNOWN", "Openbank", "2026-01-02T06:00:00+00:00"),
]
THIRD_CATEGORIES = [
    ("WEEKLY CAFE", "DINING", "CAFE", "Openbank", "2026-03-01T06:00:00+00:00"),
]


def _insert(path, schema, table, columns, rows):
    import duckdb

    connect = duckdb.connect(path)
    connect.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")
    exists = connect.execute(
        "SELECT count(*) FROM information_schema.tables WHERE table_name = ?", [table]
    ).fetchone()[0]
    if not exists:
        connect.execute(
            f"CREATE TABLE {schema}.{table} "
            f"({', '.join(f'"{c}" {t}' for c, t in columns.items())})"
        )
    placeholders = ", ".join("?" for _ in columns)
    connect.executemany(f"INSERT INTO {schema}.{table} VALUES ({placeholders})", rows)
    connect.close()


def _build(select, full_refresh=False):
    args = [
        sys.executable, "-m", "dbt_runner", "--project", "finance",
        "--target", "local", "--select", select,
    ]
    if full_refresh:
        args.append("--full-refresh")
    proc = subprocess.run(
        args, cwd=PROJECT_DIR.parent.parent, env={**os.environ},
        capture_output=True, text=True, check=False,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


@pytest.fixture(scope="module")
def state(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("finance_dbt_incremental")
    paths = {
        "DBT_DUCKDB_PATH": str(tmp / "bronze.duckdb"),
        "DBT_DUCKDB_SILVER_PATH": str(tmp / "silver.duckdb"),
        "DBT_DUCKDB_GOLD_PATH": str(tmp / "gold.duckdb"),
    }
    saved = {name: os.environ.get(name) for name in paths}
    os.environ.update(paths)
    bronze = paths["DBT_DUCKDB_PATH"]

    try:
        _insert(bronze, "finance", "raw_accounts", ACCOUNTS_COLUMNS, [
            ("enablebanking", "acct_a", "Openbank", "ES0000000000000000000000", "EUR",
             "SAMPLE HOLDER", "AUTHORIZED", "{}", "2026-01-02T06:00:00+00:00"),
        ])
        _insert(bronze, "finance", "raw_balances", BALANCES_COLUMNS, [
            ("acct_a", "CLBD", 90.00, "EUR", "2026-01-31", "2026-01-02T06:00:00+00:00"),
        ])
        _insert(bronze, "finance", "raw_transactions", TRANSACTIONS_COLUMNS, FIRST_LOAD)
        _insert(paths["DBT_DUCKDB_SILVER_PATH"], "finance", "merchant_categories",
                CATEGORY_COLUMNS, FIRST_CATEGORIES)
        # no --full-refresh: the tables do not exist yet, which is the first-run path
        _build("silver.* gold.*")

        reads = {"baseline": _snapshot(paths)}

        _insert(bronze, "finance", "raw_transactions", TRANSACTIONS_COLUMNS, SECOND_LOAD)
        _insert(bronze, "finance", "raw_accounts", ACCOUNTS_COLUMNS, [
            ("enablebanking", "acct_a", "Openbank", "ES0000000000000000000000", "EUR",
             "SAMPLE HOLDER", "AUTHORIZED", "{}", "2026-02-01T06:00:00+00:00"),
        ])
        _insert(bronze, "finance", "raw_balances", BALANCES_COLUMNS, [
            ("acct_a", "CLBD", 95.00, "EUR", "2026-01-31", "2026-02-01T06:00:00+00:00"),
            ("acct_a", "CLBD", 123.00, "EUR", "2026-02-01", "2026-02-01T06:00:00+00:00"),
        ])
        _build("silver.* gold.*")
        reads["after_second_load"] = _snapshot(paths)

        _insert(bronze, "finance", "raw_transactions", TRANSACTIONS_COLUMNS, THIRD_LOAD)
        _insert(bronze, "finance", "raw_accounts", ACCOUNTS_COLUMNS, [
            ("enablebanking", "acct_a", "BankTwo", "ES0000000000000000009999", "EUR",
             "SAMPLE HOLDER", "AUTHORIZED", "{}", "2026-03-01T06:00:00+00:00"),
        ])
        # the enrich step merges on payee_clean, so this replaces WEEKLY CAFE's category
        _insert(paths["DBT_DUCKDB_SILVER_PATH"], "finance", "merchant_categories",
                CATEGORY_COLUMNS, THIRD_CATEGORIES)
        _build("silver.* gold.*")
        reads["after_third_load"] = _snapshot(paths)

        # Nothing new anywhere: the run must not duplicate or drop anything.
        _build("silver.* gold.*")
        reads["after_rerun"] = _snapshot(paths)

        # The reference the incremental runs assume.
        _build("silver.* gold.*", full_refresh=True)
        reads["after_full_refresh"] = _snapshot(paths)
    finally:
        for name, value in saved.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
    return reads


def _snapshot(paths: dict) -> dict:
    import duckdb

    connect = duckdb.connect(paths["DBT_DUCKDB_SILVER_PATH"], read_only=True)
    connect.execute(f"ATTACH '{paths['DBT_DUCKDB_GOLD_PATH']}' AS gold (READ_ONLY)")
    try:
        return {
            "transactions": sorted(
                (row[0], str(row[1]))
                for row in connect.execute(
                    "SELECT stable_id, booking_date FROM silver.finance.transactions"
                ).fetchall()
            ),
            "transaction_labels": sorted(
                (row[0], row[1])
                for row in connect.execute(
                    "SELECT stable_id, iban_masked FROM silver.finance.transactions"
                ).fetchall()
            ),
            "accounts": connect.execute(
                "SELECT account_id, iban_masked, _ingested_at FROM silver.finance.accounts"
            ).fetchall(),
            "balances": sorted(
                (str(row[0]), float(row[1]), row[2])
                for row in connect.execute(
                    "SELECT balance_date, amount, balance_type FROM silver.finance.balances"
                ).fetchall()
            ),
            "monthly": sorted(
                (str(row[0]), row[1], row[2], row[3], row[4], float(row[5]), row[6])
                for row in connect.execute(
                    "SELECT month_start, category, institution_id, direction, currency, "
                    "amount, transaction_count FROM gold.finance.monthly_category_spend"
                ).fetchall()
            ),
            "series": sorted(
                (str(row[0]), float(row[1]), row[2], row[3])
                for row in connect.execute(
                    "SELECT balance_date, amount, iban_masked, institution_id "
                    "FROM gold.finance.account_balance_series"
                ).fetchall()
            ),
        }
    finally:
        connect.close()


def _month(rows, month_start):
    return [row for row in rows if row[0] == month_start]


class TestFullRefreshBaseline:
    def test_a_lone_positional_identity_is_kept(self, state):
        # no hash copy exists yet, so the ordinal is the payment's only identity
        assert state["baseline"]["transactions"] == [
            ("2026-01-15.0", "2026-01-15"),
            ("N1", "2025-11-20"),
            ("OLD1", "2025-12-10"),
            ("S2", "2026-01-20"),
            ("W1", "2025-12-15"),
        ]

    def test_the_first_build_creates_the_gold_models(self, state):
        # both layers build with no --full-refresh flag from an empty warehouse
        assert state["baseline"]["monthly"]
        assert state["baseline"]["series"] == [("2026-01-31", 90.0, "****0000", "Openbank")]


class TestIncrementalSilver:
    def test_superseded_positional_copy_is_removed(self, state):
        # the hash twin landed for the same booking date, and the old ordinal row was
        # deleted with that date rather than left beside it
        assert ("2026-01-15.0", "2026-01-15") not in state["after_second_load"]["transactions"]
        assert ("HASH15", "2026-01-15") in state["after_second_load"]["transactions"]
        assert [r for r in state["after_second_load"]["transactions"] if r[1] == "2026-01-15"] == [
            ("HASH15", "2026-01-15")
        ]

    def test_late_arrival_with_an_old_booking_date_lands(self, state):
        # 2025-11-03 is far outside the lookback window; it is picked up because the
        # window is on the load time, not on booking_date
        assert ("LATE1", "2025-11-03") in state["after_second_load"]["transactions"]

    def test_a_snapshot_reload_with_the_same_label_replaces_the_row(self, state):
        assert state["after_second_load"]["accounts"] == [
            ("acct_a", "****0000", "2026-02-01T06:00:00+00:00"),
        ]

    def test_superseded_balance_reading_is_replaced(self, state):
        assert state["after_second_load"]["balances"] == [
            ("2026-01-31", 95.0, "CLBD"), ("2026-02-01", 123.0, "CLBD"),
        ]


class TestIncrementalGoldMonthly:
    def test_a_transaction_in_an_old_month_rewrites_that_month(self, state):
        december = _month(state["after_third_load"]["monthly"], "2025-12-01")
        assert ("2025-12-01", "SHOPPING", "Openbank", "outflow", "EUR", 8.50, 2) in december
        assert ("2025-12-01", "OTHER", "Openbank", "outflow", "EUR", 1.00, 1) not in december

    def test_a_recategorised_payee_rewrites_every_old_month_it_appears_in(self, state):
        # no transaction was loaded in November; only WEEKLY CAFE's category changed
        november = _month(state["after_third_load"]["monthly"], "2025-11-01")
        assert ("2025-11-01", "DINING", "Openbank", "outflow", "EUR", 2.00, 1) in november
        assert ("2025-11-01", "OTHER", "Openbank", "outflow", "EUR", 2.00, 1) not in november
        # the same payee is also in December, which moved from OTHER to DINING
        assert ("2025-12-01", "DINING", "Openbank", "outflow", "EUR", 1.00, 1) in _month(
            state["after_third_load"]["monthly"], "2025-12-01"
        )

    def test_a_month_outside_the_changed_set_is_unchanged(self, state):
        january_before = _month(state["after_second_load"]["monthly"], "2026-01-01")
        january_after = _month(state["after_third_load"]["monthly"], "2026-01-01")
        assert january_after and january_after == january_before

    def test_the_uncategorised_sentinel_survives(self, state):
        assert ("2026-01-01", "UNCATEGORISED", "Openbank", "inflow", "EUR", 100.0, 1) in (
            state["after_third_load"]["monthly"]
        )
        assert ("2025-11-01", "UNCATEGORISED", "Openbank", "outflow", "EUR", 7.77, 1) in (
            state["after_third_load"]["monthly"]
        )

    def test_amounts_stay_positive_magnitudes_split_by_direction(self, state):
        assert min(row[5] for row in state["after_third_load"]["monthly"]) >= 0


class TestIncrementalGoldSeries:
    def test_a_relabelled_account_rewrites_its_whole_history(self, state):
        # no balance was loaded in the third load; both rows follow the label change
        assert state["after_third_load"]["series"] == [
            ("2026-01-31", 95.0, "****9999", "BankTwo"),
            ("2026-02-01", 123.0, "****9999", "BankTwo"),
        ]


class TestRelabelledAccountInSilver:
    def test_transaction_rows_do_not_keep_the_previous_iban(self, state):
        # iban_masked is copied from accounts into transactions, so the relabel must
        # reach every date the account has rows on, not only the recently loaded ones
        labels = dict(state["after_third_load"]["transaction_labels"])
        assert set(labels.values()) == {"****9999"}
        assert "****0000" not in labels.values()


class TestRerun:
    def test_a_run_with_no_new_input_changes_nothing(self, state):
        assert state["after_rerun"] == state["after_third_load"]


class TestIncrementalEqualsFullRebuild:
    def test_silver_matches_a_full_rebuild(self, state):
        assert state["after_rerun"]["transactions"] == state["after_full_refresh"]["transactions"]
        assert state["after_rerun"]["transaction_labels"] == (
            state["after_full_refresh"]["transaction_labels"]
        )
        assert state["after_rerun"]["accounts"] == state["after_full_refresh"]["accounts"]
        assert state["after_rerun"]["balances"] == state["after_full_refresh"]["balances"]

    def test_gold_matches_a_full_rebuild(self, state):
        assert state["after_rerun"]["monthly"] == state["after_full_refresh"]["monthly"]
        assert state["after_rerun"]["series"] == state["after_full_refresh"]["series"]
