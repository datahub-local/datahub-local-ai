# Proposal

## Why

On 2026-12-03 the manual `finance_daily` run failed in `dlt_ingest_finance`
before any transaction reached bronze:

```
ValueError: Duplicate rows found in source dataset based on the key columns. No upsert executed
```

The fetched batch held two pairs of genuinely distinct transactions whose rows
are identical on every field the content hash uses — same booking date, amount,
currency, remittance and counterparty — and differ only in their positional
`entry_reference` values.

The positional reference is correctly rejected as a **durable** identity
(2026-10-09 change), so each pair hashes to a single `stable_id`. The Iceberg
merge refuses a source with duplicate primary keys, so the whole account batch
failed — and because the ingest window is 28 days, every daily run re-fetched
the same pairs and failed again.

Collapsing the pair is not an acceptable fix: each pair is two real payments,
and dropping one would lose money from the lake and the budget. The previous
"one row per payment key" silver rule would have done exactly that even if
bronze could load both.

## What Changes

- The Enable Banking adapter disambiguates a content-hash collision inside one
  fetched list: the first occurrence keeps the plain hash, each later occurrence
  gets a deterministic suffix. A singleton therefore keeps its existing id when
  an identical twin appears later.
- `silver.finance.transactions` stops collapsing non-positional rows against
  each other. It drops a positional row only when a non-positional row for the
  same payment key exists; all non-positional rows survive.
- The singular test changes from "one row per payment key" to "no superseded
  positional id beside a non-positional one".

## Capabilities

### Modified Capabilities

- `finance-transaction-identity`: two distinct transactions that share every
  hashed value keep distinct identities, and silver retains both; the curated
  layer still retires a positional identity when a hash copy exists.

## Impact

- `workflows/dlt/projects/finance/providers/enablebanking.py` — collision
  resolution after normalization; no wire-format change.
- `workflows/dlt/tests/finance/test_enablebanking.py` — collision, re-fetch and
  singleton-stability cases.
- `workflows/dbt/projects/finance/models/silver/transactions.sql` — the dedup
  predicate.
- `workflows/dbt/projects/finance/tests/assert_no_superseded_positional_ids.sql`
  — replaces `assert_unique_transaction_payment_key.sql`.
- `workflows/dbt/tests/finance/test_integration.py`, `test_models.py` — the
  seeded twin pair and the structural checks.
- `workflows/dbt/projects/finance/models/schema.yml`,
  `workflows/dlt/README.md` — the identity description.
- No schema, secret or downstream contract change: silver still exposes
  `stable_id`, and the sync still keys `imported_id` on it.

## Non-goals

- **No change to the positional-reference rule.** An ordinal is still not a
  durable identity; it is used only to keep two rows in one fetch distinct.
- **No re-key of existing rows.** A transaction that is unique in its fetch
  keeps its current hash id.
- **No automatic pruning of bronze or Actual Budget rows.** This change only
  decides how a new collision lands.
- **No attempt to recover the days already missed.** The next successful run
  re-fetches the 28-day window; older gaps need the documented backfill.
