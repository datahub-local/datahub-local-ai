{# Transactions as typed, analysis-ready rows. The account's masked IBAN is joined from
   silver.accounts rather than taken from the row, because a transaction payload carries
   its own account only as an opaque uid - the human-readable label lives on the account.

   payee is the best human label. payee_clean is the ENRICH JOIN KEY, and for card
   purchases the bank supplies no counterparty at all - the remittance text is the whole
   template `... COMPRA EN <merchant>, CON LA TARJETA : ... EL <date>`, so the raw text
   would be unique per transaction (a different date each day) and the LLM would
   categorise every row separately, never reusing a merchant. The card template's
   merchant is therefore extracted first; anything that does not match the template
   falls back to the raw label. This is a text heuristic over one bank's wording, so it
   is kept here in Silver (presentation), never in the adapter (wire format).

   One row per identity lineage. A bank whose reference is a booking-date-scoped
   ordinal (the adapter's shape rule) has had two identities for the same
   payment at different times — the ordinal it first landed under, and the hash
   minted after the identity rule changed — so both rows are in bronze. The
   positional copy is dropped when a non-positional row shares the payment key;
   a positional row survives only when it is the payment's only copy, which is
   the case for anything booked before the re-fetch window.

   Non-positional rows are never collapsed against each other. Two genuinely
   distinct same-day transactions can share every value the hash is built from
   (two same-amount payments, two identical card purchases); the adapter gives
   the second one an occurrence suffix so both keep their own stable_id and both
   stay in the curated layer.

   Incremental: the unit is the booking date, not the row. Every row of a payment
   key shares its booking_date (the key is partitioned by it), so recollapsing a
   whole booking date sees the ordinal and its hash twin together and the
   superseded copy is deleted with the rest of that date. A key-based merge would
   leave it behind, because the two copies have different stable_ids.

   A relabelled account joins here too: iban_masked is copied from silver.accounts,
   so every date carrying that account's rows is recomputed, or old rows would keep
   the previous IBAN's last four digits. Those dates come from this table (they are
   the rows that need the new label), and the account is selected by comparing the
   stored label with accounts - not by `accounts._ingested_at`, which the ingest
   advances for every account on every run. #}
WITH
{% if is_incremental() %}
changed_accounts AS (
    SELECT a.account_id
    FROM {{ ref('accounts') }} AS a
    JOIN (
        SELECT DISTINCT account_id, iban_masked
        FROM {{ this }}
    ) AS stored_label
        ON stored_label.account_id = a.account_id
    WHERE stored_label.iban_masked IS DISTINCT FROM a.iban_masked
),
changed_dates AS (
    SELECT DISTINCT CAST(booking_date AS DATE) AS booking_date
    FROM {{ source('finance', 'raw_transactions') }}
    WHERE {{ finance_recently_ingested(source('finance', 'raw_transactions')) }}
    UNION
    SELECT DISTINCT booking_date
    FROM {{ this }}
    WHERE account_id IN (SELECT account_id FROM changed_accounts)
),
{% endif %}
payment_rows AS (
    SELECT
        t.*,
        COUNT(CASE WHEN {{ finance_is_positional_id("t.stable_id") }} THEN NULL ELSE 1 END)
            OVER (
                PARTITION BY
                    t.provider,
                    t.account_id,
                    t.booking_date,
                    t.amount,
                    t.currency,
                    COALESCE(t.remittance_info, ''),
                    COALESCE(NULLIF(trim(t.creditor_name), ''), NULLIF(trim(t.debtor_name), ''))
            ) AS non_positional_rows
    FROM {{ source('finance', 'raw_transactions') }} AS t
    {% if is_incremental() %}
    WHERE CAST(t.booking_date AS DATE) IN (SELECT booking_date FROM changed_dates)
    {% endif %}
)
SELECT
    t.provider,
    t.account_id,
    t.stable_id,
    t.institution_id,
    CAST(t.booking_date AS DATE)                                        AS booking_date,
    TRY_CAST(t.value_date AS DATE)                                      AS value_date,
    CAST(t.amount AS DECIMAL(18, 2))                                    AS amount,
    CASE WHEN CAST(t.amount AS DECIMAL(18, 2)) < 0 THEN 'outflow' ELSE 'inflow' END AS direction,
    t.currency,
    COALESCE(
        NULLIF(trim(t.creditor_name), ''),
        NULLIF(trim(t.debtor_name), ''),
        NULLIF(trim(t.remittance_info), '')
    )                                                                   AS payee,
    CASE
        WHEN NULLIF(trim(regexp_extract(t.remittance_info, '(?i)COMPRA EN (.*?), CON LA TARJETA', 1)), '') IS NOT NULL
            THEN {{ finance_clean_key("regexp_extract(t.remittance_info, '(?i)COMPRA EN (.*?), CON LA TARJETA', 1)") }}
        ELSE {{ finance_clean_key("COALESCE(NULLIF(trim(t.creditor_name), ''), NULLIF(trim(t.debtor_name), ''), NULLIF(trim(t.remittance_info), ''))") }}
    END                                                                 AS payee_clean,
    t.creditor_name,
    t.debtor_name,
    t.creditor_iban,
    t.debtor_iban,
    t.bank_transaction_code,
    t.remittance_info,
    a.iban_masked,
    t._ingested_at
FROM payment_rows AS t
LEFT JOIN {{ ref('accounts') }} AS a
    ON a.account_id = t.account_id
WHERE NOT (
    {{ finance_is_positional_id("t.stable_id") }} AND t.non_positional_rows > 0
)
