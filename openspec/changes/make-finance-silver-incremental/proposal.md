# Proposal

## Why

`workflows/dbt/projects/finance/dbt_project.yml` materialises every finance model as
`table`, so each daily `dbt_silver_finance` task is a `create table as` over the whole
history, and `dbt_gold_finance` then rebuilds both gold tables the same way. The data
does not change that way: the ingest is windowed to 28 days and merges on its stable
key, so a normal day touches a handful of rows an hour apart from the rest of the lake.
On Trino the rebuild replaces every Iceberg data file of `silver.finance.transactions`,
`accounts` and `balances` daily, and a transaction that arrived last year is rewritten
because a settlement posted yesterday.

The full rebuild is also the only reason the layer's five models have to be read as one
decision: the lineage collapse in `transactions`, the latest-snapshot ranking in
`accounts`/`balances`, the month-long aggregate in `monthly_category_spend` and the
account label joined into `account_balance_series` are all global statements about a
whole table.

## What Changes

- All five finance models become `incremental` with `incremental_strategy:
  delete+insert` — the one strategy both pinned adapters support (dbt-trino 1.12
  `append|merge|delete+insert|microbatch`; dbt-duckdb 1.11 `append|delete+insert`).
- The unit of overwrite is the model's own key: `transactions` overwrites by
  `booking_date`, `accounts` by `(provider, account_id)`, `balances` and
  `account_balance_series` by `(account_id, balance_date, balance_type)`, and
  `monthly_category_spend` by `month_start`. The merge deletes those keys from the
  target before inserting, so a superseded row is removed rather than shadowed.
- The window that decides what to recompute is the *load* time: rows whose
  `_ingested_at` is within `finance_lookback_days` (3) of the newest load in the same
  table. A settlement posted late for an old booking date is therefore picked up, and a
  booking-date filter is not used.
- `transactions` recomputes whole booking dates, because a payment's key includes its
  booking date: the ordinal and the hash minted for the same payment are in the same
  date, so recollapsing that date drops the superseded copy. The dates of a relabelled
  account's rows are recomputed with it, because `transactions` copies that account's
  masked IBAN.
- `monthly_category_spend` recomputes whole months, and a month is in the changed set
  when a transaction in it was loaded recently **or** when a payee that has transactions
  in it was categorised recently (`merchant_categories.categorized_at`). The enrich step
  runs between the two dbt tasks, and a category applies to every month that payee
  appears in, old ones included.
- `account_balance_series` rewrites a balance row loaded recently, and every row of an
  account whose label no longer matches what the series holds, so a relabelled account
  does not leave stale `iban_masked`/`institution_id` across its history.
- The one-time full refresh that establishes the incremental baseline on the existing
  tables, and a README section on the window, the gold grain, backfill and repair.

Not changed: the ingest window, bronze, the enrich step, the Airflow task structure and
the DAG's schedule.

## Capabilities

### New Capabilities

- `finance-incremental-refresh`: how much of the curated and gold layers a run rewrites,
  what selects it, and how a superseded row is removed.

## Impact

- `workflows/dbt/projects/finance/dbt_project.yml` — materialization and per-model
  `unique_key` for both layers, the lookback var.
- `workflows/dbt/projects/finance/models/silver/{transactions,accounts,balances}.sql`
  — the `is_incremental()` window and, for `transactions`, the changed-date CTE and the
  relabelled-account dates.
- `workflows/dbt/projects/finance/models/gold/{monthly_category_spend,
  account_balance_series}.sql` — the changed-month CTE, the relabelled-account CTE.
- `workflows/dbt/projects/finance/macros/finance_cross_engine.sql` — the ISO-8601
  timestamp form of a loader column, the shared window predicate, and its column
  argument for `categorized_at`.
- `workflows/dbt/tests/finance/test_incremental.py` — a three-load fixture that proves
  the superseded ordinal is deleted, the late row lands, the gold months and the
  relabelled series move, and the incremental state equals a following full rebuild.
- `workflows/dbt/README.md` — the window, the lookback var, the gold grain/key, the
  merchant-change trigger, the full refresh.
- Rollout: one `--full-refresh` run of `silver.*` and `gold.*` against the homelab
  target before the first incremental run.

## Non-goals

- No Iceberg partition spec. The tables are unpartitioned today; see the design for why
  partitioning is not the lever it looks like here, and what the full refresh is
  actually for.
- No row-level incremental aggregate. `monthly_category_spend` recomputes a month whole;
  a partial-month recompute is the one failure that still looks plausible and reports a
  wrong total.
- No change to the ingest strategy, its 28-day window, the bronze merge keys or the
  enrich step's `payee_clean` key.
- No new dependency, no DAG or `dbt_runner` change.
