export type Failure = { operation: string; code: string; messageKey: string; retryable: boolean };
export type Operation = { status: 'idle' | 'loading' | 'success' } | { status: 'error'; error: Failure };
export function failure(operation: string, cause: unknown): Failure {
  const denied = cause instanceof Error && cause.name === 'NotAllowedError';
  return {
    operation,
    code: denied ? 'denied' : 'failed',
    messageKey: denied ? 'permissionDenied' : 'retry',
    retryable: !denied,
  };
}
export class LatestOperation {
  private version = 0;
  cancel() {
    this.version++;
  }
  async run<T>(
    operation: string,
    task: () => Promise<T>,
    commit: (value: T) => void,
    update: (state: Operation) => void
  ) {
    const id = ++this.version;
    update({ status: 'loading' });
    try {
      const result = await task();
      if (id !== this.version) return;
      commit(result);
      if (id === this.version) update({ status: 'success' });
    } catch (e) {
      if (id === this.version)
        update(
          e instanceof Error && e.name === 'AbortError'
            ? { status: 'idle' }
            : { status: 'error', error: failure(operation, e) }
        );
    }
  }
}
export async function afterSaving<T>(
  current: string | undefined,
  save: (id: string) => Promise<boolean>,
  next: () => T
) {
  if (current && !(await save(current))) throw Error('Save failed');
  return next();
}
export function subscribeUntilDisposed(start: () => Promise<() => void>, report: (error: Failure) => void) {
  let disposed = false,
    stop: (() => void) | undefined;
  void start()
    .then((fn) => {
      if (disposed) fn();
      else stop = fn;
    })
    .catch((e) => {
      if (!disposed) report(failure('listen', e));
    });
  return () => {
    if (disposed) return;
    disposed = true;
    stop?.();
  };
}
export function poll(ms: number, task: () => Promise<unknown>, report: (e: Failure) => void) {
  let active = true,
    busy = false;
  const timer = setInterval(async () => {
    if (!active || busy) return;
    busy = true;
    try {
      await task();
    } catch (e) {
      if (active) report(failure('poll', e));
    } finally {
      busy = false;
    }
  }, ms);
  return () => {
    active = false;
    clearInterval(timer);
  };
}
