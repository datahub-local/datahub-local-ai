from __future__ import annotations

from datetime import UTC, datetime, timedelta

from airflow import DAG
from airflow.sdk import Param, task
from utils.dbt import DbtTaskConfig, create_dbt_task
from utils.dlt import DltTaskConfig, SecretEnvVarRef, create_dlt_task

# Spot the one secret split: stable Enable Banking credential material vs the
# dynamically renewed session tokens (spec 005 §4.2.1/§4.7).
ENABLEBANKING_SECRET_ENV_VARS = (
    SecretEnvVarRef(secret_name="finance-enablebanking", secret_key="private_key", env_name="ENABLEBANKING_PRIVATE_KEY"),
    SecretEnvVarRef(secret_name="finance-enablebanking", secret_key="accounts.json", env_name="ENABLEBANKING_ACCOUNTS"),
    SecretEnvVarRef(secret_name="finance-enablebanking-token", secret_key="tokens.json", env_name="ENABLEBANKING_TOKENS"),
)
S3_SECRET_ENV_VARS = (
    SecretEnvVarRef(secret_name="s3-credentials", secret_key="accessKey", env_name="S3_ACCESS_KEY"),
    SecretEnvVarRef(secret_name="s3-credentials", secret_key="secretKey", env_name="S3_SECRET_KEY"),
)
ICEBERG_SECRET_ENV_VARS = S3_SECRET_ENV_VARS + (
    SecretEnvVarRef(secret_name="polaris-auth-credentials", secret_key="user", env_name="POLARIS_CLIENT_ID"),
    SecretEnvVarRef(secret_name="polaris-auth-credentials", secret_key="password", env_name="POLARIS_CLIENT_SECRET"),
)
LITELLM_SECRET_ENV_VARS = (
    SecretEnvVarRef(secret_name="litellm-auth-credentials", secret_key="api_key", env_name="LITELLM_API_KEY"),
)
# The Sure service address lives in the secret too, so core owns it alongside
# the API key: the service name is decided when the release lands, and a guessed
# host would reach nothing.
SURE_SECRET_ENV_VARS = (
    SecretEnvVarRef(secret_name="finance-sure", secret_key="base_url", env_name="FINANCE_SURE_BASE_URL"),
    SecretEnvVarRef(secret_name="finance-sure", secret_key="api_key", env_name="FINANCE_SURE_API_KEY"),
    SecretEnvVarRef(secret_name="finance-sure", secret_key="accounts.json", env_name="FINANCE_SURE_ACCOUNTS"),
    SecretEnvVarRef(secret_name="finance-sure", secret_key="categories.json", env_name="FINANCE_SURE_CATEGORIES"),
)

default_args = {
    "owner": "datahub-local",
    "depends_on_past": False,
    "email_on_failure": False,
    "retries": 1,
    "retry_delay": timedelta(minutes=5),
}

# Defaults are computed via Jinja/macros at task render time (wall-clock "now"), not
# with datetime.now() in the DAG constructor — the latter re-evaluates on every
# DAG-file parse and bumps the DAG version on no real change. Daily ingest uses
# FINANCE_FETCH_STRATEGY=default over this window (4 weeks rather than bodega's 7
# days because banks post settlements late, spec 005 §4.3); `longest` is a one-off
# backfill opt-in that ignores the window and can exhaust the PSD2 calls/day budget.
FROM_DATE_EXPR = "{{ params.from_date or macros.ds_add(macros.datetime.now() | ds, -28) }}"
TO_DATE_EXPR = "{{ params.to_date or macros.ds_add(macros.datetime.now() | ds, 1) }}"

FINANCE_ENV_VARS = {
    "FINANCE_FROM_DATE": FROM_DATE_EXPR,
    "FINANCE_TO_DATE": TO_DATE_EXPR,
}
# The same 60-day default the sync uses when the env var is absent. A one-off
# backfill sets the param to the earliest silver booking_date.
SYNC_FROM_DATE_EXPR = "{{ params.sync_from_date or macros.ds_add(macros.datetime.now() | ds, -59) }}"
SYNC_ENV_VARS = {
    "FINANCE_SYNC_FROM_DATE": SYNC_FROM_DATE_EXPR,
}

# The ordered chain is spec 005 §4.8: ingest → silver → enrich → gold → sync.
with DAG(
    dag_id="finance_daily",
    default_args=default_args,
    description="finance pipeline: Enable Banking → dlt ingest → dbt silver → dlt enrich → dbt gold → Sure sync",
    # 13:00 UTC, not 06:00: Openbank drops the consent 9-19h after each renewal
    # (spec 005 §4.2.1), so the run sits next to a morning re-link instead of
    # always landing after it.
    schedule="0 13 * * *",
    start_date=datetime(2025, 1, 1, tzinfo=UTC),
    catchup=False,
    tags=["dlt"],
    params={
        "from_date": Param(
            default=None,
            type=["string", "null"],
            format="date",
            description="Start date (YYYY-MM-DD). Defaults to 4 weeks before today (run's wall-clock date).",
        ),
        "to_date": Param(
            default=None,
            type=["string", "null"],
            format="date",
            description="End date (YYYY-MM-DD). Defaults to today (run's wall-clock date).",
        ),
        "skip_ingest": Param(
            default=False,
            type="boolean",
            description="Skip the Enable Banking ingest and recalculate the layers from the existing bronze table.",
        ),
        "sync_from_date": Param(
            default=None,
            type=["string", "null"],
            format="date",
            description="First date the Sure sync reads (YYYY-MM-DD). Defaults to 60 days; set it to the earliest silver booking_date for a full-history backfill.",
        ),
    },
) as dag:
    @task.branch
    def route_ingest(**context) -> str:
        return "skip_ingest" if context["params"]["skip_ingest"] else "dlt_ingest_finance"

    @task
    def skip_ingest() -> None:
        return None

    dlt_ingest_finance = create_dlt_task(
        DltTaskConfig(
            task_id="dlt_ingest_finance",
            project="finance",
            pipeline="ingest",
            env_vars=FINANCE_ENV_VARS,
            secret_env_vars=ICEBERG_SECRET_ENV_VARS + ENABLEBANKING_SECRET_ENV_VARS,
        )
    )

    dbt_silver_finance = create_dbt_task(
        DbtTaskConfig(
            task_id="dbt_silver_finance",
            project="finance",
            select_model="silver.*",
            trigger_rule="none_failed_min_one_success",
        )
    )

    dlt_enrich_finance = create_dlt_task(
        DltTaskConfig(
            task_id="dlt_enrich_finance",
            project="finance",
            pipeline="enrich",
            secret_env_vars=ICEBERG_SECRET_ENV_VARS + LITELLM_SECRET_ENV_VARS,
        )
    )

    dbt_gold_finance = create_dbt_task(
        DbtTaskConfig(
            task_id="dbt_gold_finance",
            project="finance",
            select_model="gold.*",
        )
    )

    dlt_sync_sure = create_dlt_task(
        DltTaskConfig(
            task_id="dlt_sync_sure",
            project="finance",
            pipeline="sync",
            env_vars=SYNC_ENV_VARS,
            secret_env_vars=SURE_SECRET_ENV_VARS,
        )
    )

    route_ingest_task = route_ingest()
    skip_ingest_task = skip_ingest()

    route_ingest_task >> dlt_ingest_finance >> dbt_silver_finance
    route_ingest_task >> skip_ingest_task >> dbt_silver_finance
    dbt_silver_finance >> dlt_enrich_finance >> dbt_gold_finance >> dlt_sync_sure
