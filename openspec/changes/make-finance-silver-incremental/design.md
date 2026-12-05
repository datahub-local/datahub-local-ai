# Design

## Context

The silver layer is three models over three bronze tables. Today all three are
`+materialized: table`, so a daily run is a full `create table as` per model. The gold
layer is two models over silver, also `table`, so it is rebuilt in full right after —
one aggregate over every transaction, one series over every balance.

What the full rebuild currently gives for free, and what has to be preserved:

- `transactions` collapses an identity lineage **globally**: `payment_rows` counts
  non-positional copies per payment key and
  `finance_is_positional_id(...)` drops a positional copy when a non-positional row
  shares that key. The payment key is `provider, account_id, booking_date, amount,
  currency, remittance_info, counterparty` — so both copies share a `booking_date`.
- A bank posts settlements late, so a transaction can land days after its
  `booking_date`. The ingest window is 28 days (`finance_dag.py`) for exactly that.
- `accounts` and `balances` rank snapshots with `ROW_NUMBER()` and keep rank 1, so a
  superseded snapshot must not survive beside its replacement.
- `monthly_category_spend` groups a whole month into `month × category × institution ×
  direction × currency`. Its category comes from `merchant_categories`, which the
  *enrich* step writes between the silver and gold dbt tasks, keyed on `payee_clean`
  only — so a new category is not a fact about a date; it applies to every month that
  payee appears in.
- `account_balance_series` joins `balances` to `accounts` for the label, so a
  relabelled account changes rows across its whole history.

Bronze is append-or-merge only, never a retraction: `ingest.py` sets one
`_ingested_at = datetime.now(UTC).isoformat()` per run, carries it as a merged
column on all three resources, and documents "no stale-row deletion". A re-fetched
row therefore arrives with a **new** `_ingested_at`, which is the property the
incremental window relies on. The same file loads `raw_accounts` for *every* account on
*every* run, so `silver.accounts._ingested_at` advances daily for accounts whose label
did not change.

Adapters, read from the installed packages (`uv.lock`):
`dbt-trino 1.12.0` advertises `append, merge, delete+insert, microbatch`;
`dbt-duckdb 1.11.1` advertises `append, delete+insert` (plus `merge` only above
DuckDB 1.4, and DuckDB here is 2.0.1). `delete+insert` is the intersection that is
available unconditionally on both.

## Goals / Non-Goals

**Goals:**

- A normal daily run rewrites only the days a new load can have changed.
- The superseded positional copy disappears on the run that supersedes it, without a
  full rebuild.
- A late-arriving row lands whatever its `booking_date`.
- Gold stops rewriting both tables daily too, but only where the result stays exact: a
  changed month is recomputed whole, and a relabelled account refreshes its own series.
- One SQL body per model, one strategy, both targets.

**Non-Goals:**

- Partitioning the Iceberg tables (decision 5).
- Any change to bronze, the ingest window, the enrich step or the identity rules.
- A row-level incremental aggregate. The aggregate is recomputed per month (decision 8);
  a partial-month recompute is the one thing that would make the number wrong.

## Decisions

### 1 — `incremental` with `delete+insert`, the same strategy on both targets

`delete+insert` is what a "rewrite this date" semantics needs: dbt stages the model's
output in a temp table, deletes the matching keys from the target, then inserts. Both
adapters implement it for a compound key — dbt-trino with a correlated `EXISTS`, which
is why a three-column key is safe rather than an `OR` of per-column `IN` lists — and
both require `unique_key`; without it dbt-trino's macro deletes nothing and appends,
which would duplicate every touched row.

*Alternatives considered.*

- **Keep `table`.** Rejected: it is the cost this change exists to remove, and it
  rewrites a year of transactions daily for a day of change.
- **`merge` on `stable_id`.** Rejected: the two identities for one payment have
  different `stable_id`s, so a merge inserts the hash twin and leaves the ordinal
  beside it. `finance-transaction-identity` requires exactly one of the two to remain.
  The same shape of failure applies to a superseded account or balance snapshot: the
  merge key would be newer, and the old row is not in the source at all, so `when not
  matched by source` would have to be told to delete — which is `delete+insert`.
- **`insert_overwrite` / Iceberg partition overwrite.** Not implemented by
  dbt-trino, whose strategy list has no such entry, and the delete predicate dbt
  generates for `delete+insert` is a subquery, which Iceberg cannot fold into a
  metadata-only partition delete. Overwriting "the partition" would have to be
  hand-written per adapter.
