import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { CreateTaskInput, Tag, TaskPriority, TaskStatus } from '../../types/tasks';
import { JournalSource } from './journalSource';

export const PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочно' };
export const STATUS_LABELS: Record<TaskStatus, string> = { todo: 'К выполнению', in_progress: 'В процессе', done: 'Готово', deferred: 'Перенесено' };

interface Props { date: string; status: TaskStatus; tags: Tag[]; source: JournalSource; onCreated: () => Promise<void>; onTagsChanged: (tags: Tag[]) => void; onClose: () => void }
export function TaskComposer({ date, status, tags, source, onCreated, onTagsChanged, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskDate, setTaskDate] = useState(date);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [time, setTime] = useState('');
  const [reminder, setReminder] = useState('none');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => { element?.close(); }; }, []);

  const addTag = async () => {
    if (!newTag.trim() || addingTag) return;
    setAddingTag(true); setError('');
    try { const tag = await source.createTag(newTag.trim(), '#7c6ad7'); onTagsChanged(tags.some((item) => item.id === tag.id) ? tags : [...tags, tag]); setTagIds((ids) => [...new Set([...ids, tag.id])]); setNewTag(''); }
    catch { setError('Не удалось создать тег. Попробуйте ещё раз.'); }
    finally { setAddingTag(false); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || submitting.current || created) return;
    submitting.current = true; setBusy(true); setError('');
    const offsets: Record<string, CreateTaskInput['reminder']> = { none: null, '15m': { offset_value: 15, offset_unit: 'minutes' }, '1h': { offset_value: 1, offset_unit: 'hours' }, '1d': { offset_value: 1, offset_unit: 'days' } };
    try {
      await source.create({ title: title.trim(), description: description.trim() || null, status, scheduled_date: taskDate, scheduled_time: time || null, priority, tag_ids: tagIds, reminder: offsets[reminder] });
      setCreated(true);
      await onCreated(); onClose();
    } catch { setError('Не удалось завершить сохранение. Закройте форму и проверьте список перед повтором: задача могла сохраниться частично.'); setCreated(true); }
    finally { setBusy(false); submitting.current = false; }
  };
  return <dialog ref={dialog} className="task-dialog" aria-labelledby="task-dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy && !addingTag) onClose(); }}>
    <form onSubmit={submit}>
      <div className="dialog-heading"><div><span className="eyebrow">ОСВОБОДИТЕ МЕСТО В ГОЛОВЕ</span><h2 id="task-dialog-title">Новая задача</h2></div><button type="button" className="icon-button" aria-label="Закрыть форму" disabled={busy || addingTag} onClick={onClose}><X size={20} /></button></div>
      {error && <p role="alert" className="error-message">{error}</p>}
      <label className="field">Что нужно сделать?<input autoFocus required maxLength={300} placeholder="Например, подготовить план на неделю" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="field">Описание <span className="optional">необязательно</span><textarea rows={2} placeholder="Детали, которые важно не забыть" value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="form-grid"><label className="field">Дата<input required type="date" value={taskDate} onChange={(event) => setTaskDate(event.target.value)} /></label><label className="field">Время<input type="time" value={time} onChange={(event) => { setTime(event.target.value); if (!event.target.value) setReminder('none'); }} /></label></div>
      <div className="form-grid"><label className="field">Приоритет<select value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>{Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="field">Напомнить<select disabled={!time} value={reminder} onChange={(event) => setReminder(event.target.value)}><option value="none">Без напоминания</option><option value="15m">За 15 минут</option><option value="1h">За час</option><option value="1d">За день</option></select>{!time && <small>Укажите время задачи</small>}</label></div>
      <fieldset className="tag-fieldset"><legend>Теги</legend><div className="tag-picker">{tags.map((tag) => <button type="button" aria-pressed={tagIds.includes(tag.id)} className={`tag-choice ${tagIds.includes(tag.id) ? 'selected' : ''}`} key={tag.id} onClick={() => setTagIds((ids) => ids.includes(tag.id) ? ids.filter((id) => id !== tag.id) : [...ids, tag.id])}><i style={{ background: tag.color }} />{tag.name}</button>)}</div><div className="new-tag"><input aria-label="Название нового тега" value={newTag} maxLength={40} onChange={(event) => setNewTag(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void addTag(); } }} placeholder="Новый тег" /><button type="button" className="text-button" disabled={!newTag.trim() || addingTag || busy} onClick={() => void addTag()}><Plus size={14} />Добавить тег</button></div></fieldset>
      <div className="dialog-actions"><button type="button" className="secondary-button" disabled={busy || addingTag} onClick={onClose}>{created ? 'Закрыть' : 'Отмена'}</button><button className="primary-button" disabled={!title.trim() || busy || addingTag || created} type="submit"><Plus size={17} />{busy ? 'Сохраняем…' : 'Создать задачу'}</button></div>
    </form>
  </dialog>;
}
