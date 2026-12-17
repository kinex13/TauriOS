import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  Building2,
  Check,
  Cloud,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  Globe,
  ImagePlus,
  Keyboard,
  KeyRound,
  Landmark,
  Layers,
  LoaderCircle,
  Mail,
  MessageCircle,
  Monitor,
  Moon,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Unplug,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { ThemeMode, useLifeOS } from '../../app/LifeOSContext';
import {
  BACKDROP_PRESETS,
  compressImageToDataUrl,
  GLASS_PRESETS,
  GlassLevel,
} from '../../app/backdrop';
import {
  DEFAULT_HOTKEYS,
  eventToCombo,
  formatCombo,
  HOTKEY_META,
  HotkeyActionId,
} from '../../app/hotkeys';
import { getIntlLocale, tr } from '../../app/i18n';
import { BentoCard } from '../../components/bento/BentoCard';
import { SoftModal } from '../../components/ui/SoftModal';
import { SoftSelect } from '../../components/ui/SoftSelect';
import { accountRepository } from '../../repositories/AccountRepository';
import { categoryRepository } from '../../repositories/CategoryRepository';
import { ruleRepository } from '../../repositories/RuleRepository';
import { analyticsService } from '../../services/AnalyticsService';
import { backupService } from '../../services/BackupService';
import { budgetService, MonthlyBudgetConfig } from '../../services/BudgetService';
import { currencyService, SUPPORTED_DISPLAY_CURRENCIES } from '../../services/CurrencyService';
import { MonthlyBudgetModal } from '../finance/MonthlyBudgetModal';
import {
  BANK_QUICK_TEMPLATES,
  BankQuickTemplate,
  CustomBankEntry,
  CustomBankMode,
  customBanksService,
} from '../../services/banking/CustomBanksService';
import {
  monobankSyncService,
  SyncDaysOption,
} from '../../services/banking/MonobankSyncService';
import { privatBankSyncService } from '../../services/banking/PrivatBankSyncService';
import {
  MessengerChannel,
  messengerSyncService,
  SyncIntervalMinutes,
} from '../../services/messaging/MessengerSyncService';
import { MonthlySummary } from '../../types/analytics';
import {
  AccountWithBalance,
  CategorizationRule,
  Category,
  CategoryType,
  RuleMatchType,
} from '../../types/finance';

const StatementImportModal = lazy(() =>
  import('../finance/StatementImportModal').then((m) => ({ default: m.StatementImportModal }))
);

type SettingsTab = 'profile' | 'banks' | 'sync' | 'categories' | 'hotkeys';
type RuleSortBy = 'keyword' | 'category';

