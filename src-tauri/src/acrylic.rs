#[tauri::command]
pub fn set_acrylic(window: tauri::WebviewWindow, enabled: bool) -> bool {
    if window.label() != "main" {
        return false;
    }
    #[cfg(windows)]
    {
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMSBT_NONE, DWMSBT_TRANSIENTWINDOW, DWMWA_SYSTEMBACKDROP_TYPE,
        };
        use windows::UI::ViewManagement::UISettings;
        let Ok(hwnd) = window.hwnd() else {
            return false;
        };
        let active = enabled
            && UISettings::new()
                .and_then(|settings| settings.AdvancedEffectsEnabled())
                .unwrap_or(false);
        // Windows 11 22H2+ maps transient windows to Desktop Acrylic.
        let backdrop = if active {
            DWMSBT_TRANSIENTWINDOW
        } else {
            DWMSBT_NONE
        };
        // SAFETY: DWM copies the typed value synchronously for this window.
        let applied = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                std::ptr::from_ref(&backdrop).cast(),
                std::mem::size_of_val(&backdrop) as u32,
            )
        };
        active && applied.is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        false
    }
}