- **`microbatch`.** Requires an `event_time` model, a lookback and a per-batch
  invocation; the watcher would need `dbt_runner` and the DAG to change, and it still
  expresses "rows since T", not "recompute these payment keys".

### 2 — The overwrite unit is each model's own key

| model | `unique_key` | why |
| --- | --- | --- |
| `transactions` | `booking_date` | the payment key already includes the date, so a date is a superset of every lineage that date holds |
| `accounts` | `provider, account_id` | one row per account, latest snapshot |
| `balances` | `account_id, balance_date, balance_type` | one reading per account/day/type |
| `monthly_category_spend` | `month_start` | the grain is month × category × institution × direction × currency; the month is the largest part of it that a change can move |
| `account_balance_series` | `account_id, balance_date, balance_type` | one row per balance reading, labelled |

`booking_date` is not unique in the target and is not meant to be: it is a *partition*
key here, not a row key. The invariant that makes it sufficient is structural — the
collapse partitions by `booking_date`, so no row of a payment key can fall outside the
date of the rest of its key. Recomputing a date therefore sees every copy that could
collapse with a row on that date, and the `delete` removes whatever was there,
including an ordinal whose stable_id no longer appears in the model's output.

*Alternatives considered.*

- **Filter by `booking_date` alone** (e.g. "the last 30 booking days"). Rejected: a
  settlement posted 60 days late would never be selected, and the ingest window's
  whole point is that it can happen.
- **Merge on `stable_id`.** Rejected: see decision 1; this is the failure the change
  must not reintroduce.
- **Delete only the `stable_id`s the batch emits.** Rejected: the ordinal being
  superseded is not in the batch, so it would stay.

### 3 — The window is on load time, relative to the source, with a 3-day overlap

```sql
from_iso8601_timestamp(_ingested_at) >= (
    select max(from_iso8601_timestamp(_ingested_at)) - interval '3' day
    from bronze.finance.<table>
)
```

It is anchored to the **newest load in the source**, not to `now()` and not to a
watermark stored in the target. `transactions` then selects the distinct
`booking_date`s of those rows and recomputes them; `accounts`/`balances` recompute the
rows themselves, which is enough because the newest snapshot in the batch is newer
than anything stored. The gold models reuse the same predicate — on `transactions`,
on `balances`, and on the enrich table's `categorized_at` — so there is one definition
of "recently changed" for the whole project.

Anchoring to the source makes a re-run idempotent even when no new load happened: the
same window is recomputed, `delete+insert` rewrites the same rows, and nothing
duplicates (verified by the third run in `tests/finance/test_incremental.py`).
Anchoring to the target would instead let a wrong target watermark widen or freeze
the window, and an anchor on `now()` would stop working the moment the load stops for
a few days.

The 3 days of overlap absorb a load that lands after the dbt task read `max`, a run
that died between `delete` and `insert`, and two runs in one day. It costs three days
of transactions per run — the alternative is a watermark table, i.e. state the
pipeline does not need.

*Alternatives considered.*

- **`_dlt_load_id`.** It identifies a load but is not a comparable timestamp and is
  not documented as monotonic; `_ingested_at` is the column the models already rank by.
- **`> max(_ingested_at)` with no overlap.** Rejected: it makes the exactness of the
  boundary load-bearing, and any overlap costs nothing.

**Failure mode.** A row that changes without advancing `_ingested_at` is invisible
until a full refresh. That cannot happen through the ingest as written (every resource
merges `_ingested_at` with the row) but it is the price of the design, and it covers
two real cases: a bronze row edited by hand, and a clock-skewed timestamp written far
in the future, which pins the window ahead of the data. Both are repaired by
`--full-refresh`; the second also by widening the lookback var.

### 4 — Ranking inside the window is still the latest snapshot

`accounts`/`balances` keep their `ROW_NUMBER()` and their `snapshot_rank = 1`
predicate unchanged; only a `WHERE` narrows the input. That is correct because the
window is defined relative to the newest load: any row in the batch is at least as new
as everything already in the target for that key, so the batch's rank-1 row is the
table's rank-1 row. The delete on the model's key then removes the superseded
snapshot, which a merge could not.

### 5 — No Iceberg partition spec, and the full refresh is for the baseline