export const SettingsPage: React.FC = () => {
  const {
    locale,
    setLocale,
    userName,
    setUserName,
    theme,
    themeMode,
    setThemeMode,
    backdrop,
    updateBackdrop,
    displayCurrency,
    setDisplayCurrency,
    fxRates,
    fxLoading,
    refreshFxRates,
    hotkeys,
    setHotkeysEnabled,
    updateHotkey,
    resetHotkeys,
    setIsRecordingHotkey,
    monobank,
    refreshMonobankState,
    cancelMonobankSync,
    triggerMonobankSync,
    privatbank,
    refreshPrivatBankState,
    cancelPrivatBankSync,
    triggerPrivatBankSync,
    pendingIntent,
    consumeIntent,
    messengersState,
    messengersSyncing,
    refreshMessengersState,
    syncMessengers,
    clearMessengerMessages,
    pushTestMessengerMessage,
    bumpRevision,
    revision,
  } = useLifeOS();

  const t = useCallback(
    (en: string, ruText: string, ukText: string) => tr(locale, en, ruText, ukText),
    [locale]
  );
  const intlLoc = getIntlLocale(locale);

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [rules, setRules] = useState<CategorizationRule[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [budgetConfig, setBudgetConfig] = useState<MonthlyBudgetConfig>({
    defaultLimit: null,
    monthOverrides: {},
  });
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [dbPath, setDbPath] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const actionRunning = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Monobank state
  const [monoTokenInput, setMonoTokenInput] = useState(() => monobankSyncService.getToken());
  const [showMonoToken, setShowMonoToken] = useState(false);
  const [monoMeta, setMonoMeta] = useState(() => monobankSyncService.getState().meta);
  const [monoBusy, setMonoBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // PrivatBank state
  const [pbTokenInput, setPbTokenInput] = useState(() => privatBankSyncService.getToken());
  const [pbIbanInput, setPbIbanInput] = useState(() => privatBankSyncService.getState().meta.optionalIban);
  const [showPbToken, setShowPbToken] = useState(false);
  const [pbMeta, setPbMeta] = useState(() => privatBankSyncService.getState().meta);
  const [pbBusy, setPbBusy] = useState(false);

  // Custom / Other banks state
  const [customBanks, setCustomBanks] = useState<CustomBankEntry[]>(() => customBanksService.list());
  const [showAddBankModal, setShowAddBankModal] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBankMode, setNewBankMode] = useState<CustomBankMode>('manual');
  const [newBankCurrency, setNewBankCurrency] = useState('UAH');
  const [newBankUrl, setNewBankUrl] = useState('');
  const [newBankHeader, setNewBankHeader] = useState('Authorization');
  const [newBankToken, setNewBankToken] = useState('');
  const [newBankCreateWallet, setNewBankCreateWallet] = useState(true);
  const [pingingBankId, setPingingBankId] = useState<string | null>(null);

  // Hotkey recording state
  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null);

  // Messengers & Mail Sync state
  const [msgSecrets, setMsgSecrets] = useState(() => messengerSyncService.getSecrets());
  const [showMsgSecrets, setShowMsgSecrets] = useState<Record<MessengerChannel, boolean>>({
    telegram: false,
    whatsapp: false,
    signal: false,
    gmail: false,
  });
  const [syncingChannel, setSyncingChannel] = useState<MessengerChannel | null>(null);

  // Category & rule filters
  const [catSearch, setCatSearch] = useState('');
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleSort, setRuleSort] = useState<RuleSortBy>('keyword');

  // New Category form
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catColor, setCatColor] = useState('#7CBE8E');
  const [catLimit, setCatLimit] = useState('');

  // New Rule form
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleCategoryId, setRuleCategoryId] = useState('');

  // Edit Category modal
  const [editCat, setEditCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<CategoryType>('expense');
  const [editCatColor, setEditCatColor] = useState('#7CBE8E');
  const [editCatLimit, setEditCatLimit] = useState('');

  // Edit Rule modal
  const [editRule, setEditRule] = useState<CategorizationRule | null>(null);
  const [editRuleKeyword, setEditRuleKeyword] = useState('');
  const [editRuleMatchType, setEditRuleMatchType] = useState<RuleMatchType>('contains');
  const [editRuleCategoryId, setEditRuleCategoryId] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'category' | 'rule' | 'custom_bank';
    id: string;
    name: string;
  } | null>(null);

  const disabled = busy || loading || loadError !== null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
      setIsRecordingHotkey(false);
    };
  }, [setIsRecordingHotkey]);

  useEffect(() => {
    if (pendingIntent === 'open-monobank-settings' || pendingIntent === 'open-banks-settings') {
      setActiveTab('banks');
      consumeIntent();
    } else if (pendingIntent === 'open-sync-settings') {
      setActiveTab('sync');
      consumeIntent();
    }
  }, [pendingIntent, consumeIntent]);

  // Capture keystrokes while recording a custom shortcut
  useEffect(() => {
    setIsRecordingHotkey(recordingId !== null);
    if (!recordingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        return;
      }
      const combo = eventToCombo(e);
      if (!combo) return;

      const conflict = (Object.entries(hotkeys.bindings) as [HotkeyActionId, string][]).find(
        ([id, existing]) => id !== recordingId && existing.toLowerCase() === combo.toLowerCase()
      );
      if (conflict) {
        const previousCombo = hotkeys.bindings[recordingId];
        updateHotkey(conflict[0], previousCombo);
      }
      updateHotkey(recordingId, combo);
      setRecordingId(null);
      setStatusMsg(
        `${t('Shortcut updated:', 'Клавиша обновлена:', 'Клавішу оновлено:')} ${formatCombo(combo)}`
      );
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      setIsRecordingHotkey(false);
    };
  }, [recordingId, hotkeys.bindings, updateHotkey, setIsRecordingHotkey, t]);

  const nextChunkAt = monobank.progress?.nextChunkAt ?? 0;
  const effectiveCooldownUntil = Math.max(monobank.cooldownUntil, monoMeta.cooldownUntil, nextChunkAt);
  const cooldownSec = Math.max(0, Math.ceil((effectiveCooldownUntil - nowTick) / 1000));
  const nextChunkSec = Math.max(0, Math.ceil((nextChunkAt - nowTick) / 1000));

  useEffect(() => {
    if (effectiveCooldownUntil <= Date.now()) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= effectiveCooldownUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [effectiveCooldownUntil]);

  const loadAll = useCallback(async () => {
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError(null);
    try {
      const currentMonth = format(new Date(), 'yyyy-MM');
      const [cats, accs, rls, path, monthly, cfg] = await Promise.all([
        categoryRepository.findAllActive('type ASC, name ASC'),
        accountRepository.findAllWithBalances(),
        ruleRepository.findAllOrdered(),
        backupService.getDatabasePath(),
        analyticsService.getMonthlySummary(currentMonth, 'UAH', locale),
        budgetService.getConfig(),
      ]);
      if (!mounted.current || request !== requestVersion.current) return;
      setCategories(cats);
      setAccounts(accs);
      setRules(rls);
      setDbPath(path);
      setSummary(monthly);
      setBudgetConfig(cfg);
      setRuleCategoryId((selected) =>
        cats.some((cat) => cat.id === selected) ? selected : cats[0]?.id ?? ''
      );
    } catch (error) {
      if (mounted.current && request === requestVersion.current) {
        setLoadError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (mounted.current && request === requestVersion.current) setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, revision]);

  const notify = (msg: string) => {
    if (mounted.current) setStatusMsg(msg);
  };

  const runAction = async (action: () => Promise<void>) => {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setActionError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      actionRunning.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const handleUploadBackdrop = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActionError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updateBackdrop({ preset: 'custom', customImage: dataUrl });
      notify(t('Custom backdrop updated.', 'Фоновое изображение обновлено.', 'Фонове зображення оновлено.'));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  // Monobank handlers
  const handleConnectMonobank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (monoBusy) return;
    setMonoBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      const nextMeta = await monobankSyncService.saveTokenAndConnect(monoTokenInput);
      if (!mounted.current) return;
      setMonoMeta(nextMeta);
      refreshMonobankState();
      notify(
        `${t('Monobank connected:', 'Monobank подключён:', 'Monobank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
      );
    } catch (err) {
      if (mounted.current) {
        setMonoMeta(monobankSyncService.getState().meta);
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mounted.current) setMonoBusy(false);
    }
  };

  const handleDisconnectMonobank = () => {
    monobankSyncService.disconnect();
    setMonoTokenInput('');
    setMonoMeta(monobankSyncService.getState().meta);
    refreshMonobankState();
    setActionError(null);
    notify(
      t(
        'Monobank token removed. Local transactions preserved.',
        'Токен Monobank удалён. Локальные операции сохранены.',
        'Токен Monobank видалено. Локальні операції збережено.'
      )
    );
  };

  const handleSyncMonobank = async (accountId?: string) => {
    if (monoBusy || monobank.syncing) return;
    setMonoBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      const res = await triggerMonobankSync(accountId);
      if (!mounted.current) return;
      setMonoMeta(monobankSyncService.getState().meta);
      if (res) {
        if (res.rateLimited) setActionError(res.message);
        else notify(res.message);
      }
    } catch (err) {
      if (mounted.current) {
        setMonoMeta(monobankSyncService.getState().meta);
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mounted.current) setMonoBusy(false);
    }
  };

  const toggleMonoAccountSelection = (externalId: string) => {
    const exists = monoMeta.selectedAccountIds.includes(externalId);
    const nextIds = exists
      ? monoMeta.selectedAccountIds.filter((id) => id !== externalId)
      : [...monoMeta.selectedAccountIds, externalId];
    setMonoMeta(monobankSyncService.setSelectedAccountIds(nextIds));
  };

  // PrivatBank handlers
  const handleConnectPrivatBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pbBusy) return;
    setPbBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      const nextMeta = await privatBankSyncService.saveTokenAndConnect(pbTokenInput, pbIbanInput);
      if (!mounted.current) return;
      setPbMeta(nextMeta);
      refreshPrivatBankState();
      notify(
        `${t('PrivatBank connected:', 'PrivatBank подключён:', 'PrivatBank підключено:')} ${nextMeta.clientName} (${nextMeta.accounts.length})`
      );
    } catch (err) {
      if (mounted.current) {
        setPbMeta(privatBankSyncService.getState().meta);
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mounted.current) setPbBusy(false);
    }
  };

  const handleDisconnectPrivatBank = () => {
    privatBankSyncService.disconnect();
    setPbTokenInput('');
    setPbIbanInput('');
    setPbMeta(privatBankSyncService.getState().meta);
    refreshPrivatBankState();
    setActionError(null);
    notify(
      t(
        'PrivatBank token removed. Local transactions preserved.',
        'Токен PrivatBank удалён. Локальные операции сохранены.',
        'Токен PrivatBank видалено. Локальні операції збережено.'
      )
    );
  };

  const handleSyncPrivatBank = async (iban?: string) => {
    if (pbBusy || privatbank.syncing) return;
    setPbBusy(true);
    setStatusMsg(null);
    setActionError(null);
    try {
      const res = await triggerPrivatBankSync(iban);
      if (!mounted.current) return;
      setPbMeta(privatBankSyncService.getState().meta);
      if (res) notify(res.message);
    } catch (err) {
      if (mounted.current) {
        setPbMeta(privatBankSyncService.getState().meta);
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mounted.current) setPbBusy(false);
    }
  };

  const togglePbAccountSelection = (externalId: string) => {
    const exists = pbMeta.selectedAccountIds.includes(externalId);
    const nextIds = exists
      ? pbMeta.selectedAccountIds.filter((id) => id !== externalId)
      : [...pbMeta.selectedAccountIds, externalId];
    setPbMeta(privatBankSyncService.setSelectedAccountIds(nextIds));
  };

  // Custom / Other banks handlers
  const openAddBankWithTemplate = (tpl?: BankQuickTemplate) => {
    setNewBankName(tpl?.name ?? '');
    setNewBankMode(tpl?.mode ?? 'manual');
    setNewBankCurrency(tpl?.currency ?? 'UAH');
    setNewBankUrl(tpl?.apiUrl ?? '');
    setNewBankHeader(tpl?.authHeader ?? 'Authorization');
    setNewBankToken('');
    setNewBankCreateWallet(true);
    setShowAddBankModal(true);
  };

  const handleCreateCustomBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim()) return;
    setActionError(null);
    const entry = customBanksService.add({
      name: newBankName.trim(),
      mode: newBankMode,
      currency: newBankCurrency,
      apiUrl: newBankMode === 'rest_api' ? newBankUrl.trim() || undefined : undefined,
      authHeader: newBankMode === 'rest_api' ? newBankHeader.trim() || 'Authorization' : undefined,
      apiToken: newBankMode === 'rest_api' ? newBankToken.trim() || undefined : undefined,
    });
    setCustomBanks(customBanksService.list());

    if (newBankCreateWallet) {
      try {
        await accountRepository.create({
          name: entry.name,
          type: 'bank_account',
          currency: entry.currency,
          initial_balance: 0,
          color: '#3b82f6',
          icon: 'landmark',
          external_connector_id: `custom:${entry.id}`,
        });
        bumpRevision();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
      }
    }

    setShowAddBankModal(false);
    notify(
      `${t('Bank added:', 'Банк добавлен:', 'Банк додано:')} ${entry.name}`
    );
  };

  const handleTestCustomBank = async (entry: CustomBankEntry) => {
    setPingingBankId(entry.id);
    setActionError(null);
    try {
      const res = await customBanksService.testApiConnection(entry);
      setCustomBanks(customBanksService.list());
      notify(`${entry.name}: ${res.status}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPingingBankId(null);
    }
  };

  const handleCreateWalletForBank = async (entry: CustomBankEntry) => {
    await runAction(async () => {
      await accountRepository.create({
        name: entry.name,
        type: 'bank_account',
        currency: entry.currency,
        initial_balance: 0,
        color: '#3b82f6',
        icon: 'landmark',
        external_connector_id: `custom:${entry.id}`,
      });
      bumpRevision();
      notify(`${t('Account created:', 'Счёт создан:', 'Рахунок створено:')} ${entry.name} (${entry.currency})`);
    });
  };

  // Categories & Rules
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      if (!catName.trim()) {
        throw new Error(t('Enter a category name.', 'Введите название категории.', 'Введіть назву категорії.'));
      }
      const limit = catType === 'expense' && catLimit.trim() ? Number(catLimit) : null;
      if (limit !== null && (!Number.isFinite(limit) || limit < 0)) {
        throw new Error(
          t('The limit must be a number of zero or more.', 'Лимит должен быть числом от нуля.', 'Ліміт має бути числом від нуля.')
        );
      }
      await categoryRepository.create({
        name: catName.trim(),
        type: catType,
        color: catColor,
        monthly_limit: limit,
      });
      if (mounted.current) {
        setCatName('');
        setCatLimit('');
      }
      bumpRevision();
      notify(t('Category added.', 'Категория добавлена.', 'Категорію додано.'));
    });
  };

  const openEditCategory = (cat: Category) => {
    setEditCat(cat);
    setEditCatName(cat.name);
    setEditCatType(cat.type);
    setEditCatColor(cat.color);
    setEditCatLimit(cat.monthly_limit !== null ? String(cat.monthly_limit) : '');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCat) return;
    await runAction(async () => {
      if (!editCatName.trim()) {
        throw new Error(t('Enter a category name.', 'Введите название категории.', 'Введіть назву категорії.'));
      }
      const limit =
        editCatType === 'expense' && editCatLimit.trim() ? Number(editCatLimit) : null;
      if (limit !== null && (!Number.isFinite(limit) || limit < 0)) {
        throw new Error(
          t('The limit must be a number of zero or more.', 'Лимит должен быть числом от нуля.', 'Ліміт має бути числом від нуля.')
        );
      }
      await categoryRepository.update(editCat.id, {
        name: editCatName.trim(),
        type: editCatType,
        color: editCatColor,
        monthly_limit: limit,
      });
      if (mounted.current) setEditCat(null);
      bumpRevision();
      notify(t('Category updated.', 'Категория обновлена.', 'Категорію оновлено.'));
    });
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      if (!ruleKeyword.trim()) {
        throw new Error(t('Enter a keyword.', 'Введите ключевое слово.', 'Введіть ключове слово.'));
      }
      if (!categories.some((category) => category.id === ruleCategoryId)) {
        throw new Error(t('Choose an existing category.', 'Выберите существующую категорию.', 'Оберіть наявну категорію.'));
      }
      await ruleRepository.create({ keyword: ruleKeyword.trim(), category_id: ruleCategoryId });
      if (mounted.current) setRuleKeyword('');
      bumpRevision();
      notify(t('Rule added.', 'Правило добавлено.', 'Правило додано.'));
    });
  };

  const openEditRule = (rule: CategorizationRule) => {
    setEditRule(rule);
    setEditRuleKeyword(rule.keyword);
    setEditRuleMatchType(rule.match_type);
    setEditRuleCategoryId(rule.category_id);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRule) return;
    await runAction(async () => {
      if (!editRuleKeyword.trim()) {
        throw new Error(t('Enter a keyword.', 'Введите ключевое слово.', 'Введіть ключове слово.'));
      }
      if (!categories.some((c) => c.id === editRuleCategoryId)) {
        throw new Error(t('Choose a category.', 'Выберите категорию.', 'Оберіть категорію.'));
      }
      await ruleRepository.update(editRule.id, {
        keyword: editRuleKeyword.trim(),
        match_type: editRuleMatchType,
        category_id: editRuleCategoryId,
      });
      if (mounted.current) setEditRule(null);
      bumpRevision();
      notify(t('Rule updated.', 'Правило обновлено.', 'Правило оновлено.'));
    });
  };

  const handleToggleRule = (rule: CategorizationRule) => {
    const nextActive = rule.is_active === 0 ? 1 : 0;
    void runAction(async () => {
      await ruleRepository.update(rule.id, { is_active: nextActive });
      bumpRevision();
    });
  };

  const handleBackupDb = async () => {
    await runAction(async () => {
      const dest = await backupService.backupSqliteFile(locale);
      if (dest) notify(`${t('Copy saved', 'Копия сохранена', 'Копію збережено')}: ${dest}`);
    });
  };

  const handleExportJson = async () => {
    await runAction(async () => {
      const dest = await backupService.exportJsonSnapshot(locale);
      if (dest) notify(`${t('JSON exported', 'Файл JSON сохранён', 'Файл JSON збережено')}: ${dest}`);
    });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    if (target.kind === 'custom_bank') {
      setCustomBanks(customBanksService.remove(target.id));
      setDeleteTarget(null);
      notify(t('Deleted.', 'Удалено.', 'Видалено.'));
      return;
    }
    void runAction(async () => {
      if (target.kind === 'category') {
        await ruleRepository.softDeleteByCategoryId(target.id);
        await categoryRepository.softDelete(target.id);
      } else {
        await ruleRepository.softDelete(target.id);
      }
      if (mounted.current) setDeleteTarget(null);
      bumpRevision();
      notify(t('Deleted.', 'Удалено.', 'Видалено.'));
    });
  };

  const linkedRulesCount =
    deleteTarget?.kind === 'category'
      ? rules.filter((r) => r.category_id === deleteTarget.id).length
      : 0;

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const spentByCategoryId = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of summary?.byCategory ?? []) {
      if (row.categoryId) map.set(row.categoryId, row.amount);
    }
    return map;
  }, [summary]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, catSearch]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    const list = q
      ? rules.filter((r) => {
          const catName = catMap.get(r.category_id)?.name.toLowerCase() ?? '';
          return r.keyword.toLowerCase().includes(q) || catName.includes(q);
        })
      : [...rules];

    list.sort((a, b) => {
      if (ruleSort === 'category') {
        const ca = catMap.get(a.category_id)?.name ?? '';
        const cb = catMap.get(b.category_id)?.name ?? '';
        return ca.localeCompare(cb) || a.keyword.localeCompare(b.keyword);
      }
      return a.keyword.localeCompare(b.keyword);
    });
    return list;
  }, [rules, ruleSearch, ruleSort, catMap]);

  const currentMonth = format(new Date(), 'yyyy-MM');

  const effectiveBudgetPreview = useMemo(() => {
    const categorySumUah = categories
      .filter((c) => c.type === 'expense' && (c.monthly_limit ?? 0) > 0)
      .reduce((sum, c) => sum + (c.monthly_limit ?? 0), 0);
    const resolved = budgetService.resolveEffectiveLimit(
      budgetConfig,
      currentMonth,
      displayCurrency,
      categorySumUah
    );
    const spentInDisplay = currencyService.convert(
      summary?.totalExpense ?? 0,
      'UAH',
      displayCurrency
    );
    return {
      ...resolved,
      spentInDisplay,
    };
  }, [budgetConfig, categories, currentMonth, displayCurrency, summary, fxRates]);

  const connectedBanksCount = (monobank.connected ? 1 : 0) + (privatbank.connected ? 1 : 0) + customBanks.length;
  const enabledMessengersCount = Object.values(messengersState.channels).filter((ch) => ch.enabled).length;

  const tabs: { id: SettingsTab; icon: typeof User; label: string; badge?: string }[] = [
    { id: 'profile', icon: User, label: t('Profile & Appearance', 'Профиль и фон', 'Профіль і фон') },
    {
      id: 'banks',
      icon: Landmark,
      label: t('Banks', 'Банки', 'Банки'),
      badge: connectedBanksCount > 0 ? String(connectedBanksCount) : undefined,
    },
    {
      id: 'sync',
      icon: RefreshCw,
      label: t('Sync', 'Синхронизация', 'Синхронізація'),
      badge: enabledMessengersCount > 0 ? String(enabledMessengersCount) : undefined,
    },
    {
      id: 'categories',
      icon: Tag,
      label: t('Categories & Rules', 'Категории и правила', 'Категорії та правила'),
      badge: `${categories.length}`,
    },
    {
      id: 'hotkeys',
      icon: Keyboard,
      label: t('Shortcuts', 'Горячие клавиши', 'Гарячі клавіші'),
    },
  ];

  const syncRangeOptions = [
    { value: '7', label: t('7 days (1 req)', '7 дней (1 запрос)', '7 днів (1 запит)') },
    { value: '30', label: t('30 days (1 req)', '30 дней (1 запрос)', '30 днів (1 запит)') },
    { value: '90', label: t('3 months (~2 min)', '3 месяца (~2 мин)', '3 місяці (~2 хв)') },
    { value: '180', label: t('6 months (~5 min)', '6 месяцев (~5 мин)', '6 місяців (~5 хв)') },
    { value: '365', label: t('1 year (~11 min)', '1 год (~11 мин)', '1 рік (~11 хв)') },
    { value: '730', label: t('2 years (~23 min)', '2 года (~23 мин)', '2 роки (~23 хв)') },
  ];

  const pbRangeOptions = [
    { value: '7', label: t('7 days', '7 дней', '7 днів') },
    { value: '30', label: t('30 days', '30 дней', '30 днів') },
    { value: '90', label: t('3 months', '3 месяца', '3 місяці') },
    { value: '180', label: t('6 months', '6 месяцев', '6 місяців') },
    { value: '365', label: t('1 year', '1 год', '1 рік') },
  ];

  return (
    <div className="space-y-4">
      {/* Compact segmented navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('Settings sections', 'Разделы настроек', 'Розділи налаштувань')}
          className="glass-bar inline-flex flex-wrap items-center gap-1 rounded-2xl border p-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? 'bg-ink text-canvas shadow-sm'
                    : 'text-muted hover:text-ink hover:bg-inset/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                      active
                        ? 'bg-canvas/20 text-canvas'
                        : 'bg-accent/25 text-accent-ink'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {(loading || busy || monoBusy || pbBusy) && (
          <p role="status" className="flex items-center gap-2 text-xs text-muted">
            <LoaderCircle size={14} className="animate-spin" />
            {loading
              ? t('Loading…', 'Загрузка…', 'Завантаження…')
              : monoBusy || pbBusy
              ? t('Syncing bank…', 'Синхронизация банка…', 'Синхронізація банку…')
              : t('Saving…', 'Сохранение…', 'Збереження…')}
          </p>
        )}
      </div>

      {statusMsg && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-accent/20 border border-accent/60 text-accent-ink text-xs font-medium flex items-center justify-between gap-2 break-words"
        >
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger flex items-center justify-between gap-2 break-words"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-xl border border-danger/40 p-4 space-y-3">
          <p className="text-sm text-ink">{t('Could not load settings.', 'Не удалось загрузить настройки.', 'Не вдалося завантажити налаштування.')}</p>
          <p className="text-xs text-muted break-words">{loadError}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs"
          >
            <RotateCcw size={14} />
            {t('Retry', 'Повторить', 'Повторити')}
          </button>
        </div>
      )}

      {/* TAB 1: PROFILE & APPEARANCE */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-5 flex flex-col gap-4">
            <BentoCard className="p-5 space-y-4">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <User className="w-4 h-4 text-accent-ink" />
                <span>{t('Profile & Interface', 'Профиль и интерфейс', 'Профіль і інтерфейс')}</span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-user-name" className="block text-xs text-muted">
                  {t('Greeting name', 'Имя в приветствии', 'Ім’я у вітанні')}
                </label>
                <input
                  id="settings-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder={t('e.g. Alex', 'Например, Алекс', 'Наприклад, Олексій')}
                  className="w-full h-10 px-3 rounded-xl bg-inset border border-line text-xs text-ink outline-none focus:border-accent-ink/60"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-ink">{t('Theme', 'Тема', 'Тема')}</span>
                <div
                  role="group"
                  aria-label={t('Theme mode', 'Режим темы', 'Режим теми')}
                  className="inline-flex rounded-full bg-inset border border-line p-1 text-xs"
                >
                  {(
                    [
                      ['light', Sun, t('Light', 'Светлая', 'Світла')],
                      ['dark', Moon, t('Dark', 'Тёмная', 'Темна')],
                      ['system', Monitor, t('Auto', 'Авто', 'Авто')],
                    ] as [ThemeMode, typeof Sun, string][]
                  ).map(([mode, Icon, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setThemeMode(mode)}
                      aria-pressed={themeMode === mode}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium transition-colors ${
                        themeMode === mode ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5 text-muted" />
                  <span className="text-xs font-medium text-ink">{t('Language', 'Язык интерфейса', 'Мова інтерфейсу')}</span>
                </div>
                <div
                  role="group"
                  aria-label={t('Interface language', 'Язык интерфейса', 'Мова інтерфейсу')}
                  className="inline-flex rounded-full bg-inset border border-line p-1 text-xs"
                >
                  {(
                    [
                      ['en', 'EN'],
                      ['ru', 'RU'],
                      ['uk', 'UA'],
                    ] as const
                  ).map(([lang, label]) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLocale(lang)}
                      aria-pressed={locale === lang}
                      className={`px-3 py-1 rounded-full font-medium uppercase transition-colors ${
                        locale === lang ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Display Currency & Auto FX Conversion */}
              <div className="pt-2 border-t border-line/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-3.5 h-3.5 text-muted" />
                    <span className="text-xs font-medium text-ink">
                      {t('Display currency', 'Валюта отчётов', 'Валюта звітів')}
                    </span>
                  </div>
                  <div className="inline-flex rounded-full bg-inset border border-line p-1 text-xs">
                    {SUPPORTED_DISPLAY_CURRENCIES.map((curr) => (
                      <button
                        key={curr}
                        type="button"
                        onClick={() => setDisplayCurrency(curr)}
                        className={`px-2.5 py-0.5 rounded-full font-medium transition-colors ${
                          displayCurrency === curr ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                        }`}
                      >
                        {curr}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                  <span className="tabular-nums truncate">
                    1 USD = {(fxRates.ratesToUah.USD ?? 41.5).toFixed(2)} ₴ · 1 EUR = {(fxRates.ratesToUah.EUR ?? 44.8).toFixed(2)} ₴
                  </span>
                  <button
                    type="button"
                    disabled={fxLoading}
                    onClick={() =>
                      void refreshFxRates()
                        .then((snap) =>
                          notify(
                            `${t('Exchange rates updated', 'Курсы обновлены', 'Курси оновлено')} (${snap.source})`
                          )
                        )
                        .catch((err) => setActionError(err instanceof Error ? err.message : String(err)))
                    }
                    className="inline-flex items-center gap-1 text-accent-ink hover:underline shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${fxLoading ? 'animate-spin' : ''}`} />
                    {t('Update FX', 'Обновить курс', 'Оновити курс')}
                  </button>
                </div>
              </div>
            </BentoCard>

            <BentoCard accent="emerald" className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-accent-ink">
                  <Database className="w-4 h-4" />
                  <span>{t('Data & Backup', 'Данные и резервная копия', 'Дані та резервна копія')}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[10px] font-medium text-muted">
                  SQLite
                </span>
              </div>
              <p className="text-[11.5px] text-muted leading-snug">
                {t(
                  'Local SQLite database · manual backup and statement import.',
                  'Локальная база SQLite · ручной бэкап и импорт выписок.',
                  'Локальна база SQLite · ручний бекап та імпорт виписок.'
                )}
              </p>
              {dbPath && (
                <details className="text-[11px] text-muted">
                  <summary className="cursor-pointer hover:text-ink">
                    {t('SQLite file path', 'Путь к файлу SQLite', 'Шлях до файлу SQLite')}
                  </summary>
                  <p className="mt-1.5 font-mono text-[11px] break-all rounded-lg bg-inset px-2.5 py-2 border border-line/60">
                    {dbPath}
                  </p>
                </details>
              )}
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void handleBackupDb()}
                  disabled={disabled}
                  title={t('Backup database (.db)', 'Копия базы (.db)', 'Копія бази (.db)')}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-info/10 text-info border border-info/40 text-xs font-medium hover:bg-info/15 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Backup', 'Копия', 'Копія')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    if (accounts.length === 0) {
                      setActionError(
                        t(
                          'Create at least one account in Banking first.',
                          'Сначала создайте хотя бы один счёт в разделе «Финансы».',
                          'Спочатку створіть хоча б один рахунок у розділі «Фінанси».'
                        )
                      );
                      return;
                    }
                    setShowImport(true);
                  }}
                  disabled={disabled}
                  title={t('Import statement (CSV/XLSX)', 'Импорт выписки (CSV/XLSX)', 'Імпорт виписки (CSV/XLSX)')}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Import', 'Импорт', 'Імпорт')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportJson()}
                  disabled={disabled}
                  title={t('Export database to JSON', 'Экспорт базы в JSON', 'Експорт бази в JSON')}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl bg-inset border border-line text-xs font-medium text-ink hover:border-line transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <FileJson className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Export', 'Экспорт', 'Експорт')}</span>
                </button>
              </div>
            </BentoCard>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-4">
            {/* Block 1: Workspace Backdrop */}
            <BentoCard className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Layers className="w-4 h-4 text-accent-ink" />
                  <span>{t('Workspace Backdrop', 'Фон рабочего пространства', 'Фон робочого простору')}</span>
                </div>
                <span className="text-[11px] text-muted">
                  {t('Light & Dark adaptive', 'Светлая и тёмная темы', 'Світла й темна теми')}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {BACKDROP_PRESETS.map((preset) => {
                  const selected = backdrop.preset === preset.id;
                  const presetLabel = locale === 'ru' ? preset.labelRu : locale === 'uk' ? preset.labelUk : preset.labelEn;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => updateBackdrop({ preset: preset.id })}
                      className={`group relative rounded-2xl border p-2 text-left transition-all ${
                        selected
                          ? 'border-accent-ink bg-accent/15'
                          : 'border-line bg-inset/70 hover:border-muted/60'
                      }`}
                    >
                      <div
                        className="h-14 w-full rounded-xl border border-line/50 overflow-hidden relative"
                        style={
                          preset.id === 'solid'
                            ? { background: preset.swatch }
                            : { ...preset.getStyle(theme) }
                        }
                      >
                        {selected && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-ink text-canvas flex items-center justify-center shadow">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between px-0.5">
                        <span className="text-xs font-medium text-ink">{presetLabel}</span>
                      </div>
                    </button>
                  );
                })}

                {/* Custom image tile */}
                <div
                  className={`relative rounded-2xl border p-2 text-left transition-all ${
                    backdrop.preset === 'custom'
                      ? 'border-accent-ink bg-accent/15'
                      : 'border-line bg-inset/70 hover:border-muted/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadBackdrop(e)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (backdrop.customImage && backdrop.preset !== 'custom') {
                        updateBackdrop({ preset: 'custom' });
                      } else {
                        fileInputRef.current?.click();
                      }
                    }}
                    className="w-full text-left"
                  >
                    <div
                      className="h-14 w-full rounded-xl border border-dashed border-line flex items-center justify-center overflow-hidden relative bg-card/50"
                      style={
                        backdrop.customImage
                          ? {
                              backgroundImage: `url("${backdrop.customImage}")`,
                              backgroundSize: 'cover',
                              backgroundPosition: 'center',
                            }
                          : undefined
                      }
                    >
                      {!backdrop.customImage && <ImagePlus className="w-5 h-5 text-muted" />}
                      {backdrop.preset === 'custom' && (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-ink text-canvas flex items-center justify-center shadow">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between px-0.5">
                      <span className="text-xs font-medium text-ink">
                        {t('Custom photo', 'Своё фото', 'Своє фото')}
                      </span>
                    </div>
                  </button>
                  {backdrop.customImage && (
                    <div className="mt-1 flex items-center gap-2 px-0.5 text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-info hover:underline"
                      >
                        {t('Replace', 'Заменить', 'Замінити')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateBackdrop({
                            customImage: null,
                            preset: backdrop.preset === 'custom' ? 'ocean' : backdrop.preset,
                          })
                        }
                        className="text-danger hover:underline"
                      >
                        {t('Clear', 'Удалить', 'Видалити')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="bento-inner p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">{t('Backdrop blur', 'Размытие фона', 'Розмиття фону')}</span>
                    <span className="tabular-nums font-medium text-ink">{backdrop.blur} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    disabled={backdrop.preset === 'solid'}
                    value={backdrop.blur}
                    onChange={(e) => updateBackdrop({ blur: Number(e.target.value) })}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">{t('Readability scrim', 'Затемнение подложки', 'Затемнення підкладки')}</span>
                    <span className="tabular-nums font-medium text-ink">{backdrop.scrim}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={75}
                    step={5}
                    disabled={backdrop.preset === 'solid'}
                    value={backdrop.scrim}
                    onChange={(e) => updateBackdrop({ scrim: Number(e.target.value) })}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </label>
              </div>
            </BentoCard>

            {/* Block 2: Transparency & Auto-Hiding Navigation Sidebar */}
            <BentoCard className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <SlidersHorizontal className="w-4 h-4 text-accent-ink" />
                  <span>{t('Transparency & Sidebar', 'Прозрачность и панель', 'Прозорість і панель')}</span>
                </div>

                <div className="inline-flex rounded-full bg-inset border border-line p-1 text-xs">
                  {(
                    [
                      ['airy', t('Ultra', 'Ультра-стекло', 'Ультра-скло')],
                      ['frosted', t('Frosted', 'Стекло', 'Скло')],
                      ['solid', t('Dense', 'Плотный', 'Щільний')],
                    ] as [GlassLevel, string][]
                  ).map(([lvl, lbl]) => (
                    <button
                      key={lvl}
                      type="button"
                      disabled={backdrop.preset === 'solid'}
                      onClick={() => updateBackdrop({ glass: lvl, ...GLASS_PRESETS[lvl] })}
                      className={`px-2.5 py-1 rounded-full font-medium transition-colors ${
                        backdrop.glass === lvl ? 'bg-ink text-canvas' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {backdrop.preset === 'solid' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-inset border border-line px-3.5 py-2.5 text-xs">
                  <span className="text-muted">
                    {t(
                      'Choose any backdrop preset or custom photo to activate frosted glass transparency.',
                      'В режиме «Чистый» фон однотонный. Включите любой фон, чтобы видеть эффект стекла.',
                      'У режимі «Мінімал» фон однотонний. Увімкніть будь-який фон для ефекту скла.'
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBackdrop({ preset: 'ocean' })}
                    className="px-2.5 py-1 rounded-lg bg-accent/20 text-accent-ink font-medium hover:bg-accent/30 transition-colors shrink-0"
                  >
                    {t('Use Ocean', 'Включить «Океан»', 'Увімкнути «Океан»')}
                  </button>
                </div>
              )}

              <div className="bento-inner p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">{t('Cards transparency', 'Прозрачность карточек', 'Прозорість карток')}</span>
                      <span className="tabular-nums font-medium text-ink">{backdrop.cardTransparency}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={2}
                      disabled={backdrop.preset === 'solid'}
                      value={backdrop.cardTransparency}
                      onChange={(e) => updateBackdrop({ cardTransparency: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">{t('Sidebar transparency', 'Прозрачность боковой панели', 'Прозорість бічної панелі')}</span>
                      <span className="tabular-nums font-medium text-ink">{backdrop.railTransparency}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={2}
                      disabled={backdrop.preset === 'solid'}
                      value={backdrop.railTransparency}
                      onChange={(e) => updateBackdrop({ railTransparency: Number(e.target.value) })}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">{t('Glass blur', 'Размытие стекла', 'Розмиття скла')}</span>
                    <span className="tabular-nums font-medium text-ink">{backdrop.cardBlur} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={28}
                    step={1}
                    disabled={backdrop.preset === 'solid'}
                    value={backdrop.cardBlur}
                    onChange={(e) => updateBackdrop({ cardBlur: Number(e.target.value) })}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <PanelLeft className="w-4 h-4 text-muted shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink">
                      {t('Auto-hide sidebar when idle', 'Скрывать панель, пока не активна', 'Ховати панель, коли не активна')}
                    </div>
                    <div className="text-[11px] text-muted">
                      {t(
                        'Tucks into the left edge and glides open on hover',
                        'Панель прячется у левого края и плавно выдвигается при наведении',
                        'Панель ховається біля лівого краю та плавно висувається при наведенні'
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={backdrop.autoHideRail}
                  aria-label={t('Auto-hide sidebar when idle', 'Скрывать боковую панель', 'Ховати бічну панель')}
                  onClick={() => updateBackdrop({ autoHideRail: !backdrop.autoHideRail })}
                  className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                    backdrop.autoHideRail ? 'bg-accent-ink' : 'bg-line'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                      backdrop.autoHideRail ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </button>
              </div>
            </BentoCard>
          </div>
        </div>
      )}

      {/* TAB 2: BANKS (Monobank + PrivatBank + Other Banks) */}
      {activeTab === 'banks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT COLUMN: API Connections & Other Banks */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            {/* Monobank Personal API */}
            <BentoCard accent="emerald" className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Landmark className="w-4 h-4 text-accent-ink" />
                  <span>Monobank Personal API</span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                    monobank.connected
                      ? 'bg-accent/20 text-accent-ink border-accent/60'
                      : 'bg-inset text-muted border-line'
                  }`}
                >
                  {monobank.connected
                    ? `${t('Connected', 'Подключён', 'Підключено')}${monoMeta.clientName ? `: ${monoMeta.clientName}` : ''}`
                    : t('Not connected', 'Не подключён', 'Не підключено')}
                </span>
              </div>

              <p className="text-xs text-muted leading-relaxed">
                {t(
                  'Get your personal X-Token at api.monobank.ua. Stored locally on this device only.',
                  'Получите персональный X-Token на api.monobank.ua. Токен хранится только локально на этом устройстве и не попадает в JSON-экспорт.',
                  'Отримайте персональний X-Token на api.monobank.ua. Токен зберігається лише локально на цьому пристрої.'
                )}
              </p>

              <form onSubmit={handleConnectMonobank} className="space-y-2.5">
                <label htmlFor="monobank-token" className="block text-xs text-muted">
                  X-Token
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="monobank-token"
                      type={showMonoToken ? 'text' : 'password'}
                      value={monoTokenInput}
                      onChange={(e) => setMonoTokenInput(e.target.value)}
                      placeholder="u..."
                      className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMonoToken((v) => !v)}
                      aria-label={showMonoToken ? 'Hide token' : 'Show token'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showMonoToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={monoBusy || !monoTokenInput.trim()}
                    className="h-10 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0"
                  >
                    {monobank.connected
                      ? t('Refresh', 'Обновить', 'Оновити')
                      : t('Connect', 'Подключить', 'Підключити')}
                  </button>
                </div>
              </form>

              {monobank.connected && (
                <div className="bento-inner p-3.5 space-y-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                    <SoftSelect<string>
                      ariaLabel={t('Sync range', 'Период синхронизации', 'Період синхронізації')}
                      value={String(monoMeta.syncDays)}
                      onChange={(val) => {
                        const days = Number(val) as SyncDaysOption;
                        setMonoMeta(monobankSyncService.setSyncDays(days));
                      }}
                      fullWidth
                      menuMinWidth={210}
                      options={syncRangeOptions}
                    />
                    <button
                      type="button"
                      disabled={monoBusy || monobank.syncing || cooldownSec > 0 || monoMeta.selectedAccountIds.length === 0}
                      onClick={() => void handleSyncMonobank()}
                      className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${monoBusy || monobank.syncing ? 'animate-spin' : ''}`} />
                      <span>
                        {monobank.syncing
                          ? t('Syncing…', 'Загрузка…', 'Завантаження…')
                          : cooldownSec > 0
                          ? `${t('Wait', 'Подождите', 'Зачекайте')} ${cooldownSec}s`
                          : t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                      </span>
                    </button>
                  </div>

                  {monobank.progress && (
                    <div className="rounded-xl bg-card/70 border border-accent/50 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink truncate">
                          {monobank.progress.accountName} · {t('Chunk', 'Чанк', 'Чанк')}{' '}
                          {monobank.progress.currentChunk}/{monobank.progress.totalChunks}
                        </span>
                        <button
                          type="button"
                          onClick={cancelMonobankSync}
                          className="px-2 py-0.5 rounded-lg bg-danger/15 text-danger text-[11px] font-medium hover:bg-danger/25 transition-colors shrink-0"
                        >
                          {t('Stop', 'Остановить', 'Зупинити')}
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                        <span>{monobank.progress.currentRangeLabel}</span>
                        <span>
                          {t('New:', 'Новых:', 'Нових:')} +{monobank.progress.importedCount}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-inset overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent-ink transition-all"
                          style={{
                            width: `${Math.max(
                              5,
                              Math.round(
                                (monobank.progress.currentChunk / Math.max(1, monobank.progress.totalChunks)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                      {nextChunkSec > 0 && (
                        <div className="text-[10.5px] text-muted tabular-nums">
                          {t(
                            `Next request in ${nextChunkSec}s (Monobank API rate limit)…`,
                            `Следующий запрос через ${nextChunkSec} сек (лимит API Monobank)…`,
                            `Наступний запит через ${nextChunkSec} сек (ліміт API Monobank)…`
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span>
                      {monoMeta.lastSyncAt
                        ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                            new Date(monoMeta.lastSyncAt),
                            'dd.MM · HH:mm'
                          )}`
                        : t('Not synced yet', 'Ещё не синхронизировано', 'Ще не синхронізовано')}
                    </span>
                    <button
                      type="button"
                      onClick={handleDisconnectMonobank}
                      className="inline-flex items-center gap-1 text-danger hover:underline"
                    >
                      <Unplug className="w-3 h-3" />
                      {t('Disconnect', 'Отключить', 'Відключити')}
                    </button>
                  </div>
                </div>
              )}
            </BentoCard>

            {/* PrivateBank - Private personal API */}
            <BentoCard className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Landmark className="w-4 h-4 text-accent-ink" />
                  <span>PrivateBank - Private personal API</span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                    privatbank.connected
                      ? 'bg-accent/20 text-accent-ink border-accent/60'
                      : 'bg-inset text-muted border-line'
                  }`}
                >
                  {privatbank.connected
                    ? `${t('Connected', 'Подключён', 'Підключено')}${pbMeta.clientName ? `: ${pbMeta.clientName}` : ''}`
                    : t('Not connected', 'Не подключён', 'Не підключено')}
                </span>
              </div>

              <p className="text-xs text-muted leading-relaxed">
                {t(
                  'Connect Privat24 / Autoclient API (acp.privatbank.ua). Token is stored locally on this device only.',
                  'Подключение Privat24 / Автоклієнт API (acp.privatbank.ua). Токен хранится только локально на этом устройстве.',
                  'Підключення Приват24 / Автоклієнт API (acp.privatbank.ua). Токен зберігається лише локально на цьому пристрої.'
                )}
              </p>

              <form onSubmit={handleConnectPrivatBank} className="space-y-2.5">
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <KeyRound className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="privatbank-token"
                      type={showPbToken ? 'text' : 'password'}
                      value={pbTokenInput}
                      onChange={(e) => setPbTokenInput(e.target.value)}
                      placeholder={t('PrivatBank API Token…', 'Токен PrivatBank API…', 'Токен PrivatBank API…')}
                      className="w-full h-10 rounded-xl bg-inset border border-line pl-8 pr-9 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPbToken((v) => !v)}
                      aria-label={showPbToken ? 'Hide token' : 'Show token'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showPbToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={pbBusy || !pbTokenInput.trim()}
                    className="h-10 px-4 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0"
                  >
                    {privatbank.connected
                      ? t('Refresh', 'Обновить', 'Оновити')
                      : t('Connect', 'Подключить', 'Підключити')}
                  </button>
                </div>

                <input
                  type="text"
                  value={pbIbanInput}
                  onChange={(e) => setPbIbanInput(e.target.value)}
                  placeholder={t(
                    'IBAN filter (optional, leave blank to load all accounts)',
                    'IBAN (необязательно — оставьте пустым для всех счетов)',
                    'IBAN (необов’язково — залиште порожнім для всіх рахунків)'
                  )}
                  className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                />
              </form>

              {privatbank.connected && (
                <div className="bento-inner p-3.5 space-y-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                    <SoftSelect<string>
                      ariaLabel={t('PrivatBank sync range', 'Период PrivatBank', 'Період PrivatBank')}
                      value={String(pbMeta.syncDays)}
                      onChange={(val) => {
                        const days = Number(val) as SyncDaysOption;
                        setPbMeta(privatBankSyncService.setSyncDays(days));
                      }}
                      fullWidth
                      menuMinWidth={190}
                      options={pbRangeOptions}
                    />
                    <button
                      type="button"
                      disabled={pbBusy || privatbank.syncing || pbMeta.selectedAccountIds.length === 0}
                      onClick={() => void handleSyncPrivatBank()}
                      className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-accent/25 text-accent-ink border border-accent/60 text-xs font-semibold hover:bg-accent/35 transition-colors shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${pbBusy || privatbank.syncing ? 'animate-spin' : ''}`} />
                      <span>
                        {privatbank.syncing
                          ? t('Syncing…', 'Загрузка…', 'Завантаження…')
                          : t('Sync now', 'Синхронизировать', 'Синхронізувати')}
                      </span>
                    </button>
                  </div>

                  {privatbank.progress && (
                    <div className="rounded-xl bg-card/70 border border-accent/50 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink truncate">
                          {privatbank.progress.accountName} · {privatbank.progress.currentChunk}/{privatbank.progress.totalChunks}
                        </span>
                        <button
                          type="button"
                          onClick={cancelPrivatBankSync}
                          className="px-2 py-0.5 rounded-lg bg-danger/15 text-danger text-[11px] font-medium hover:bg-danger/25 transition-colors shrink-0"
                        >
                          {t('Stop', 'Остановить', 'Зупинити')}
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                        <span>{privatbank.progress.currentRangeLabel}</span>
                        <span>+{privatbank.progress.importedCount}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-inset overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent-ink transition-all"
                          style={{
                            width: `${Math.max(
                              5,
                              Math.round(
                                (privatbank.progress.currentChunk / Math.max(1, privatbank.progress.totalChunks)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                    <span>
                      {pbMeta.lastSyncAt
                        ? `${t('Last sync:', 'Последняя синхронизация:', 'Остання синхронізація:')} ${format(
                            new Date(pbMeta.lastSyncAt),
                            'dd.MM · HH:mm'
                          )}`
                        : t('Not synced yet', 'Ещё не синхронизировано', 'Ще не синхронізовано')}
                    </span>
                    <button
                      type="button"
                      onClick={handleDisconnectPrivatBank}
                      className="inline-flex items-center gap-1 text-danger hover:underline"
                    >
                      <Unplug className="w-3 h-3" />
                      {t('Disconnect', 'Отключить', 'Відключити')}
                    </button>
                  </div>
                </div>
              )}
            </BentoCard>

            {/* Other Banks */}
            <BentoCard className="p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Building2 className="w-4 h-4 text-info" />
                  <span>{t('Other Banks', 'Другие банки', 'Інші банки')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => openAddBankWithTemplate()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ink text-canvas text-[11px] font-semibold hover:opacity-90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('Add bank', 'Добавить банк', 'Додати банк')}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {BANK_QUICK_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => openAddBankWithTemplate(tpl)}
                    className="px-2.5 py-1 rounded-full bg-inset border border-line text-[11px] text-muted hover:text-ink hover:border-accent-ink/50 transition-colors"
                  >
                    + {tpl.name}
                  </button>
                ))}
              </div>

              {customBanks.length === 0 ? (
                <p className="text-xs text-muted py-2">
                  {t(
                    'Add any external bank (REST API or CSV/XLSX wallet) to track alongside Monobank and PrivatBank.',
                    'Добавьте любой другой банк (через REST API или для выписок CSV/XLSX и ручного учёта).',
                    'Додайте будь-який інший банк (через REST API або для виписок CSV/XLSX і ручного обліку).'
                  )}
                </p>
              ) : (
                <div className="divide-y divide-line">
                  {customBanks.map((bank) => (
                    <div key={bank.id} className="bento-row px-2 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-ink truncate">{bank.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
                            {bank.currency}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-inset border border-line/70 text-[10px] text-muted">
                            {bank.mode === 'rest_api' ? 'API' : t('Manual / CSV', 'Вручную / CSV', 'Вручну / CSV')}
                          </span>
                        </div>
                        {bank.lastStatus && (
                          <div className="text-[10.5px] text-muted mt-0.5">{bank.lastStatus}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {bank.mode === 'rest_api' && bank.apiUrl && (
                          <button
                            type="button"
                            disabled={pingingBankId === bank.id}
                            onClick={() => void handleTestCustomBank(bank)}
                            className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
                          >
                            {pingingBankId === bank.id
                              ? '…'
                              : t('Test API', 'Проверить', 'Перевірити')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCreateWalletForBank(bank)}
                          title={t('Create account in Banking', 'Создать счёт в Финансах', 'Створити рахунок у Фінансах')}
                          className="px-2 py-1 rounded-lg bg-inset border border-line text-[11px] text-ink hover:border-accent-ink/50"
                        >
                          + {t('Account', 'Счёт', 'Рахунок')}
                        </button>
                        <button
                          type="button"
                          aria-label={`${t('Delete', 'Удалить', 'Видалити')} ${bank.name}`}
                          onClick={() =>
                            setDeleteTarget({ kind: 'custom_bank', id: bank.id, name: bank.name })
                          }
                          className="p-1 text-muted hover:text-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </BentoCard>

            <BentoCard className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-ink">
                  <Cloud className="w-4 h-4 text-accent-ink" />
                  <span>{t('Cloud Sync', 'Облачная синхронизация', 'Хмарна синхронізація')}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-inset border border-line text-muted">
                  Roadmap
                </span>
              </div>
              <p className="text-[11px] text-muted leading-relaxed">
                {t(
                  'SQLite is cloud-ready (UUID v4, soft deletes, sync_status). Automatic multi-device sync is planned next.',
                  'База SQLite уже готова к облаку (UUID v4, мягкое удаление, sync_status). Автоматическая синхронизация появится позже.',
                  'База SQLite вже готова до хмари (UUID v4, м’яке видалення, sync_status). Автоматична синхронізація з’явиться пізніше.'
                )}
              </p>
            </BentoCard>
          </div>

          {/* RIGHT COLUMN: Monobank Active Accounts + PrivatBank Active Accounts directly below */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            {/* Block 1: Monobank Accounts */}
            <BentoCard className="p-5 flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-ink">
                    {t('Monobank Accounts', 'Счета Monobank', 'Рахунки Monobank')}
                  </h2>
                  <p className="text-[11px] text-muted mt-0.5">
                    {t(
                      'Select cards to sync automatically (1 req / 60s API limit).',
                      'Отметьте активные карты Monobank или синхронизируйте одну карту точечно (лимит 1 запрос / 60 сек).',
                      'Позначте активні картки Monobank або синхронізуйте одну картку точково (ліміт 1 запит / 60 сек).'
                    )}
                  </p>
                </div>
                <span className="text-xs text-muted tabular-nums">{monoMeta.accounts.length}</span>
              </div>

              {!monobank.connected || monoMeta.accounts.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center py-8 px-6 bento-inner">
                  <Landmark className="w-6 h-6 text-muted mb-2" strokeWidth={1.5} />
                  <div className="text-xs font-medium text-ink">
                    {t('Connect Monobank on the left', 'Подключите Monobank слева', 'Підключіть Monobank ліворуч')}
                  </div>
                  <p className="mt-1 max-w-md text-[11px] text-muted">
                    {t(
                      'Your cards and accounts will appear here after adding X-Token.',
                      'После ввода X-Token здесь появятся ваши карты для выбора и синхронизации.',
                      'Після введення X-Token тут з’являться ваші картки для вибору та синхронізації.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-line overflow-y-auto max-h-[260px] pr-0.5">
                  {monoMeta.accounts.map((acc) => {
                    const selected = monoMeta.selectedAccountIds.includes(acc.externalId);
                    return (
                      <div
                        key={acc.externalId}
                        className="bento-row px-3 py-2.5 flex items-center justify-between gap-3"
                      >
                        <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleMonoAccountSelection(acc.externalId)}
                            className="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-ink truncate">{acc.name}</div>
                            <div className="text-[11px] text-muted truncate">
                              {acc.currency}
                              {acc.iban ? ` · ${acc.iban.slice(0, 12)}…` : ''}
                            </div>
                          </div>
                        </label>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right tabular-nums text-xs font-semibold text-ink">
                            {acc.balance.toLocaleString(intlLoc, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            <span className="text-[10.5px] font-normal text-muted">{acc.currency}</span>
                          </div>
                          <button
                            type="button"
                            disabled={monoBusy || monobank.syncing || cooldownSec > 0}
                            onClick={() => void handleSyncMonobank(acc.externalId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" />
                            {t('Sync', 'Синхр.', 'Синхр.')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </BentoCard>

            {/* Block 2: PrivatBank Active Accounts directly below Monobank */}
            <BentoCard className="p-5 flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-ink">
                    {t('PrivatBank Accounts', 'Счета PrivatBank', 'Рахунки PrivatBank')}
                  </h2>
                  <p className="text-[11px] text-muted mt-0.5">
                    {t(
                      'Select active PrivatBank accounts & IBANs to include in sync.',
                      'Выберите активные счета PrivatBank для синхронизации баланса и выписок.',
                      'Оберіть активні рахунки PrivatBank для синхронізації балансу та виписок.'
                    )}
                  </p>
                </div>
                <span className="text-xs text-muted tabular-nums">{pbMeta.accounts.length}</span>
              </div>

              {!privatbank.connected || pbMeta.accounts.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center py-8 px-6 bento-inner">
                  <Landmark className="w-6 h-6 text-muted mb-2" strokeWidth={1.5} />
                  <div className="text-xs font-medium text-ink">
                    {t('Connect PrivatBank on the left', 'Подключите PrivatBank слева', 'Підключіть PrivatBank ліворуч')}
                  </div>
                  <p className="mt-1 max-w-md text-[11px] text-muted">
                    {t(
                      'Enter your PrivatBank Personal API token to list and toggle active accounts here.',
                      'После ввода токена здесь отобразятся ваши счета PrivatBank для выбора.',
                      'Після введення токена тут з’являться ваші рахунки PrivatBank для вибору.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-line overflow-y-auto max-h-[260px] pr-0.5">
                  {pbMeta.accounts.map((acc) => {
                    const selected = pbMeta.selectedAccountIds.includes(acc.externalId);
                    return (
                      <div
                        key={acc.externalId}
                        className="bento-row px-3 py-2.5 flex items-center justify-between gap-3"
                      >
                        <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => togglePbAccountSelection(acc.externalId)}
                            className="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-ink truncate">{acc.name}</div>
                            <div className="text-[11px] text-muted truncate font-mono">
                              {acc.currency}
                              {acc.iban ? ` · ${acc.iban}` : ''}
                            </div>
                          </div>
                        </label>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right tabular-nums text-xs font-semibold text-ink">
                            {acc.balance.toLocaleString(intlLoc, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            <span className="text-[10.5px] font-normal text-muted">{acc.currency}</span>
                          </div>
                          <button
                            type="button"
                            disabled={pbBusy || privatbank.syncing}
                            onClick={() => void handleSyncPrivatBank(acc.externalId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-inset border border-line text-[11px] font-medium text-ink hover:border-accent-ink/50 transition-colors"
                          >
                            <RefreshCw className="w-3 h-3" />
                            {t('Sync', 'Синхр.', 'Синхр.')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </BentoCard>
          </div>
        </div>
      )}

      {/* TAB 2.5: MESSENGERS & MAIL SYNC */}
      {activeTab === 'sync' && (
        <div className="space-y-4">
          <BentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <RefreshCw className="w-4 h-4 text-accent-ink shrink-0" />
                <span>
                  {t(
                    'Messengers & Mail Sync',
                    'Синхронизация мессенджеров и почты',
                    'Синхронізація месенджерів і пошти'
                  )}
                </span>
              </div>
              <p className="text-[11px] text-muted mt-0.5">
                {t(
                  'Incoming messages appear in Overview → Notifications. Tokens stay locally on this device.',
                  'Новые сообщения появляются на «Обзоре» в блоке «Уведомления». Токены хранятся только локально.',
                  'Нові повідомлення з’являються на «Огляді» в блоці «Сповіщення». Токени зберігаються лише локально.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="w-36">
                <SoftSelect<string>
                  ariaLabel={t('Auto-sync interval', 'Интервал автосинхронизации', 'Інтервал автосинхронізації')}
                  value={String(messengersState.pollIntervalMin)}
                  onChange={(val) => {
                    messengerSyncService.setPollInterval(Number(val) as SyncIntervalMinutes);
                    refreshMessengersState();
                  }}
                  options={[
                    { value: '0', label: t('Auto: Off', 'Авто: Выкл', 'Авто: Вимк') },
                    { value: '1', label: t('Every 1 min', 'Каждую 1 мин', 'Щохвилини') },
                    { value: '5', label: t('Every 5 min', 'Каждые 5 мин', 'Кожні 5 хв') },
                    { value: '15', label: t('Every 15 min', 'Каждые 15 мин', 'Кожні 15 хв') },
                  ]}
                />
              </div>

              <button
                type="button"
                disabled={messengersSyncing || syncingChannel !== null}
                onClick={async () => {
                  setStatusMsg(null);
                  setActionError(null);
                  const res = await syncMessengers();
                  if (res.ok) notify(res.message);
                  else setActionError(res.message);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${messengersSyncing ? 'animate-spin' : ''}`} />
                {t('Sync All', 'Синхронизировать все', 'Синхронізувати всі')}
              </button>

              {messengersState.messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearMessengerMessages();
                    notify(t('Inbox cleared.', 'Список уведомлений очищен.', 'Список сповіщень очищено.'));
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('Clear inbox', 'Очистить', 'Очистити')}
                </button>
              )}
            </div>
          </BentoCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Telegram */}
            <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#38BDF8]/15 text-[#38BDF8]">
                      <Send className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-medium text-ink">Telegram</h2>
                      <p className="text-[11px] text-muted">
                        {messengersState.channels.telegram.botUsername
                          ? `${messengersState.channels.telegram.botUsername} · Bot API`
                          : 'Telegram Bot API'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={messengersState.channels.telegram.enabled}
                    aria-label="Telegram sync"
                    onClick={() => {
                      messengerSyncService.updateChannelConfig('telegram', {
                        enabled: !messengersState.channels.telegram.enabled,
                      });
                      refreshMessengersState();
                    }}
                    className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                      messengersState.channels.telegram.enabled ? 'bg-accent-ink' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                        messengersState.channels.telegram.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <input
                      type={showMsgSecrets.telegram ? 'text' : 'password'}
                      value={msgSecrets.telegramBotToken}
                      onChange={(e) => {
                        const next = messengerSyncService.updateSecrets({ telegramBotToken: e.target.value });
                        setMsgSecrets(next);
                      }}
                      placeholder={t('Bot Token (@BotFather)…', 'Bot Token (от @BotFather)…', 'Bot Token (від @BotFather)…')}
                      className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMsgSecrets((s) => ({ ...s, telegram: !s.telegram }))}
                      aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showMsgSecrets.telegram ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={messengersState.channels.telegram.chatFilter}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('telegram', { chatFilter: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder={t('Optional chat ID or @username filter…', 'Опционально: фильтр по Chat ID или @username…', 'Опціонально: фільтр за Chat ID або @username…')}
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                  />
                </div>

                {messengersState.channels.telegram.lastError && (
                  <p className="text-[11px] text-danger break-words">{messengersState.channels.telegram.lastError}</p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="text-[10.5px] text-muted flex items-center justify-between">
                  <span>{t('Create a bot via @BotFather and paste its token.', 'Создайте бота в @BotFather и вставьте токен.', 'Створіть бота в @BotFather і вставте токен.')}</span>
                  {messengersState.channels.telegram.lastSyncAt && (
                    <span className="tabular shrink-0 ml-2">
                      {format(new Date(messengersState.channels.telegram.lastSyncAt), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingChannel !== null || messengersSyncing}
                    onClick={async () => {
                      setSyncingChannel('telegram');
                      setStatusMsg(null);
                      setActionError(null);
                      messengerSyncService.updateChannelConfig('telegram', { enabled: true });
                      refreshMessengersState();
                      const res = await syncMessengers('telegram');
                      setSyncingChannel(null);
                      if (res.ok) notify(res.message);
                      else setActionError(res.message);
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingChannel === 'telegram' ? 'animate-spin' : ''}`} />
                    {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushTestMessengerMessage('telegram');
                      notify(t('Test Telegram message added to Overview.', 'Тестовое сообщение Telegram добавлено в «Обзор».', 'Тестове повідомлення Telegram додано в «Огляд».'));
                    }}
                    className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                  >
                    {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.disconnectChannel('telegram');
                      setMsgSecrets(messengerSyncService.getSecrets());
                      refreshMessengersState();
                    }}
                    className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
                  >
                    {t('Reset', 'Сбросить', 'Скинути')}
                  </button>
                </div>
              </div>
            </BentoCard>

            {/* WhatsApp */}
            <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#34D399]/15 text-[#34D399]">
                      <MessageCircle className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-medium text-ink">WhatsApp</h2>
                      <p className="text-[11px] text-muted">
                        {messengersState.channels.whatsapp.instanceLabel || 'Cloud API / WAHA Bridge'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={messengersState.channels.whatsapp.enabled}
                    aria-label="WhatsApp sync"
                    onClick={() => {
                      messengerSyncService.updateChannelConfig('whatsapp', {
                        enabled: !messengersState.channels.whatsapp.enabled,
                      });
                      refreshMessengersState();
                    }}
                    className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                      messengersState.channels.whatsapp.enabled ? 'bg-accent-ink' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                        messengersState.channels.whatsapp.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-2">
                  <input
                    type="url"
                    value={messengersState.channels.whatsapp.endpointUrl}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('whatsapp', { endpointUrl: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder={t('Bridge or API URL (https://... or http://localhost:3000/...)', 'URL моста или API (https://... или http://localhost:3000/...)', 'URL мосту або API (https://... чи http://localhost:3000/...)')}
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                  />
                  <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2">
                    <input
                      type="text"
                      value={messengersState.channels.whatsapp.authHeader}
                      onChange={(e) => {
                        messengerSyncService.updateChannelConfig('whatsapp', { authHeader: e.target.value });
                        refreshMessengersState();
                      }}
                      placeholder="Authorization"
                      className="h-9 rounded-xl bg-inset border border-line px-2.5 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                    />
                    <div className="relative">
                      <input
                        type={showMsgSecrets.whatsapp ? 'text' : 'password'}
                        value={msgSecrets.whatsappApiToken}
                        onChange={(e) => {
                          const next = messengerSyncService.updateSecrets({ whatsappApiToken: e.target.value });
                          setMsgSecrets(next);
                        }}
                        placeholder={t('API Key / Bearer token…', 'API ключ / Bearer токен…', 'API ключ / Bearer токен…')}
                        className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMsgSecrets((s) => ({ ...s, whatsapp: !s.whatsapp }))}
                        aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                      >
                        {showMsgSecrets.whatsapp ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                {messengersState.channels.whatsapp.lastError && (
                  <p className="text-[11px] text-danger break-words">{messengersState.channels.whatsapp.lastError}</p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="text-[10.5px] text-muted flex items-center justify-between">
                  <span>{t('Supports WAHA, Green-API or any JSON webhook feed.', 'Поддерживает WAHA, Green-API или JSON-фид сообщений.', 'Підтримує WAHA, Green-API або JSON-фід повідомлень.')}</span>
                  {messengersState.channels.whatsapp.lastSyncAt && (
                    <span className="tabular shrink-0 ml-2">
                      {format(new Date(messengersState.channels.whatsapp.lastSyncAt), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingChannel !== null || messengersSyncing}
                    onClick={async () => {
                      setSyncingChannel('whatsapp');
                      setStatusMsg(null);
                      setActionError(null);
                      messengerSyncService.updateChannelConfig('whatsapp', { enabled: true });
                      refreshMessengersState();
                      const res = await syncMessengers('whatsapp');
                      setSyncingChannel(null);
                      if (res.ok) notify(res.message);
                      else setActionError(res.message);
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingChannel === 'whatsapp' ? 'animate-spin' : ''}`} />
                    {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushTestMessengerMessage('whatsapp');
                      notify(t('Test WhatsApp message added to Overview.', 'Тестовое сообщение WhatsApp добавлено в «Обзор».', 'Тестове повідомлення WhatsApp додано в «Огляд».'));
                    }}
                    className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                  >
                    {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.disconnectChannel('whatsapp');
                      setMsgSecrets(messengerSyncService.getSecrets());
                      refreshMessengersState();
                    }}
                    className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
                  >
                    {t('Reset', 'Сбросить', 'Скинути')}
                  </button>
                </div>
              </div>
            </BentoCard>

            {/* Signal */}
            <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#6366F1]/15 text-[#6366F1]">
                      <Shield className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-medium text-ink">Signal</h2>
                      <p className="text-[11px] text-muted">signal-cli REST API</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={messengersState.channels.signal.enabled}
                    aria-label="Signal sync"
                    onClick={() => {
                      messengerSyncService.updateChannelConfig('signal', {
                        enabled: !messengersState.channels.signal.enabled,
                      });
                      refreshMessengersState();
                    }}
                    className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                      messengersState.channels.signal.enabled ? 'bg-accent-ink' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                        messengersState.channels.signal.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-2">
                  <input
                    type="url"
                    value={messengersState.channels.signal.bridgeUrl}
                    onChange={(e) => {
                      messengerSyncService.updateChannelConfig('signal', { bridgeUrl: e.target.value });
                      refreshMessengersState();
                    }}
                    placeholder="http://127.0.0.1:8080"
                    className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={messengersState.channels.signal.phoneNumber}
                      onChange={(e) => {
                        messengerSyncService.updateChannelConfig('signal', { phoneNumber: e.target.value });
                        refreshMessengersState();
                      }}
                      placeholder="+380..."
                      className="h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                    />
                    <div className="relative">
                      <input
                        type={showMsgSecrets.signal ? 'text' : 'password'}
                        value={msgSecrets.signalApiToken}
                        onChange={(e) => {
                          const next = messengerSyncService.updateSecrets({ signalApiToken: e.target.value });
                          setMsgSecrets(next);
                        }}
                        placeholder={t('Auth token (optional)', 'Токен (опц.)', 'Токен (опц.)')}
                        className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMsgSecrets((s) => ({ ...s, signal: !s.signal }))}
                        aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                      >
                        {showMsgSecrets.signal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                {messengersState.channels.signal.lastError && (
                  <p className="text-[11px] text-danger break-words">{messengersState.channels.signal.lastError}</p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="text-[10.5px] text-muted flex items-center justify-between">
                  <span>{t('Polls /v1/receive/<number> on your local or HTTPS bridge.', 'Опрашивает /v1/receive/<номер> вашего signal-cli моста.', 'Опитує /v1/receive/<номер> вашого signal-cli мосту.')}</span>
                  {messengersState.channels.signal.lastSyncAt && (
                    <span className="tabular shrink-0 ml-2">
                      {format(new Date(messengersState.channels.signal.lastSyncAt), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingChannel !== null || messengersSyncing}
                    onClick={async () => {
                      setSyncingChannel('signal');
                      setStatusMsg(null);
                      setActionError(null);
                      messengerSyncService.updateChannelConfig('signal', { enabled: true });
                      refreshMessengersState();
                      const res = await syncMessengers('signal');
                      setSyncingChannel(null);
                      if (res.ok) notify(res.message);
                      else setActionError(res.message);
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingChannel === 'signal' ? 'animate-spin' : ''}`} />
                    {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushTestMessengerMessage('signal');
                      notify(t('Test Signal message added to Overview.', 'Тестовое сообщение Signal добавлено в «Обзор».', 'Тестове повідомлення Signal додано в «Огляд».'));
                    }}
                    className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                  >
                    {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.disconnectChannel('signal');
                      setMsgSecrets(messengerSyncService.getSecrets());
                      refreshMessengersState();
                    }}
                    className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
                  >
                    {t('Reset', 'Сбросить', 'Скинути')}
                  </button>
                </div>
              </div>
            </BentoCard>

            {/* Gmail */}
            <BentoCard className="p-5 flex flex-col justify-between gap-3.5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#F87171]/15 text-[#F87171]">
                      <Mail className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-medium text-ink">Gmail</h2>
                      <p className="text-[11px] text-muted">
                        {messengersState.channels.gmail.mode === 'app_password'
                          ? 'Atom Inbox Feed (App Password)'
                          : 'Gmail REST API (OAuth Bearer)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-full bg-inset border border-line p-0.5 text-[10.5px]">
                      {(['app_password', 'oauth'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            messengerSyncService.updateChannelConfig('gmail', { mode: m });
                            refreshMessengersState();
                          }}
                          className={`px-2 py-0.5 rounded-full transition-colors ${
                            messengersState.channels.gmail.mode === m ? 'bg-card text-ink shadow-sm' : 'text-muted'
                          }`}
                        >
                          {m === 'app_password' ? 'App Pass' : 'OAuth'}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={messengersState.channels.gmail.enabled}
                      aria-label="Gmail sync"
                      onClick={() => {
                        messengerSyncService.updateChannelConfig('gmail', {
                          enabled: !messengersState.channels.gmail.enabled,
                        });
                        refreshMessengersState();
                      }}
                      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                        messengersState.channels.gmail.enabled ? 'bg-accent-ink' : 'bg-line'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                          messengersState.channels.gmail.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {messengersState.channels.gmail.mode === 'app_password' ? (
                  <div className="space-y-2">
                    <input
                      type="email"
                      value={messengersState.channels.gmail.email}
                      onChange={(e) => {
                        messengerSyncService.updateChannelConfig('gmail', { email: e.target.value });
                        refreshMessengersState();
                      }}
                      placeholder="name@gmail.com"
                      className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                    />
                    <div className="relative">
                      <input
                        type={showMsgSecrets.gmail ? 'text' : 'password'}
                        value={msgSecrets.gmailAppPassword}
                        onChange={(e) => {
                          const next = messengerSyncService.updateSecrets({ gmailAppPassword: e.target.value });
                          setMsgSecrets(next);
                        }}
                        placeholder={t('16-char Google App Password…', '16-значный пароль приложений Google…', '16-значний пароль додатків Google…')}
                        className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMsgSecrets((s) => ({ ...s, gmail: !s.gmail }))}
                        aria-label={t('Show password', 'Показать пароль', 'Показати пароль')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                      >
                        {showMsgSecrets.gmail ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type={showMsgSecrets.gmail ? 'text' : 'password'}
                      value={msgSecrets.gmailOauthToken}
                      onChange={(e) => {
                        const next = messengerSyncService.updateSecrets({ gmailOauthToken: e.target.value });
                        setMsgSecrets(next);
                      }}
                      placeholder={t('OAuth 2.0 Bearer access token…', 'OAuth 2.0 Bearer access token…', 'OAuth 2.0 Bearer access token…')}
                      className="w-full h-9 rounded-xl bg-inset border border-line pl-3 pr-9 text-xs text-ink outline-none focus:border-accent-ink/60 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMsgSecrets((s) => ({ ...s, gmail: !s.gmail }))}
                      aria-label={t('Show token', 'Показать токен', 'Показати токен')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showMsgSecrets.gmail ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}

                {messengersState.channels.gmail.lastError && (
                  <p className="text-[11px] text-danger break-words">{messengersState.channels.gmail.lastError}</p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="text-[10.5px] text-muted flex items-center justify-between">
                  <span>{t('Create an App Password in Google Account → Security.', 'Создайте пароль приложения в Google Аккаунт → Безопасность.', 'Створіть пароль додатка в Google Акаунт → Безпека.')}</span>
                  {messengersState.channels.gmail.lastSyncAt && (
                    <span className="tabular shrink-0 ml-2">
                      {format(new Date(messengersState.channels.gmail.lastSyncAt), 'HH:mm')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingChannel !== null || messengersSyncing}
                    onClick={async () => {
                      setSyncingChannel('gmail');
                      setStatusMsg(null);
                      setActionError(null);
                      messengerSyncService.updateChannelConfig('gmail', { enabled: true });
                      refreshMessengersState();
                      const res = await syncMessengers('gmail');
                      setSyncingChannel(null);
                      if (res.ok) notify(res.message);
                      else setActionError(res.message);
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-accent/20 text-accent-ink border border-accent/60 text-xs font-medium hover:bg-accent/30"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingChannel === 'gmail' ? 'animate-spin' : ''}`} />
                    {t('Test & Sync', 'Проверить и синхр.', 'Перевірити і синхр.')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushTestMessengerMessage('gmail');
                      notify(t('Test Gmail notification added to Overview.', 'Тестовое письмо Gmail добавлено в «Обзор».', 'Тестовий лист Gmail додано в «Огляд».'));
                    }}
                    className="h-8 px-3 rounded-xl bg-inset border border-line text-xs text-ink hover:border-accent/50"
                  >
                    {t('Test notice', 'Тест-СМС', 'Тест-СМС')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      messengerSyncService.disconnectChannel('gmail');
                      setMsgSecrets(messengerSyncService.getSecrets());
                      refreshMessengersState();
                    }}
                    className="ml-auto h-8 px-2.5 rounded-xl text-xs text-muted hover:text-danger"
                  >
                    {t('Reset', 'Сбросить', 'Скинути')}
                  </button>
                </div>
              </div>
            </BentoCard>
          </div>
        </div>
      )}

      {/* TAB 3: CATEGORIES & AUTO-CATEGORIZATION RULES */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <BentoCard className="lg:col-span-6 p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Tag className="w-4 h-4 text-accent-ink" />
                <h2>{t('Categories & Monthly Limits', 'Категории и лимиты', 'Категорії та ліміти')}</h2>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
                {categories.length}
              </span>
            </div>

            <div className="bento-inner p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-ink">
                  <span>{t('Overall Monthly Budget', 'Общий бюджет месяца', 'Загальний бюджет місяця')}</span>
                  {effectiveBudgetPreview.source !== 'none' && (
                    <span className="px-2 py-0.5 rounded-full bg-card border border-line text-[10px] text-muted font-normal">
                      {effectiveBudgetPreview.source === 'month_override'
                        ? t('This month', 'Этот месяц', 'Цей місяць')
                        : effectiveBudgetPreview.source === 'default'
                        ? t('Default', 'Базовый', 'Базовий')
                        : t('Sum of categories', 'Сумма категорий', 'Сума категорій')}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-muted tabular-nums mt-0.5 truncate">
                  {effectiveBudgetPreview.amount !== null
                    ? `${effectiveBudgetPreview.spentInDisplay.toLocaleString(intlLoc, {
                        maximumFractionDigits: 0,
                      })} / ${effectiveBudgetPreview.amount.toLocaleString(intlLoc, {
                        maximumFractionDigits: 0,
                      })} ${displayCurrency}`
                    : t('Not set — click Configure to set a limit', 'Не задан — нажмите «Настроить»', 'Не задано — натисніть «Налаштувати»')}
                </div>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowBudgetModal(true)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-card border border-line text-xs font-medium text-ink hover:border-accent/60 transition-colors shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent-ink" />
                {t('Configure', 'Настроить', 'Налаштувати')}
              </button>
            </div>

            <form onSubmit={handleAddCategory} className="space-y-2">
              <fieldset disabled={disabled} className="min-w-0 space-y-2">
                <div className="flex gap-2">
                  <input
                    id="settings-category-name"
                    type="text"
                    required
                    placeholder={t('Category name (e.g. Groceries)…', 'Название категории (напр. Продукты)…', 'Назва категорії (напр. Продукти)…')}
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    className="min-w-0 flex-1 h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                  />
                  <input
                    type="color"
                    aria-label={t('Category color', 'Цвет категории', 'Колір категорії')}
                    value={catColor}
                    onChange={(e) => setCatColor(e.target.value)}
                    className="w-9 h-9 rounded-xl border border-line bg-transparent cursor-pointer shrink-0"
                  />
                </div>
                <div
                  className={`grid gap-2 items-center ${
                    catType === 'expense'
                      ? 'grid-cols-[118px_minmax(0,1fr)_auto]'
                      : 'grid-cols-[minmax(0,1fr)_auto]'
                  }`}
                >
                  <SoftSelect<CategoryType>
                    ariaLabel={t('Category type', 'Тип категории', 'Тип категорії')}
                    value={catType}
                    onChange={(val) => setCatType(val)}
                    disabled={disabled}
                    fullWidth
                    menuMinWidth={130}
                    options={[
                      { value: 'expense', label: t('Expense', 'Расход', 'Витрата') },
                      { value: 'income', label: t('Income', 'Доход', 'Дохід') },
                    ]}
                  />
                  {catType === 'expense' && (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={t('Limit, UAH', 'Лимит, UAH', 'Ліміт, UAH')}
                      placeholder={t('Monthly limit, UAH', 'Лимит в мес., UAH', 'Ліміт на міс., UAH')}
                      value={catLimit}
                      onChange={(e) => setCatLimit(e.target.value)}
                      className="min-w-0 w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                    />
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('Add', 'Добавить', 'Додати')}
                  </button>
                </div>
              </fieldset>
            </form>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder={t('Filter categories…', 'Поиск категорий…', 'Пошук категорій…')}
                className="w-full h-9 rounded-xl bg-inset border border-line pl-8 pr-8 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
              {catSearch && (
                <button
                  type="button"
                  onClick={() => setCatSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="divide-y divide-line max-h-[460px] overflow-y-auto pr-0.5 flex-1">
              {!loading && !loadError && filteredCategories.length === 0 && (
                <p className="py-6 text-center text-xs text-muted">
                  {t('No categories found.', 'Категории не найдены.', 'Категорії не знайдені.')}
                </p>
              )}
              {filteredCategories.map((cat) => {
                const spent = spentByCategoryId.get(cat.id) ?? 0;
                const limit = cat.monthly_limit ?? 0;
                const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
                const pctColor =
                  limit <= 0
                    ? 'bg-accent'
                    : spent > limit
                    ? 'bg-danger'
                    : pct >= 80
                    ? 'bg-warn'
                    : 'bg-accent';

                return (
                  <div key={cat.id} className="bento-row px-2.5 py-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="font-medium text-ink truncate">{cat.name}</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-inset border border-line/70 text-[10px] text-muted shrink-0">
                          {cat.type === 'expense' ? t('Expense', 'Расход', 'Витрата') : t('Income', 'Доход', 'Дохід')}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {cat.monthly_limit !== null && (
                          <span className="tabular-nums text-[11px] text-muted">
                            {spent.toLocaleString(intlLoc, { maximumFractionDigits: 0 })} /{' '}
                            {cat.monthly_limit.toLocaleString(intlLoc)} UAH
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={`${t('Edit', 'Редактировать', 'Редагувати')} ${cat.name}`}
                          onClick={() => openEditCategory(cat)}
                          className="p-1 text-muted hover:text-ink transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={`${t('Delete', 'Удалить', 'Видалити')} ${cat.name}`}
                          onClick={() =>
                            setDeleteTarget({ kind: 'category', id: cat.id, name: cat.name })
                          }
                          className="p-1 text-muted hover:text-danger transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {cat.type === 'expense' && limit > 0 && (
                      <div className="flex items-center gap-2 pl-4">
                        <div className="flex-1 h-1.5 rounded-full bg-inset overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pctColor} transition-all`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[10.5px] tabular-nums ${
                            spent > limit ? 'text-danger' : pct >= 80 ? 'text-warn' : 'text-muted'
                          }`}
                        >
                          {Math.round((spent / limit) * 100)}%
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </BentoCard>

          <BentoCard className="lg:col-span-6 p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Sparkles className="w-4 h-4 text-warn" />
                <h2>{t('Auto-Categorization Rules', 'Правила автокатегоризации', 'Правила автокатегоризації')}</h2>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-inset border border-line text-[11px] text-muted tabular-nums">
                {rules.length}
              </span>
            </div>

            <form onSubmit={handleAddRule} className="space-y-2">
              <fieldset disabled={disabled || categories.length === 0} className="min-w-0 space-y-2">
                <input
                  id="settings-rule-keyword"
                  type="text"
                  required
                  placeholder={t('Keyword (e.g. ATB, Bolt)…', 'Ключевое слово (напр. АТБ, Bolt)…', 'Ключове слово (напр. АТБ, Bolt)…')}
                  value={ruleKeyword}
                  onChange={(e) => setRuleKeyword(e.target.value)}
                  className="w-full h-9 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
                />
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                  <SoftSelect
                    ariaLabel={t('Category for rule', 'Категория для правила', 'Категорія для правила')}
                    value={ruleCategoryId}
                    onChange={(val) => setRuleCategoryId(val)}
                    disabled={disabled || categories.length === 0}
                    fullWidth
                    placeholder={t('Add a category first', 'Сначала добавьте категорию', 'Спочатку додайте категорію')}
                    options={categories.map((c) => ({
                      value: c.id,
                      label: c.name,
                      dotColor: c.color,
                    }))}
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 h-9 px-3.5 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90 shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('Add rule', 'Добавить', 'Додати')}
                  </button>
                </div>
              </fieldset>
            </form>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                  placeholder={t('Filter rules…', 'Поиск по правилам…', 'Пошук за правилами…')}
                  className="w-full h-9 rounded-xl bg-inset border border-line pl-8 pr-8 text-xs text-ink outline-none focus:border-accent-ink/60"
                />
                {ruleSearch && (
                  <button
                    type="button"
                    onClick={() => setRuleSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="inline-flex rounded-xl bg-inset border border-line p-0.5 text-[11px] shrink-0">
                {(
                  [
                    ['keyword', t('Keyword', 'По слову', 'За словом')],
                    ['category', t('Category', 'По катег.', 'За катег.')],
                  ] as [RuleSortBy, string][]
                ).map(([s, lbl]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setRuleSort(s)}
                    className={`px-2.5 py-1.5 rounded-[10px] font-medium transition-colors ${
                      ruleSort === s ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-line max-h-[460px] overflow-y-auto pr-0.5 flex-1">
              {!loading && !loadError && filteredRules.length === 0 && (
                <p className="py-6 text-center text-xs text-muted">
                  {t('No rules found.', 'Правила не найдены.', 'Правил не знайдено.')}
                </p>
              )}
              {filteredRules.map((r) => {
                const cat = catMap.get(r.category_id);
                const isActive = r.is_active !== 0;
                return (
                  <div
                    key={r.id}
                    className={`bento-row px-2.5 py-2.5 flex items-center justify-between text-xs gap-2 ${
                      isActive ? '' : 'opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-ink truncate">&ldquo;{r.keyword}&rdquo;</span>
                      <span className="text-faint shrink-0">→</span>
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-inset border border-line/70 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color ?? '#94a3b8' }}
                        />
                        <span className="truncate text-ink">
                          {cat?.name ?? t('Deleted', 'Удалена', 'Видалена')}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        aria-label={`${t('Toggle rule', 'Переключить правило', 'Перемкнути правило')} ${r.keyword}`}
                        disabled={disabled}
                        onClick={() => handleToggleRule(r)}
                        className={`relative w-8 h-[18px] rounded-full transition-colors ${
                          isActive ? 'bg-accent-ink' : 'bg-line'
                        }`}
                      >
                        <span
                          className={`block w-3.5 h-3.5 rounded-full bg-canvas shadow transition-transform ${
                            isActive ? 'translate-x-[15px]' : 'translate-x-[2px]'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${t('Edit rule', 'Редактировать правило', 'Редагувати правило')} ${r.keyword}`}
                        onClick={() => openEditRule(r)}
                        className="p-1 text-muted hover:text-ink transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`${t('Delete rule', 'Удалить правило', 'Видалити правило')} ${r.keyword}`}
                        onClick={() =>
                          setDeleteTarget({ kind: 'rule', id: r.id, name: r.keyword })
                        }
                        className="p-1 text-muted hover:text-danger transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </BentoCard>
        </div>
      )}

      {/* TAB 4: KEYBOARD SHORTCUTS */}
      {activeTab === 'hotkeys' && (
        <div className="space-y-4">
          <BentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Keyboard className="w-4 h-4 text-accent-ink shrink-0" />
              <div>
                <div className="text-xs font-medium text-ink">
                  {t('Enable keyboard shortcuts', 'Включить горячие клавиши', 'Увімкнути гарячі клавіші')}
                </div>
                <div className="text-[11px] text-muted">
                  {t(
                    'Works across all keyboard layouts (EN / RU / UA).',
                    'Работают при любой раскладке клавиатуры (EN / RU / UA).',
                    'Працюють за будь-якої розкладки клавіатури (EN / RU / UA).'
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setRecordingId(null);
                  resetHotkeys();
                  notify(t('Shortcuts reset to defaults.', 'Горячие клавиши сброшены.', 'Гарячі клавіші скинуто.'));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-inset border border-line text-xs text-muted hover:text-ink transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('Reset defaults', 'Сбросить по умолчанию', 'Скинути за замовчуванням')}
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={hotkeys.enabled}
                aria-label={t('Enable keyboard shortcuts', 'Включить горячие клавиши', 'Увімкнути гарячі клавіші')}
                onClick={() => setHotkeysEnabled(!hotkeys.enabled)}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  hotkeys.enabled ? 'bg-accent-ink' : 'bg-line'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-canvas shadow transition-transform ${
                    hotkeys.enabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                  }`}
                />
              </button>
            </div>
          </BentoCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {(
              [
                ['navigation', t('Navigation', 'Навигация', 'Навігація')],
                ['actions', t('Quick Actions', 'Быстрые действия', 'Швидкі дії')],
              ] as const
            ).map(([groupId, groupTitle]) => (
              <BentoCard key={groupId} className="p-5 space-y-3">
                <h2 className="text-sm font-medium text-ink">{groupTitle}</h2>
                <div className="divide-y divide-line">
                  {HOTKEY_META.filter((m) => m.group === groupId).map((meta) => {
                    const isRec = recordingId === meta.id;
                    const combo = hotkeys.bindings[meta.id] || DEFAULT_HOTKEYS[meta.id];
                    return (
                      <div key={meta.id} className="bento-row px-2 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink">{meta.label[locale]}</div>
                          <div className="text-[11px] text-muted truncate">{meta.description[locale]}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <kbd className="px-2.5 py-1 rounded-lg bg-inset border border-line text-[11px] font-mono text-ink">
                            {isRec
                              ? t('Press keys…', 'Нажмите…', 'Натисніть…')
                              : formatCombo(combo)}
                          </kbd>
                          <button
                            type="button"
                            disabled={!hotkeys.enabled}
                            onClick={() => setRecordingId(isRec ? null : meta.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              isRec
                                ? 'bg-accent/20 text-accent-ink border-accent/60'
                                : 'bg-inset border-line text-muted hover:text-ink'
                            }`}
                          >
                            {isRec
                              ? t('Cancel', 'Отмена', 'Скасувати')
                              : t('Change', 'Изменить', 'Змінити')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </BentoCard>
            ))}
          </div>
        </div>
      )}

      {/* Add Other Bank Modal */}
      <SoftModal
        open={showAddBankModal}
        onClose={() => setShowAddBankModal(false)}
        title={t('Add Bank', 'Добавить банк', 'Додати банк')}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleCreateCustomBank(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs text-muted mb-1">
              {t('Bank name', 'Название банка', 'Назва банку')}
            </label>
            <input
              type="text"
              required
              autoFocus
              value={newBankName}
              onChange={(e) => setNewBankName(e.target.value)}
              placeholder={t('e.g. PUMB, Sense Bank, Revolut', 'Например: ПУМБ, Sense Bank', 'Наприклад: ПУМБ, Sense Bank')}
              className="w-full h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-muted mb-1">
                {t('Connection mode', 'Режим подключения', 'Режим підключення')}
              </label>
              <SoftSelect<CustomBankMode>
                value={newBankMode}
                onChange={(val) => setNewBankMode(val)}
                ariaLabel={t('Connection mode', 'Режим подключения', 'Режим підключення')}
                options={[
                  { value: 'manual', label: t('Manual / CSV / XLSX', 'Вручную / CSV / XLSX', 'Вручну / CSV / XLSX') },
                  { value: 'rest_api', label: 'REST API (HTTPS)' },
                ]}
              />
            </div>
            <div>
              <label className="block text-xs text-muted mb-1">
                {t('Currency', 'Валюта', 'Валюта')}
              </label>
              <SoftSelect
                value={newBankCurrency}
                onChange={(val) => setNewBankCurrency(val)}
                ariaLabel={t('Currency', 'Валюта', 'Валюта')}
                options={[
                  { value: 'UAH', label: 'UAH' },
                  { value: 'USD', label: 'USD' },
                  { value: 'EUR', label: 'EUR' },
                  { value: 'PLN', label: 'PLN' },
                  { value: 'GBP', label: 'GBP' },
                ]}
              />
            </div>
          </div>

          {newBankMode === 'rest_api' && (
            <div className="bento-inner p-3 space-y-2.5">
              <input
                type="url"
                value={newBankUrl}
                onChange={(e) => setNewBankUrl(e.target.value)}
                placeholder="https://api.example.com/v1/accounts"
                className="w-full h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newBankHeader}
                  onChange={(e) => setNewBankHeader(e.target.value)}
                  placeholder="Authorization"
                  className="h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                />
                <input
                  type="password"
                  value={newBankToken}
                  onChange={(e) => setNewBankToken(e.target.value)}
                  placeholder={t('API Key / Bearer', 'API-ключ / Токен', 'API-ключ / Токен')}
                  className="h-9 rounded-xl bg-card border border-line px-3 text-xs font-mono text-ink outline-none focus:border-accent-ink/60"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={newBankCreateWallet}
              onChange={(e) => setNewBankCreateWallet(e.target.checked)}
              className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
            />
            {t(
              'Also create local account in Banking',
              'Сразу создать счёт в разделе «Финансы»',
              'Одразу створити рахунок у розділі «Фінанси»'
            )}
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddBankModal(false)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={!newBankName.trim()}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Add bank', 'Добавить', 'Додати')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* Edit Category Modal */}
      <SoftModal
        open={Boolean(editCat)}
        onClose={() => !busy && setEditCat(null)}
        title={t('Edit category', 'Редактировать категорию', 'Редагувати категорію')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleSaveCategory} className="space-y-3.5">
          <div className="flex gap-2">
            <input
              type="text"
              required
              value={editCatName}
              onChange={(e) => setEditCatName(e.target.value)}
              className="flex-1 min-w-0 h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
            />
            <input
              type="color"
              value={editCatColor}
              onChange={(e) => setEditCatColor(e.target.value)}
              className="w-10 h-10 rounded-xl border border-line bg-transparent cursor-pointer shrink-0"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SoftSelect<CategoryType>
              ariaLabel={t('Category type', 'Тип категории', 'Тип категорії')}
              value={editCatType}
              onChange={(val) => setEditCatType(val)}
              fullWidth
              options={[
                { value: 'expense', label: t('Expense', 'Расход', 'Витрата') },
                { value: 'income', label: t('Income', 'Доход', 'Дохід') },
              ]}
            />
            {editCatType === 'expense' && (
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder={t('Limit, UAH', 'Лимит, UAH', 'Ліміт, UAH')}
                value={editCatLimit}
                onChange={(e) => setEditCatLimit(e.target.value)}
                className="h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
              />
            )}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditCat(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* Edit Rule Modal */}
      <SoftModal
        open={Boolean(editRule)}
        onClose={() => !busy && setEditRule(null)}
        title={t('Edit rule', 'Редактировать правило', 'Редагувати правило')}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleSaveRule} className="space-y-3.5">
          <input
            type="text"
            required
            value={editRuleKeyword}
            onChange={(e) => setEditRuleKeyword(e.target.value)}
            placeholder={t('Keyword', 'Ключевое слово', 'Ключове слово')}
            className="w-full h-10 rounded-xl bg-inset border border-line px-3 text-xs text-ink outline-none focus:border-accent-ink/60"
          />
          <SoftSelect<RuleMatchType>
            ariaLabel={t('Match type', 'Тип совпадения', 'Тип збігу')}
            value={editRuleMatchType}
            onChange={(val) => setEditRuleMatchType(val)}
            fullWidth
            options={[
              { value: 'contains', label: t('Contains', 'Содержит', 'Містить') },
              { value: 'starts_with', label: t('Starts with', 'Начинается с', 'Починається з') },
              { value: 'exact', label: t('Exact match', 'Точное совпадение', 'Точний збіг') },
            ]}
          />
          <SoftSelect
            ariaLabel={t('Category', 'Категория', 'Категорія')}
            value={editRuleCategoryId}
            onChange={(val) => setEditRuleCategoryId(val)}
            fullWidth
            options={categories.map((c) => ({
              value: c.id,
              label: c.name,
              dotColor: c.color,
            }))}
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditRule(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-ink text-canvas text-xs font-semibold hover:opacity-90"
            >
              {t('Save', 'Сохранить', 'Зберегти')}
            </button>
          </div>
        </form>
      </SoftModal>

      {/* Delete confirmation */}
      <SoftModal
        open={Boolean(deleteTarget)}
        onClose={() => !busy && setDeleteTarget(null)}
        title={deleteTarget ? `${t('Delete', 'Удалить', 'Видалити')} “${deleteTarget.name}”?` : ''}
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          {deleteTarget?.kind === 'category' && (
            <p className="text-xs text-muted leading-relaxed">
              {linkedRulesCount > 0
                ? t(
                    `Linked auto-categorization rules (${linkedRulesCount}) will also be deleted. Existing transactions will remain uncategorized.`,
                    `Также будут удалены связанные правила автокатегоризации (${linkedRulesCount} шт.). Существующие операции сохранятся без категории.`,
                    `Також буде видалено пов’язані правила автокатегоризації (${linkedRulesCount} шт.). Існуючі операції збережуться без категорії.`
                  )
                : t(
                    'Existing transactions will be kept as uncategorized. This action cannot be undone.',
                    'Существующие операции сохранятся, но станут без категории. Это действие нельзя отменить.',
                    'Існуючі операції збережуться без категорії. Цю дію неможливо скасувати.'
                  )}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
              className="px-4 py-2 rounded-xl text-xs text-muted hover:text-ink"
            >
              {t('Cancel', 'Отмена', 'Скасувати')}
            </button>
            <button
              type="button"
              disabled={disabled && deleteTarget?.kind !== 'custom_bank'}
              onClick={handleDelete}
              className="px-4 py-2 rounded-xl bg-danger text-white text-xs font-semibold hover:opacity-90"
            >
              {t('Delete', 'Удалить', 'Видалити')}
            </button>
          </div>
        </div>
      </SoftModal>

      <MonthlyBudgetModal
        open={showBudgetModal}
        month={currentMonth}
        onClose={() => setShowBudgetModal(false)}
        onSaved={loadAll}
      />

      {showImport && (
        <Suspense
          fallback={
            <SoftModal open onClose={() => setShowImport(false)} maxWidthClass="max-w-sm">
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted">
                <LoaderCircle className="w-4 h-4 animate-spin" />
                {t('Loading statement importer…', 'Загрузка импорта…', 'Завантаження імпорту…')}
              </div>
            </SoftModal>
          }
        >
          <StatementImportModal
            accounts={accounts}
            categories={categories}
            onClose={() => setShowImport(false)}
            onImported={async () => {
              await loadAll();
              bumpRevision();
              notify(t('Statement imported.', 'Выписка импортирована.', 'Виписку імпортовано.'));
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
