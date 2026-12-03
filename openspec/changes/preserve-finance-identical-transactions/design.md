# Design

## Context

`_stable_id()` rejects a booking-date-scoped positional reference and hashes
`account | booking_date | amount | currency | remittance | counterparty`. That
hash deliberately ignores the ordinal so a re-fetch after a list shift still
merges. The 2026-12-03 batch proved two distinct transactions can be identical
on every one of those inputs; the hash then produces a duplicate primary key and
the filesystem/Iceberg merge raises before landing anything.

The current silver dedup was written for the opposite problem: an old positional
row and its later hash twin for the *same* payment. It keeps one row per payment
key, which would also drop a genuine hash twin.

## Goals / Non-Goals

**Goals:**

- Land both members of an identical-content pair under distinct identities.
- Keep a singleton's id unchanged when a twin later appears.
- Retire a superseded positional identity only when its non-positional twin
  exists, as before.
- Make the two real pairs from 2026-12-03 the regression fixture.

**Non-Goals:**

- A new durable discriminator for banks that supply neither a usable reference
  nor a unique payload field. None exists in this data.
- Re-keying rows that are already unique.
- Deleting or rewriting bronze; its append-only role is unchanged.

## Decisions

### Preserve both rows, not collapse

The identical pairs are real payments, and the lake's purpose is to keep what
the bank emitted. Collapsing at bronze loses money silently; raising is at least
loud, but leaves the pipeline broken.

*Alternatives considered.*

- **Pre-dedupe the batch by primary key.** Makes the run green and loses one of
  each pair. Rejected: a silent undercount is worse than a failed run, and the
  same class returns on the next identical pair.
- **Restore the ordinal as the identity.** Reintroduces the 2026-10-09 duplicate
  population on every list shift.
- **Add a database-side `MERGE` that keeps the last duplicate.** Same data loss
  as pre-deduping, hidden one layer lower.

### Occurrence order inside the fetched list is the discriminator

Within one fetch, the bank's list order distinguishes the two rows; there is no
other field to use (`transaction_id` is null, the payload is otherwise equal).
The first occurrence keeps the plain hash, so a transaction already in bronze
does not change id when a second identical row appears. Later occurrences get
`sha256("<hash>|duplicate:<n>")[:32]`, a normal-looking non-positional id.

*Alternatives considered.*

- **Append the ordinal integer to the hash.** Leaks the absolute position and
  changes id whenever a late settlement renumbers the day.
- **Use the ordinal as the whole identity for colliding rows.** Same instability,
  and it puts a positional-shaped value back into `stable_id`.
- **Suffix every row, including singletons.** Re-keys the whole existing bronze
  table for a collision that does not affect it.

**Residual risk:** if a new identical transaction is inserted *before* an
existing one in the same day's list, the existing row moves from occurrence 1 to
2 and would be minted again under a new id. The bank's list is append-ordered for
this account in the observed data (newest day first, positions ascending within a
day), so this is accepted and visible in bronze rather than silently dropped.

### Silver drops positional rows only, never non-positional ones

`COUNT(CASE WHEN positional THEN NULL ELSE 1 END) OVER (payment key)` counts the
non-positional rows in each group. The final filter drops a row only when it is
positional and that count is positive. Properties:

- the old ordinal+hash pair still collapses to the hash row;
- a lone positional row from before the re-fetch window survives;
- two non-positional twins both survive;
- no `_ingested_at` tie-break is needed, because the model no longer chooses
  among non-positional rows.

*Alternative considered:* partition by `stable_id` and keep `ROW_NUMBER() = 1`.
That would keep every new id but would also keep the old positional twin, which
is the duplicate the model exists to remove.

### The guard asserts the remaining invariant, not the old one

`assert_no_superseded_positional_ids.sql` returns any payment key that still has
both a positional and a non-positional row. The old single-row-per-key test would
fail on a legitimate twin pair, so keeping it would force the data loss back in.

## Risks / Trade-offs

**[A twin pair is a bank duplication of one payment, not two payments.]** → The
two pairs are adjacent entries with different ordinals, which is what two list
entries look like, not an overlapping-page repeat of one entry. Preserving is
the reversible error: a human can delete one from the budget; a silently dropped
payment cannot be recovered from the lake.

**[The occurrence suffix is derived from another row's existence.]** → Accepted;
it is the only within-fetch discriminator. The first occurrence's plain hash
keeps the common singleton path stable.

**[The silver model now emits two rows for an identical payment key.]** → That is
the point: the curated layer holds what bronze held. The downstream sync uses
`stable_id`, so both reach Actual Budget under distinct `imported_id`s, and gold
sums both.

## Open Questions

_None._ Adjacent entries with distinct positional references are what two
separate list entries look like; the operator can confirm against the bank
statement.
