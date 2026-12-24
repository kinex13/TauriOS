import React, { useState } from 'react';
import { tr } from '../../../app/i18n';
import { Locale } from '../../../app/navigation';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftTimeSelect } from '../../../components/ui/SoftSelect';
import { TaskPriority } from '../../../types/tasks';

interface TaskComposerDialogProps {
  open: boolean;
  locale: Locale;
  onClose: () => void;
  onSave: (title: string, priority: TaskPriority, time: string) => Promise<void>;
}

export const TaskComposerDialog: React.FC<TaskComposerDialogProps> = ({ open, locale, onClose, onSave }) => {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const t = (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setErr(null);
    try {
      await onSave(title.trim(), priority, time);
      setTitle('');
      setTime('');
      onClose();
    } catch (cause) {
      setErr(
        cause instanceof Error
          ? cause.message
          : t('Could not save the task.', 'Не удалось сохранить задачу.', 'Не вдалося зберегти завдання.')
      );
    } finally {
      setSaving(false);
    }
  };

  const priorities: { id: TaskPriority; label: string }[] = [
    { id: 'low', label: t('Low', 'Низкий', 'Низький') },
    { id: 'medium', label: t('Medium', 'Средний', 'Середній') },
    { id: 'high', label: t('High', 'Высокий', 'Високий') },
    { id: 'urgent', label: t('Urgent', 'Срочно', 'Терміново') },
  ];

  return (
    <SoftModal open={open} onClose={onClose} title={t('Create New Task', 'Новая задача', 'Нове завдання')}>
      <form onSubmit={submit} className="space-y-4">
        <input
          data-modal-autofocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('What needs to be done?', 'Что нужно сделать?', 'Що потрібно зробити?')}
          className="w-full h-11 px-3.5 rounded-xl bento-inner bg-inset outline-none focus:border-accent-ink/60 text-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          {priorities.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPriority(p.id)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] border transition-colors ${
                priority === p.id ? 'bg-ink text-canvas border-ink' : 'border-line text-muted hover:text-ink'
              }`}
            >
              {p.label}
            </button>
          ))}
          <SoftTimeSelect
            variant="field"
            fullWidth={false}
            value={time}
            onChange={(val: string) => setTime(val)}
            ariaLabel={t('Time', 'Время', 'Час')}
            emptyLabel={t('No time', 'Без времени', 'Без часу')}
            className="ml-auto h-9 w-32"
          />
        </div>
        {err && (
          <p role="alert" className="text-[12.5px] text-danger">
            {err}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 h-10 rounded-xl text-sm text-muted hover:text-ink"
          >
            {t('Cancel', 'Отмена', 'Скасувати')}
          </button>
          <button
            type="submit"
            disabled={!title.trim() || saving}
            className="px-5 h-10 rounded-xl bg-ink text-canvas text-sm hover:opacity-90"
          >
            {saving ? t('Saving…', 'Сохранение…', 'Збереження…') : t('Add task', 'Добавить', 'Додати')}
          </button>
        </div>
      </form>
    </SoftModal>
  );
};
