# dlt Pipelines

[dlt](https://dlthub.com) ingest/export pipelines for `datahub-local-ai`. Handles the
data movement *around* dbt — loading source data into bronze and exporting dbt-built tables.

- **ingest** — loads the automotive CSV into `bronze.example_db.automotive_source`, which dbt reads as a source.
- **export** — reverse-ETLs the dbt-built silver/gold tables to Postgres (homelab) or a DuckDB file (local).

Only `example_db` has ingest/export; `pi` is pure dbt compute.

## Contents

```
workflows/dlt/
  dlt_runner/         entry point: python -m dlt_runner --pipeline <ingest|export> --project <name> --target <env>
    __main__.py       CLI argument parsing and pipeline dispatch
  example_db/         automotive dataset pipeline
    config.py         env-driven config (catalog→warehouse map, DuckDB paths, DSNs)
    ingest.py         CSV → bronze medallion layer
    export.py         silver/gold → Postgres or DuckDB export file
  finance/            personal banking pipeline (spec 005; Enable Banking provider)
    config.py         env-driven config (Enable Banking accounts, FINANCE_* windows)
    onboard.py        onboarding CLI (consent flow → accounts.json fragment)
    providers/        `BankDataProvider` protocol + EnableBanking adapter
  tests/
    example_db/       integration test (local DuckDB ingest + export end-to-end)
    finance/          adapter + onboarding unit tests (synthetic fixtures, mock transport)
    test_config.py    config unit tests
  Dockerfile
  pyproject.toml      package: datahub-local-ai-dlt
```

## Pipelines

| Pipeline     | Ingest source                      | Export destination            | Notes                            |
| ------------ | ---------------------------------- | ----------------------------- | -------------------------------- |
| `example_db` | Automotive CSV (URL or local file) | Postgres / DuckDB export file | Only pipeline with ingest+export |

## Targets

| Target              | Ingest destination                            | Export destination | Staging                |
| ------------------- | --------------------------------------------- | ------------------ | ---------------------- |
| `homelab` (default) | Iceberg via Apache Polaris REST + S3 (Garage) | Postgres           | Parquet in temp bucket |
| `local`             | `bronze.duckdb` (same file dbt reads)         | `export.duckdb`    | —                      |

The local DuckDB files are the **same files the dbt `local` target uses** (`DBT_DUCKDB_*`), so
`dlt ingest → dbt build → dlt export` works without any external services.

## How to use it

```bash
cd workflows/dlt
uv sync --extra dev

# Full local chain — no external infra needed
export DBT_DUCKDB_DIR=/tmp/duckdb
uv run python -m dlt_runner --pipeline ingest  --project example_db --target local
#   then: cd ../dbt && uv run python -m dbt_runner --project example_db --target local
uv run python -m dlt_runner --pipeline export  --project example_db --target local

# Homelab target — Polaris / S3 / Postgres required
uv run python -m dlt_runner --pipeline ingest  --project example_db --target homelab
uv run python -m dlt_runner --pipeline export  --project example_db --target homelab
```

## Tests

```bash
cd workflows/dlt
uv sync --extra dev

uv run pytest                           # config unit tests + local DuckDB integration
uv run pytest tests/example_db/ -v     # integration only
uv run ruff check .
```

## Docker

```bash
cd workflows/dlt
docker build -t datahub-local-ai-dlt .
docker run --rm -e DBT_DUCKDB_DIR=/data datahub-local-ai-dlt \
  --pipeline ingest --project example_db --target local
```

## Finance onboarding (Enable Banking)

The bank consent is a browser flow (PSD2 strong customer authentication) and is
the **only manual step** in the finance pipeline. It happens once per account per
consent window (~180 days); the daily DAG reuses the session the onboarding
produced and never consents on its own. Sure's *own* provider sync must stay
unconfigured — it would become a second fetcher competing for the same
per-account daily budget (spec 005 §5, the recorded ordering mistake).

### Transaction identity

`stable_id` is the ASPSP's `entry_reference` **only** when its shape is not a
booking-date-scoped positional ordinal — an ISO date, a literal `.` and an
integer, matched against the whole value; otherwise it is a deterministic hash
of the account, booking date, amount, currency, remittance and counterparty.
Openbank returns the ordinal (`2026-09-28.9` is the tenth transaction booked
that day) and renumbers it whenever the list shifts, so trusting its presence
would mint a new id for the same transaction on every re-fetch. The untouched
provider payload stays in `payload_json`, so a reference the adapter rejected is
still auditable.

Two genuinely distinct transactions can share every value the hash uses — two
same-amount payments, two identical card purchases. The adapter keeps the first
on the plain hash and gives each later occurrence a deterministic suffix, so
both land in bronze under their own `stable_id` instead of the Iceberg merge
rejecting the whole batch.

### First link / re-link

```bash
cd workflows/dlt
export ENABLEBANKING_PRIVATE_KEY_FILE=~/Downloads/<app-id>.pem  # key from app registration
export ENABLEBANKING_APP_ID=<app-id>                            # also the JWT kid
export ENABLEBANKING_REDIRECT_URL=<one whitelisted redirect URL>

uv run python -m finance.onboard aspsps                          # 1. exact bank name
uv run python -m finance.onboard auth --aspsp "<bank name>"      # 2. open URL, approve
uv run python -m finance.onboard session --code <code> --alias <alias>   # 3. paste block
```

The browser lands on the redirect URL carrying `?code=...`; the page itself does
not need to load. `session` prints two paste blocks keeping the same alias: a
stable `accounts.json` fragment
(`{alias: {iban, app_id, institution_id, identification_hash}}`) for the
`finance-enablebanking` secret, and a session `tokens.json` fragment
(`{alias: {uid, valid_until, session_id, identification_hash, currency, owner_name}}`)
for `finance-enablebanking-token`. The session id lets the daily renewal check
read the session status without a bank data call; the one-time fields
(`POST /sessions` returns them only at authorisation) keep the account row
populated when `/accounts/{uid}/details` faults. Both secrets live in
`datahub-local-secrets` (`release/values/default.yaml.gotmpl`), rendered and
applied from that repo.

### When a run fails with `ACCESS_EXPIRED`

1. Re-run the three commands above for the account the failure named.
2. Paste the fresh `uid` / `valid_until` / `session_id` into the token secret
   **keeping the same alias**: the uid is session-scoped and changes every
   re-link, the alias is the pipeline identity — re-keying it would duplicate
   history in bronze.
3. If the failure is a 429 instead, nothing is expired: the account hit its
   per-endpoint daily budget. Re-run after the bank's reset; the fetch never
   retries in a loop.
4. If the message carries a `detail` saying the consent was dropped, or a **data**
   call fails with `EXPIRED_SESSION`, the bank invalidated the consent early
   even though `valid_until` is still in the future — re-link the same account.
   A bare `ASPSP_ERROR` ("Error interacting with ASPSP") or a 5xx from Enable
   Banking is the same answer more often than not, even though it looks like an
   upstream fault: on 2026-09-30 a session answered `500` to every data call and
   to `DELETE` for 5 h 40 min while `GET /sessions/{id}` answered `AUTHORIZED`
   with `valid_until` in 2027, and a new consent cleared it — the next ingest
   loaded 111 transactions two minutes later. So retry once, then re-link; keep
   an Enable Banking ticket in reserve, quoting the response's `x-request-id`,
   for the case where a fresh consent does not clear it.
   A failure on `/accounts/{uid}/details` alone is logged
   as a warning and the account still ingests from the configured alias/IBAN and
   the one-time fields persisted at authorisation, so a bank that refuses that
   endpoint does not abort the run. Once `currency` and `owner_name` are stored
   in the token secret the provider skips `/details` entirely — it would spend
   one of the ASPSP's ~4 background data fetches a day re-reading values that
   cannot change mid-session — so that warning only appears for secrets written
   before those fields were captured.

The renewal form (`EnableBanking Token Renewal`) resolves the ASPSP through
`GET /aspsps` before starting consent, caps the requested validity at the bank's
`maximum_consent_validity`, stores the one-time account fields alongside the new
session, and then deletes the old session if no alias still references it. A
stored ASPSP name the bank no longer returns stops the form naming it, rather
than failing at the bank.

The daily check in that workflow spends **no** data-plane call: it nudges
`#workflows` when a stored `valid_until` is within 3 days, or when the
budget-free `GET /sessions/{id}` read is not `AUTHORIZED` (or fails). It does
**not** trust that read as proof of life — Enable Banking documents it as
inconclusive, and on 2026-09-28 it said `AUTHORIZED` while every data call was
dead — so the liveness signal is the second workflow, `EnableBanking Consent
Watch`, which reads `GET /accounts/{uid}/balances` every 12 hours: a real data
fetch, which is what makes Enable Banking renew the ASPSP access token
internally (their FAQ) and the only reliable liveness signal, so it doubles as
a keep-alive. Twelve hours is what the ASPSP's ~4/day background limit allows
once the ingest's own two fetches are counted (the fleet was at ~8/day before
2026-09-29: 6-hourly watch 4 + daily-check probe 1 + ingest 3). Consent drops
have happened since the integration started, at every cadence tried, so the
watch buys detection rather than prevention: it posts to Slack when an
account's state changes **and** on the first observation of a non-OK state —
the 2026-09-29 drop was already dead on the watch's first tick, and a
transitions-only rule silenced it forever — while an unchanged state and a
rate limit stay silent. The post carries advice per state: `EXPIRED_SESSION`
/revoked → re-link (the form link is attached); a rejected credential → check
the application; `ASPSP_ERROR`/other 4xx/5xx → retry, and re-link if it
persists — because a session can fail every call while `GET /sessions/{id}`
reports `AUTHORIZED` (2026-09-30: one session `500`ed on every data call and on
`DELETE` for 5 h 40 min, and only a new consent cleared it).

