# TauriOS

![Version](https://img.shields.io/badge/version-0.6.1-3b82f6)
![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-orange?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local--first-003B57?logo=sqlite&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)

> **EN:** TauriOS is a local-first Windows personal organizer and finance workspace built with **Tauri v2 (Rust + WebView2)**, **React 18**, **TypeScript**, and **SQLite**. It brings together daily tasks, a recurring calendar with native Windows reminders, multi-currency banking & budgets, Markdown notes, analytics, encrypted Google Drive sync, and customizable Windows Glass/Acrylic transparency.
>
> **RU:** Локальный (local-first) персональный органайзер и центр управления финансами для Windows с нативной прозрачностью **Windows Glass / Acrylic / Mica**, встроенным **SQLite**-хранилищем, шифрованным хранилищем секретов **Windows DPAPI** и опциональной зашифрованной синхронизацией через Google Drive.

## Скриншоты интерфейса

| Тёмная тема (`Night` + `Crystal` + `Clear Blur`) | Светлая тема (`Light Glass`) |
| --- | --- |
| ![TauriOS Dark Overview](tests/baselines/overview-dark.png) | ![TauriOS Light Overview](tests/baselines/overview-light.png) |

## Основные разделы

1. **Overview (Daily Overview)** — главный дашборд:
   - компактные радиальные индикаторы прогресса (масштаб 80%): `Daily Tasks`, `Monthly Budget`, `Notes`;
   - карточки `Total Balance` и `Quick Action`;
   - объединённый двухлинейный график `Tasks Activity & Completion` (`Planned` vs `Completed` + процент выполнения);
   - цветовая разбивка `Task Distribution` по приоритетам (`Urgent` / `High` / `Medium` / `Low`);
   - блоки `Module Status`, `Budget & Focus`, `Today` с быстрым добавлением задач, единый `Inbox` (Telegram / WhatsApp / Signal / Gmail) и `Recent Notes`.
2. **Tasks** — доска задач на день:
   - верхняя панель быстрого ввода, приоритеты, теги и время;
   - перенос незавершённых задач на завтра (`Rollover`);
   - поиск, фильтры, график `Productivity` (7 дней — штриховые столбцы, 30 дней — область);
   - виджеты `In Focus`, `Next Deadline`, `Projects & Tags`.
3. **Calendar** — планировщик и напоминания:
   - режимы `Month` / `Week` / `Year`;
   - повторяющиеся задачи (`daily` / `weekly` / `monthly` / `yearly`);
   - фоновый Rust-планировщик с нативными уведомлениями Windows и сворачиванием в системный трей.
4. **Banking (Финансы)** — мультивалютный учёт:
   - счета и кошельки (`UAH` / `USD` / `EUR`) с актуальной конвертацией курсов (NBU / PrivatBank);
   - синхронизация с **Monobank**, **PrivatBank** и пользовательскими банковскими эндпоинтами;
   - импорт банковских выписок **CSV / XLSX**;
   - исключение парных межвалютных переводов (FX transfers) из сумм доходов и расходов;
   - правила авто-категоризации, интерактивная диаграмма `Spending by Category`, `CategoryPicker 2.0`, общие и по-категорийные месячные бюджеты, привязка заметок и чеков/вложений.
5. **Notes** — рабочее пространство заметок в стиле Apple Notes:
   - 3-колоночный Markdown-редактор и предпросмотр;
   - интерактивные чеклисты, блокноты, избранное, теги, корзина с отменой удаления;
   - привязанные транзакции, офлайн-вложения и защита черновиков от сбоев.
6. **Analytics** — финансовая аналитика:
   - ключевые показатели доходов, расходов и чистого баланса за месяц;
   - дневной график расходов, круговая разбивка по категориям, прогресс бюджетов и предупреждения.
7. **Settings & Transparency Studio** — настройка внешнего вида и интеграций:
   - живое предпросмотр-превью `GlassStudioPreview`;
   - 4 нативных материала окна Windows: `Acrylic`, `Mica`, `Mica Alt`, `Clear Blur` (по умолчанию);
   - тонкая регулировка прозрачности окна, матовости фона, прозрачности верхней панели и режима `Seamless titlebar`, прозрачности и размытия виджетов, прозрачности панели навигации, насыщенности стекла и свечения граней;
   - 4 профиля стекла (`Dense`, `Glass`, `Ultra Glass`, `Crystal`) и сброс настроек;
   - 9 встроенных фонов (`Night`, `Desktop Glass`, `Minimal`, `Ocean`, `Sage Mist`, `Aurora`, `Warm Dusk`, `Sunset`, `Mist`) + загрузка собственного фото;
   - 3 варианта навигации: `Top`, `Side (auto)` (выезжающая боковая панель, по умолчанию), `Side (pinned)`;
   - темы `Light` / `Dark` / `Auto`, локализация **EN / RU / UA**;
   - глобальная командная палитра `Ctrl+K` и настраиваемые горячие клавиши;
   - локальный бэкап SQLite (`VACUUM INTO`), экспорт/импорт JSON, зашифрованная синхронизация с Google Drive (`TauriOS/{sync,backups,attachments}`, AES-256-GCM, LWW-слияние, хранение 7 бэкапов) и интеграции мессенджеров.

## Архитектура Local-First и безопасность

- **Основное хранилище — локальный SQLite** (`tauri-plugin-sql` + `sqlx`, 5 миграций в [`src/db/migrations/`](src/db/migrations/)).
- **Офлайн-кэш вложений** в `app_data_dir/attachments/` (лимит 25 MB) с последующей синхронизацией в `TauriOS/{sync,backups,attachments}` на Google Drive.
- **Шифрование секретов через Windows DPAPI** ([`src-tauri/src/secure_store.rs`](src-tauri/src/secure_store.rs)) — OAuth-токены, банковские токены и ключ шифрования AES-256-GCM для Drive никогда не хранятся в открытом `localStorage`.
- **Строгая политика безопасности Tauri v2**: жёсткий CSP ([`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json)), минимально необходимые разрешения ([`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json)) и Rust HTTP-прокси с SSRF allowlist для банковских и мессенджер-интеграций.

## Стек технологий

| Слой | Технологии |
| --- | --- |
| Desktop Runtime | **Tauri v2**, **Rust (2021)**, WebView2, Win32 DWM API (`windows` 0.62) |
| Frontend | **React 18**, **TypeScript 5.7**, **Vite 6**, **Tailwind CSS 3.4** |
| UI & Motion | **Framer Motion 15**, **Lucide Icons**, Inter Variable |
| State & Data | **Zustand 5**, **SQLite** (`tauri-plugin-sql`, `sqlx` 0.8), `papaparse`, `xlsx`, `date-fns`, `qrcode` |
| Crypto & Sync | **AES-256-GCM**, **PBKDF2**, **SHA-256**, **Windows DPAPI**, Google Drive API |
| Testing | Node test runner, **Playwright** (visual & contrast regression checks), `cargo test`, `clippy` |

## Быстрый старт и проверка (Windows PowerShell 5.1)

Требования: **Node.js**, **Rust** (с компонентами `rustfmt` и `clippy`), MSVC Build Tools, WebView2 и Microsoft Edge (для Playwright UI-тестов).

> В Windows PowerShell 5.1 используйте `npm.cmd` и `npx.cmd` (политика выполнения блокирует `npm.ps1`), а перед запуском `cargo` / `tauri` добавляйте Cargo в `PATH`.

```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

# Установка зависимостей
npm.cmd ci

# Локальное превью с одноразовыми демо-данными (без доступа к реальному профилю)
npm.cmd run preview:desktop

# Режим разработки Tauri (при необходимости сначала завершите запущенный life-organizer)
Stop-Process -Name "life-organizer" -Force -ErrorAction SilentlyContinue
npm.cmd run tauri dev
```

### Команды проверки и сборки

```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

# Метаданные, типы, форматирование и продакшен-сборка фронтенда
npm.cmd run check:metadata
npm.cmd run typecheck
npm.cmd run format:check
npm.cmd run build

# Модульные тесты Node и Playwright UI-проверки (после build)
npm.cmd test
npm.cmd run test:ui

# Проверки Rust (форматирование, тесты, clippy)
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# Полный пайплайн проверки (как в CI)
npm.cmd run verify

# Сборка установщиков Windows (.exe / .msi / NSIS)
npm.cmd run tauri build
```

Готовые артефакты сборки создаются в:
- `src-tauri/target/release/life-organizer.exe`
- `src-tauri/target/release/bundle/msi/`
- `src-tauri/target/release/bundle/nsis/`

## Документация репозитория

- [CONTRIBUTING.md](docs/CONTRIBUTING.md) — процесс разработки, ветвление, защищённый `main` и правила PR.
- [CI-AND-RUNTIME-SPEC.md](docs/CI-AND-RUNTIME-SPEC.md) — спецификация проверок CI и Windows runtime.
- [UI-OVERHAUL-2.0-CONTRACT.md](docs/UI-OVERHAUL-2.0-CONTRACT.md) — контракт визуальной системы и дизайн-токенов.
- [GOOGLE-DRIVE-SYNC-CONTRACTS.md](docs/GOOGLE-DRIVE-SYNC-CONTRACTS.md) — контракты зашифрованной синхронизации Google Drive.
- [UX-ROADMAP.md](docs/UX-ROADMAP.md) — дорожная карта развития UX.
