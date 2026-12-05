{# The balance series, labelled for charts: one row per account/date/type with the masked
   IBAN and institution attached. The account label is joined rather than copied so a
   relabelled account does not leave stale strings in the series.

   Incremental: the overwrite key is the balance row's own key. A balance loaded recently
   is recomputed, and so is every row of an account whose label no longer matches what
   the series holds - a relabel applies to the account's whole history, not to the days
   inside the window. `accounts._ingested_at` cannot be the trigger for that: the ingest
   reloads every account on every run, so it is always inside the window, and the model
   would stay a full rebuild. #}
WITH
{% if is_incremental() %}
changed_accounts AS (
    SELECT a.account_id
    FROM {{ ref('accounts') }} AS a
    JOIN (
        SELECT DISTINCT account_id, iban_masked, institution_id
        FROM {{ this }}
    ) AS series_label
        ON series_label.account_id = a.account_id
    WHERE series_label.iban_masked IS DISTINCT FROM a.iban_masked
       OR series_label.institution_id IS DISTINCT FROM a.institution_id
),
{% endif %}
balances_in_window AS (
    SELECT
        b.account_id,
        b.balance_date,
        b.balance_type,
        b.amount,
        b.currency
    FROM {{ ref('balances') }} AS b
    {% if is_incremental() %}
    WHERE {{ finance_recently_ingested(ref('balances')) }}
       OR b.account_id IN (SELECT account_id FROM changed_accounts)
    {% endif %}
)

SELECT
    b.account_id,
    b.balance_date,
    b.balance_type,
    b.amount,
    b.currency,
    a.iban_masked,
    a.institution_id
FROM balances_in_window AS b
LEFT JOIN {{ ref('accounts') }} AS a
    ON a.account_id = b.account_id
