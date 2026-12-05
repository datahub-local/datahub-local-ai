# Proposal

## Why

`datahub-local/datahub-local#140` replaces Actual Budget with Sure
(`we-promise/sure`); #102 named MoneyMatter and is superseded. The service
change lands in `datahub-local-core` as the change of the same name.

The finance sync is the reason this repository changes. Today
`workflows/dlt/projects/finance/sync.py` pushes `silver.finance.transactions`
into a budget file through `actualpy`, and because that client does not
reconcile inserts the way the Node importer did, the pipeline pre-queries
`financial_id` itself, seeds merchant rules, re-keys old payees on every run and
invokes `run_rules()` by hand. Sure exposes an HTTP API whose transaction create
endpoint enforces idempotency server-side on `(external_id, source, account)` and
answers `200` with the existing row for a repeat. That removes the pre-query and
the payee backfill, and makes a re-run safe even if the client dies mid-batch.

## What Changes

- `sync.py` becomes a Sure API client: one `POST /api/v1/transactions` per row
  with `external_id = stable_id`, `source = enablebanking`, the account UUID
  from a new `finance-sure` secret, `amount` as an absolute value and `nature`
  from the lake's sign. `201` counts as added, `200` as skipped.
- Categorisation leaves the app's rule engine and becomes a mapping the pipeline
  applies at create time: `silver.finance.merchant_categories` is joined on
  `payee_clean`, and the lake category is mapped to a Sure category UUID in
  `finance-sure.categories.json`. An unmapped category leaves the row
  uncategorised and is reported, never fatal. Operator edits are not overwritten
  because the pipeline only creates.
- `config.py` replaces the `FINANCE_ACTUAL_*` accessors with
  `FINANCE_SURE_BASE_URL`, `FINANCE_SURE_API_KEY`, `FINANCE_SURE_ACCOUNTS` and
  `FINANCE_SURE_CATEGORIES`. The `actualpy` dependency is removed.
- The `prune` pipeline and its tests are deleted. It existed to remove the
  budget rows Actual had accumulated under the superseded positional identity;
  the Sure budget starts as a projection of silver keyed on `stable_id`, so
  there is nothing to retire.
- `finance_dag.py` renames `dlt_sync_actual` to `dlt_sync_sure` and reads the
  `finance-sure` secret through the same per-key env references.
- The sync's window behaviour is unchanged (60-day default, explicit
  `FINANCE_SYNC_FROM_DATE`/`TO_DATE`), so the first run is a backfill over
  whatever history silver holds and every later run is idempotent.
- `workflows/dlt/README.md` documents Sure instead of Actual, including the
  operator setup that cannot be automated: accounts and categories are created
  in the UI and mapped by UUID.

Not changed: the Enable Banking ingest, the transaction-identity rules in
bronze/silver, the enrich step, the gold models, the DAG's schedule and task
order, and the lake's schema.

## Capabilities

### New Capabilities

- `finance-budget-sync`: how the curated finance rows reach the budget app —
  the target, the idempotency contract, account and category mapping, dry-run
  behaviour, and failure reporting.

### Modified Capabilities

- `finance-transaction-identity`: the requirement that a superseded identity is
  retired from the budget app is removed with Actual Budget. The lake-side
  requirements are unchanged.

## Impact

- `workflows/dlt/projects/finance/sync.py`, `config.py`, `prune.py` (deleted).
- `workflows/dlt/tests/finance/test_sync.py`, `test_prune.py` (deleted).
- `workflows/dlt/pyproject.toml` and `uv.lock` — `actualpy` removed.
- `workflows/airflow/dags/finance_dag.py`, `dags/utils/dlt.py` (comment only),
  `tests/test_finance_dag.py` (task id and secret name), `tests/utils/test_dlt.py`
  (comment only).
- `workflows/dlt/README.md`.
- External: `finance-sure` in namespace `data`. The core bootstrap Job creates
  it with `base_url`, `api_key`, `accounts.json` and `categories.json`; the DAG
  only reads it, and it is deliberately not in the secrets repo.
- Blocked by the `datahub-local-core` change `replace-actualbudget-with-sure`:
  the bootstrap Job creates the service URL, API key and UUID maps once Sure is
  up, and the Actual secrets must stay in place until the cutover.

## Non-goals

- No Sure `ActualImport`. Importing the Actual file would write rows without
  `external_id`, so the next pipeline run would duplicate every row in its
  window. The budget is rebuilt from silver; the Actual file is archived by the
  core change.
- No port of the merchant-rule seeding. Sure's rules API is read-only and
  `POST /api/v1/categories` only creates subcategories, so the pipeline maps to
  existing categories instead of materialising the lake's rules.
- No bulk transaction import. The API creates one row per call, which is enough
  for a daily window and keeps per-row failure reporting.
- No change to how `stable_id` is minted, to the silver dedup, or to the ingest
  window.
