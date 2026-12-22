import { NoteItem } from '../../types/notes';

export type NoteDraft = Pick<NoteItem, 'title' | 'content' | 'tags'>;
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type DraftEntry = { draft: NoteDraft; saved: NoteDraft; source: NoteDraft; pending?: Promise<NoteDraft> };

const copy = (draft: NoteDraft): NoteDraft => ({
  title: draft.title,
  content: draft.content,
  tags: [...draft.tags],
});
const equal = (a: NoteDraft, b: NoteDraft) => JSON.stringify(a) === JSON.stringify(b);
const key = (id: string) => `lifeos.note-draft.v1.${id}`;

/** Drafts belong to note IDs, so switching editors cannot write into another note. */
export class NoteDraftStore {
  private entries = new Map<string, DraftEntry>();

  constructor(
    private write: (id: string, draft: NoteDraft) => Promise<void>,
    private storage?: () => DraftStorage
  ) {}

  get(note: NoteItem): NoteDraft {
    let entry = this.entries.get(note.id);
    if (!entry) {
      let recovered: NoteDraft | undefined;
      try {
        const raw = this.storage?.().getItem(key(note.id));
        const value: unknown = raw ? JSON.parse(raw) : null;
        if (
          value &&
          typeof value === 'object' &&
          'title' in value &&
          'content' in value &&
          'tags' in value &&
          typeof value.title === 'string' &&
          typeof value.content === 'string' &&
          Array.isArray(value.tags) &&
          value.tags.every((tag) => typeof tag === 'string')
        ) {
          recovered = copy(value as NoteDraft);
        }
      } catch {
        /* A blocked browser storage must not prevent editing. */
      }
      const incoming = copy(note);
      entry = { saved: copy(incoming), draft: recovered ?? copy(incoming), source: incoming };
      this.entries.set(note.id, entry);
    } else {
      const incoming = copy(note);
      if (!equal(incoming, entry.source)) {
        entry.source = copy(incoming);
        if (!entry.pending && equal(entry.draft, entry.saved)) {
          entry.saved = copy(incoming);
          entry.draft = copy(incoming);
        }
      }
    }
    return copy(entry.draft);
  }

  edit(note: NoteItem, change: Partial<NoteDraft>): void {
    this.get(note);
    const entry = this.entries.get(note.id)!;
    entry.draft = copy({ ...entry.draft, ...change });
    this.backup(note.id, entry);
  }

  isDirty(id: string): boolean {
    const entry = this.entries.get(id);
    return !!entry && !equal(entry.draft, entry.saved);
  }

  dirtyIds(): string[] {
    return [...this.entries.keys()].filter((id) => this.isDirty(id));
  }

  save(id: string): Promise<NoteDraft> {
    const entry = this.entries.get(id);
    if (!entry) return Promise.reject(new Error('The note draft is not available.'));
    if (entry.pending) return entry.pending;
    // One writer per note drains edits made while a previous write is in flight.
    const operation = (async () => {
      while (!equal(entry.draft, entry.saved)) {
        const snapshot = copy(entry.draft);
        const normalized = { ...snapshot, title: snapshot.title.trim() || 'Untitled Note' };
        await this.write(id, normalized);
        entry.saved = copy(normalized);
        if (equal(entry.draft, snapshot)) entry.draft = copy(normalized);
        this.backup(id, entry);
      }
      return copy(entry.draft);
    })();
    entry.pending = operation.finally(() => {
      entry.pending = undefined;
    });
    return entry.pending;
  }

  forget(id: string): void {
    this.entries.delete(id);
    try {
      this.storage?.().removeItem(key(id));
    } catch {
      /* Best effort cache cleanup. */
    }
  }

  private backup(id: string, entry: DraftEntry): void {
    try {
      if (equal(entry.draft, entry.saved)) this.storage?.().removeItem(key(id));
      else this.storage?.().setItem(key(id), JSON.stringify(entry.draft));
    } catch {
      /* The in-memory draft remains available if local storage is full. */
    }
  }
}
