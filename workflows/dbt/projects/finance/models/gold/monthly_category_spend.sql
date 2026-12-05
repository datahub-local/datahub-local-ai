{# Spend and inflow per month x category x institution x direction. The category comes
   from the LLM enrich step, keyed on payee_clean; a payee the model has not seen keeps
   an UNCATEGORISED row rather than vanishing from the total. Amounts are reported as
   positive magnitudes and separated by `direction`, so a chart never nets a refund
   against a purchase.

   Incremental: the overwrite key is the month, and a changed month is recomputed whole.
   A month changes when a transaction in it was loaded recently, or when a payee that has
   transactions in it was categorised recently - the enrich step writes
   merchant_categories between the dbt tasks, and a category applies to every month that
   payee appears in, old ones included. Selecting recent *rows* instead of whole months
   would sum only part of a month; selecting months from recent transactions alone would
   leave a recategorised payee's old months stale. #}
WITH
{% if is_incremental() %}
changed_months AS (
    SELECT DISTINCT CAST(date_trunc('month', booking_date) AS DATE) AS month_start
    FROM {{ ref('transactions') }}
    WHERE {{ finance_recently_ingested(ref('transactions')) }}
    UNION
    SELECT DISTINCT CAST(date_trunc('month', t.booking_date) AS DATE) AS month_start
    FROM {{ ref('transactions') }} AS t
    JOIN {{ source('finance_enrich', 'merchant_categories') }} AS categorised
        ON categorised.payee_clean = t.payee_clean
    WHERE {{ finance_recently_ingested(source('finance_enrich', 'merchant_categories'), 'categorized_at', is_timestamp=true) }}
),
{% endif %}
categories AS (
    -- merchant_categories is merge-by-key in dlt but the Iceberg filesystem destination
    -- can fall back to append, so dedupe to the latest categorisation per payee
    SELECT
        payee_clean,
        max_by(category, categorized_at)    AS category
    FROM {{ source('finance_enrich', 'merchant_categories') }}
    GROUP BY payee_clean
)

SELECT
    CAST(date_trunc('month', t.booking_date) AS DATE)   AS month_start,
    COALESCE(c.category, 'UNCATEGORISED')               AS category,
    t.institution_id,
    t.direction,
    t.currency,
    SUM(ABS(t.amount))                                  AS amount,
    COUNT(*)                                            AS transaction_count
FROM {{ ref('transactions') }} AS t
LEFT JOIN categories AS c
    ON c.payee_clean = t.payee_clean
{% if is_incremental() %}
WHERE CAST(date_trunc('month', t.booking_date) AS DATE) IN (SELECT month_start FROM changed_months)
{% endif %}
GROUP BY
    CAST(date_trunc('month', t.booking_date) AS DATE),
    COALESCE(c.category, 'UNCATEGORISED'),
    t.institution_id,
    t.direction,
    t.currency
