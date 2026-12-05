# dbt Core Pipelines

dbt Core transformation pipelines for `datahub-local-ai`. Runs on **Trino** (homelab,
Iceberg over Apache Polaris) or **DuckDB** (local). CSV ingestion and reverse-ETL export are handled
by the separate [`../dlt`](../dlt) pipelines, not by dbt.

## Contents

```
workflows/dbt/
  dbt_runner/         entry point: python -m dbt_runner --project <name> --target <env>
  example_db/         automotive dataset pipeline (medallion: bronze/silver/gold catalogs)
  pi/                 Monte Carlo π estimation pipeline
  tests/
    example_db/       integration test (seeds bronze, runs dbt build, asserts tables)
    pi/               structural / parse tests
  Dockerfile
  pyproject.toml      package: datahub-local-ai-dbt
```

## Pipelines

| Pipeline     | Description                                                | Targets            |
| ------------ | ---------------------------------------------------------- | ------------------ |
| `example_db` | Automotive dataset — bronze → silver → gold medallion      | `homelab`, `local` |
| `pi`         | Monte Carlo π estimation (DuckDB/Trino adapter-dispatched) | `homelab`, `local` |

## Targets

| Target              | Engine                                                      | Catalogs              | Use case                      |
| ------------------- | ----------------------------------------------------------- | --------------------- | ----------------------------- |
| `homelab` (default) | Trino on Kubernetes (Iceberg over Apache Polaris REST + S3) | Polaris catalogs      | Production / CI               |
| `local`             | DuckDB (one file per catalog)                               | Attached DuckDB files | Local dev — no external infra |

`database.schema.table` resolves identically on both engines.

## How to use it

```bash
cd workflows/dbt
uv sync --extra dev

# Local target — no external infra needed
uv run python -m dbt_runner --project pi --target local
uv run python -m dbt_runner --project example_db --target local   # seed bronze first (dlt ingest or integration test)

# Homelab target — Trino / Polaris / S3 required
uv run python -m dbt_runner --project example_db --target homelab

# Validate without a warehouse connection
uv run dbt parse --project-dir pi --profiles-dir pi --target local
```

## Incremental models (finance)

All five `finance` models are `incremental` with `incremental_strategy: delete+insert`.
The overwrite key is the model's own — `booking_date` for `transactions`,
`(provider, account_id)` for `accounts`, `(account_id, balance_date, balance_type)` for
`balances` and `account_balance_series`, `month_start` for `monthly_category_spend` — and
dbt deletes those keys before reinserting, so a row that no longer belongs (an old
positional identity, an older snapshot, a payee's previous category) is removed rather
than merged over.

The window is load time, not booking date: `<stamp> >= max(<stamp>) - 3 days` over the
same table, where the 3 is `vars.finance_lookback_days`. A settlement posted for an old
booking date still lands, and a re-run with no new load rewrites the same window instead
of duplicating it. `transactions` recomputes every booking date the window touches, which
is what drops a positional identity once its hash twin appears.

Gold is incremental on the same idea, with one extra trigger. `monthly_category_spend`
recomputes a whole month when a transaction in it was loaded recently **or** when a payee
with transactions in it was categorised recently — the enrich step writes
`merchant_categories.categorized_at` between the two dbt tasks, and a category applies to
every month that payee appears in, old ones included. `account_balance_series` rewrites a
recent balance reading, and every row of an account whose masked IBAN or institution no
longer matches what the series holds, so a relabelled account is not left with stale
labels on its older rows.

A relabelled account is the same hazard one layer down: `transactions.iban_masked` is
copied from `accounts`, so the dates of that account's transactions are recomputed with
it. `transactions` and `account_balance_series` both compare the label against what their
own table already says; the account's `_ingested_at` is always inside the window, because
the ingest reloads every account on every run.

- Widen the window to reprocess history without a full rebuild (needs `dbt` directly —
  `dbt_runner` has no `--vars`):

  ```bash
  uv run dbt build --project-dir projects/finance --profiles-dir projects/finance \
    --target local --select silver.* gold.* --vars '{finance_lookback_days: 28}'
  ```

- Full refresh after changing a model's column list (an incremental target does not grow
  a new column), or to repair a row that changed without a newer loader stamp:

  ```bash
  uv run python -m dbt_runner --project finance --target homelab --select silver.* --full-refresh
  uv run python -m dbt_runner --project finance --target homelab --select gold.* --full-refresh
  ```

## Tests

```bash
cd workflows/dbt
uv sync --extra dev

# Fast structural / SQL / dbt parse tests — no warehouse
uv run pytest tests/ --ignore=tests/example_db/test_integration.py

# DuckDB end-to-end — seeds bronze, runs dbt build, asserts medallion tables
uv run pytest tests/example_db/test_integration.py -v

uv run ruff check .
```

## Docker

```bash
cd workflows/dbt
docker build -t datahub-local-ai-dbt .
docker run --rm datahub-local-ai-dbt --project pi --target local
```

## Environment variables

### `homelab` target (Trino)

| Variable     | Default                         | Description            |
| ------------ | ------------------------------- | ---------------------- |
| `TRINO_HOST` | `datahub-local-core-data-trino` | Trino coordinator host |
| `TRINO_PORT` | `8080`                          | Trino coordinator port |
| `TRINO_USER` | `dbt`                           | Trino user             |

### `local` target (DuckDB)

| Variable                 | Default                     | Description                      |
| ------------------------ | --------------------------- | -------------------------------- |
| `DBT_DUCKDB_PATH`        | `/tmp/duckdb/bronze.duckdb` | bronze catalog file (example_db) |
| `DBT_DUCKDB_SILVER_PATH` | `/tmp/duckdb/silver.duckdb` | silver catalog file (example_db) |
| `DBT_DUCKDB_GOLD_PATH`   | `/tmp/duckdb/gold.duckdb`   | gold catalog file (example_db)   |
| `DBT_DUCKDB_PI_PATH`     | `/tmp/duckdb/test.duckdb`   | test catalog file (pi)           |

### `pi` pipeline extras

| Variable                   | Default  | Description                                         |
| -------------------------- | -------- | --------------------------------------------------- |
| `PI_PARTITIONS`            | `500`    | Outer grid dimension                                |
| `PI_SAMPLES_PER_PARTITION` | `100000` | Inner grid dimension (× partitions)                 |
| `PI_RANDOM_SEED`           | `7`      | Carried as a column (engine `random()` is unseeded) |

## Medallion catalogs (example_db)

Models write to three catalogs — `bronze`, `silver`, `gold`. With Trino these are real
Iceberg catalogs backed by Apache Polaris; with DuckDB they are separate attached files.

The Trino catalog names (`bronze`, `silver`, `gold`, `test`) map directly to Apache Polaris
catalog names. dbt does not create catalogs — they are provisioned on the Polaris server.
