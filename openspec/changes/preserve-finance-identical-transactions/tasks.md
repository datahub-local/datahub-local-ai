# Tasks

## 1. Ingest identity

- [x] 1.1 `workflows/dlt/projects/finance/providers/enablebanking.py`:
      `_disambiguate_identical()` after normalization; first occurrence keeps
      the plain hash, later ones get `sha256("<hash>|duplicate:<n>")[:32]`.
- [x] 1.2 `workflows/dlt/tests/finance/test_enablebanking.py`: distinct ids for
      a two-row identical batch, stable ids across a re-fetch, and the singleton
      keeps its plain hash when a twin appears.
- [x] 1.3 Replay the 2026-12-03 normalized batch through the adapter: 79 rows,
      79 unique ids, only the second member of each pair changed.

## 2. Curated layer

- [x] 2.1 `workflows/dbt/projects/finance/models/silver/transactions.sql`: count
      non-positional rows per payment key and drop only positional rows when
      that count is positive.
- [x] 2.2 Replace `assert_unique_transaction_payment_key.sql` with
      `assert_no_superseded_positional_ids.sql`.
- [x] 2.3 `workflows/dbt/tests/finance/test_integration.py`: seed an identical
      non-positional twin pair, assert both survive beside the still-collapsed
      legacy ordinal pair.
- [x] 2.4 `workflows/dbt/tests/finance/test_models.py`: assert the new predicate
      and the absence of the old `ROW_NUMBER()`/`payment_rank`.
- [x] 2.5 `workflows/dbt/projects/finance/models/schema.yml` and
      `workflows/dlt/README.md`: describe the occurrence suffix.
- [x] 2.6 `workflows/dbt/projects/finance/macros/finance_cross_engine.sql`:
      update the positional-predicate comment.

## 3. Verification

- [x] 3.1 `cd workflows/dlt && uv run pytest tests/finance/test_enablebanking.py`
      — 38 passed.
- [x] 3.2 `cd workflows/dbt && uv run pytest tests/finance` — 45 passed.
- [x] 3.3 Read-only Trino run of the new predicate against live bronze: 394
      rows → 266 kept, including the 29 lone positional rows; the legacy pairs
      still collapse.
- [ ] 3.4 Re-run `finance_daily` after the dlt image rebuilds and confirm
      `dlt_ingest_finance` lands the pending 2026-11-18..12-03 window.
