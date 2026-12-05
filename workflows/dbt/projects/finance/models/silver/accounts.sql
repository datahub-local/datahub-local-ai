{# One row per account: the latest snapshot wins. The IBAN is masked here and nowhere
   else - bronze keeps the full one, and nothing user-facing reads bronze.

   Incremental: a new snapshot is ranked only against the other recent snapshots,
   which is enough because the batch's newest is newer than anything already stored;
   the merge then deletes and replaces those accounts, so a superseded snapshot is
   not left behind. #}
WITH ranked AS (
    SELECT
        provider,
        account_id,
        institution_id,
        '****' || substr(trim(iban), -4)                AS iban_masked,
        currency,
        status,
        _ingested_at,
        ROW_NUMBER() OVER (
            PARTITION BY provider, account_id
            ORDER BY _ingested_at DESC
        )                                               AS snapshot_rank
    FROM {{ source('finance', 'raw_accounts') }}
    {% if is_incremental() %}
    WHERE {{ finance_recently_ingested(source('finance', 'raw_accounts')) }}
    {% endif %}
)
SELECT
    provider,
    account_id,
    institution_id,
    iban_masked,
    currency,
    status,
    _ingested_at
FROM ranked
WHERE snapshot_rank = 1
