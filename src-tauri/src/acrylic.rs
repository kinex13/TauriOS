#[cfg(any(windows, test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BackdropMaterial {
    Acrylic,
    Mica,
    MicaAlt,
    ClearBlur,
}

#[cfg(any(windows, test))]
fn parse_material(material: Option<&str>) -> BackdropMaterial {
    match material.map(str::trim) {
        Some("mica") => BackdropMaterial::Mica,
        Some("mica-alt") => BackdropMaterial::MicaAlt,
        Some("clear") | Some("blur") => BackdropMaterial::ClearBlur,
        _ => BackdropMaterial::Acrylic,
    }
}

#[cfg(any(windows, test))]
const MIN_ACRYLIC_ALPHA: u8 = 1;
#[cfg(any(windows, test))]
const MAX_ACRYLIC_ALPHA: u8 = 235;
#[cfg(any(windows, test))]
const DEFAULT_ACRYLIC_ALPHA: u8 = 64;

#[cfg(any(windows, test))]
fn clamp_acrylic_alpha(opacity: Option<u8>) -> u8 {
    opacity
        .unwrap_or(DEFAULT_ACRYLIC_ALPHA)
        .clamp(MIN_ACRYLIC_ALPHA, MAX_ACRYLIC_ALPHA)
}

#[cfg(any(windows, test))]
fn pack_abgr_color(r: u8, g: u8, b: u8, a: u8) -> u32 {
    u32::from(r) | (u32::from(g) << 8) | (u32::from(b) << 16) | (u32::from(a) << 24)
}

#[cfg(windows)]
#[allow(non_snake_case, non_camel_case_types, clippy::upper_case_acronyms)]
mod win_swca {
    use std::ffi::c_void;
    use windows::core::{s, BOOL};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

    pub const WCA_ACCENT_POLICY: u32 = 19;
    pub const ACCENT_DISABLED: u32 = 0;
    pub const ACCENT_ENABLE_ACRYLICBLURBEHIND: u32 = 4;

    #[repr(C)]
    struct ACCENT_POLICY {
        AccentState: u32,
        AccentFlags: u32,
        GradientColor: u32,
        AnimationId: u32,
    }

    #[repr(C)]
    struct WINDOWCOMPOSITIONATTRIBDATA {
        Attrib: u32,
        pvData: *mut c_void,
        cbData: usize,
    }

    type SetWindowCompositionAttributeFn =
        unsafe extern "system" fn(HWND, *mut WINDOWCOMPOSITIONATTRIBDATA) -> BOOL;

    pub fn apply_swca_accent(hwnd: HWND, accent_state: u32, r: u8, g: u8, b: u8, a: u8) -> bool {
        let is_acrylic = accent_state == ACCENT_ENABLE_ACRYLICBLURBEHIND;
        let alpha = if is_acrylic { a.max(1) } else { a };
        let mut policy = ACCENT_POLICY {
            AccentState: accent_state,
            AccentFlags: if is_acrylic { 0 } else { 2 },
            GradientColor: super::pack_abgr_color(r, g, b, alpha),
            AnimationId: 0,
        };
        let mut data = WINDOWCOMPOSITIONATTRIBDATA {
            Attrib: WCA_ACCENT_POLICY,
            pvData: (&mut policy as *mut ACCENT_POLICY).cast::<c_void>(),
            cbData: std::mem::size_of_val(&policy),
        };
        // SAFETY: user32.dll is loaded in every GUI process; we look up
        // SetWindowCompositionAttribute by exact signature and pass a valid
        // stack-allocated struct synchronously.
        unsafe {
            let Ok(module) = GetModuleHandleA(s!("user32.dll")) else {
                return false;
            };
            let Some(proc_addr) = GetProcAddress(module, s!("SetWindowCompositionAttribute"))
            else {
                return false;
            };
            let func: SetWindowCompositionAttributeFn = std::mem::transmute::<
                unsafe extern "system" fn() -> isize,
                SetWindowCompositionAttributeFn,
            >(proc_addr);
            func(hwnd, &mut data).as_bool()
        }
    }
}

