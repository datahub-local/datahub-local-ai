# Design

## Context

The sync reads curated rows from `silver.finance.transactions` over a 60-day
window. The accounts, categories and `read_write` API key it needs are created by
the `datahub-local-core` bootstrap Job, which also writes the `finance-sure`
Secret in `data`; this repo only reads that Secret and never creates budget-app
objects. Until this change it wrote the rows into an Actual budget file. It imported
`actualpy` at call time, pre-queried `financial_id`, seeded one rule per
merchant, reconciled payees onto `payee_clean`, and called `run_rules()` itself
because Actual does not apply rules to rows inserted through that library. None
of that machinery is about the lake; it is all about the budget app's write
model.

Verified against Sure's checked-in OpenAPI document and controllers on
2026-12-04:

- `POST /api/v1/transactions` takes a `transaction` object with `account_id`,
  `date`, `amount`, `name` (or `description`), `notes`, `currency`,
  `category_id`, `merchant_id`, `nature`, `external_id` and `source`. `nature`
  decides the stored sign: `inflow`/`income` is a credit, `expense`/`outflow` a
  debit. A positive `amount` stored with `nature: expense` is an outflow.
- `external_id` is an idempotency key scoped to the account and `source`;
  `source` requires `external_id`. A repeat of the same pair returns `200` with
  the existing transaction, a new row returns `201`. The controller also maps a
  unique-constraint race back to the existing row.
- Authentication is the `X-Api-Key` header, or an OAuth2 bearer token. The key is
  generated in Sure's account settings and needs the `read_write` scope.
- There is no account-create endpoint. Accounts are created in the UI and read
  with `GET /api/v1/accounts`.
- `POST /api/v1/categories` only creates a subcategory under an existing parent;
  rules are `GET`-only. Categories are read with `GET /api/v1/categories`.
- On create, the controller calls `apply_immediate_rules_later`, so Sure's own
  rules still run over the row. There is no equivalent of Actual's
  `imported_payee`, and no payee reconciliation pass to run.
- `silver.finance.transactions.amount` is negative for a debit
  (`credit_debit_indicator = DBIT`), positive for a credit. The Actual sync
  passed that value straight through; Sure's convention is the opposite sign, so
  the write has to translate.

## Goals / Non-Goals

**Goals:**

- One writer, one identity: every transaction the pipeline creates carries
  `external_id = stable_id` and `source = enablebanking`, so a re-run over any
  window adds nothing.
- A partial failure is safe to re-run and names the row that failed.
- The budget stays readable: account names, categories and remittance text
  survive the move.
- The dry run keeps reporting what would be written without writing.

**Non-Goals:**

- Migrating the Actual budget's contents or its manual categorisations.
- Keeping Sure's rules in sync with the lake. The pipeline maps categories; the
  app's rules remain the operator's.
- Bulk import sessions, retries with backoff, or a local queue. The daily window
  is small and the source is idempotent.

## Decisions

### 1 — One create per row, keyed on `stable_id`

Each row becomes one `POST` with `external_id = row["stable_id"]` and
`source = "enablebanking"`. The server decides whether it is new (`201`) or
already present (`200`), so the pipeline no longer pre-queries existing ids and
no longer needs a single commit at the end.

*Alternatives considered.*

- **Sure's import sessions** (`POST /api/v1/imports`, chunks, publish). They are
  asynchronous, add a mapping step and a second lifecycle, and their idempotency
  on a re-run is not documented the way `external_id` is. A daily window is small
  enough that per-row calls are not the bottleneck.
- **Keep a local set of written ids.** That is a second copy of state the server
  already owns, and it is wrong the first time a run dies mid-batch.
- **`PATCH` after a `GET` keyed on the id.** Doubles the calls and races a
  concurrent insert; the idempotency key exists precisely to avoid it.

**Consequence:** a run is applied row by row, so a failure leaves the rows
already created in place. Re-running is the repair, and it adds nothing.

### 2 — Accounts are mapped by UUID and never created by the pipeline

`finance-sure.accounts.json` maps each Enable Banking alias to the Sure account
UUID created once in the UI. This replaces the alias-to-account-name map; names
were stable only because a UI rename split the account, and a UUID cannot drift.

An alias with no entry fails the run naming the alias, as today. Creating an
account is a UI step because the API has no endpoint for it.

### 3 — Categories are mapped, not materialised as rules

