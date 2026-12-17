PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    notebook TEXT NOT NULL DEFAULT 'General',
    tags_json TEXT NOT NULL DEFAULT '[]',
    is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
    linked_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'synced'))
);

CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes(notebook) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notes_tx ON notes(linked_transaction_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notes_sync_status ON notes(sync_status);