#[tauri::command]
pub fn set_acrylic(
    window: tauri::WebviewWindow,
    enabled: bool,
    dark: Option<bool>,
    opacity: Option<u8>,
    material: Option<String>,
) -> bool {
    if window.label() != "main" {
        return false;
    }
    #[cfg(windows)]
    {
        use windows::core::BOOL;
        use windows::Win32::Graphics::Dwm::{
            DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DWMSBT_MAINWINDOW, DWMSBT_NONE,
            DWMSBT_TABBEDWINDOW, DWMSBT_TRANSIENTWINDOW, DWMWA_SYSTEMBACKDROP_TYPE,
            DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
        };
        use windows::Win32::UI::Controls::MARGINS;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_SYSMENU,
        };
        use windows::UI::ViewManagement::UISettings;

        let Ok(hwnd) = window.hwnd() else {
            return false;
        };

        // Strip WS_SYSMENU on the frameless window so Windows 11 DWM does not paint ghost
        // native caption buttons behind our custom transparent titlebar when maximized,
        // while keeping WS_CAPTION | WS_THICKFRAME | WS_MAXIMIZEBOX | WS_MINIMIZEBOX intact.
        // SAFETY: hwnd is a valid top-level window handle belonging to this process.
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let sys_menu = WS_SYSMENU.0 as isize;
            if (style & sys_menu) != 0 {
                let _ = SetWindowLongPtrW(hwnd, GWL_STYLE, style & !sys_menu);
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    0,
                    0,
                    0,
                    0,
                    SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
        }

        let active = enabled
            && UISettings::new()
                .and_then(|settings| settings.AdvancedEffectsEnabled())
                .unwrap_or(false);

        if active {
            let is_dark = dark.unwrap_or(true);
            let (r, g, b) = if is_dark {
                (20, 21, 28)
            } else {
                (243, 244, 247)
            };
            let alpha = clamp_acrylic_alpha(opacity);
            let parsed_material = parse_material(material.as_deref());
            let _ = window.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));

            let full_margins = MARGINS {
                cxLeftWidth: -1,
                cxRightWidth: -1,
                cyTopHeight: -1,
                cyBottomHeight: -1,
            };
            let immersive_dark = BOOL::from(is_dark);
            let corner_round = DWMWCP_ROUND;

            // SAFETY: DWM copies each typed attribute synchronously for this HWND.
            // Preserve tao's startup DwmEnableBlurBehindWindow compositing so native
            // Windows 11 backdrops render behind WebView2.
            unsafe {
                let _ = DwmExtendFrameIntoClientArea(hwnd, &full_margins);
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_USE_IMMERSIVE_DARK_MODE,
                    std::ptr::from_ref(&immersive_dark).cast(),
                    std::mem::size_of_val(&immersive_dark) as u32,
                );
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    std::ptr::from_ref(&corner_round).cast(),
                    std::mem::size_of_val(&corner_round) as u32,
                );
            }

            if parsed_material == BackdropMaterial::ClearBlur {
                // Clear DWMSBT_* first so SWCA and DWM system backdrops never stack.
                let backdrop_none = DWMSBT_NONE;
                // SAFETY: DWM copies the typed value synchronously for this HWND.
                unsafe {
                    let _ = DwmSetWindowAttribute(
                        hwnd,
                        DWMWA_SYSTEMBACKDROP_TYPE,
                        std::ptr::from_ref(&backdrop_none).cast(),
                        std::mem::size_of_val(&backdrop_none) as u32,
                    );
                }
                if win_swca::apply_swca_accent(
                    hwnd,
                    win_swca::ACCENT_ENABLE_ACRYLICBLURBEHIND,
                    r,
                    g,
                    b,
                    alpha,
                ) {
                    return true;
                }
                // Fallback if SWCA is unavailable.
                let backdrop_acrylic = DWMSBT_TRANSIENTWINDOW;
                let applied = unsafe {
                    DwmSetWindowAttribute(
                        hwnd,
                        DWMWA_SYSTEMBACKDROP_TYPE,
                        std::ptr::from_ref(&backdrop_acrylic).cast(),
                        std::mem::size_of_val(&backdrop_acrylic) as u32,
                    )
                };
                return applied.is_ok();
            }

            let backdrop_type = match parsed_material {
                BackdropMaterial::Mica => DWMSBT_MAINWINDOW,
                BackdropMaterial::MicaAlt => DWMSBT_TABBEDWINDOW,
                BackdropMaterial::Acrylic | BackdropMaterial::ClearBlur => DWMSBT_TRANSIENTWINDOW,
            };

            // Disable any prior SWCA accent before applying DWMSBT_* so passes never conflict.
            let _ = win_swca::apply_swca_accent(hwnd, win_swca::ACCENT_DISABLED, 0, 0, 0, 0);

            // SAFETY: DWM copies the typed attribute synchronously for this HWND.
            let applied = unsafe {
                DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_SYSTEMBACKDROP_TYPE,
                    std::ptr::from_ref(&backdrop_type).cast(),
                    std::mem::size_of_val(&backdrop_type) as u32,
                )
            };

            if applied.is_ok() {
                return true;
            }

            // Fallback for Windows 10 (< 22621) where DWMWA_SYSTEMBACKDROP_TYPE is unsupported.
            win_swca::apply_swca_accent(
                hwnd,
                win_swca::ACCENT_ENABLE_ACRYLICBLURBEHIND,
                r,
                g,
                b,
                alpha,
            )
        } else {
            let backdrop_none = DWMSBT_NONE;
            let shadow_margins = MARGINS {
                cxLeftWidth: 0,
                cxRightWidth: 0,
                cyTopHeight: 0,
                cyBottomHeight: 1,
            };
            // SAFETY: DWM copies each typed attribute synchronously for this HWND.
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_SYSTEMBACKDROP_TYPE,
                    std::ptr::from_ref(&backdrop_none).cast(),
                    std::mem::size_of_val(&backdrop_none) as u32,
                );
                let _ = win_swca::apply_swca_accent(hwnd, win_swca::ACCENT_DISABLED, 0, 0, 0, 0);
                let _ = DwmExtendFrameIntoClientArea(hwnd, &shadow_margins);
            }
            false
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, dark, opacity, material);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::{clamp_acrylic_alpha, pack_abgr_color, parse_material, BackdropMaterial};

    #[test]
    fn packs_abgr_color_bytes_in_windows_order() {
        assert_eq!(pack_abgr_color(0x14, 0x15, 0x1C, 0x38), 0x381C_1514);
        assert_eq!(pack_abgr_color(0xF3, 0xF4, 0xF7, 0x01), 0x01F7_F4F3);
    }

    #[test]
    fn clamps_acrylic_alpha_bounds() {
        assert_eq!(clamp_acrylic_alpha(None), 64);
        assert_eq!(clamp_acrylic_alpha(Some(0)), 1);
        assert_eq!(clamp_acrylic_alpha(Some(56)), 56);
        assert_eq!(clamp_acrylic_alpha(Some(255)), 235);
    }

    #[test]
    fn parses_desktop_backdrop_materials() {
        assert_eq!(parse_material(None), BackdropMaterial::Acrylic);
        assert_eq!(parse_material(Some("acrylic")), BackdropMaterial::Acrylic);
        assert_eq!(parse_material(Some("mica")), BackdropMaterial::Mica);
        assert_eq!(parse_material(Some("mica-alt")), BackdropMaterial::MicaAlt);
        assert_eq!(parse_material(Some("clear")), BackdropMaterial::ClearBlur);
        assert_eq!(parse_material(Some("blur")), BackdropMaterial::ClearBlur);
        assert_eq!(parse_material(Some(" mica ")), BackdropMaterial::Mica);
        assert_eq!(parse_material(Some("unknown")), BackdropMaterial::Acrylic);
    }
}
