import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePreferences } from '../../app/LifeOSContext';
import { tr } from '../../app/i18n';
import { isTauriRuntime } from '../../db/client';
import { attachmentService } from '../../services/AttachmentService';
import {
  Attachment,
  AttachmentEntityType,
  AttachmentUploadStatus,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../../types/attachments';

export interface AttachmentsSectionProps {
  entityType: AttachmentEntityType;
  entityId: string;
  compact?: boolean;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
}

function isImageMime(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

function renderFileTypeIcon(mimeType: string, className = 'w-4 h-4') {
  const lower = mimeType.toLowerCase();
  if (lower.startsWith('image/')) return <FileImage className={className} />;
  if (lower.startsWith('video/')) return <FileVideo className={className} />;
  if (lower.startsWith('audio/')) return <FileAudio className={className} />;
  if (
    lower.includes('spreadsheet') ||
    lower.includes('excel') ||
    lower === 'text/csv'
  ) {
    return <FileSpreadsheet className={className} />;
  }
  if (
    lower.includes('zip') ||
    lower.includes('tar') ||
    lower.includes('gzip') ||
    lower.includes('rar') ||
    lower.includes('7z')
  ) {
    return <FileArchive className={className} />;
  }
  if (
    lower.startsWith('text/') ||
    lower.includes('pdf') ||
    lower.includes('word') ||
    lower.includes('document') ||
    lower.includes('json')
  ) {
    return <FileText className={className} />;
  }
  return <FileIcon className={className} />;
}

export const AttachmentsSection: React.FC<AttachmentsSectionProps> = ({
  entityType,
  entityId,
  compact = false,
}) => {
  const { locale } = usePreferences();
  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const previewAttemptedRef = useRef<Set<string>>(new Set());

  const loadAttachments = useCallback(async () => {
    if (!entityId) {
      setAttachments([]);
      return;
    }
    setLoading(true);
    try {
      const items = await attachmentService.listByEntity(entityType, entityId);
      setAttachments(items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not load attachments.',
              'Не удалось загрузить вложения.',
              'Не вдалося завантажити вкладення.'
            )
      );
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId, t]);

  useEffect(() => {
    setError(null);
    setPreviews({});
    previewAttemptedRef.current.clear();
    void loadAttachments();
  }, [loadAttachments]);

  // Load inline thumbnail previews for image attachments
  useEffect(() => {
    const imageItems = attachments.filter(
      (att) => isImageMime(att.mime_type) && !previewAttemptedRef.current.has(att.id)
    );
    if (imageItems.length === 0) return;

    let cancelled = false;
    for (const att of imageItems) {
      previewAttemptedRef.current.add(att.id);
      void attachmentService
        .getPreviewDataUrl(att)
        .then((dataUrl) => {
          if (cancelled || !dataUrl) return;
          setPreviews((prev) =>
            prev[att.id] ? prev : { ...prev, [att.id]: dataUrl }
          );
        })
        .catch(() => {
          // Fallback to generic image icon when preview is unavailable
        });
    }

    return () => {
      cancelled = true;
    };
  }, [attachments]);

  const validateFileSize = useCallback(
    (file: File): string | null => {
      if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
        return t(
          `"${file.name}" exceeds the 25 MB attachment size limit.`,
          `Файл «${file.name}» превышает лимит размера вложения 25 МБ.`,
          `Файл «${file.name}» перевищує ліміт розміру вкладення 25 МБ.`
        );
      }
      return null;
    },
    [t]
  );

  const handleFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0 || !entityId) return;

      setError(null);
      const errors: string[] = [];
      const validFiles: File[] = [];

      for (const file of files) {
        const sizeError = validateFileSize(file);
        if (sizeError) {
          errors.push(sizeError);
        } else {
          validFiles.push(file);
        }
      }

      if (validFiles.length === 0) {
        if (errors.length > 0) setError(errors.join(' '));
        return;
      }

      setUploading(true);
      try {
        for (const file of validFiles) {
          try {
            await attachmentService.attachFromFile(entityType, entityId, file);
          } catch (err) {
            errors.push(
              err instanceof Error
                ? err.message
                : t(
                    `Could not attach "${file.name}".`,
                    `Не удалось прикрепить «${file.name}».`,
                    `Не вдалося прикріпити «${file.name}».`
                  )
            );
          }
        }
        await loadAttachments();
        if (errors.length > 0) {
          setError(errors.join(' '));
        }
      } finally {
        setUploading(false);
      }
    },
    [entityId, entityType, loadAttachments, t, validateFileSize]
  );

  const handlePickClick = async () => {
    if (uploading || !entityId) return;
    setError(null);

    if (isTauriRuntime()) {
      setUploading(true);
      try {
        await attachmentService.attachFromDialog(entityType, entityId);
        await loadAttachments();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : t(
                'Could not attach file.',
                'Не удалось прикрепить файл.',
                'Не вдалося прикріпити файл.'
              )
        );
      } finally {
        setUploading(false);
      }
      return;
    }

    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void handleFiles(files);
    }
    e.target.value = '';
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleOpen = async (att: Attachment) => {
    if (openingId) return;
    setError(null);
    setOpeningId(att.id);
    try {
      await attachmentService.openAttachment(att);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not open attachment.',
              'Не удалось открыть вложение.',
              'Не вдалося відкрити вкладення.'
            )
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleDelete = async (att: Attachment) => {
    if (deletingId) return;
    setError(null);
    setDeletingId(att.id);
    try {
      await attachmentService.deleteAttachment(att.id);
      setAttachments((prev) => prev.filter((item) => item.id !== att.id));
      setPreviews((prev) => {
        if (!prev[att.id]) return prev;
        const next = { ...prev };
        delete next[att.id];
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not delete attachment.',
              'Не удалось удалить вложение.',
              'Не вдалося видалити вкладення.'
            )
      );
    } finally {
      setDeletingId(null);
    }
  };

  const renderStatusBadge = (status: AttachmentUploadStatus) => {
    if (status === 'uploaded') {
      return (
        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-accent/15 border border-accent/40 text-[10px] font-medium text-accent-ink shrink-0"
          title={t('Synced to Drive', 'Загружено на Диск', 'Завантажено на Диск')}
        >
          <CheckCircle2 className="w-2.5 h-2.5" />
          {!compact && t('Uploaded', 'Загружено', 'Завантажено')}
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-danger/10 border border-danger/35 text-[10px] font-medium text-danger shrink-0"
          title={t('Upload error', 'Ошибка загрузки', 'Помилка завантаження')}
        >
          <AlertCircle className="w-2.5 h-2.5" />
          {!compact && t('Error', 'Ошибка', 'Помилка')}
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-warn/15 border border-warn/40 text-[10px] font-medium text-warn shrink-0"
        title={t('Pending upload', 'Ожидает загрузки', 'Очікує завантаження')}
      >
        <Clock className="w-2.5 h-2.5" />
        {!compact && t('Pending', 'Ожидает', 'Очікує')}
      </span>
    );
  };

  return (
    <div
      className={compact ? 'space-y-1.5' : 'space-y-2.5'}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
          <Paperclip className="w-3.5 h-3.5" />
          <span>{t('Attachments', 'Вложения', 'Вкладення')}</span>
          {attachments.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-inset border border-line text-[10px] text-ink tabular-nums">
              {attachments.length}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={uploading || !entityId}
          onClick={() => void handlePickClick()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent/60 transition-colors disabled:opacity-50"
        >
          {uploading ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Upload className="w-3 h-3 text-muted" />
          )}
          {uploading
            ? t('Attaching…', 'Добавление…', 'Додавання…')
            : t('Add file', 'Добавить файл', 'Додати файл')}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger"
        >
          {error}
        </div>
      )}

      {/* Dropzone */}
      <div
        role="region"
        aria-label={t('Attachment dropzone', 'Зона перетаскивания файлов', 'Зона перетягування файлів')}
        className={`rounded-xl border border-dashed transition-colors ${
          dragOver
            ? 'border-accent bg-accent/10 text-accent-ink'
            : 'border-line bg-inset/60 text-muted'
        } ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'}`}
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate">
            {dragOver
              ? t('Drop files here to attach', 'Отпустите файлы для прикрепления', 'Відпустіть файли для прикріплення')
              : t(
                  'Drop files here or click Add file (max 25 MB)',
                  'Перетащите файлы сюда или нажмите «Добавить файл» (до 25 МБ)',
                  'Перетягніть файли сюди або натисніть «Додати файл» (до 25 МБ)'
                )}
          </span>
        </div>
      </div>

      {/* Attachment list */}
      {loading && attachments.length === 0 ? (
        <div className="flex items-center gap-1.5 text-[11px] text-muted py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{t('Loading attachments…', 'Загрузка вложений…', 'Завантаження вкладень…')}</span>
        </div>
      ) : attachments.length > 0 ? (
        <ul
          className={`space-y-1.5 ${
            compact ? 'max-h-36 overflow-y-auto pr-0.5' : ''
          }`}
        >
          {attachments.map((att) => {
            const previewUrl = previews[att.id];
            const isImg = isImageMime(att.mime_type);
            const isDeleting = deletingId === att.id;
            const isOpening = openingId === att.id;

            return (
              <li
                key={att.id}
                className={`flex items-center justify-between gap-2 rounded-xl bg-inset border border-line ${
                  compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {isImg && previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={att.file_name}
                      className={`${
                        compact ? 'w-7 h-7' : 'w-9 h-9'
                      } rounded-lg object-cover border border-line shrink-0 bg-card`}
                    />
                  ) : (
                    <div
                      className={`${
                        compact ? 'w-7 h-7' : 'w-9 h-9'
                      } rounded-lg bg-card border border-line flex items-center justify-center text-muted shrink-0`}
                    >
                      {renderFileTypeIcon(att.mime_type, compact ? 'w-3.5 h-3.5' : 'w-4 h-4')}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p
                      className="text-xs font-medium text-ink truncate"
                      title={att.file_name}
                    >
                      {att.file_name}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10.5px] text-muted tabular-nums">
                        {formatFileSize(att.size_bytes)}
                      </span>
                      {renderStatusBadge(att.upload_status)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isOpening || isDeleting}
                    onClick={() => void handleOpen(att)}
                    aria-label={t('Open attachment', 'Открыть вложение', 'Відкрити вкладення')}
                    title={t('Open', 'Открыть', 'Відкрити')}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-muted hover:bg-card hover:text-ink transition-colors disabled:opacity-40"
                  >
                    {isOpening ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isDeleting || isOpening}
                    onClick={() => void handleDelete(att)}
                    aria-label={t('Delete attachment', 'Удалить вложение', 'Видалити вкладення')}
                    title={t('Delete', 'Удалить', 'Видалити')}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-muted hover:bg-danger/10 hover:text-danger transition-colors disabled:opacity-40"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
};
