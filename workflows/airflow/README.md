# Airflow DAGs

Airflow DAGs that orchestrate the dbt and dlt pipelines via Kubernetes pods. Each task runs
the corresponding image (`datahub-local-ai-dbt` or `datahub-local-ai-dlt`) as a
`KubernetesPodOperator` in the `data` namespace.

## Structure

```
workflows/airflow/
  dags/
    bodega_dag.py       DAG for bodega (n8n download → dlt ingest → dbt → dlt enrich)
    finance_dag.py      DAG for finance (Enable Banking → dlt ingest → dbt → enrich → sync)
    utils/
      dbt.py            DbtTaskConfig + create_dbt_task; shared pod env/resource builders
      dlt.py            DltTaskConfig + create_dlt_task; reuses dbt builders
      n8n.py            N8nTaskConfig + create_n8n_task
      k8s.py            shared pod configuration
  tests/
    test_bodega_dag.py  DAG structure and task arguments for bodega
    test_finance_dag.py DAG structure and task arguments for finance
    utils/              unit tests for dbt and dlt task helpers
  pyproject.toml        package: datahub-local-ai-airflow
```

**DAGs are one file per pipeline** — each file is self-contained and simple to read.
**Task utilities are organised by tool** under `dags/utils/` (`dbt.py` for dbt pods,
`dlt.py` for dlt pods). `dlt` reuses the shared pod builders from `dbt`.

## DAGs

### `bodega_dag` — `dag_id: bodega_daily`

Full medallion pipeline for supermarket invoices.

```
n8n_download_invoices → dlt_ingest_bodega → dbt_silver_bodega → dlt_enrich_bodega → dbt_gold_bodega
```

### `finance_dag` — `dag_id: finance_daily`

Personal finance pipeline, with an optional `skip_ingest` branch that recalculates the
layers from existing bronze data.

```
route_ingest → dlt_ingest_finance → dbt_silver_finance → dlt_enrich_finance → dbt_gold_finance → dlt_sync_sure
```

Each task is a `KubernetesPodOperator` that invokes:
- dbt tasks: `python -m dbt_runner --project <name> --target homelab`
- dlt tasks: `python -m dlt_runner --pipeline <pipeline> --project <name> --target homelab`

## How to use it

```bash
cd workflows/airflow
uv sync

# Run all tests
uv run pytest

# Run a specific test file
uv run pytest tests/utils/test_dbt.py -v
uv run pytest tests/test_bodega_dag.py -v
uv run pytest tests/test_finance_dag.py -v

uv run ruff check .
```

## Tests

Tests import DAGs and task utilities directly — no Airflow scheduler or database required.
They verify task arguments, environment variable injection, task ordering, and pod config.

## Environment variables injected into pods

Pod environment comes from explicit `env_vars`, `secret_env_vars` (K8s Secrets), and
`configmap_env_vars` (K8s ConfigMaps) declared in each `DbtTaskConfig` / `DltTaskConfig`.
The pods only need credentials to reach Trino, Postgres, and S3 — they do not inherit the
Airflow worker environment.

See [`../dbt/README.md`](../dbt/README.md) and [`../dlt/README.md`](../dlt/README.md) for the
full list of env variables each image expects.
