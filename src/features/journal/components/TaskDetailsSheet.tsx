import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Bell, Plus, Save, Trash2, X } from 'lucide-react';
import { usePreferences, useWorkspace } from '../../../app/LifeOSContext';
import { tr } from '../../../app/i18n';
import { SoftModal } from '../../../components/ui/SoftModal';
import { SoftSelect, SoftTimeSelect } from '../../../components/ui/SoftSelect';
import { AttachmentsSection } from '../../../components/attachments/AttachmentsSection';
import { reminderRepository } from '../../../repositories/ReminderRepository';
import { tagRepository, taskRepository } from '../../../repositories/TaskRepository';
import {
  RecurrenceRule,
  Reminder,
  ReminderOffsetUnit,
  Tag,
  TaskPriority,
  TaskStatus,
  TaskWithDetails,
} from '../../../types/tasks';

const TAG_COLORS = ['#60A5FA', '#34D399', '#F59E0B', '#F87171', '#A78BFA', '#2DD4BF'];

interface TaskDetailsSheetProps {
  task: TaskWithDetails | null;
  allTags: Tag[];
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  onTagsChanged?: (tags: Tag[]) => void;
  onDelete: (task: TaskWithDetails) => void;
}

export const TaskDetailsSheet: React.FC<TaskDetailsSheetProps> = ({
  task,
  allTags,
  open,
  onClose,
  onSaved,
  onTagsChanged,
  onDelete,
}) => {
  const { locale } = usePreferences();
  const { bumpRevision } = useWorkspace();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>('none');
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [tagsList, setTagsList] = useState<Tag[]>(allTags);
  const [newTagName, setNewTagName] = useState('');
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [remOffset, setRemOffset] = useState('15');
  const [remUnit, setRemUnit] = useState<ReminderOffsetUnit>('minutes');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTagsList(allTags);
  }, [allTags]);

  useEffect(() => {
    if (!open || !task) return;
    setTitle(task.title);
    setDescription(task.description ?? '');
    setStatus(task.status);
    setPriority(task.priority);
    setScheduledDate(task.scheduled_date);
    setScheduledTime(task.scheduled_time ?? '');
    setRecurrenceRule(task.recurrence_rule);
    setRecurrenceEndDate(task.recurrence_end_date ?? '');
    setSelectedTagIds(task.tags.map((tg) => tg.id));
    setReminders(task.reminders.filter((r) => !r.deleted_at));
    setNewTagName('');
    setError(null);
  }, [open, task]);

  const handleToggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleCreateTag = async () => {
    const clean = newTagName.trim();
    if (!clean) return;
    try {
      const color = TAG_COLORS[tagsList.length % TAG_COLORS.length];
      const created = await tagRepository.create(clean, color);
      setTagsList((prev) => {
        if (prev.some((tg) => tg.id === created.id)) return prev;
        const next = [...prev, created];
        onTagsChanged?.(next);
        return next;
      });
      setSelectedTagIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setNewTagName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddReminder = async () => {
    if (!task) return;
    const offsetVal = Math.max(0, Number(remOffset) || 0);
    try {
      const created = await reminderRepository.createForTask(
        task.id,
        scheduledDate || task.scheduled_date,
        scheduledTime || null,
        offsetVal,
        remUnit
      );
      setReminders((prev) => [...prev, created]);
      bumpRevision();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      await reminderRepository.softDelete(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
      bumpRevision();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!task || !title.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await taskRepository.update(task.id, {
        title: title.trim(),
        description: description.trim() ? description : null,
        status,
        priority,
        scheduled_date: scheduledDate || task.scheduled_date,
        scheduled_time: scheduledTime || null,
        recurrence_rule: recurrenceRule,
        recurrence_end_date: recurrenceRule !== 'none' && recurrenceEndDate ? recurrenceEndDate : null,
      });
      await tagRepository.setTaskTags(task.id, selectedTagIds);
      bumpRevision();
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Could not save task.', 'Не удалось сохранить задачу.', 'Не вдалося зберегти завдання.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SoftModal
      open={open && !!task}
      onClose={onClose}
      placement="right"
      title={t('Task details', 'Детали задачи', 'Деталі завдання')}
      subtitle={task?.scheduled_date}
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={saving || !task}
            onClick={() => {
              if (!task) return;
              onClose();
              onDelete(task);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-danger hover:bg-danger/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t('Delete', 'Удалить', 'Видалити')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              disabled={saving || !title.trim()}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '…' : t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted">
            {t('Title', 'Название', 'Назва')}
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('Task title', 'Название задачи', 'Назва завдання')}
            className="w-full rounded-xl bg-inset border border-line px-3 py-2 text-sm text-ink outline-none focus:border-accent-ink/60"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted">
            {t('Notes / Description', 'Описание / заметка', 'Опис / нотатка')}
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('Details, links, acceptance criteria...', 'Детали, ссылки, критерии...', 'Деталі, посилання, критерії...')}
            className="w-full rounded-xl bg-inset border border-line px-3 py-2 text-xs leading-5 text-ink outline-none focus:border-accent-ink/60 resize-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">
              {t('Status', 'Статус', 'Статус')}
            </label>
            <SoftSelect<TaskStatus>
              value={status}
              onChange={setStatus}
              options={[
                { value: 'todo', label: t('To Do', 'К выполнению', 'До виконання') },
                { value: 'in_progress', label: t('In Progress', 'В процессе', 'В процесі') },
                { value: 'done', label: t('Done', 'Готово', 'Виконано') },
                { value: 'deferred', label: t('Deferred', 'Перенесено', 'Перенесено') },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">
              {t('Priority', 'Приоритет', 'Пріоритет')}
            </label>
            <SoftSelect<TaskPriority>
              value={priority}
              onChange={setPriority}
              options={[
                { value: 'low', label: t('Low', 'Низкий', 'Низький') },
                { value: 'medium', label: t('Medium', 'Средний', 'Середній') },
                { value: 'high', label: t('High', 'Высокий', 'Високий') },
                { value: 'urgent', label: t('Urgent', 'Срочно', 'Терміново') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">
              {t('Date', 'Дата', 'Дата')}
            </label>
            <input
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="w-full rounded-xl bg-inset border border-line px-3 py-2 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">
              {t('Time', 'Время', 'Час')}
            </label>
            <SoftTimeSelect
              value={scheduledTime}
              onChange={setScheduledTime}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted">
              {t('Repeat', 'Повтор', 'Повтор')}
            </label>
            <SoftSelect<RecurrenceRule>
              value={recurrenceRule}
              onChange={setRecurrenceRule}
              options={[
                { value: 'none', label: t('Does not repeat', 'Без повтора', 'Без повтору') },
                { value: 'daily', label: t('Daily', 'Ежедневно', 'Щодня') },
                { value: 'weekly', label: t('Weekly', 'Еженедельно', 'Щотижня') },
                { value: 'monthly', label: t('Monthly', 'Ежемесячно', 'Щомісяця') },
                { value: 'yearly', label: t('Yearly', 'Ежегодно', 'Щороку') },
              ]}
            />
          </div>
          {recurrenceRule !== 'none' && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted">
                {t('Repeat until', 'Повторять до', 'Повторювати до')}
              </label>
              <input
                type="date"
                value={recurrenceEndDate}
                onChange={(e) => setRecurrenceEndDate(e.target.value)}
                className="w-full rounded-xl bg-inset border border-line px-3 py-2 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            </div>
          )}
        </div>

        {/* Tags */}
        <div className="space-y-2 pt-1 border-t border-line/60">
          <label className="text-[11px] font-medium text-muted block">
            {t('Tags', 'Теги', 'Теги')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {tagsList.map((tg) => {
              const active = selectedTagIds.includes(tg.id);
              return (
                <button
                  key={tg.id}
                  type="button"
                  onClick={() => handleToggleTag(tg.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                    active
                      ? 'bg-accent/20 border-accent/60 text-accent-ink'
                      : 'bg-inset border-line text-muted hover:text-ink'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: tg.color }} />
                  #{tg.name}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateTag();
                }
              }}
              placeholder={t('+ New tag name...', '+ Новый тег...', '+ Новий тег...')}
              className="flex-1 rounded-xl bg-inset border border-line px-3 py-1.5 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
            <button
              type="button"
              disabled={!newTagName.trim()}
              onClick={() => void handleCreateTag()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('Add', 'Добавить', 'Додати')}
            </button>
          </div>
        </div>

        {/* Reminders */}
        <div className="space-y-2 pt-1 border-t border-line/60">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
            <Bell className="w-3.5 h-3.5" />
            {t('Reminders', 'Напоминания', 'Нагадування')}
          </div>
          {reminders.length > 0 && (
            <ul className="space-y-1.5">
              {reminders.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-inset border border-line px-3 py-1.5 text-xs"
                >
                  <span className="text-ink truncate">
                    {r.offset_value}{' '}
                    {r.offset_unit === 'minutes'
                      ? t('min before', 'мин. до', 'хв. до')
                      : r.offset_unit === 'hours'
                      ? t('h before', 'ч. до', 'год. до')
                      : t('d before', 'дн. до', 'дн. до')}{' '}
                    <span className="text-muted">· {format(new Date(r.trigger_at), 'dd MMM HH:mm')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteReminder(r.id)}
                    aria-label={t('Remove reminder', 'Удалить напоминание', 'Видалити нагадування')}
                    className="text-muted hover:text-danger"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={365}
              value={remOffset}
              onChange={(e) => setRemOffset(e.target.value)}
              className="w-16 rounded-xl bg-inset border border-line px-2.5 py-1.5 text-xs text-ink outline-none"
            />
            <div className="flex-1">
              <SoftSelect<ReminderOffsetUnit>
                variant="compact"
                value={remUnit}
                onChange={setRemUnit}
                options={[
                  { value: 'minutes', label: t('minutes before', 'мин. до события', 'хв. до події') },
                  { value: 'hours', label: t('hours before', 'ч. до события', 'год. до події') },
                  { value: 'days', label: t('days before', 'дн. до события', 'дн. до події') },
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleAddReminder()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/60"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('Add', 'Добавить', 'Додати')}
            </button>
          </div>
        </div>

        {/* Attachments */}
        {task && (
          <div className="pt-1 border-t border-line/60">
            <AttachmentsSection entityType="task" entityId={task.id} />
          </div>
        )}
      </div>
    </SoftModal>
  );
};
