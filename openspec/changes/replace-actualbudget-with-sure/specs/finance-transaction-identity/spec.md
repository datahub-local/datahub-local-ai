# Spec Delta

## REMOVED Requirements

### Requirement: A superseded identity is retired from the budget app

The pipeline SHALL be able to remove the budget-app transactions whose identity
was superseded, without removing any transaction the curated layer still holds.
A transaction is a candidate for retirement only when its imported id is one the
pipeline itself wrote **and** the stable id in that imported id is positional in
shape **and** that stable id no longer appears in `silver.finance.transactions`.
A row the operator wrote by hand, and a row keyed on a genuine provider
reference, are never candidates.

The step SHALL be read-only unless explicitly enabled, SHALL report every
candidate before writing, and SHALL refuse to run when the curated layer is
empty — the one input that would make every positional row a candidate.

#### Scenario: A superseded positional row is retired
- **WHEN** the app holds a transaction imported as `enablebanking:2026-01-15.0`
  and no such stable id exists in the curated layer, while a hash-keyed row for
  the same payment does
- **THEN** the run reports it as a candidate, and with writing enabled tombstones
  it, leaving one row for that payment

#### Scenario: A lone positional row is not retired
- **WHEN** the app holds `enablebanking:2026-01-15.0` and that stable id is still
  present in the curated layer because it is the payment's only row
- **THEN** the run does not report it and never removes it

#### Scenario: A genuine provider reference is not retired
- **WHEN** the app holds `enablebanking:ASPSP-REF-1`, which does not appear in
  the curated layer but is not positional in shape
- **THEN** it is not a candidate

#### Scenario: The run is a dry run until enabled
- **WHEN** the run executes without the enable flag
- **THEN** it logs the candidate count and the rows, and commits nothing

#### Scenario: An unreadable curated layer stops the run
- **WHEN** the curated layer reports no rows
- **THEN** the run fails loudly instead of planning to retire every positional
  transaction
