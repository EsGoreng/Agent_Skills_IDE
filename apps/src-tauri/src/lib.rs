pub mod commands;
pub mod process;

use std::sync::Mutex;
use tauri::{Manager, RunEvent};

use process::sidecar::SidecarManager;

pub struct AppState {
    pub sidecar: Mutex<SidecarManager>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sidecar = SidecarManager::spawn_default()
        .expect("Failed to start local Python workflow engine sidecar");

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            sidecar: Mutex::new(sidecar),
        })
        .invoke_handler(tauri::generate_handler![commands::engine::get_engine_connection])
        .build(tauri::generate_context!())
        .expect("error while building Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                if let Ok(mut mgr) = state.sidecar.lock() {
                    mgr.shutdown();
                }
            }
        }
    });
}