dbt-trino can pass Iceberg table properties (`properties`) but only at
`create table`: applying one is a full refresh, and on the daily path it would not pay
for itself. `delete+insert` sends a subquery as the `DELETE` predicate, so Trino
cannot turn it into a metadata-only partition drop; a hidden partition would only
prune files by statistics, on tables that hold one household's transactions. The
overwrite unit is the logical partition (a `booking_date` value), enforced by the
delete key, not a physical one.

The one-time full refresh is still a rollout step, for a different and stronger
reason: incremental correctness assumes the target equals a full build of the same SQL
at the cutover, and the first incremental run only rewrites the lookback window. That
assumption holds here (the tables were built by the same SQL yesterday), but the
cutover is the one moment to enforce it rather than reason about it — and it is also
the only run that proves the new SQL from scratch on the homelab engine. Do not let the
first incremental run be the first execution against Trino.

### 6 — A column change needs a full refresh

With the default `on_schema_change: ignore`, a new or renamed column in a silver model
is not added to the incremental target: dbt warns that the schemas are out of sync and
inserts the target's column list. The repair is `--full-refresh`; it is recorded in the
README rather than worked around with `append_new_columns`, which would silently grow
the table on one target and has not been exercised on either.

### 7 — Gold: the aggregate is rewritten by month, and only when the month changed

`monthly_category_spend`'s grain is `month_start × category × institution_id ×
direction × currency`, and the overwrite key is `month_start`. A month is in the
changed set when either:

- a transaction *in it* was loaded inside the window (`_ingested_at`), or
- a payee that has transactions *in it* was categorised inside the window
  (`categorized_at`, same source-relative window and lookback var).

The second clause is not optional. The enrich step runs between `dbt_silver_finance`
and `dbt_gold_finance` and rewrites `merchant_categories` for payees it has not seen; a
category is keyed on `payee_clean` alone, so it applies to every month that payee
appears in, including months that no recent transaction touches. A changed set derived
from recent transactions only leaves those months reporting their old category — the
model would silently under-report, with `UNCATEGORISED` rows that should have moved.

The filter is `month_start IN changed_months`, i.e. the aggregate is computed over
every row of a changed month, never over the recent rows of it. Any narrower filter
turns `SUM`/`COUNT` into a partial month. The delete then removes the whole month, so
the rows that no longer belong — a payee's old `UNCATEGORISED` row once it becomes
`DINING` — disappear instead of sitting beside the new one.

*Alternatives considered.*

- **Leave gold as `table`.** Rejected, and the real cost is not the scan: both
  aggregates are tiny, and an unpartitioned `silver.transactions` means they scan the
  same rows either way. The cost is the whole-table replace itself — every gold row
  rewritten daily, growing with history — and that dbt-trino's `--full-refresh` path
  renames the target away before renaming the new table in, so a dashboard querying
  during the run can find no table for a moment. `delete+insert` never drops it.
- **Changed months from recent transactions only.** Rejected: it is the enrich hazard
  above, and it is the one wrong answer that still looks plausible.
- **Filter the aggregate's input rows by `_ingested_at`.** Rejected: it sums the recent
  rows of a month while deleting the whole month, so the totals shrink. The month, not
  the row, is the unit of the aggregate.
- **`merge` on the five-column grain.** Rejected: a payee moving from `UNCATEGORISED`
  to `SHOPPING` produces a row that does not exist in the target, and the target's old
  row is not in the source, so the merge leaves both. Only deleting the month removes it.
- **Materialise the changed months as a separate model first.** Rejected: a second
  relation to rebuild, and it would need the same two triggers; the CTE is the same
  query without the extra artifact.

### 8 — The label trigger: an actual relabel, in both tables that copy the label

`iban_masked` is copied from `accounts` into `transactions`, and
`iban_masked`/`institution_id` are copied into `account_balance_series`. Both therefore
have to notice a relabel, and neither can use `accounts._ingested_at` to do it:

```sql
join (select distinct account_id, iban_masked[, institution_id] from {{ this }}) ...
where stored.iban_masked is distinct from accounts.iban_masked
   or stored.institution_id is distinct from accounts.institution_id   -- series only
