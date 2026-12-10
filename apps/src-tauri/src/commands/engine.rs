use serde::Serialize;
use tauri::State;

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineConnectionInfo {
    pub base_url: String,
    pub token: String,
}

#[tauri::command]
pub fn get_engine_connection(state: State<'_, AppState>) -> Result<EngineConnectionInfo, String> {
    let mgr = state
        .sidecar
        .lock()
        .map_err(|_| "Failed to acquire engine state lock".to_string())?;
    Ok(EngineConnectionInfo {
        base_url: mgr.base_url(),
        token: mgr.token().to_string(),
    })
}
