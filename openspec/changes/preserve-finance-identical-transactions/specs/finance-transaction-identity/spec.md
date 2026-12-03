# Spec Delta

## ADDED Requirements

### Requirement: Identical-content transactions keep distinct identities within one fetch

When one fetch returns two or more transactions that share every value the
content hash uses (`provider`, `account_id`, `booking_date`, `amount`,
`currency`, remittance and counterparty), the adapter SHALL give each a
distinct `stable_id` so the bronze merge can land all of them. The first
occurrence SHALL keep the plain content hash; each later occurrence SHALL get a
deterministic suffix derived from its order in the returned list. The suffix
SHALL be a non-positional value (not an ISO date, a dot and an integer).

A transaction that is unique in its fetch SHALL keep the plain content hash, so
a later fetch in which an identical twin appears does not re-key the existing
row.

#### Scenario: Two identical same-day payments both land

- **WHEN** a fetch returns two credits with the same date, amount, currency,
  remittance and counterparty, differing only in their positional
  `entry_reference`
- **THEN** they receive two distinct `stable_id` values
- **AND** bronze receives both rows

#### Scenario: A re-fetch keeps the pair stable

- **WHEN** the same list is fetched again
- **THEN** both rows keep the identities they received on the first fetch

#### Scenario: A singleton keeps its id when a twin appears

- **WHEN** a transaction first arrives alone and a later fetch returns it beside
  an identical twin
- **THEN** the original transaction keeps the plain content hash
- **AND** only the new occurrence receives a suffix

### Requirement: A superseded positional identity does not survive beside a non-positional one

`silver.finance.transactions` SHALL retain every row whose `stable_id` is not a
positional ordinal. It SHALL drop a positional row only when at least one
non-positional row shares the same payment key — `provider`, `account_id`,
`booking_date`, `amount`, `currency`, `remittance_info` and the counterparty
(`creditor_name` falling back to `debtor_name`). A positional row with no
non-positional counterpart SHALL survive.

Non-positional rows SHALL NOT be collapsed against each other: two genuinely
distinct transactions can share that key, and each has its own `stable_id`.

This holds regardless of how many fetches produced rows for that payment, so a
later backfill that re-mints an identity for a legacy row collapses into the
same single row rather than adding another.

#### Scenario: A legacy ordinal row and its hash twin collapse to the hash row
- **WHEN** the curated layer holds one row whose `stable_id` is `2026-01-15.0`
  and another whose `stable_id` is the hash for the same payment
- **THEN** `silver.finance.transactions` holds exactly one row for that payment
  and its `stable_id` is the hash

#### Scenario: A payment with only a positional identity is kept
- **WHEN** a payment's only row carries a positional `stable_id`, because no
  fetch has covered its booking date since the identity rule changed
- **THEN** that row is retained, and the payment does not disappear from the
  curated layer

#### Scenario: Identical-content twins are both retained
- **WHEN** two rows have the same payment key and both have non-positional
  `stable_id` values (the second carrying the occurrence suffix)
- **THEN** both are retained

#### Scenario: Genuinely distinct payments are not collapsed
- **WHEN** two rows differ in any of the payment key's values
- **THEN** both are retained

## REMOVED Requirements

### Requirement: A transaction has one curated row however many identities the scrape produced

`silver.finance.transactions` SHALL hold at most one row per payment, keyed on
the same values the hash identity is built from — `provider`, `account_id`,
`booking_date`, `amount`, `currency`, `remittance_info` and the counterparty
(`creditor_name` falling back to `debtor_name`). When several rows share that
key, the row whose `stable_id` is **not** a positional ordinal SHALL be the one
kept, because that is the identity the pipeline mints going forward; a
positional row SHALL survive only when it is the sole row for that payment.

This holds regardless of how many fetches produced rows for that payment, so a
later backfill that re-mints an identity for a legacy row collapses into the
same single row rather than adding another.

#### Scenario: A legacy ordinal row and its hash twin collapse to the hash row
- **WHEN** the curated layer holds one row whose `stable_id` is `2026-01-15.0`
  and another whose `stable_id` is the hash for the same payment
- **THEN** `silver.finance.transactions` holds exactly one row for that payment
  and its `stable_id` is the hash

#### Scenario: A payment with only a positional identity is kept
- **WHEN** a payment's only row carries a positional `stable_id`, because no
  fetch has covered its booking date since the identity rule changed
- **THEN** that row is retained, and the payment does not disappear from the
  curated layer

#### Scenario: Genuinely distinct payments are not collapsed
- **WHEN** two rows differ in any of the payment key's values
- **THEN** both are retained
