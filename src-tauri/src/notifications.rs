use chrono::{DateTime, Days, Months, Utc};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::str::FromStr;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

/// Background reminder polling interval (kept within 30-60s to avoid micro-freezes or SQLite contention).
pub const REMINDER_POLL_INTERVAL_SECS: u64 = 45;
pub const SQLITE_BUSY_TIMEOUT_MS: u64 = 5_000;

static REMINDER_POOL: OnceLock<Mutex<Option<(String, SqlitePool)>>> = OnceLock::new();

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DueReminder {
    pub id: String,
    pub title: String,
    pub scheduled_date: String,
    pub scheduled_time: Option<String>,
    pub trigger_at: String,
    pub recurrence_rule: String,
    pub recurrence_interval: i64,
    pub recurrence_end_date: Option<String>,
}

pub fn format_reminder_title(locale: &str, title: &str) -> String {
    match locale {
        "en" => format!("Reminder: {}", title),
        "uk" => format!("Нагадування: {}", title),
        _ => format!("Напоминание: {}", title),
    }
}

pub fn format_reminder_body_localized(
    locale: &str,
    scheduled_date: &str,
    scheduled_time: Option<&str>,
) -> String {
    match (locale, scheduled_time) {
        ("en", Some(time)) if !time.is_empty() => {
            format!("Scheduled for {} at {}", scheduled_date, time)
        }
        ("en", _) => format!("Scheduled for {}", scheduled_date),
        ("uk", Some(time)) if !time.is_empty() => {
            format!("Заплановано на {} о {}", scheduled_date, time)
        }
        ("uk", _) => format!("Заплановано на {}", scheduled_date),
        (_, Some(time)) if !time.is_empty() => {
            format!("Запланировано на {} в {}", scheduled_date, time)
        }
        _ => format!("Запланировано на {}", scheduled_date),
    }
}

pub fn format_reminder_body(scheduled_date: &str, scheduled_time: Option<&str>) -> String {
    format_reminder_body_localized("ru", scheduled_date, scheduled_time)
}

pub fn build_sqlite_connect_options(db_url: &str) -> Result<SqliteConnectOptions, String> {
    SqliteConnectOptions::from_str(db_url)
        .map(|opts| opts.busy_timeout(Duration::from_millis(SQLITE_BUSY_TIMEOUT_MS)))
        .map_err(|e| e.to_string())
}

