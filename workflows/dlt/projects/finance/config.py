"""Pipeline-specific configuration for the finance dlt pipelines.

Shared infrastructure (Trino, Polaris, DuckDB paths, S3, target validation)
lives in ``dlt_runner.config`` and is re-exported here so callers use a single
import, exactly like ``bodega.config``.

Two Secrets feed the provider (spec 005 §4.7):

- ``finance-enablebanking`` (stable)  -> ``ENABLEBANKING_ACCOUNTS``
- ``finance-enablebanking-token`` (dynamic, renewal-owned) -> ``ENABLEBANKING_TOKENS``
"""

from __future__ import annotations

import json
import os
from datetime import datetime

from dlt_runner.config import (
    VALID_TARGETS,
    bronze_bucket,
    configure_iceberg_env,
    duckdb_path,
    env,
    litellm_api_key,
    litellm_base_url,
    litellm_model,
    llm_provider,
    llm_settings,
    llm_timeout,
    ollama_base_url,
    ollama_model,
    polaris_uri,
    s3_credentials,
    s3_endpoint,
    silver_bucket,
    trino_url,
    validate_target,
)

__all__ = [
    "VALID_TARGETS",
    "bronze_bucket",
    "configure_iceberg_env",
    "duckdb_path",
    "env",
    "litellm_api_key",
    "litellm_base_url",
    "litellm_model",
    "llm_provider",
    "llm_settings",
    "llm_timeout",
    "ollama_base_url",
    "ollama_model",
    "polaris_uri",
    "s3_credentials",
    "s3_endpoint",
    "silver_bucket",
    "trino_url",
    "validate_target",
]

from .providers.enablebanking import AccountConfig, EnableBankingProvider, TokenConfig

ENABLEBANKING_BASE_URL_DEFAULT = "https://api.enablebanking.com"


def enablebanking_base_url() -> str:
    return env("ENABLEBANKING_BASE_URL", ENABLEBANKING_BASE_URL_DEFAULT)


def enablebanking_private_key() -> str:
    """The shared RSA private key: ``ENABLEBANKING_PRIVATE_KEY`` (PEM text) or
    ``ENABLEBANKING_PRIVATE_KEY_FILE`` (path), the latter matching what the
    Control Panel hands the operator at registration."""
    pem = env("ENABLEBANKING_PRIVATE_KEY")
    if pem:
        return pem
    path = os.environ["ENABLEBANKING_PRIVATE_KEY_FILE"]
    with open(path) as handle:
        return handle.read().strip()


def enablebanking_accounts() -> list[AccountConfig]:
    """Stable bindings from ``ENABLEBANKING_ACCOUNTS`` (JSON).

        Shape — the ``accounts.json`` key of the ``finance-enablebanking`` secret::

            {"alias": {"iban": ..., "app_id": ..., "institution_id": ...,
                       "identification_hash": ...}}
    """
    return [
        AccountConfig(
            alias=alias,
            iban=config["iban"],
            app_id=config["app_id"],
            institution_id=config.get("institution_id"),
            identification_hash=config.get("identification_hash"),
        )
        for alias, config in json.loads(os.environ["ENABLEBANKING_ACCOUNTS"]).items()
    ]


def enablebanking_tokens() -> list[TokenConfig]:
    """Session tokens from ``ENABLEBANKING_TOKENS`` (JSON, optional).

        Shape — the ``tokens.json`` key of ``finance-enablebanking-token``::

            {"alias": {"uid": ..., "valid_until": ..., "session_id": ...,
                       "identification_hash": ..., "currency": ..., "owner_name": ...}}

    The Secret is maintained **dynamically** by the n8n renewal workflow (spec
    005 §4.2.1) and may legitimately be absent: a missing or empty value means
    "no tokens yet", which the provider reports per account as a loud, named
    ``TokenMissingError`` — never as a silent zero-row success.
    """
    raw = env("ENABLEBANKING_TOKENS")
    if not raw:
        return []
    return [
        TokenConfig(
            alias=alias,
            uid=config["uid"],
            valid_until=_parse_valid_until(config.get("valid_until")),
            session_id=config.get("session_id"),
            identification_hash=config.get("identification_hash"),
            currency=config.get("currency"),
            owner_name=config.get("owner_name"),
        )
        for alias, config in json.loads(raw).items()
    ]


def _parse_valid_until(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


def enablebanking_provider() -> EnableBankingProvider:
    return EnableBankingProvider(
        private_key=enablebanking_private_key(),
        accounts=enablebanking_accounts(),
        tokens=enablebanking_tokens(),
        base_url=enablebanking_base_url(),
        strategy=fetch_strategy(),
    )


def fetch_strategy() -> str:
    """``default`` for the daily window; ``longest`` only for a one-off backfill (§4.1).

    ``longest`` paginates from the earliest transaction on every run and cannot
    resume across days, so at one call/day (Openbank) it exhausts the budget
    before completing and fails the run. It is an explicit opt-in, never the
    daily default.
    """
    return env("FINANCE_FETCH_STRATEGY", "default")


def payee_language() -> str:
    """Language of the raw payee text fed to the enrich LLM prompt."""
    return env("FINANCE_PAYEE_LANGUAGE", "Spanish")


def ingest_from_date() -> str | None:
    """Start (inclusive) of the transaction window, if scoped."""
    return env("FINANCE_FROM_DATE")


def ingest_to_date() -> str | None:
    """End (inclusive) of the transaction window, if scoped."""
    return env("FINANCE_TO_DATE")


def sure_base_url() -> str:
    """Sure server URL (no default: a guessed host reaches nothing)."""
    return os.environ["FINANCE_SURE_BASE_URL"]


def sure_api_key() -> str:
    """API key with the ``read_write`` scope, generated in Sure's settings."""
    return os.environ["FINANCE_SURE_API_KEY"]


def sure_account_map() -> dict[str, str]:
    """Bank ``account_id`` (the alias) -> Sure account UUID.

    Shape — the ``accounts.json`` key of the ``finance-sure`` secret::

        {"<alias>": "<Sure account uuid>"}

    Accounts must pre-exist in Sure (created once by hand in the UI); the API has
    no create endpoint, and a row whose alias is missing fails the sync naming the
    account rather than being silently skipped.
    """
    raw = env("FINANCE_SURE_ACCOUNTS")
    return json.loads(raw) if raw else {}


def sure_category_map() -> dict[str, str]:
    """Lake category -> Sure category UUID.

    Shape — the ``categories.json`` key of the ``finance-sure`` secret::

        {"<LAKE CATEGORY>": "<Sure category uuid>"}

    Optional: an unmapped category leaves the row uncategorised and is reported by
    the sync, never fatal.
    """
    raw = env("FINANCE_SURE_CATEGORIES")
    return json.loads(raw) if raw else {}


def sync_window_days() -> int:
    """How far back the daily sync re-reads silver (late-posted corrections)."""
    return int(env("FINANCE_SYNC_WINDOW_DAYS", "60"))


def sync_from_date() -> str | None:
    """First-run override: push full history from this date (inclusive)."""
    return env("FINANCE_SYNC_FROM_DATE")


def sync_to_date() -> str | None:
    """End (inclusive) of the sync window, if scoped."""
    return env("FINANCE_SYNC_TO_DATE")


def sync_dry_run() -> bool:
    """When true, report what would be sent without calling Sure."""
    return env("FINANCE_SYNC_DRY_RUN", "false").lower() in ("1", "true", "yes")
