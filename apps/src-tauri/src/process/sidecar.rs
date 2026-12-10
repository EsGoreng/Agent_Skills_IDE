use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use rand::RngCore;
use serde::Deserialize;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(unix)]
use std::os::unix::process::CommandExt as UnixCommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Deserialize)]
struct EngineReadyPayload {
    port: u16,
    pid: u32,
}

pub struct SidecarManager {
    child: Option<Child>,
    port: u16,
    pid: u32,
    token: String,
}

impl SidecarManager {
    pub fn generate_session_token() -> String {
        let mut bytes = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut bytes);
        bytes.iter().map(|b| format!("{:02x}", b)).collect()
    }

    pub fn spawn_default(resource_dir: Option<&Path>) -> Result<Self, String> {
        let engine_dir = resolve_engine_dir(resource_dir)?;
        let python_bin = resolve_python_executable(&engine_dir)?;
        let token = Self::generate_session_token();
        Self::spawn(&engine_dir, &python_bin, token)
    }

    pub fn spawn(engine_dir: &Path, python_bin: &Path, token: String) -> Result<Self, String> {
        let mut cmd = Command::new(python_bin);
        cmd.arg("-m")
            .arg("app.main")
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg("0")
            .arg("--token")
            .arg(&token)
            .current_dir(engine_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        #[cfg(unix)]
        cmd.process_group(0);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Python sidecar ({}): {e}", python_bin.display()))?;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to capture sidecar stdout".to_string())?;

        let (tx, rx) = mpsc::channel::<Result<EngineReadyPayload, String>>();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                match line {
                    Ok(text) => {
                        if let Some(json_part) = text.strip_prefix("VSP_ENGINE_READY ") {
                            match serde_json::from_str::<EngineReadyPayload>(json_part.trim()) {
                                Ok(payload) => {
                                    let _ = tx.send(Ok(payload));
                                    return;
                                }
                                Err(e) => {
                                    let _ = tx.send(Err(format!("Invalid ready payload: {e}")));
                                    return;
                                }
                            }
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(format!("Error reading sidecar stdout: {e}")));
                        return;
                    }
                }
            }
            let _ = tx.send(Err("Sidecar exited before reporting readiness".to_string()));
        });

        let ready = rx
            .recv_timeout(Duration::from_secs(20))
            .map_err(|_| "Timed out waiting for Python engine startup".to_string())??;

        Ok(Self {
            child: Some(child),
            port: ready.port,
            pid: ready.pid,
            token,
        })
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    pub fn shutdown(&mut self) {
        if let Some(mut child) = self.child.take() {
            #[cfg(target_os = "windows")]
            {
                let _ = Command::new("taskkill")
                    .args(["/PID", &self.pid.to_string(), "/T", "/F"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
            }
            #[cfg(unix)]
            {
                let pgid = format!("-{}", self.pid);
                let _ = Command::new("kill").args(["-TERM", &pgid]).output();
                std::thread::sleep(Duration::from_millis(250));
                let _ = Command::new("kill").args(["-KILL", &pgid]).output();
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}

pub fn resolve_engine_dir(resource_dir: Option<&Path>) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("VSP_ENGINE_DIR") {
        let p = PathBuf::from(explicit);
        if p.join("app").join("main.py").exists() {
            return Ok(p);
        }
    }

    if let Some(res_dir) = resource_dir {
        let bundled = res_dir.join("resources").join("engine");
        if bundled.join("app").join("main.py").exists() {
            return Ok(bundled);
        }
        let direct = res_dir.join("engine");
        if direct.join("app").join("main.py").exists() {
            return Ok(direct);
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev_candidate = manifest_dir.join("..").join("..").join("engine");
    if dev_candidate.join("app").join("main.py").exists() {
        return dev_candidate
            .canonicalize()
            .map_err(|e| format!("Failed to canonicalize engine dir: {e}"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for ancestor in dir.ancestors() {
                let candidate = ancestor.join("engine");
                if candidate.join("app").join("main.py").exists() {
                    return Ok(candidate);
                }
            }
        }
    }

    Err("Could not locate 'engine/app/main.py'".to_string())
}

fn resolve_python_executable(engine_dir: &Path) -> Result<PathBuf, String> {
    #[cfg(target_os = "windows")]
    let candidates = [
        engine_dir.join(".venv").join("Scripts").join("python.exe"),
        engine_dir.join(".venv").join("Scripts").join("python"),
        engine_dir.join("python").join("python.exe"),
    ];
    #[cfg(not(target_os = "windows"))]
    let candidates = [
        engine_dir.join(".venv").join("bin").join("python3"),
        engine_dir.join(".venv").join("bin").join("python"),
        engine_dir.join("python").join("bin").join("python3"),
    ];

    for candidate in candidates {
        if candidate.exists() {
            return Ok(candidate);
        }
    }
    Err(format!(
        "Python venv interpreter not found inside '{}'. Run uv venv setup first.",
        engine_dir.display()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_unique_hex_tokens() {
        let t1 = SidecarManager::generate_session_token();
        let t2 = SidecarManager::generate_session_token();
        assert_eq!(t1.len(), 64);
        assert_ne!(t1, t2);
    }

    #[test]
    fn resolves_engine_directory_in_workspace() {
        let dir = resolve_engine_dir(None).expect("dev engine dir should resolve");
        assert!(dir.join("app").join("main.py").exists());
    }
}
