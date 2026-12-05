# Spec Delta

## ADDED Requirements

### Requirement: The curated finance rows are written to Sure and to no other budget app

The sync step SHALL write `silver.finance.transactions` into Sure through its
HTTP API and SHALL NOT read or write an Actual Budget file. It SHALL authenticate
with the API key from the `finance-sure` secret against the in-cluster service
URL, and SHALL send one transaction per call.

#### Scenario: A run writes through the API

- **WHEN** the sync runs against a target with rows in the window
- **THEN** it sends each row to Sure's transaction endpoint
- **AND** it opens no Actual budget and imports no `actualpy`

#### Scenario: No rows means no call

- **WHEN** the window holds no curated rows
- **THEN** the run reports zero read and makes no write call

### Requirement: Every write carries the transaction's durable identity

Each created transaction SHALL carry `external_id` equal to the row's
`stable_id` and `source` equal to `enablebanking`, so Sure's own idempotency key
identifies the payment. The pipeline SHALL NOT pre-query the budget for existing
identities; it SHALL read the server's answer: `201` is an added row, `200` is a
row that already existed.

#### Scenario: A re-run adds nothing

- **WHEN** the same window is synced twice
- **THEN** every row's second call answers `200`
- **AND** the run reports zero added rows

#### Scenario: A run interrupted mid-window is safe to repeat

- **WHEN** a run fails after creating some rows and is executed again
- **THEN** the rows already created answer `200`
- **AND** only the remaining rows are created

#### Scenario: A hand-entered row is not matched

- **WHEN** the owner entered a transaction in Sure by hand, without an
  `external_id`
- **THEN** the pipeline does not match it and may create its own copy, because
  only rows the pipeline wrote carry the key

### Requirement: Amount, direction, currency and labels survive the move

The sync SHALL send the amount as an absolute value with `nature` derived from
the lake's sign — `inflow` when the amount is positive, `expense` when it is
negative — so Sure stores a credit for a credit and a debit for a debit. It SHALL
send the row's currency. The transaction name SHALL be `payee_clean` falling back
to `payee`, and the notes SHALL be the remittance text truncated to the
documented limit.

#### Scenario: A debit is stored as an outflow

- **WHEN** a curated row's amount is negative
- **THEN** the request carries the absolute amount and `nature: expense`
- **AND** Sure stores an outflow of that amount

#### Scenario: A credit is stored as an inflow

- **WHEN** a curated row's amount is positive
- **THEN** the request carries the absolute amount and `nature: inflow`
- **AND** Sure stores an inflow of that amount

#### Scenario: The clean merchant is the name

- **WHEN** a row has both a clean merchant and a raw bank label
- **THEN** the transaction's name is the clean merchant
- **AND** the raw label remains only in the lake

### Requirement: An account is resolved by UUID and never created by the pipeline

The sync SHALL map each bank `account_id` alias to a Sure account UUID read from
`finance-sure.accounts.json`. It SHALL NOT create an account. A row whose alias
is absent from the map SHALL fail the run naming the alias, after the account
check and before any write.

#### Scenario: A mapped alias writes

- **WHEN** every alias in the window has an entry in the map
- **THEN** each transaction is created on the mapped account

#### Scenario: An unmapped alias stops the run

- **WHEN** a row's alias has no mapped UUID
- **THEN** the run fails naming the alias
- **AND** no transaction is created

### Requirement: Categorisation is applied through an explicit mapping

The sync SHALL join `silver.finance.merchant_categories` on `payee_clean` and
send the resulting lake category as `category_id` through
`finance-sure.categories.json`. A lake category absent from the map SHALL leave
the row uncategorised, and the run SHALL report each unmapped category with its
row count; it SHALL NOT fail on it. The pipeline SHALL NOT create categories or
rules in Sure.

#### Scenario: A mapped category is applied at create time

- **WHEN** a row's merchant has a lake category that the map resolves
- **THEN** the created transaction carries that `category_id`

#### Scenario: An unmapped category leaves the row uncategorised

- **WHEN** a row's lake category has no entry in the map
- **THEN** the transaction is still created, without a `category_id`
- **AND** the run reports the category and how many rows it affected

#### Scenario: The run creates no taxonomy

- **WHEN** the sync runs
- **THEN** it sends no category-create or rule-create call

### Requirement: The pipeline only creates, never rewrites

The sync SHALL NOT update, recategorise or delete a transaction that already
exists in Sure. A row the owner edited — its category, merchant, name or tags —
SHALL keep that edit across every later run.

#### Scenario: An edited row is left alone

- **WHEN** the owner recategorises a transaction the pipeline created and the
  same row is inside a later window
- **THEN** the later run answers `200` and changes nothing on that row

### Requirement: A failed write stops the run and names the row

A non-`200`/`201` response, a transport error, or a rejected account or category
SHALL fail the run. The failure SHALL name the transaction's `stable_id`, its
account alias and the server's error, and the run SHALL NOT continue to the next
row. Rows created earlier in the same run SHALL remain.

#### Scenario: A rejected row is loud

- **WHEN** Sure answers `422` for a transaction
- **THEN** the run fails with that row's `stable_id`, alias and the error
- **AND** the rows already created that run still exist

#### Scenario: A dead service is loud

- **WHEN** the service cannot be reached
- **THEN** the run fails naming the base URL it tried

### Requirement: The window is unchanged and a backfill is the same call

The sync SHALL keep the configured window semantics: `FINANCE_SYNC_FROM_DATE`
and `FINANCE_SYNC_TO_DATE` when set, otherwise `FINANCE_SYNC_WINDOW_DAYS`
(default 60) ending today. The `finance_daily` DAG SHALL pass its own
`from_date` and `to_date` to both the ingest and the sync, so one run processes
one window. A backfill SHALL be the same run over an earlier start date, and
SHALL be idempotent for the same reason a daily run is.

#### Scenario: The default window is 60 days

- **WHEN** no window variable is set
- **THEN** the run reads the last 60 days inclusive

#### Scenario: A backfill is safe

- **WHEN** the start date is moved back to the earliest curated booking date
- **THEN** the older rows are created with their identities
- **AND** a later default-window run adds nothing

### Requirement: A dry run writes nothing

A `local` target SHALL remain a dry run, and `FINANCE_SYNC_DRY_RUN=true` SHALL
make a homelab run one. A dry run SHALL resolve the row set, the account map and
the category map, SHALL send no create call, and SHALL report how many rows it
would send.

#### Scenario: The local target never writes

- **WHEN** the sync runs with `--target local`
- **THEN** it reports the rows and makes no HTTP write

#### Scenario: A homelab dry run is available

- **WHEN** `FINANCE_SYNC_DRY_RUN` is true on the homelab target
- **THEN** it reports the rows it would send and writes none
