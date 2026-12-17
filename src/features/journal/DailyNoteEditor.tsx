import React, { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ru } from 'date-fns/locale';
import { DailyNote } from '../../types/tasks';
import { JournalSource } from './journalSource';

const MOODS = ['Спокойно', 'Продуктивно', 'Нормально', 'Устал'];

interface DailyNoteEditorProps {
  date: string;
  initialNote: DailyNote | null;
  source: JournalSource;
}

export const DailyNoteEditor: React.FC<DailyNoteEditorProps> = ({
  date,
  initialNote,
  source,
}) => {
  const [content, setContent] = useState(initialNote?.content ?? '');
  const [mood, setMood] = useState<string | null>(initialNote?.mood ?? null);
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const [error, setError] = useState('');

  const save = async (nextContent: string, nextMood: string | null) => {
    setSaving(true);
    setError('');
    try {
      await source.saveNote(date, nextContent, nextMood);
      setSavedLabel(`Сохранено в ${format(new Date(), 'HH:mm')}`);
    } catch {
      setError('Не удалось сохранить заметку.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="note-editor">
      <div className="note-heading">
        <div>
          <h2>Заметки и итоги дня</h2>
          <p className="capitalize">
            {format(parseISO(date), 'EEEE, d MMMM yyyy', { locale: ru })}
          </p>
        </div>
        <span>{saving ? 'Сохранение…' : savedLabel}</span>
      </div>

      <div className="note-moods" role="group" aria-label="Настроение дня">
        {MOODS.map((item) => (
          <button
            key={item}
            type="button"
            className={mood === item ? 'selected' : ''}
            onClick={() => {
              const nextMood = mood === item ? null : item;
              setMood(nextMood);
              void save(content, nextMood);
            }}
          >
            {item}
          </button>
        ))}
      </div>

      <label className="field">
        <span>Рефлексия дня</span>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onBlur={() => void save(content, mood)}
          placeholder="Что получилось сегодня? Главные мысли, выводы и благодарности…"
        />
      </label>

      {error && (
        <div className="error-message" role="alert">
          {error}
        </div>
      )}

      <div className="dialog-actions">
        <button
          type="button"
          className="primary-button"
          disabled={saving}
          onClick={() => void save(content, mood)}
        >
          Сохранить заметку
        </button>
      </div>
    </div>
  );
};
