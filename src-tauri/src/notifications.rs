use chrono::Utc;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::str::FromStr;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

/// Background reminder polling interval (kept within 30-60s to avoid micro-freezes or SQLite contention).
pub const REMINDER_POLL_INTERVAL_SECS: u64 = 45;
pub const SQLITE_BUSY_TIMEOUT_MS: u64 = 5_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DueReminder {
    pub id: String,
    pub title: String,
    pub scheduled_date: String,
    pub scheduled_time: Option<String>,
}

pub fn format_reminder_body(scheduled_date: &str, scheduled_time: Option<&str>) -> String {
    match scheduled_time {
        Some(time) if !time.is_empty() => {
            format!("Запланировано на {} в {}", scheduled_date, time)
        }
        _ => format!("Запланировано на {}", scheduled_date),
    }
}

pub fn build_sqlite_connect_options(db_url: &str) -> Result<SqliteConnectOptions, String> {
    SqliteConnectOptions::from_str(db_url)
        .map(|opts| opts.busy_timeout(Duration::from_millis(SQLITE_BUSY_TIMEOUT_MS)))
        .map_err(|e| e.to_string())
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
        SELECT r.id, t.title, t.scheduled_date, t.scheduled_time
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
        });
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for item in &due {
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
    tx.commit().await.map_err(|e| e.to_string())?;

    Ok(due)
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
    let connect_opts = build_sqlite_connect_options(&db_url)?;
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(connect_opts)
        .await
        .map_err(|e| e.to_string())?;

    let now_iso = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let due_reminders = collect_and_mark_due_reminders(&pool, &now_iso).await;
    pool.close().await;
    let due_reminders = due_reminders?;

    // Only notify and emit to the frontend when at least one reminder status actually changed (0 -> 1)
    if should_emit_frontend_event(&due_reminders) {
        let mut triggered_ids = Vec::with_capacity(due_reminders.len());
        for item in &due_reminders {
            let body = format_reminder_body(&item.scheduled_date, item.scheduled_time.as_deref());
            let _ = app_handle
                .notification()
                .builder()
                .title(&format!("Напоминание: {}", item.title))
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

            let first = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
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
            assert_eq!(row.get::<Option<String>, _>("triggered_at").as_deref(), Some(now_iso));
            assert_eq!(row.get::<String, _>("updated_at"), now_iso);
            assert_eq!(row.get::<String, _>("sync_status"), "pending");

            // Second check must return empty and suppress frontend event emission
            let second = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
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

            let fired = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
            assert_eq!(fired.len(), 3);
            assert!(should_emit_frontend_event(&fired));

            let idle = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
            assert!(idle.is_empty());
            assert!(!should_emit_frontend_event(&idle));

            pool.close().await;
        });
    }
}