```

For `account_balance_series` the gate is the account, so it selects *every row of that
account*: a relabel applies to the whole history. For `transactions` the gate is the
date, and the dates of that account's transactions are added to `changed_dates`, so the
relabel is applied by the same date-level rewrite that handles the collapse. Both are
idempotent — after one run the stored label matches, so the account stops being
selected.

`transactions` compares only `iban_masked` because that is the only label it copies:
its `institution_id` is the transaction row's own column, and a full rebuild would not
change it either.

*Alternatives considered.*

- **`accounts._ingested_at` inside the window** (the brief's literal form). Rejected on
  evidence: `ingest.py` loads `raw_accounts` for every account on every run —
  `load(TABLE_ACCOUNTS, (_account_row(account, ingested_at) for account in
  provider.list_accounts()))` — so that predicate is true for every account every day,
  and both models would remain full rebuilds with the extra cost of the join.
- **Only the rows whose `balances`/`transactions` row is in the window.** Rejected: it
  is exactly the stale-label hazard — an account relabelled today would keep yesterday's
  `iban_masked` on every older row until something else rewrote it.
- **Drop `iban_masked` from `transactions` and join it at read time.** Rejected: the
  column is part of the silver contract (Superset, the semantic registry, the sync), and
  moving it would put the join in every consumer.

### 9 — The regression is a second and a third load, not a first one

`tests/finance/test_incremental.py` seeds a payment that has only its positional
ordinal and builds both layers from an empty warehouse (no `--full-refresh`, which is
also the first-run path). It then adds:

- the hash twin and a settlement for a booking date three months earlier, asserting the
  ordinal is gone (not shadowed), the late row is present, and the account and balance
  snapshots were replaced;
- a transaction in an untouched month plus a recategorisation of a payee that appears
  in two older months, asserting those months moved (`OTHER` → `DINING`, and the
  December total includes the new row) while January — outside the changed set — is
  identical;
- a relabelled account with no other change, asserting every transaction row and both
  historical series rows followed the label;
- a run with no new input, asserting nothing changes;
- a final `--full-refresh`, asserting both layers match the incremental state row for
  row, including the copied labels.

Two mutations were run against the fixture to confirm it discriminates: dropping the
`merchant_categories` branch from `changed_months`, and filtering the aggregate's rows
by `_ingested_at` instead of by month. Both fail the gold tests. The relabel proof also
found a real gap while it was being written: without the `changed_accounts` branch in
`transactions`, the incremental state kept the old `iban_masked` on every date outside
the window while a full rebuild did not — which is why the equivalence assertion compares
labels, not just keys. The existing singular test `assert_no_superseded_positional_ids`
remains the production guard for silver: it runs inside `dbt build -s silver.*` and
fails the task if a pair ever survives.

## Risks / Trade-offs

**[A failed run can leave a deleted window.]** Trino runs dbt-trino with
autocommit, so `delete` and `insert` are two statements. If the insert fails, those
dates are empty until the retry, which recomputes the same window because the ingest
keeps re-fetching 28 days of them. The DAG already retries once.

**[Iceberg delete files accumulate on Trino.]** `delete+insert` writes positional
deletes instead of rewriting every data file, which is cheap per run but leaves delete
files behind until a compaction pass. Nothing in this repository schedules one
(`maintenance` is a Trino role, not a job defined here), so reads stay correct but merge
more delete files over time; on a table this size an occasional `OPTIMIZE` is enough,
and it is not this change's to schedule.

**[A schema change is invisible until a full refresh.]** Documented in decision 6 and
in the README; dbt warns at run time.

**[A recategorised payee can touch many months.]** A first enrich after a pause can
categorise dozens of payees, and the next gold run rewrites every month those payees
appear in — potentially the whole aggregate. That is the correct answer, and it is the
bounded case: the run after it touches only what changed.

**[A relabelled account rewrites its whole history.]** Intended, and rare: the label is
derived from the IBAN's last four digits, so it changes when the account is re-linked
against a different IBAN. The cost is that account's transactions and balances, not the
tables.

**[The gold layer trusts silver's `_ingested_at` to mean "changed".]** A silver row
rewritten from a source whose `_ingested_at` did not advance is invisible to gold as
well as to silver; the single repair is the same full refresh (decision 3).

**[The model body can drift from the overwrite key.]** If a future payment key stops
including `booking_date`, recomputing a date would no longer see all copies. The
singular test is the alarm: it compares rows across dates, so a pair split across
dates fails the build rather than quietly persisting.

## Open Questions

_None._
