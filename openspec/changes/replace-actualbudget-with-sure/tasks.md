# Tasks

Blocked by: `datahub-local-core` change `replace-actualbudget-with-sure` — its
bootstrap Job creates the service URL, API key and account/category UUIDs in
`finance-sure` once Sure runs, and the actualbudget release must not be removed
before this change is deployable.

## 1. Sync client

- [x] 1.1 `workflows/dlt/projects/finance/sync.py`: replace the `actualpy`
      client with a Sure API client over `httpx` — one
      `POST /api/v1/transactions` per row with `X-Api-Key`, `external_id =
      stable_id`, `source = enablebanking`, `account_id`, `date`, absolute
      `amount`, `nature` from the lake sign, `currency`, `name`, `notes` and
      `category_id`.
- [x] 1.2 Delete the rule seeding, the payee reconciliation and the
      `existing_imported_ids` pre-query; count `201` as added and `200` as
      skipped.
- [x] 1.3 Fail the run on a non-`200`/`201` response or a transport error,
      naming the `stable_id`, the alias and the server's error.
- [x] 1.4 Resolve accounts by UUID from `finance-sure.accounts.json`; fail
      naming an unmapped alias before any write.
- [x] 1.5 Join `merchant_categories` on `payee_clean`, map the lake category
      through `finance-sure.categories.json`, omit `category_id` when unmapped,
      and report each unmapped category with its row count.
- [x] 1.6 Keep the dry-run behaviour: `local` never writes, and
      `FINANCE_SYNC_DRY_RUN=true` makes a homelab run a dry run reporting
      `would_add`.

## 2. Configuration and dependencies

- [x] 2.1 `config.py`: replace the `FINANCE_ACTUAL_*` accessors with
      `sure_base_url`, `sure_api_key`, `sure_account_map` and
      `sure_category_map` reading `FINANCE_SURE_BASE_URL`,
      `FINANCE_SURE_API_KEY`, `FINANCE_SURE_ACCOUNTS` and
      `FINANCE_SURE_CATEGORIES`.
- [x] 2.2 Remove `actualpy` from `workflows/dlt/pyproject.toml` and regenerate
      `uv.lock`.

## 3. Retire the prune pipeline

- [x] 3.1 Delete `workflows/dlt/projects/finance/prune.py` and
      `workflows/dlt/tests/finance/test_prune.py`.
- [x] 3.2 Remove `actual_account_map`, `actual_base_url`, `actual_password`,
      `actual_file` and `prune_apply` from `config.py`.
- [x] 3.3 Confirm no code or DAG references `FINANCE_ACTUAL_*`,
      `FINANCE_PRUNE_APPLY` or `finance-actual`.

## 4. Airflow

- [x] 4.1 `workflows/airflow/dags/finance_dag.py`: rename `dlt_sync_actual` to
      `dlt_sync_sure`, point `ACTUAL_SECRET_ENV_VARS` at the `finance-sure`
      secret's `base_url`, `api_key`, `accounts.json` and `categories.json`, and
      update the DAG description.
- [x] 4.2 `workflows/airflow/tests/test_finance_dag.py`: the task-id set, the
      sync task lookup and the secret name; update the stale comment in
      `dags/utils/dlt.py` and `tests/utils/test_dlt.py`.

## 5. Documentation

- [x] 5.1 `workflows/dlt/README.md`: replace the Actual Budget sync section
      with Sure — the `finance-sure` secret shape, the operator setup (account
      and category creation in the UI, mapping by UUID, the `read_write` API
      key), the idempotency key, and the env table.
- [x] 5.2 Remove the prune pipeline and `FINANCE_PRUNE_APPLY` from the env
      table, and state why the step is gone.

## 6. Verification

- [x] 6.1 `cd workflows/dlt && uv run pytest tests/finance/test_sync.py` — a fake
      HTTP server answers `201` then `200`, asserts the payload's
      `external_id`, `source`, absolute amount, nature and `category_id`, and
      asserts a `422` fails naming the row.
- [x] 6.2 `cd workflows/dlt && uv run pytest` and `uv run ruff check .`.
- [x] 6.3 `cd workflows/airflow && uv run pytest tests/`.
- [x] 6.4 `openspec validate --all` in this repository.
- [ ] 6.5 Rebuild and publish the dlt image; confirm the container no longer
      contains `actualpy`.

## 7. Cutover

- [ ] 7.1 Confirm the core bootstrap Job created `finance-sure` with
      `base_url`, the generated `read_write` API key, and the account and
      category UUID maps. Do not fill it by hand.
- [ ] 7.2 Longest-data backfill: take
      `SELECT MIN(booking_date) FROM silver.finance.transactions` and trigger
      `finance_daily` once with `skip_ingest` on and `from_date` set to it, so
      the run widens the Sure sync without asking the bank for that history;
      record read/added/skipped.
- [ ] 7.3 Re-run the same backfill and confirm zero added rows.
- [ ] 7.4 Run `finance_daily` once and confirm the transactions of the day are
      visible in Sure under the mapped accounts and categories.
- [x] 7.5 Remove `finance-actual` from `datahub-local-secrets`; it went with the
      core change, so no reader is left pointing at the removed release.
