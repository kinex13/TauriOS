import { BaseEntity } from './common';

export interface NoteRecord extends BaseEntity {
  title: string;
  content: string;
  notebook: string;
  tags_json: string;
  is_favorite: number; // 0 | 1
  linked_transaction_id: string | null;
}

export interface NoteItem extends NoteRecord {
  tags: string[];
}

export interface CreateNoteInput {
  title: string;
  content?: string;
  notebook?: string;
  tags?: string[];
  is_favorite?: boolean;
  linked_transaction_id?: string | null;
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  notebook?: string;
  tags?: string[];
  is_favorite?: boolean;
}
