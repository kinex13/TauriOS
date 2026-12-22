import { useUIStore } from '../../stores/useUIStore';
import { tr } from '../i18n';
import { useEffect } from 'react';
import { isTauriRuntime } from '../../db/client';
import { syncOrchestrator } from '../../services/sync/SyncOrchestrator';
import { runStartupSync } from '../../services/StartupSync';
let dispatched = false;
export function useAutoSync(dataReady: boolean) {
  useEffect(() => {
    if (!dataReady || !isTauriRuntime()) return;
    syncOrchestrator.startPeriodicPull();
    const timer = window.setTimeout(() => {
      if (dispatched) return;
      dispatched = true;
      void runStartupSync().catch(() => {
        dispatched = false;
        const ui = useUIStore.getState();
        ui.setGlobalSyncState({
          globalSyncStatus: 'error',
          globalSyncError: tr(
            ui.locale,
            'Startup sync failed. Retry in Settings.',
            'Ошибка синхронизации. Повторите в настройках.',
            'Помилка синхронізації. Повторіть у налаштуваннях.'
          ),
        });
        console.error('startup.sync.failed');
      });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      syncOrchestrator.stopPeriodicPull();
    };
  }, [dataReady]);
}
