import pytest
from airflow.exceptions import AirflowException
from utils.dbt import SecretEnvVarRef
from utils.dlt import (
    DLT_IMAGE,
    DltTaskConfig,
    build_dlt_arguments,
    build_dlt_env_vars,
    create_dlt_task,
)


def test_build_dlt_arguments():
    task_config = DltTaskConfig(task_id="dlt_ingest", project="bodega", pipeline="ingest")

    assert build_dlt_arguments(task_config) == [
        "--pipeline", "ingest", "--project", "bodega", "--target", "homelab",
    ]


def test_build_dlt_arguments_enrich_custom_target():
    task_config = DltTaskConfig(
        task_id="dlt_enrich", project="bodega", pipeline="enrich", target="local"
    )

    assert build_dlt_arguments(task_config) == [
        "--pipeline", "enrich", "--project", "bodega", "--target", "local",
    ]


def test_invalid_pipeline_rejected():
    task_config = DltTaskConfig(task_id="dlt_bad", project="bodega", pipeline="bogus")

    with pytest.raises(AirflowException, match="pipeline"):
        build_dlt_arguments(task_config)


def test_build_dlt_env_vars_with_secrets():
    task_config = DltTaskConfig(
        task_id="dlt_ingest",
        project="bodega",
        pipeline="ingest",
        env_vars={"TRINO_HOST": "trino"},
        secret_env_vars=(
            SecretEnvVarRef(secret_name="s3-credentials", secret_key="accessKey", env_name="S3_ACCESS_KEY"),
        ),
    )

    env_var_map = {env_var.name: env_var for env_var in build_dlt_env_vars(task_config)}

    assert env_var_map["TRINO_HOST"].value == "trino"
    assert env_var_map["S3_ACCESS_KEY"].value_from.secret_key_ref.name == "s3-credentials"


def test_create_dlt_task_uses_dlt_image():
    task = create_dlt_task(
        DltTaskConfig(task_id="dlt_ingest", project="bodega", pipeline="ingest")
    )

    assert task.image == DLT_IMAGE
    assert task.arguments == [
        "--pipeline", "ingest", "--project", "bodega", "--target", "homelab",
    ]


def test_sync_pipeline_is_valid():
    # spec 005 gate 9: VALID_PIPELINES includes the budget-app push
    task_config = DltTaskConfig(task_id="dlt_sync", project="finance", pipeline="sync")
    assert build_dlt_arguments(task_config) == [
        "--pipeline", "sync", "--project", "finance", "--target", task_config.target,
    ]
