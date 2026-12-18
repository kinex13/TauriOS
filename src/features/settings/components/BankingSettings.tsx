import React, { useMemo } from 'react';
import { Cloud } from 'lucide-react';
import { tr } from '../../../app/i18n';
import { WidgetErrorBoundary } from '../../../app/ScreenErrorBoundary';
import { BentoCard } from '../../../components/bento/BentoCard';
import { useUIStore } from '../../../stores';
import { CustomBanksCard } from './banking/CustomBanksPanel';
import {
  MonobankAccountsCard,
  MonobankConnectionCard,
  useMonobankSettingsController,
} from './banking/MonobankPanel';
import {
  PrivatBankAccountsCard,
  PrivatBankConnectionCard,
  usePrivatBankSettingsController,
} from './banking/PrivatBankPanel';

interface BankingSettingsProps {
  disabled: boolean;
  runAction: (action: () => Promise<void>) => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string | null) => void;
  onClearStatus: () => void;
  onCustomBanksCountChange?: (count: number) => void;
}

export const BankingSettings: React.FC<BankingSettingsProps> = ({
  disabled,
  runAction,
  onNotify,
  onError,
  onClearStatus,
  onCustomBanksCountChange,
}) => {
  const locale = useUIStore((s) => s.locale);
  const callbacks = useMemo(
    () => ({ onNotify, onError, onClearStatus }),
    [onNotify, onError, onClearStatus]
  );

  const monoCtrl = useMonobankSettingsController(callbacks);
  const pbCtrl = usePrivatBankSettingsController(callbacks);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* LEFT COLUMN: API Connections & Other Banks */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <WidgetErrorBoundary title="Monobank API">
          <MonobankConnectionCard ctrl={monoCtrl} />
        </WidgetErrorBoundary>

        <WidgetErrorBoundary title="PrivatBank API">
          <PrivatBankConnectionCard ctrl={pbCtrl} />
        </WidgetErrorBoundary>

        <WidgetErrorBoundary title={tr(locale, 'Other Banks', 'Другие банки', 'Інші банки')}>
          <CustomBanksCard
            disabled={disabled}
            runAction={runAction}
            onNotify={onNotify}
            onError={onError}
            onCustomBanksCountChange={onCustomBanksCountChange}
          />
        </WidgetErrorBoundary>

        <BentoCard className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
              <Cloud className="w-4 h-4 text-accent-ink" />
              <span>{tr(locale, 'Cloud Sync', 'Облачная синхронизация', 'Хмарна синхронізація')}</span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-inset border border-line text-muted">
              Roadmap
            </span>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            {tr(
              locale,
              'SQLite is cloud-ready (UUID v4, soft deletes, sync_status). Automatic multi-device sync is planned next.',
              'База SQLite уже готова к облаку (UUID v4, мягкое удаление, sync_status). Автоматическая синхронизация появится позже.',
              'База SQLite вже готова до хмари (UUID v4, м’яке видалення, sync_status). Автоматична синхронізація з’явиться пізніше.'
            )}
          </p>
        </BentoCard>
      </div>

      {/* RIGHT COLUMN: Monobank Active Accounts + PrivatBank Active Accounts */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        <WidgetErrorBoundary title={tr(locale, 'Monobank Accounts', 'Счета Monobank', 'Рахунки Monobank')}>
          <MonobankAccountsCard ctrl={monoCtrl} />
        </WidgetErrorBoundary>

        <WidgetErrorBoundary title={tr(locale, 'PrivatBank Accounts', 'Счета PrivatBank', 'Рахунки PrivatBank')}>
          <PrivatBankAccountsCard ctrl={pbCtrl} />
        </WidgetErrorBoundary>
      </div>
    </div>
  );
};
