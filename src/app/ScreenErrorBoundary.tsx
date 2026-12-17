import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { loadStoredLocale, tr } from './i18n';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class ScreenErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const locale = loadStoredLocale();

    return (
      <section role="alert" className="mx-auto my-12 max-w-lg bento-card p-8 text-center">
        <AlertCircle size={30} className="mx-auto mb-4 text-warn" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-ink">
          {tr(locale, 'Could not open this section', 'Не удалось открыть раздел', 'Не вдалося відкрити розділ')}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {tr(
            locale,
            'You can switch to another section or reload the app.',
            'Можно перейти в другой раздел или перезапустить приложение.',
            'Можна перейти до іншого розділу або перезапустити додаток.'
          )}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-canvas hover:opacity-90"
        >
          <RotateCcw size={16} aria-hidden="true" />
          {tr(locale, 'Reload app', 'Перезапустить приложение', 'Перезапустити додаток')}
        </button>
        <details className="mt-5 text-left text-xs text-muted">
          <summary className="cursor-pointer py-2">
            {tr(locale, 'Error details', 'Подробности ошибки', 'Деталі помилки')}
          </summary>
          <p className="mt-2 break-words rounded-xl bg-inset p-3">{this.state.error.message}</p>
        </details>
      </section>
    );
  }
}
