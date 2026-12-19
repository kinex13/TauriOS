-- 004: transaction details — provenance + categorization source.
-- Additive only (ALTER ADD COLUMN) so existing local databases upgrade in place.

ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE transactions ADD COLUMN mcc INTEGER;
ALTER TABLE transactions ADD COLUMN category_source TEXT;

-- Backfill provenance from the import hash prefix written by the bank connectors.
UPDATE transactions
SET source = CASE
    WHEN import_hash LIKE 'mono:%' THEN 'monobank'
    WHEN import_hash LIKE 'privat:%' THEN 'privatbank'
    WHEN import_hash IS NOT NULL THEN 'import'
    ELSE 'manual'
END;

-- Existing categories are treated as user-confirmed so automatic re-categorization never overrides them.
UPDATE transactions SET category_source = 'manual' WHERE category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_uncategorized
    ON transactions(occurred_at)
    WHERE deleted_at IS NULL AND category_id IS NULL AND type != 'transfer';
