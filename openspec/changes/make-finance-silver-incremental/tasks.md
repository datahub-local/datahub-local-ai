# Tasks

## 1. Configuration

- [x] 1.1 `dbt_project.yml`: `silver: +materialized: incremental`,
      `+incremental_strategy: delete+insert`, and the per-model `unique_key`
      (`transactions`: `booking_date`; `accounts`: `provider, account_id`;
      `balances`: `account_id, balance_date, balance_type`).
- [x] 1.2 `dbt_project.yml`: `gold: +materialized: incremental`, the same strategy, and
      `unique_key` (`monthly_category_spend`: `month_start`;
      `account_balance_series`: `account_id, balance_date, balance_type`).
- [x] 1.3 `dbt_project.yml`: `vars: finance_lookback_days: 3` — the overlap between the
      newest load and the window, shared by both layers.

## 2. Models

- [x] 2.1 `macros/finance_cross_engine.sql`: `finance_iso_timestamp` (the timestamp form
      of an ISO-8601 loader column, dispatched per adapter) and
      `finance_recently_ingested(relation, column='_ingested_at')`, the shared window
      predicate.
- [x] 2.2 `models/silver/transactions.sql`: a `changed_dates` CTE on incremental runs
      (recently loaded dates UNION the dates of a relabelled account's rows) and a
      `booking_date IN changed_dates` filter on `payment_rows`, so the lineage collapse
      is recomputed per date and a relabel reaches `iban_masked`.
- [x] 2.3 `models/silver/accounts.sql` and `models/silver/balances.sql`: the same
      window as a `WHERE` on the ranked input; the `ROW_NUMBER()` and
      `snapshot_rank = 1` predicates are unchanged.
- [x] 2.4 `models/gold/monthly_category_spend.sql`: a `changed_months` CTE — months of
      recently loaded transactions UNION months of transactions whose payee was
      recently categorised (`categorized_at`) — and a
      `month_start IN changed_months` filter, so a changed month is aggregated whole.
- [x] 2.5 `models/gold/account_balance_series.sql`: a `changed_accounts` CTE comparing
      the series' stored label with `accounts`, and a filter of
      `balances._ingested_at in window OR account_id in changed_accounts`.

## 3. Tests

- [x] 3.1 `tests/finance/test_incremental.py`: build both layers from an empty warehouse
      with no `--full-refresh` (the first-run path) over a lone positional row.
- [x] 3.2 Second load: the hash twin and a three-month-late settlement; assert the
      ordinal is gone, the late row is present, and the account/balance snapshots were
      replaced.
- [x] 3.3 Third load: a transaction in an untouched month, a recategorisation of a payee
      that appears in two older months, and a relabelled account with no new balance;
      assert the months moved, the old category rows are gone, the untouched month is
      identical, both series rows follow the label, and every transaction row's
      `iban_masked` follows it too.
- [x] 3.4 Fourth run with no new input changes nothing; a following `--full-refresh`
      reproduces both layers row for row, including the copied labels.
- [x] 3.5 Mutation checks: dropping the `merchant_categories` branch from
      `changed_months`, and filtering the aggregate's rows by `_ingested_at` instead of
      by month, both fail the gold tests.
- [x] 3.6 `cd workflows/dbt && uv run pytest tests/ --ignore=tests/example_db/test_integration.py -q`
      — the finance integration test still passes with both layers incremental.
- [x] 3.7 `cd workflows/dbt && uv run ruff check .`.
- [x] 3.8 `cd workflows/dbt && uv run dbt parse --project-dir projects/finance --profiles-dir projects/finance --target local`.
- [x] 3.9 `openspec validate make-finance-silver-incremental --strict` and
      `openspec validate --all`.

## 4. Documentation

- [x] 4.1 `workflows/dbt/README.md`: the incremental window, the lookback var, the gold
      grain and key, the merchant-change trigger, the full refresh and the backfill.

## 5. Rollout

- [ ] 5.1 Run `silver.*` and `gold.*` with `--full-refresh` against `homelab` once,
      before the first daily run of the new materialization: it establishes the baseline
      the incremental runs assume and proves the SQL on Trino.
- [ ] 5.2 Confirm the first daily run shortens `dbt_silver_finance` and
      `dbt_gold_finance`, and that `assert_no_superseded_positional_ids` passes in the
      silver task (it runs inside `dbt build -s silver.*`).
- [ ] 5.3 Record the row counts of `silver.finance.transactions` and both gold tables
      before and after 5.1 to confirm the rebuild is row-for-row what the previous full
      rebuild produced.
