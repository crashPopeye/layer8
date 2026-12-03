#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::webview::NewWindowResponse;
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize, Deserialize)]
struct DaemonInfo {
    url: String,
    token: String,
}

/// Runs the bundled `layer8d ensure` and returns the daemon's url and token.
#[tauri::command]
async fn daemon_info() -> Result<DaemonInfo, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let out = Command::new(exe.with_file_name("layer8d"))
        .arg("ensure")
        .output()
        .map_err(|e| format!("layer8d ensure: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "layer8d ensure: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("layer8d ensure output: {e}"))
}

/// Opens the native folder picker and returns the chosen folder.
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .map(|p| p.to_string())
}

/// Opens an https URL in the default browser.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err(format!("refusing to open {url}"));
    }
    open_in_browser(&url)
}

fn open_in_browser(url: &str) -> Result<(), String> {
    Command::new("open")
        .arg(url)
        .status()
        .map_err(|e| format!("open: {e}"))
        .map(|_| ())
}

/// Whether a URL is a web page outside the app's own frontend, which belongs in the default browser.
fn is_external(url: &Url, dev_url: Option<&Url>) -> bool {
    matches!(url.scheme(), "http" | "https") && dev_url.map_or(true, |dev| dev.origin() != url.origin())
}

/// Sends link clicks that leave the app to the default browser instead of navigating the webview.
fn keep_links_external<'a, M: Manager<Wry>>(
    builder: WebviewWindowBuilder<'a, Wry, M>,
    dev_url: Option<Url>,
) -> WebviewWindowBuilder<'a, Wry, M> {
    builder.on_navigation(move |url| {
        if !is_external(url, dev_url.as_ref()) {
            return true;
        }
        let _ = open_in_browser(url.as_str());
        false
    })
}

fn dev_url(app: &AppHandle) -> Option<Url> {
    cfg!(debug_assertions).then(|| app.config().build.dev_url.clone()).flatten()
}

/// Opens a `window.open` request in the default browser when it leads outside the app, otherwise, such as a popped-out dock panel, as a window sharing the opener's webview configuration.
fn popout(app: &tauri::AppHandle, url: Url, features: tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    if is_external(&url, dev_url(app).as_ref()) {
        let _ = open_in_browser(url.as_str());
        return NewWindowResponse::Deny;
    }
    static COUNT: AtomicUsize = AtomicUsize::new(0);
    let label = format!("popout-{}", COUNT.fetch_add(1, Ordering::Relaxed));
    let blank = WebviewUrl::External("about:blank".parse().expect("about:blank is a URL"));
    match keep_links_external(WebviewWindowBuilder::new(app, label, blank), dev_url(app))
        .window_features(features)
        .title("layer8")
        .build()
    {
        Ok(window) => NewWindowResponse::Create { window },
        Err(_) => NewWindowResponse::Deny,
    }
}

/// The macOS menu bar: the default one without Close Window, so ⌘W reaches the app and closes a tab.
fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let sep = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "layer8",
                true,
                &[
                    &PredefinedMenuItem::about(app, None, None)?,
                    &sep()?,
                    &PredefinedMenuItem::services(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::show_all(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::fullscreen(app, None)?,
                ],
            )?,
        ],
    )
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(app_menu);
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![daemon_info, pick_folder, open_url])
        .setup(|app| {
            let handle = app.handle().clone();
            let config = app.config().app.windows[0].clone();
            keep_links_external(WebviewWindowBuilder::from_config(app, &config)?, dev_url(&handle))
                .on_new_window(move |url, features| popout(&handle, url, features))
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build layer8")
        .run(|app, event| match event {
            RunEvent::Reopen { .. } => show_main(app),
            #[cfg(target_os = "macos")]
            RunEvent::Opened { .. } => show_main(app),
            _ => {}
        });
}

/// Brings the main window back, as when the dock icon or a layer8:// link reopens the app.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_pages_outside_the_app_are_external() {
        let dev: Url = "http://localhost:5173".parse().unwrap();
        let ext = |u: &str, dev: Option<&Url>| is_external(&u.parse().unwrap(), dev);
        assert!(ext("https://github.com/org/repo/pull/1", Some(&dev)));
        assert!(ext("http://localhost:3000/", Some(&dev)));
        assert!(!ext("http://localhost:5173/popout.html", Some(&dev)));
        assert!(!ext("tauri://localhost/popout.html", None));
        assert!(!ext("about:blank", None));
        assert!(ext("http://localhost:5173/", None));
    }
}
