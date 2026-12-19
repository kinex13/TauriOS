import { dbClient } from '../db/client';
import { nowUtcIso } from '../types/common';
import { CreateNoteInput, NoteItem, NoteRecord, UpdateNoteInput } from '../types/notes';
import { BaseRepository } from './BaseRepository';

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function hydrate(record: NoteRecord): NoteItem {
  return {
    ...record,
    tags: parseTags(record.tags_json),
  };
}

class NoteRepository extends BaseRepository<NoteRecord> {
  private tableEnsured = false;

  constructor() {
    super('notes');
  }

  async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await dbClient.execute(`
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
      )
    `);
    this.tableEnsured = true;
  }

  async findAll(): Promise<NoteItem[]> {
    await this.ensureTable();
    const rows = await dbClient.select<NoteRecord>(
      `SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY is_favorite DESC, updated_at DESC`
    );
    return rows.map(hydrate);
  }

  async findDeleted(): Promise<NoteItem[]> {
    await this.ensureTable();
    const rows = await dbClient.select<NoteRecord>(
      `SELECT * FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`
    );
    return rows.map(hydrate);
  }

  async hardDelete(id: string): Promise<void> {
    await this.ensureTable();
    await dbClient.execute(`DELETE FROM notes WHERE id = $1`, [id]);
  }

  async renameNotebook(oldName: string, newName: string): Promise<void> {
    await this.ensureTable();
    const clean = newName.trim() || 'General';
    await dbClient.execute(
      `UPDATE notes SET notebook = $1, updated_at = $2, sync_status = 'pending'
       WHERE notebook = $3 AND deleted_at IS NULL`,
      [clean, nowUtcIso(), oldName]
    );
  }

  async deleteNotebook(name: string, fallback = 'General'): Promise<void> {
    await this.ensureTable();
    await dbClient.execute(
      `UPDATE notes SET notebook = $1, updated_at = $2, sync_status = 'pending'
       WHERE notebook = $3 AND deleted_at IS NULL`,
      [fallback, nowUtcIso(), name]
    );
  }

  async findByTransactionId(transactionId: string): Promise<NoteItem | null> {
    await this.ensureTable();
    const rows = await dbClient.select<NoteRecord>(
      `SELECT * FROM notes WHERE linked_transaction_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [transactionId]
    );
    return rows[0] ? hydrate(rows[0]) : null;
  }

  async create(input: CreateNoteInput): Promise<NoteItem> {
    await this.ensureTable();
    const base = this.createBaseFields();
    const record: NoteRecord = {
      ...base,
      title: input.title.trim() || 'Untitled Note',
      content: input.content ?? '',
      notebook: (input.notebook ?? 'General').trim() || 'General',
      tags_json: JSON.stringify(input.tags ?? []),
      is_favorite: input.is_favorite ? 1 : 0,
      linked_transaction_id: input.linked_transaction_id ?? null,
    };

    await dbClient.execute(
      `INSERT INTO notes (
        id, title, content, notebook, tags_json, is_favorite, linked_transaction_id,
        created_at, updated_at, deleted_at, sync_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        record.id,
        record.title,
        record.content,
        record.notebook,
        record.tags_json,
        record.is_favorite,
        record.linked_transaction_id,
        record.created_at,
        record.updated_at,
        record.deleted_at,
        record.sync_status,
      ]
    );
    return hydrate(record);
  }

  async update(id: string, input: UpdateNoteInput): Promise<void> {
    await this.ensureTable();
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (input.title !== undefined) {
      fields.push(`title = $${idx++}`);
      values.push(input.title.trim() || 'Untitled Note');
    }
    if (input.content !== undefined) {
      fields.push(`content = $${idx++}`);
      values.push(input.content);
    }
    if (input.notebook !== undefined) {
      fields.push(`notebook = $${idx++}`);
      values.push(input.notebook.trim() || 'General');
    }
    if (input.tags !== undefined) {
      fields.push(`tags_json = $${idx++}`);
      values.push(JSON.stringify(input.tags));
    }
    if (input.is_favorite !== undefined) {
      fields.push(`is_favorite = $${idx++}`);
      values.push(input.is_favorite ? 1 : 0);
    }
    if (fields.length === 0) return;

    fields.push(`updated_at = $${idx++}`);
    values.push(nowUtcIso());
    fields.push(`sync_status = $${idx++}`);
    values.push('pending');
    values.push(id);

    const result = await dbClient.execute(
      `UPDATE notes SET ${fields.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL`,
      values
    );
    if (result.rowsAffected !== 1) {
      throw new Error('This note no longer exists. The draft has not been saved.');
    }
  }
}

export const noteRepository = new NoteRepository();