The sync still reads `silver.finance.merchant_categories`, joins it on
`payee_clean`, and now sends the resulting lake category through
`finance-sure.categories.json` as `category_id`. An unmapped category omits
`category_id`, leaves the row uncategorised, and is counted and logged once per
run. It is not fatal: a missing map entry must not stop money from reaching the
budget.

*Alternatives considered.*

- **Seed Sure's rules from the lake**, as the Actual sync did. The API exposes
  rules read-only, and the UI's `RuleImport` is a manual CSV step — a second
  copy of the lake's categories that drifts silently and cannot be updated by a
  scheduled run.
- **Leave every row uncategorised.** The lake already computes the category and
  the owner budgets by category; dropping it is a visible regression.
- **Create missing categories at runtime.** Root-category creation is not in the
  API, and inventing a hierarchy from lake names would fight the owner's
  structure.

**Consequence:** a new lake category needs one line in `categories.json` and a
matching Sure category. That is the same maintenance the account map already
has, and it is explicit.

### 4 — The amount is sent as an absolute value with a nature

`amount = abs(row["amount"])`, `nature = "inflow"` when the lake amount is
positive and `"expense"` when it is negative. The currency is sent per row
rather than relying on the family default. `name` is `payee_clean or payee`;
`notes` is the first 200 characters of `remittance_info`, as before.

The raw bank label has no destination: Sure has one name per transaction, and
`imported_payee` does not exist. It stays in `silver.finance.transactions.payee`
for anyone auditing, and the clean merchant is what the budget should show.

### 5 — Retire the prune pipeline and its requirement

`prune.py` existed for one migration: Actual held a positional-ordinal row and
a hash row for the same payment after the 2026-10-09 identity change. The Sure
budget starts empty and is filled from silver, whose rows are already deduped, so
it cannot hold a superseded identity. The pipeline and the
`finance-transaction-identity` requirement that describes it are deleted rather
than ported to `DELETE /api/v1/transactions/{id}`; a destructive path kept "just
in case" is a path that runs with the wrong input one day.

If a future identity change needs a retirement pass, it starts from the budget's
own state, not from this one-off.

**Consequence:** `FINANCE_PRUNE_APPLY` disappears from the documented env table.

### 6 — Backfill from silver, not from the Actual export

The first homelab run sets `FINANCE_SYNC_FROM_DATE` to the earliest booking date
silver holds (and `FINANCE_SYNC_TO_DATE` to today if needed), or simply widens
`FINANCE_SYNC_WINDOW_DAYS`. Every row lands with its `external_id`, so the next
daily run over the normal 60-day window finds them and adds nothing.

Importing the Actual CSV through Sure's `ActualImport` would write the same
payments without an `external_id`; the next sync would then create a second copy
of each row inside the window, and there is no field in the import that carries
`financial_id`. Starting from the lake is the only route that is idempotent by
construction.

### 7 — A failed write names the row and stops the run

A non-`200`/`201` response, a connection error, or an unknown account or
category fails the run with the `stable_id`, the account alias and the
response's error message. The pipeline does not skip a row and continue, because
a silently missing transaction is worse than a red DAG. Rows already created stay
and are skipped by the retry.

### 8 — The dry run stays where it is

`local` remains a dry run regardless of configuration, and
`FINANCE_SYNC_DRY_RUN=true` makes a homelab run one. A dry run performs no
`POST`: it reads the rows, resolves the account and category maps, and reports
`would_add` for the rows it would send. It cannot detect a row the server would
answer `200` for, because that would require the calls it is not making; the
count is an upper bound, which is the honest label.

## Risks / Trade-offs

**[A run is partially applied when it fails.]** → Accepted; the idempotency key
makes the retry exact. The failure names the first row that did not land, so the
operator can see the gap.

**[`categories.json` drifts as the lake gains categories.]** → Accepted and
observable: the run logs the unmapped categories and their row counts, and the
rows still arrive. A stale entry maps to a deleted Sure category, which the API
rejects with `422` naming it; the run fails loudly rather than writing
uncategorised.

**[Sure's own rules run after create and can overwrite `category_id`.]** → That
is the app's documented order and the same precedence Actual's `pre` stage gave
operator rules. The pipeline does not fight it.

**[The API key is a write credential to the owner's finances.]** → It lives in
the secrets repo, is scoped `read_write` because creates need it, and is read
only by the `finance_daily` sync task. The base URL is the in-cluster Service,
never the public hostname.

**[Removing `actualpy` changes the lock file.]** → `uv lock` must be regenerated
with the package, and the dlt image rebuilt. A stale environment would keep a
dead dependency importable and hide the removal.

## Open Questions

_None._
