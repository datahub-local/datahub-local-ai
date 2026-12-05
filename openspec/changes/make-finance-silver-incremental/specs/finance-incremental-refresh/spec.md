# Spec Delta

## ADDED Requirements

### Requirement: A run rewrites only the keys a changed input can have changed

Every finance model SHALL be materialised incrementally, and a run SHALL rewrite only
the keys its window selects instead of rebuilding the model's whole history. The keys
SHALL be `booking_date` for `transactions`, `(provider, account_id)` for `accounts`,
`(account_id, balance_date, balance_type)` for `balances` and
`account_balance_series`, and `month_start` for `monthly_category_spend`. The selected
keys SHALL be deleted from the target and reinserted, so a row the model no longer
produces is removed.

#### Scenario: One new load rewrites only its keys
- **WHEN** a daily run reads tables whose newest load touched a few booking dates and
  balance readings
- **THEN** only those dates and readings are deleted and reinserted
- **AND** the rest of each table is left as it was

#### Scenario: A run with no new input changes nothing
- **WHEN** a run executes twice and neither bronze nor the enrich table changed in
  between
- **THEN** the window selects the same keys
- **AND** both layers hold the same rows, with no duplicate keys

### Requirement: The superseded identity is removed by the run that supersedes it

When a non-positional row for a payment arrives for a booking date whose only row was
a positional ordinal, that run SHALL replace the ordinal with the hash row. The
ordinal SHALL NOT be left beside it, and this SHALL hold without a full rebuild.

#### Scenario: A hash twin lands after the ordinal
- **WHEN** `silver.finance.transactions` holds `2026-01-15.0` for a payment and a load
  adds the hash row for the same payment
- **THEN** the next run holds one row for that booking date, the hash row
- **AND** `2026-01-15.0` is no longer present

#### Scenario: An ordinal with no twin stays
- **WHEN** a payment's only row is a positional ordinal and no hash row arrives
- **THEN** the run keeps it, as `finance-transaction-identity` requires

### Requirement: Late arrivals are selected by load time, not booking date

The selection window SHALL be defined on a loader timestamp (`_ingested_at`, or the
enrich step's `categorized_at`) relative to the newest such stamp in the same table, and
SHALL NOT be defined on `booking_date`. A settlement posted for a booking date outside
the window SHALL still land.

#### Scenario: A settlement arrives for an old booking date
- **WHEN** a load adds a transaction whose `booking_date` is months before every row
  already in the layer
- **THEN** the next run inserts it

#### Scenario: The window does not depend on the target
- **WHEN** a run computes its window
- **THEN** the bound comes from the newest stamp in the source table
- **AND** a target relation that is missing or stale does not change which rows are
  selected

### Requirement: A superseded snapshot does not survive its replacement

The snapshot models SHALL keep one row per key after an incremental run, and the run
SHALL remove the snapshot it replaces rather than leaving both.

#### Scenario: A newer account snapshot replaces the old one
- **WHEN** an account is loaded again with a later `_ingested_at`
- **THEN** `silver.finance.accounts` holds one row for that account
- **AND** it carries the later snapshot's values and `_ingested_at`

#### Scenario: A newer balance reading replaces the old one
- **WHEN** a reading for an existing `(account_id, balance_date, balance_type)` key is
  loaded again
- **THEN** `silver.finance.balances` holds that key once, with the newer amount

### Requirement: A gold month is recomputed whole when anything in it changed

`gold.finance.monthly_category_spend` SHALL treat a month as its overwrite unit and
SHALL recompute a changed month over all of its transactions, never over a subset. A
month SHALL be in the changed set when a transaction in it was loaded inside the window,
or when a payee with transactions in it was categorised inside the window — a
recategorisation reaches every month that payee appears in, including months no recent
transaction touches.

#### Scenario: A transaction lands in an old month
- **WHEN** a load adds a transaction whose `booking_date` is in a month with no other
  recent activity
- **THEN** that month's rows are deleted and recomputed
- **AND** the month's total includes both the new row and the older rows of that month

#### Scenario: A payee is recategorised in old months
- **WHEN** a `merchant_categories` row arrives for a payee that has transactions in two
  earlier months
- **THEN** both of those months are recomputed
- **AND** the payee's amount moves from its previous category to the new one, with no
  row left under the old category

#### Scenario: A month outside the changed set is untouched
- **WHEN** a month has no recently loaded transaction and no recently categorised payee
- **THEN** its rows are not deleted or recomputed

#### Scenario: The measure stays a positive magnitude per direction
- **WHEN** a month is recomputed
- **THEN** `amount` is the sum of absolute amounts, split by `direction`
- **AND** a payee with no category still contributes an `UNCATEGORISED` row

### Requirement: A relabelled account refreshes every row that copies its label

`silver.finance.transactions` and `gold.finance.account_balance_series` SHALL rewrite
every row carrying an account's label when that label — the masked IBAN, and for the
series also the institution — no longer matches what the table already holds. A relabel
SHALL NOT leave the previous label on the account's older rows, and the rows it triggers
SHALL be in addition to those whose source row was loaded inside the window.

#### Scenario: An account is relabelled with no new balance or transaction
- **WHEN** `silver.finance.accounts` gains a row for an account whose masked IBAN changed,
  and no balance or transaction was loaded
- **THEN** every series row of that account carries the new label
- **AND** every transaction row of that account carries the new `iban_masked`
- **AND** no row keeps the old one

#### Scenario: An account reload with the same label changes nothing extra
- **WHEN** an account row is reloaded with identical `iban_masked` and
  `institution_id`
- **THEN** only the rows inside the window are rewritten

### Requirement: A full refresh still reconstructs both layers exactly

A full-refresh run SHALL rebuild every row from the sources, and the resulting state
SHALL equal the incremental state row for row. It SHALL be the documented repair for a
row changed without a newer loader stamp, and for a model whose column list changed.

#### Scenario: A full refresh rebuilds all history
- **WHEN** `silver.*` and `gold.*` are built with `--full-refresh`
- **THEN** every key is computed from the sources
- **AND** both layers match the state the incremental runs had reached

#### Scenario: A first run needs no flag
- **WHEN** the models are built against an empty warehouse
- **THEN** they are created and filled without `--full-refresh`