## Sure sync (`--pipeline sync`)

Pushes `silver.finance.transactions` into Sure through its HTTP API, deduped by
Sure itself on `external_id = <stable_id>` plus `source = enablebanking`, scoped
to the account. The core bootstrap Job creates the accounts, the categories and a
`read_write` API key named `finance-sync`, then writes the `finance-sure` secret
in `data` with `base_url`, `api_key`, `accounts.json` (bank alias -> Sure account
UUID) and `categories.json` (lake category -> Sure category UUID). The pipeline
only reads that secret; it never creates budget-app objects.

The lists the Job materialises come from `sure-credentials` in
`datahub-local-secrets`:

- `accounts.json` — alias -> `{"name": ..., "currency": ...}`; one Depository
  account per alias.
- `categories.json` — the lake category names; one root category per name.

Adding a bank alias or a lake category means adding it to those lists and
re-syncing; the Job is idempotent and only creates what is missing. An unmapped
alias fails the sync naming it; an unmapped category leaves the row
uncategorised and is logged with its row count, never fatal.

`local` is dry-run by default; `FINANCE_SYNC_DRY_RUN=true` makes a homelab run
a dry run too. A dry run sends nothing and reports `would_add` as an upper
bound, because it cannot know which rows Sure already holds without making the
calls it is not making. A run reads the window it is given: `finance_daily` passes the same
`from_date`/`to_date` to the ingest and the sync, so the budget receives exactly
what the run fetched, and a standalone run falls back to a 60-day window
(`FINANCE_SYNC_WINDOW_DAYS`). Sure answers `200` for a row it already holds, so
a re-run adds nothing.

