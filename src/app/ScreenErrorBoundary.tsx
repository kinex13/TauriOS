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
          {tr(
            locale,
            'Could not open this section',
            'Не удалось открыть раздел',
            'Не вдалося відкрити розділ'
          )}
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

interface WidgetErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
  className?: string;
}

/**
 * Granular error boundary for individual charts, feeds, and bank/messenger connectors.
 * Isolates a widget render/parse error so it never crashes an entire page.
 */
export class WidgetErrorBoundary extends React.Component<WidgetErrorBoundaryProps, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    const locale = loadStoredLocale();

    return (
      <div
        role="alert"
        className={`bento-inner p-4 flex flex-col items-center justify-center text-center gap-2 min-h-[120px] ${
          this.props.className ?? ''
        }`}
      >
        <AlertCircle className="w-5 h-5 text-warn" aria-hidden="true" />
        <div className="text-xs font-medium text-ink">
          {this.props.title ??
            tr(
              locale,
              'Widget temporarily unavailable',
              'Виджет временно недоступен',
              'Віджет тимчасово недоступний'
            )}
        </div>
        <p className="text-[11px] text-muted max-w-xs break-words line-clamp-2">{this.state.error.message}</p>
        <button
          type="button"
          onClick={this.handleReset}
          className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-card border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          {tr(locale, 'Retry widget', 'Перезагрузить блок', 'Перезавантажити блок')}
        </button>
      </div>
    );
  }
}
