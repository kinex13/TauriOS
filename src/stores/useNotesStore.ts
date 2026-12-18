import { create } from 'zustand';
import { tr } from '../app/i18n';
import { noteRepository } from '../repositories/NoteRepository';
import { TransactionWithMeta } from '../types/finance';
import { useUIStore } from './useUIStore';

export interface NotesStoreState {
  activeNoteId: string | null;
  setActiveNoteId: (id: string | null) => void;
  openOrCreateTransactionNote: (tx: TransactionWithMeta) => Promise<void>;
}

export const useNotesStore = create<NotesStoreState>((set) => ({
  activeNoteId: null,
  setActiveNoteId: (id) => set({ activeNoteId: id }),

  openOrCreateTransactionNote: async (tx) => {
    const { locale, navigate, bumpRevision } = useUIStore.getState();
    const existing = await noteRepository.findByTransactionId(tx.id);
    if (existing) {
      set({ activeNoteId: existing.id });
      navigate('notes');
      return;
    }

    const fallbackTitle = tr(locale, 'Transaction', 'Операция', 'Операція');
    const created = await noteRepository.create({
      title: `${tx.description || fallbackTitle} (${tx.type === 'income' ? '+' : '-'}${tx.amount} ${tx.currency})`,
      notebook: tr(locale, 'Finance', 'Финансы', 'Фінанси'),
      tags: ['finance', tx.category_name?.toLowerCase().replace(/\s+/g, '-') || 'banking'],
      linked_transaction_id: tx.id,
      content: [
        `• ${tr(locale, 'Transaction Details:', 'Детали операции:', 'Деталі операції:')}`,
        `  ${tr(locale, 'Date:', 'Дата:', 'Дата:')} ${tx.occurred_at.slice(0, 10)}`,
        `  ${tr(locale, 'Account:', 'Счёт:', 'Рахунок:')} ${tx.account_name ?? tr(locale, 'Primary Account', 'Основной счёт', 'Основний рахунок')}`,
        `  ${tr(locale, 'Amount:', 'Сумма:', 'Сума:')} ${tx.type === 'income' ? '+' : '-'}${tx.amount.toFixed(2)} ${tx.currency}`,
        `  ${tr(locale, 'Category:', 'Категория:', 'Категорія:')} ${tx.category_name ?? tr(locale, 'Uncategorized', 'Без категории', 'Без категорії')}`,
        ``,
        `• ${tr(locale, 'Notes & Context:', 'Заметки и контекст:', 'Нотатки та контекст:')}`,
        `  ${tr(locale, 'Add receipt details, business context, or follow-up items here.', 'Добавьте детали чека, контекст или связанные задачи.', 'Додайте деталі чеку, контекст або пов’язані завдання.')}`,
      ].join('\n'),
    });

    set({ activeNoteId: created.id });
    bumpRevision();
    navigate('notes');
  },
}));