The first run can backfill by setting `FINANCE_SYNC_FROM_DATE` (or
`finance_daily`'s `from_date` param with `skip_ingest`, so the bank is not asked
for the same history) to the earliest curated booking date.
That is the same call over an older window, not an import:
the budget is projected from the lake, so every row carries its identity and a
later default-window run adds nothing. Do not import an Actual Budget export
instead — those rows carry no `external_id` and the next sync would duplicate
every one inside its window.

Sure runs its own rules on a transaction created through the API, and the
pipeline only ever creates. Categorisation sent at create time is the lake's
mapping; an operator's later category, merchant, name or tag edit is never
overwritten by a re-run.

## Environment variables

| Variable                                                     | Default                                                   | Used by          |
| ------------------------------------------------------------ | --------------------------------------------------------- | ---------------- |
| `EXAMPLE_DB_SOURCE_URL`                                      | automotive CSV on GitHub                                  | ingest           |
| `DLT_TEMP_BUCKET`                                            | `datahub-local-temp`                                      | ingest (homelab) |
| `ICEBERG_CATALOG_URI`                                        | `http://datahub-local-core-data-polaris:8181/api/catalog` | ingest (homelab) |
| `S3_ENDPOINT` / `S3_ACCESS_KEY` / `S3_SECRET_KEY`            | Garage endpoint / —                                       | ingest (homelab) |
| `TRINO_HOST` / `TRINO_PORT` / `TRINO_USER`                   | `datahub-local-core-data-trino` / `8080` / `dbt`          | export (homelab) |
| `EXAMPLE_DB_URL` / `EXAMPLE_DB_USER` / `EXAMPLE_DB_PASSWORD` | —                                                         | export (homelab) |
| `EXAMPLE_DB_SCHEMA`                                          | `public`                                                  | export           |
| `DBT_DUCKDB_DIR` / `DBT_DUCKDB_*`                            | `/tmp/duckdb`                                             | local            |
| `DLT_EXPORT_DUCKDB_PATH`                                     | `<dir>/export.duckdb`                                     | export (local)   |
| `ENABLEBANKING_PRIVATE_KEY` / `ENABLEBANKING_PRIVATE_KEY_FILE` | — (PEM from app registration)                           | finance          |
| `ENABLEBANKING_APP_ID`                                       | — (application id, the JWT `kid`)                         | finance          |
| `ENABLEBANKING_ACCOUNTS`                                     | — (the secret's `accounts.json` JSON)                     | finance          |
| `ENABLEBANKING_BASE_URL`                                     | `https://api.enablebanking.com`                           | finance          |
| `ENABLEBANKING_REDIRECT_URL`                                 | — (must be whitelisted on the application)                | onboard          |
| `FINANCE_FETCH_STRATEGY`                                     | `default` (`longest` is a backfill opt-in)                | finance          |
| `FINANCE_FROM_DATE` / `FINANCE_TO_DATE`                      | — (4-week DAG lookback; ignored by `longest`)             | finance          |
| `FINANCE_PAYEE_LANGUAGE`                                     | `Spanish`                                                 | finance (enrich) |
| `FINANCE_SYNC_WINDOW_DAYS`                                   | `60`                                                      | finance (sync)   |
| `FINANCE_SYNC_FROM_DATE` / `FINANCE_SYNC_TO_DATE`            | — (full-history first run / today)                        | finance (sync)   |
| `FINANCE_SYNC_DRY_RUN`                                       | `false` (`local` target is dry-run regardless)            | finance (sync)   |
| `FINANCE_SURE_BASE_URL` / `FINANCE_SURE_API_KEY`             | — (finance-sure secret)                                   | finance (sync)   |
| `FINANCE_SURE_ACCOUNTS`                                      | — (`{"<alias>": "<Sure account uuid>"}` JSON)             | finance (sync)   |
| `FINANCE_SURE_CATEGORIES`                                    | — (`{"<LAKE CATEGORY>": "<Sure category uuid>"}` JSON)    | finance (sync)   |
