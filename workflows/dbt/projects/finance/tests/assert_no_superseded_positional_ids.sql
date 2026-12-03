-- A positional stable_id is a position in the bank's list, not an identity. When
-- silver still holds one, no non-positional row for the same payment may exist:
-- that pair is one payment under two identities (2026-10-11), and the
-- non-positional copy is the one the pipeline mints from now on.
--
-- This is deliberately not "one row per payment key": two genuinely distinct
-- same-day transactions can share every hashed value (two identical card
-- payments), and the ingest gives the second an occurrence suffix so both are
-- real rows. Rows returned by this query are pairs the silver model is expected
-- to have collapsed.
SELECT
    provider,
    account_id,
    booking_date,
    amount,
    currency,
    remittance_info,
    COALESCE(NULLIF(trim(creditor_name), ''), NULLIF(trim(debtor_name), '')) AS counterparty,
    COUNT(*)                                                                 AS rows_for_one_payment
FROM {{ ref('transactions') }}
GROUP BY 1, 2, 3, 4, 5, 6, 7
HAVING SUM(CASE WHEN {{ finance_is_positional_id("stable_id") }} THEN 1 ELSE 0 END) > 0
   AND SUM(CASE WHEN {{ finance_is_positional_id("stable_id") }} THEN 0 ELSE 1 END) > 0