pub fn next_recurring_trigger_iso(
    trigger_at: &str,
    now_iso: &str,
    rule: &str,
    interval: i64,
    end_date: Option<&str>,
) -> Option<String> {
    if rule == "none" {
        return None;
    }
    let mut dt = DateTime::parse_from_rfc3339(trigger_at)
        .ok()?
        .with_timezone(&Utc);
    let now_dt = DateTime::parse_from_rfc3339(now_iso)
        .ok()?
        .with_timezone(&Utc);
    let step = interval.max(1) as u64;

    for _ in 0..500 {
        let next_opt = match rule {
            "daily" => dt.checked_add_days(Days::new(step)),
            "weekly" => dt.checked_add_days(Days::new(step.saturating_mul(7))),
            "monthly" => dt.checked_add_months(Months::new(u32::try_from(step).ok()?)),
            "yearly" => {
                dt.checked_add_months(Months::new(u32::try_from(step.saturating_mul(12)).ok()?))
            }
            _ => return None,
        };
        dt = next_opt?;
        if dt > now_dt {
            break;
        }
    }

    if dt <= now_dt {
        return None;
    }
    if let Some(end) = end_date.map(str::trim).filter(|s| !s.is_empty()) {
        if dt.format("%Y-%m-%d").to_string().as_str() > end {
            return None;
        }
    }
    Some(dt.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
}

#[inline]
pub fn should_emit_frontend_event(due_reminders: &[DueReminder]) -> bool {
    !due_reminders.is_empty()
}

pub async fn collect_and_mark_due_reminders(
    pool: &SqlitePool,
    now_iso: &str,
) -> Result<Vec<DueReminder>, String> {
    let rows = sqlx::query(
        r#"
        SELECT r.id, r.trigger_at, t.title, t.scheduled_date, t.scheduled_time,
               t.recurrence_rule, t.recurrence_interval, t.recurrence_end_date
        FROM reminders r
        INNER JOIN tasks t ON t.id = r.task_id
        WHERE r.deleted_at IS NULL
          AND t.deleted_at IS NULL
          AND t.status != 'done'
          AND r.is_triggered = 0
          AND r.trigger_at <= ?1
        "#,
    )
    .bind(now_iso)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let mut due = Vec::with_capacity(rows.len());
    for row in rows {
        due.push(DueReminder {
            id: row.get("id"),
            title: row.get("title"),
            scheduled_date: row.get("scheduled_date"),
            scheduled_time: row.get("scheduled_time"),
            trigger_at: row.get("trigger_at"),
            recurrence_rule: row.get("recurrence_rule"),
            recurrence_interval: row.get("recurrence_interval"),
            recurrence_end_date: row.get("recurrence_end_date"),
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for item in &due {
        let next_trigger = next_recurring_trigger_iso(
            &item.trigger_at,
            now_iso,
            &item.recurrence_rule,
            item.recurrence_interval,
            item.recurrence_end_date.as_deref(),
        );
        if let Some(next_iso) = next_trigger {
            sqlx::query(
                r#"
                UPDATE reminders
                SET trigger_at = ?3,
                    is_triggered = 0,
                    triggered_at = ?1,
                    updated_at = ?1,
                    sync_status = 'pending'
                WHERE id = ?2
                "#,
            )
            .bind(now_iso)
            .bind(&item.id)
            .bind(&next_iso)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        } else {
            sqlx::query(
                r#"
                UPDATE reminders
                SET is_triggered = 1,
                    triggered_at = ?1,
                    updated_at = ?1,
                    sync_status = 'pending'
                WHERE id = ?2
                "#,
            )
            .bind(now_iso)
            .bind(&item.id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().await.map_err(|e| e.to_string())?;

    Ok(due)
}

async fn get_or_open_reminder_pool(db_url: &str) -> Result<SqlitePool, String> {
    let slot = REMINDER_POOL.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = slot.lock() {
        if let Some((cached_url, cached_pool)) = guard.as_ref() {
            if cached_url == db_url && !cached_pool.is_closed() {
                return Ok(cached_pool.clone());
            }
        }
    }

    let connect_opts = build_sqlite_connect_options(db_url)?;
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(connect_opts)
        .await
        .map_err(|e| e.to_string())?;

    let _ = sqlx::query("PRAGMA journal_mode = WAL;")
        .execute(&pool)
        .await;
    let _ = sqlx::query("PRAGMA foreign_keys = ON;")
        .execute(&pool)
        .await;

    if let Ok(mut guard) = slot.lock() {
        *guard = Some((db_url.to_string(), pool.clone()));
    }
    Ok(pool)
}

async fn read_app_locale(pool: &SqlitePool) -> String {
    let row = sqlx::query(
        "SELECT setting_value FROM app_settings WHERE setting_key = 'app_locale' AND deleted_at IS NULL LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    row.and_then(|r| r.try_get::<String, _>("setting_value").ok())
        .filter(|loc| matches!(loc.as_str(), "en" | "ru" | "uk"))
        .unwrap_or_else(|| "ru".to_string())
}

/// Background reminder scheduler that checks SQLite every 45 seconds
/// and fires native Windows toast notifications even when minimized to tray.
pub fn spawn_reminder_scheduler(app_handle: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(REMINDER_POLL_INTERVAL_SECS));
        // Wait briefly on startup to allow migrations to finish
        tokio::time::sleep(Duration::from_secs(6)).await;

        loop {
            interval.tick().await;
            if let Err(err) = check_and_fire_reminders(&app_handle).await {
                eprintln!("[reminder_scheduler] error: {}", err);
            }
        }
    });
}

async fn check_and_fire_reminders(app_handle: &AppHandle) -> Result<(), String> {
    let app_dir = app_handle
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?;
    let db_path = app_dir.join("life_organizer.db");
    if !db_path.exists() {
        return Ok(());
    }

    let db_url = format!("sqlite:{}", db_path.to_string_lossy());
    let pool = get_or_open_reminder_pool(&db_url).await?;

    let now_iso = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let due_reminders = collect_and_mark_due_reminders(&pool, &now_iso).await?;

    // Only notify and emit to the frontend when at least one reminder fired
    if should_emit_frontend_event(&due_reminders) {
        let locale = read_app_locale(&pool).await;
        let mut triggered_ids = Vec::with_capacity(due_reminders.len());
        for item in &due_reminders {
            let title = format_reminder_title(&locale, &item.title);
            let body = format_reminder_body_localized(
                &locale,
                &item.scheduled_date,
                item.scheduled_time.as_deref(),
            );
            let _ = app_handle
                .notification()
                .builder()
                .title(&title)
                .body(&body)
                .show();
            triggered_ids.push(item.id.clone());
        }
        let _ = app_handle.emit("reminders:triggered", &triggered_ids);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scheduler_interval_and_busy_timeout_are_within_safe_bounds() {
        assert!(
            (30..=60).contains(&REMINDER_POLL_INTERVAL_SECS),
            "Poll interval must be 30-60s, got {}",
            REMINDER_POLL_INTERVAL_SECS
        );
        assert_eq!(SQLITE_BUSY_TIMEOUT_MS, 5_000);
        assert!(build_sqlite_connect_options("sqlite::memory:").is_ok());
    }

    #[test]
    fn format_reminder_body_handles_time_and_none() {
        assert_eq!(
            format_reminder_body("2026-12-18", Some("09:30")),
            "Запланировано на 2026-12-18 в 09:30"
        );
        assert_eq!(
            format_reminder_body("2026-12-18", Some("")),
            "Запланировано на 2026-12-18"
        );
        assert_eq!(
            format_reminder_body("2026-12-18", None),
            "Запланировано на 2026-12-18"
        );
    }

    #[test]
    fn collect_and_mark_due_reminders_filters_and_updates_sqlite() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            let schema = include_str!("../../src/db/migrations/001_initial_schema.sql");
            sqlx::raw_sql(schema).execute(&pool).await.unwrap();

            let ts = "2026-12-18T08:00:00.000Z";
            let now_iso = "2026-12-18T10:00:00.000Z";

            // Seed tasks: active todo, done task, soft-deleted task
            sqlx::query(
                "INSERT INTO tasks (id, title, scheduled_date, scheduled_time, priority, status, created_at, updated_at, deleted_at, sync_status)
                 VALUES
                 ('task-active', 'Pay rent', '2026-12-18', '10:30', 'high', 'todo', ?1, ?1, NULL, 'synced'),
                 ('task-done', 'Already done', '2026-12-18', NULL, 'medium', 'done', ?1, ?1, NULL, 'synced'),
                 ('task-deleted', 'Soft deleted task', '2026-12-18', '09:00', 'low', 'todo', ?1, ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            // Seed 6 reminders: only 'rem-due' must fire
            sqlx::query(
                "INSERT INTO reminders (id, task_id, trigger_at, offset_value, offset_unit, is_triggered, triggered_at, created_at, updated_at, deleted_at, sync_status)
                 VALUES
                 ('rem-due', 'task-active', '2026-12-18T09:45:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-future', 'task-active', '2026-12-18T12:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-done-task', 'task-done', '2026-12-18T09:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-deleted-task', 'task-deleted', '2026-12-18T09:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-deleted', 'task-active', '2026-12-18T09:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, ?1, 'synced'),
                 ('rem-triggered', 'task-active', '2026-12-18T09:00:00.000Z', 15, 'minutes', 1, ?1, ?1, ?1, NULL, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            let first = collect_and_mark_due_reminders(&pool, now_iso)
                .await
                .unwrap();
            assert_eq!(first.len(), 1);
            assert!(should_emit_frontend_event(&first));
            assert_eq!(first[0].id, "rem-due");
            assert_eq!(first[0].title, "Pay rent");
            assert_eq!(first[0].scheduled_time.as_deref(), Some("10:30"));

            // Verify DB columns updated cleanly
            let row = sqlx::query(
                "SELECT is_triggered, triggered_at, updated_at, sync_status FROM reminders WHERE id = 'rem-due'"
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(row.get::<i64, _>("is_triggered"), 1);
            assert_eq!(
                row.get::<Option<String>, _>("triggered_at").as_deref(),
                Some(now_iso)
            );
            assert_eq!(row.get::<String, _>("updated_at"), now_iso);
            assert_eq!(row.get::<String, _>("sync_status"), "pending");

            // Second check must return empty and suppress frontend event emission
            let second = collect_and_mark_due_reminders(&pool, now_iso)
                .await
                .unwrap();
            assert!(second.is_empty());
            assert!(!should_emit_frontend_event(&second));

            pool.close().await;
        });
    }

    #[test]
    fn batch_marking_multiple_due_reminders_is_atomic_and_suppresses_idle_emits() {
        tauri::async_runtime::block_on(async {
            let opts = build_sqlite_connect_options("sqlite::memory:").unwrap();
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await
                .unwrap();
            let schema = include_str!("../../src/db/migrations/001_initial_schema.sql");
            sqlx::raw_sql(schema).execute(&pool).await.unwrap();

            let ts = "2026-12-18T07:00:00.000Z";
            let now_iso = "2026-12-18T11:00:00.000Z";

            sqlx::query(
                "INSERT INTO tasks (id, title, scheduled_date, priority, status, created_at, updated_at, sync_status)
                 VALUES
                 ('t1', 'Standup', '2026-12-18', 'medium', 'todo', ?1, ?1, 'synced'),
                 ('t2', 'Sync Monobank', '2026-12-18', 'high', 'in_progress', ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO reminders (id, task_id, trigger_at, offset_value, offset_unit, is_triggered, created_at, updated_at, sync_status)
                 VALUES
                 ('r1', 't1', '2026-12-18T09:00:00.000Z', 10, 'minutes', 0, ?1, ?1, 'synced'),
                 ('r2', 't2', '2026-12-18T10:30:00.000Z', 30, 'minutes', 0, ?1, ?1, 'synced'),
                 ('r3', 't2', '2026-12-18T11:00:00.000Z', 0, 'minutes', 0, ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            let fired = collect_and_mark_due_reminders(&pool, now_iso)
                .await
                .unwrap();
            assert_eq!(fired.len(), 3);
            assert!(should_emit_frontend_event(&fired));

            let idle = collect_and_mark_due_reminders(&pool, now_iso)
                .await
                .unwrap();
            assert!(idle.is_empty());
            assert!(!should_emit_frontend_event(&idle));

            pool.close().await;
        });
    }

    #[test]
    fn localized_reminder_title_and_body_support_en_ru_uk() {
        assert_eq!(
            format_reminder_title("en", "Pay rent"),
            "Reminder: Pay rent"
        );
        assert_eq!(format_reminder_title("ru", "Аренда"), "Напоминание: Аренда");
        assert_eq!(format_reminder_title("uk", "Оренда"), "Нагадування: Оренда");
        assert_eq!(
            format_reminder_body_localized("en", "2026-12-19", Some("09:00")),
            "Scheduled for 2026-12-19 at 09:00"
        );
        assert_eq!(
            format_reminder_body_localized("uk", "2026-12-19", Some("09:00")),
            "Заплановано на 2026-12-19 о 09:00"
        );
        assert_eq!(
            format_reminder_body_localized("uk", "2026-12-19", None),
            "Заплановано на 2026-12-19"
        );
    }

    #[test]
    fn recurring_task_reminders_reschedule_until_end_date() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
            let schema = include_str!("../../src/db/migrations/001_initial_schema.sql");
            sqlx::raw_sql(schema).execute(&pool).await.unwrap();

            let ts = "2026-12-18T08:00:00.000Z";
            sqlx::query(
                "INSERT INTO tasks (id, title, scheduled_date, scheduled_time, priority, status, recurrence_rule, recurrence_interval, recurrence_end_date, created_at, updated_at, sync_status)
                 VALUES
                 ('t-daily', 'Standup', '2026-12-18', '09:00', 'medium', 'todo', 'daily', 1, '2026-12-20', ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO reminders (id, task_id, trigger_at, offset_value, offset_unit, is_triggered, created_at, updated_at, sync_status)
                 VALUES
                 ('r-daily', 't-daily', '2026-12-18T08:50:00.000Z', 10, 'minutes', 0, ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            // First trigger on Dec 18 reschedules to Dec 19 and stays active (is_triggered = 0)
            let day1 = collect_and_mark_due_reminders(&pool, "2026-12-18T09:00:00.000Z")
                .await
                .unwrap();
            assert_eq!(day1.len(), 1);
            let row1 =
                sqlx::query("SELECT is_triggered, trigger_at FROM reminders WHERE id = 'r-daily'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(row1.get::<i64, _>("is_triggered"), 0);
            assert_eq!(
                row1.get::<String, _>("trigger_at"),
                "2026-12-19T08:50:00.000Z"
            );

            // Reaching past end_date (Dec 20) marks reminder done (is_triggered = 1)
            let day3 = collect_and_mark_due_reminders(&pool, "2026-12-20T09:00:00.000Z")
                .await
                .unwrap();
            assert_eq!(day3.len(), 1);
            let row3 = sqlx::query("SELECT is_triggered FROM reminders WHERE id = 'r-daily'")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(row3.get::<i64, _>("is_triggered"), 1);

            pool.close().await;
        });
    }
}
