use chrono::Utc;
use sqlx::{Row, SqlitePool};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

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

    let mut due = Vec::with_capacity(rows.len());
    for row in rows {
        let item = DueReminder {
            id: row.get("id"),
            title: row.get("title"),
            scheduled_date: row.get("scheduled_date"),
            scheduled_time: row.get("scheduled_time"),
        };

        let _ = sqlx::query(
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
        .execute(pool)
        .await;

        due.push(item);
    }

    Ok(due)
}

/// Background reminder scheduler that checks SQLite every 30 seconds
/// and fires native Windows toast notifications even when minimized to tray.
pub fn spawn_reminder_scheduler(app_handle: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        // Wait briefly on startup to allow migrations to finish
        tokio::time::sleep(Duration::from_secs(5)).await;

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
    let pool = SqlitePool::connect(&db_url)
        .await
        .map_err(|e| e.to_string())?;

    let now_iso = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let due_reminders = collect_and_mark_due_reminders(&pool, &now_iso).await?;

    for item in due_reminders {
        let body = format_reminder_body(&item.scheduled_date, item.scheduled_time.as_deref());
        let _ = app_handle
            .notification()
            .builder()
            .title(&format!("Напоминание: {}", item.title))
            .body(&body)
            .show();
    }

    pool.close().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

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

            // Seed tasks: active todo, done task
            sqlx::query(
                "INSERT INTO tasks (id, title, scheduled_date, scheduled_time, priority, status, created_at, updated_at, sync_status)
                 VALUES
                 ('task-active', 'Pay rent', '2026-12-18', '10:30', 'high', 'todo', ?1, ?1, 'synced'),
                 ('task-done', 'Already done', '2026-12-18', NULL, 'medium', 'done', ?1, ?1, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            // Seed 5 reminders:
            // 1. Due & active -> MUST fire
            // 2. Future -> MUST NOT fire
            // 3. Due but task is done -> MUST NOT fire
            // 4. Due but soft-deleted -> MUST NOT fire
            // 5. Due but already triggered -> MUST NOT fire
            sqlx::query(
                "INSERT INTO reminders (id, task_id, trigger_at, offset_value, offset_unit, is_triggered, triggered_at, created_at, updated_at, deleted_at, sync_status)
                 VALUES
                 ('rem-due', 'task-active', '2026-12-18T09:45:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-future', 'task-active', '2026-12-18T12:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-done-task', 'task-done', '2026-12-18T09:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, NULL, 'synced'),
                 ('rem-deleted', 'task-active', '2026-12-18T09:00:00.000Z', 15, 'minutes', 0, NULL, ?1, ?1, ?1, 'synced'),
                 ('rem-triggered', 'task-active', '2026-12-18T09:00:00.000Z', 15, 'minutes', 1, ?1, ?1, ?1, NULL, 'synced')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            let first = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
            assert_eq!(first.len(), 1);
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

            // Second check must return empty (idempotent)
            let second = collect_and_mark_due_reminders(&pool, now_iso).await.unwrap();
            assert!(second.is_empty());

            pool.close().await;
        });
    }
}
