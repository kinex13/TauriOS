use chrono::Utc;
use sqlx::{Row, SqlitePool};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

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
    .bind(&now_iso)
    .fetch_all(&pool)
    .await
    .map_err(|e| e.to_string())?;

    for row in rows {
        let reminder_id: String = row.get("id");
        let title: String = row.get("title");
        let scheduled_date: String = row.get("scheduled_date");
        let scheduled_time: Option<String> = row.get("scheduled_time");

        let body = match scheduled_time {
            Some(time) if !time.is_empty() => format!("Запланировано на {} в {}", scheduled_date, time),
            _ => format!("Запланировано на {}", scheduled_date),
        };

        let _ = app_handle
            .notification()
            .builder()
            .title(&format!("Напоминание: {}", title))
            .body(&body)
            .show();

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
        .bind(&now_iso)
        .bind(&reminder_id)
        .execute(&pool)
        .await;
    }

    pool.close().await;
    Ok(())
}
