#[cfg(not(target_os = "android"))]
use std::fs;
#[cfg(not(target_os = "android"))]
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
#[cfg(not(target_os = "android"))]
use std::time::Duration;

use chronovault_engine::error::IpcError;
use chronovault_engine::VaultEngine;
#[cfg(not(target_os = "android"))]
use tauri::{AppHandle, Emitter};
#[cfg(target_os = "android")]
use tauri::AppHandle;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateApplyResult {
    pub restarting: bool,
    pub target_path: String,
    pub message: String,
}

#[cfg(not(target_os = "android"))]
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressPayload {
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
    pub message: String,
}

#[cfg(not(target_os = "android"))]
fn emit_progress(
    app: &AppHandle,
    phase: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    message: impl Into<String>,
) {
    let percent = if total_bytes > 0 {
        ((downloaded_bytes.saturating_mul(100)) / total_bytes).min(100) as u8
    } else {
        0
    };
    let _ = app.emit(
        "update-progress",
        UpdateProgressPayload {
            phase: phase.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            message: message.into(),
        },
    );
}

#[cfg(not(target_os = "android"))]
fn is_allowed_download_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    if !lower.starts_with("https://") {
        return false;
    }
    let after_scheme = &lower["https://".len()..];
    let host = after_scheme.split('/').next().unwrap_or("");
    matches!(
        host,
        "github.com"
            | "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "chronovault.loshkotel.workers.dev"
            | "drive.google.com"
            | "drive.usercontent.google.com"
    )
}

/// Validates that a file looks like a real Windows PE executable (`MZ` header, >= 512 KB).
#[cfg(target_os = "windows")]
fn validate_windows_exe(path: &Path) -> Result<(), IpcError> {
    let meta = fs::metadata(path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot read {}: {e}", path.display()), None)
    })?;
    if !meta.is_file() || meta.len() < 512 * 1024 {
        return Err(IpcError::invalid_rule(format!(
            "Selected file '{}' does not appear to be a valid ChronoVault.exe (too small).",
            path.display()
        )));
    }
    let mut f = fs::File::open(path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot open {}: {e}", path.display()), None)
    })?;
    let mut magic = [0u8; 2];
    f.read_exact(&mut magic).map_err(|e| {
        IpcError::io_conflict(format!("Cannot read header of {}: {e}", path.display()), None)
    })?;
    if &magic != b"MZ" {
        return Err(IpcError::invalid_rule(
            "Selected file is not a valid Windows executable (.exe).",
        ));
    }
    Ok(())
}

/// Validates that a file looks like a real Linux ELF / AppImage binary (`\x7fELF` header, >= 512 KB).
#[cfg(target_os = "linux")]
fn validate_linux_appimage(path: &Path) -> Result<(), IpcError> {
    let meta = fs::metadata(path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot read {}: {e}", path.display()), None)
    })?;
    if !meta.is_file() || meta.len() < 512 * 1024 {
        return Err(IpcError::invalid_rule(format!(
            "Selected file '{}' does not appear to be a valid ChronoVault AppImage.",
            path.display()
        )));
    }
    let mut f = fs::File::open(path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot open {}: {e}", path.display()), None)
    })?;
    let mut magic = [0u8; 4];
    f.read_exact(&mut magic).map_err(|e| {
        IpcError::io_conflict(format!("Cannot read header of {}: {e}", path.display()), None)
    })?;
    if &magic != b"\x7fELF" {
        return Err(IpcError::invalid_rule(
            "Selected file is not a valid Linux AppImage / ELF binary.",
        ));
    }
    Ok(())
}

/// Extracts ONLY the ChronoVault executables (`ChronoVault.exe` and optional `runtime/chronovault-cli.exe`)
/// from a Windows release `.zip` into `stage_dir`. Never extracts or touches `vault/`, `rules.json`, or `Photos/`.
#[cfg(target_os = "windows")]
fn stage_from_windows_zip(zip_path: &Path, stage_dir: &Path) -> Result<(PathBuf, Option<PathBuf>), IpcError> {
    let file = fs::File::open(zip_path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot open zip '{}': {e}", zip_path.display()), None)
    })?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| {
        IpcError::invalid_rule(format!("File is not a valid .zip archive: {e}"))
    })?;

    let mut staged_exe: Option<PathBuf> = None;
    let mut staged_cli: Option<PathBuf> = None;

    for idx in 0..archive.len() {
        let mut entry = archive.by_index(idx).map_err(|e| {
            IpcError::io_conflict(format!("Failed reading zip entry: {e}"), None)
        })?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        let lower = name.to_ascii_lowercase();
        if lower.ends_with("/chronovault.exe") || lower == "chronovault.exe" {
            let dest = stage_dir.join("ChronoVault.exe");
            let mut out = fs::File::create(&dest).map_err(|e| {
                IpcError::io_conflict(format!("Failed creating staged exe: {e}"), None)
            })?;
            std::io::copy(&mut entry, &mut out).map_err(|e| {
                IpcError::io_conflict(format!("Failed extracting ChronoVault.exe: {e}"), None)
            })?;
            staged_exe = Some(dest);
        } else if lower.ends_with("/chronovault-cli.exe") || lower == "chronovault-cli.exe" {
            let dest = stage_dir.join("chronovault-cli.exe");
            let mut out = fs::File::create(&dest).map_err(|e| {
                IpcError::io_conflict(format!("Failed creating staged CLI: {e}"), None)
            })?;
            std::io::copy(&mut entry, &mut out).map_err(|e| {
                IpcError::io_conflict(format!("Failed extracting chronovault-cli.exe: {e}"), None)
            })?;
            staged_cli = Some(dest);
        }
    }

    let exe = staged_exe.ok_or_else(|| {
        IpcError::invalid_rule(
            "ChronoVault.exe was not found inside the selected .zip archive. Please select a ChronoVault Windows release .zip.",
        )
    })?;
    validate_windows_exe(&exe)?;
    Ok((exe, staged_cli))
}

#[cfg(target_os = "windows")]
fn stage_from_windows_source(source: &Path, stage_dir: &Path) -> Result<(PathBuf, Option<PathBuf>), IpcError> {
    if source.is_file() {
        let ext = source
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "zip" {
            return stage_from_windows_zip(source, stage_dir);
        }
        if ext == "exe" {
            validate_windows_exe(source)?;
            let dest = stage_dir.join("ChronoVault.exe");
            fs::copy(source, &dest).map_err(|e| {
                IpcError::io_conflict(format!("Failed staging ChronoVault.exe: {e}"), None)
            })?;
            // Also check for sibling runtime/chronovault-cli.exe
            let cli = source
                .parent()
                .map(|p| p.join("runtime").join("chronovault-cli.exe"))
                .filter(|p| p.is_file());
            let staged_cli = if let Some(cli_src) = cli {
                let cli_dest = stage_dir.join("chronovault-cli.exe");
                if fs::copy(&cli_src, &cli_dest).is_ok() {
                    Some(cli_dest)
                } else {
                    None
                }
            } else {
                None
            };
            return Ok((dest, staged_cli));
        }
        return Err(IpcError::invalid_rule(
            "Please select a ChronoVault Windows .zip archive, an extracted ChronoVault Portable folder, or ChronoVault.exe.",
        ));
    }

    if source.is_dir() {
        let direct = source.join("ChronoVault.exe");
        let nested = source.join("ChronoVault Portable").join("ChronoVault.exe");
        let exe_src = if direct.is_file() {
            direct
        } else if nested.is_file() {
            nested
        } else {
            return Err(IpcError::invalid_rule(
                "ChronoVault.exe was not found in the selected folder.",
            ));
        };
        return stage_from_windows_source(&exe_src, stage_dir);
    }

    Err(IpcError::missing_file(
        format!("Update file or folder does not exist: {}", source.display()),
        None,
    ))
}

#[cfg(target_os = "macos")]
fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), IpcError> {
    fs::create_dir_all(dst).map_err(|e| {
        IpcError::io_conflict(format!("Failed creating {}: {e}", dst.display()), None)
    })?;
    for entry in fs::read_dir(src).map_err(|e| {
        IpcError::io_conflict(format!("Failed reading {}: {e}", src.display()), None)
    })? {
        let entry = entry.map_err(|e| IpcError::io_conflict(e.to_string(), None))?;
        let ty = entry.file_type().map_err(|e| IpcError::io_conflict(e.to_string(), None))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else if ty.is_symlink() {
            let link_target = fs::read_link(&from)
                .map_err(|e| IpcError::io_conflict(e.to_string(), None))?;
            std::os::unix::fs::symlink(link_target, &to)
                .map_err(|e| IpcError::io_conflict(e.to_string(), None))?;
        } else {
            fs::copy(&from, &to).map_err(|e| {
                IpcError::io_conflict(format!("Failed copying {}: {e}", from.display()), None)
            })?;
        }
    }
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn verify_sha256(path: &Path, expected_hex: &str) -> Result<(), IpcError> {
    use sha2::{Digest, Sha256};
    let expected = expected_hex.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Ok(());
    }
    let mut file = fs::File::open(path).map_err(|e| {
        IpcError::io_conflict(format!("Cannot open downloaded update for verification: {e}"), None)
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            IpcError::io_conflict(format!("Failed reading downloaded update: {e}"), None)
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let actual: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if actual != expected {
        let _ = fs::remove_file(path);
        return Err(IpcError::invalid_rule(
            "Downloaded update failed SHA-256 integrity check. Please try again or use Download File Only.",
        ));
    }
    Ok(())
}

/// Downloads an update package from an allowlisted HTTPS URL into a temporary directory
/// using the OS's native `curl` (pre-installed on Windows 10/11, macOS, and Linux) so it respects
/// system proxies/certificates with zero extra native TLS binary bloat.
#[cfg(not(target_os = "android"))]
pub fn download_update_to_temp(
    app: &AppHandle,
    url: &str,
    file_name: Option<&str>,
    expected_sha256: Option<&str>,
) -> Result<PathBuf, IpcError> {
    if !is_allowed_download_url(url) {
        return Err(IpcError::invalid_rule(
            "Download URL must be an HTTPS link from an official ChronoVault release host.",
        ));
    }

    emit_progress(app, "downloading", 10, 100, "Downloading latest ChronoVault release…");

    let fallback_name = url
        .split('?')
        .next()
        .unwrap_or("")
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("chronovault-update.bin");
    let safe_name: String = file_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(fallback_name)
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();

    let dl_dir = std::env::temp_dir().join(format!("chronovault_dl_{}", std::process::id()));
    let _ = fs::remove_dir_all(&dl_dir);
    fs::create_dir_all(&dl_dir).map_err(|e| {
        IpcError::io_conflict(format!("Failed creating download folder: {e}"), None)
    })?;
    let dest = dl_dir.join(safe_name);

    #[cfg(target_os = "windows")]
    let status = {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("curl.exe")
            .args([
                "-fSL",
                "--retry",
                "2",
                "--connect-timeout",
                "15",
                "--max-time",
                "300",
                "-o",
            ])
            .arg(&dest)
            .arg(url)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| IpcError::io_conflict(format!("Failed running curl.exe: {e}"), None))?
    };

    #[cfg(not(target_os = "windows"))]
    let status = std::process::Command::new("curl")
        .args([
            "-fSL",
            "--retry",
            "2",
            "--connect-timeout",
            "15",
            "--max-time",
            "300",
            "-o",
        ])
        .arg(&dest)
        .arg(url)
        .status()
        .map_err(|e| IpcError::io_conflict(format!("Failed running curl: {e}"), None))?;

    if !status.success() {
        let _ = fs::remove_file(&dest);
        return Err(IpcError::io_conflict(
            "Download failed (check your internet connection or use Download File Only).",
            None,
        ));
    }

    let downloaded = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    if downloaded < 100 * 1024 {
        let _ = fs::remove_file(&dest);
        return Err(IpcError::io_conflict(
            "Downloaded file is unexpectedly small or incomplete. Please try Download File Only.",
            None,
        ));
    }

    emit_progress(
        app,
        "verifying",
        45,
        100,
        "Verifying update checksum…",
    );
    if let Some(sha) = expected_sha256 {
        verify_sha256(&dest, sha)?;
    }

    Ok(dest)
}

/// Applies an update from a local `.zip`, folder, `.exe`, `.AppImage`, `.dmg`, or `.app`
/// without ever touching `vault/` (`catalog.sqlite`, tags, collections, linked folders, or `rules.json`).
pub fn apply_update_from_local_path<F>(
    app: &AppHandle,
    engine_arc: &Arc<Mutex<Option<VaultEngine>>>,
    vault_root_lock: &Arc<RwLock<Option<PathBuf>>>,
    current_exe: Option<PathBuf>,
    source_path: &Path,
    flush_fn: F,
) -> Result<UpdateApplyResult, IpcError>
where
    F: FnOnce(&Arc<Mutex<Option<VaultEngine>>>, &Arc<RwLock<Option<PathBuf>>>) -> Result<(), IpcError>,
{
    #[cfg(target_os = "android")]
    {
        let _ = (app, engine_arc, vault_root_lock, current_exe, source_path, flush_fn);
        return Err(IpcError::invalid_rule(
            "On Android, tap the downloaded .apk in your Downloads folder to update in place (do not uninstall first). All tags and linked folders stay intact.",
        ));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let target_exe = current_exe.ok_or_else(|| {
            IpcError::io_conflict("Could not determine current ChronoVault.exe path.", None)
        })?;
        let target_dir = target_exe.parent().ok_or_else(|| {
            IpcError::io_conflict("Could not determine ChronoVault folder.", None)
        })?;

        emit_progress(app, "staging", 50, 100, "Extracting executable safely…");

        let pid = std::process::id();
        let stage_dir = std::env::temp_dir().join(format!("chronovault_update_stage_{pid}"));
        let _ = fs::remove_dir_all(&stage_dir);
        fs::create_dir_all(&stage_dir).map_err(|e| {
            IpcError::io_conflict(format!("Failed creating staging folder: {e}"), None)
        })?;

        let (staged_exe, staged_cli) = stage_from_windows_source(source_path, &stage_dir)?;

        emit_progress(app, "applying", 90, 100, "Flushing vault & restarting…");

        // Flush SQLite WAL cleanly before exiting so catalog.sqlite is 100% consistent.
        let _ = flush_fn(engine_arc, vault_root_lock);

        let script_path = std::env::temp_dir().join(format!("chronovault_apply_{pid}.cmd"));
        let target_exe_str = target_exe.to_string_lossy().replace('"', "");
        let staged_exe_str = staged_exe.to_string_lossy().replace('"', "");
        let stage_dir_str = stage_dir.to_string_lossy().replace('"', "");

        let mut script = format!(
            "@echo off\r\n\
            setlocal\r\n\
            set \"PID={pid}\"\r\n\
            set \"TARGET={target_exe_str}\"\r\n\
            set \"STAGED={staged_exe_str}\"\r\n\
            set \"BAK=%TARGET%.bak\"\r\n\
            for /L %%i in (1,1,30) do (\r\n\
              tasklist /FI \"PID eq %PID%\" 2>NUL | find /I \"%PID%\" >NUL\r\n\
              if errorlevel 1 goto :ready\r\n\
              ping -n 2 127.0.0.1 >NUL\r\n\
            )\r\n\
            :ready\r\n\
            ping -n 2 127.0.0.1 >NUL\r\n\
            if exist \"%BAK%\" del /F /Q \"%BAK%\" >NUL 2>&1\r\n\
            move /Y \"%TARGET%\" \"%BAK%\" >NUL 2>&1\r\n\
            move /Y \"%STAGED%\" \"%TARGET%\" >NUL 2>&1\r\n\
            if errorlevel 1 (\r\n\
              if exist \"%BAK%\" move /Y \"%BAK%\" \"%TARGET%\" >NUL 2>&1\r\n\
              goto :launch\r\n\
            )\r\n\
            if exist \"%BAK%\" del /F /Q \"%BAK%\" >NUL 2>&1\r\n"
        );

        if let Some(cli_src) = staged_cli {
            let cli_dst = target_dir.join("runtime").join("chronovault-cli.exe");
            let runtime_dir = target_dir.join("runtime");
            let _ = fs::create_dir_all(&runtime_dir);
            let cli_src_str = cli_src.to_string_lossy().replace('"', "");
            let cli_dst_str = cli_dst.to_string_lossy().replace('"', "");
            script.push_str(&format!(
                "move /Y \"{cli_src_str}\" \"{cli_dst_str}\" >NUL 2>&1\r\n"
            ));
        }

        script.push_str(&format!(
            ":launch\r\n\
            start \"\" \"%TARGET%\"\r\n\
            rmdir /S /Q \"{stage_dir_str}\" >NUL 2>&1\r\n\
            del /F /Q \"%~f0\" >NUL 2>&1\r\n"
        ));

        fs::write(&script_path, script).map_err(|e| {
            IpcError::io_conflict(format!("Failed writing updater helper script: {e}"), None)
        })?;

        std::process::Command::new("cmd")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| {
                IpcError::io_conflict(format!("Failed launching updater helper: {e}"), None)
            })?;

        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(450));
            app_handle.exit(0);
        });

        Ok(UpdateApplyResult {
            restarting: true,
            target_path: target_exe.to_string_lossy().into_owned(),
            message: "Update staged! ChronoVault is restarting — your vault & tags are untouched."
                .to_string(),
        })
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;

        let target_bin = current_exe.ok_or_else(|| {
            IpcError::io_conflict("Could not determine current ChronoVault binary path.", None)
        })?;

        let src_file = if source_path.is_dir() {
            fs::read_dir(source_path)
                .map_err(|e| IpcError::io_conflict(e.to_string(), None))?
                .flatten()
                .map(|e| e.path())
                .find(|p| {
                    p.is_file()
                        && p.file_name()
                            .and_then(|n| n.to_str())
                            .map(|n| n.to_ascii_lowercase().ends_with(".appimage"))
                            .unwrap_or(false)
                })
                .ok_or_else(|| {
                    IpcError::invalid_rule("No .AppImage file found in the selected folder.")
                })?
        } else {
            source_path.to_path_buf()
        };

        validate_linux_appimage(&src_file)?;

        emit_progress(app, "applying", 85, 100, "Replacing AppImage & restarting…");

        let _ = flush_fn(engine_arc, vault_root_lock);

        let new_tmp = target_bin.with_extension("AppImage.new");
        let bak_tmp = target_bin.with_extension("AppImage.bak");
        fs::copy(&src_file, &new_tmp).map_err(|e| {
            IpcError::io_conflict(
                format!(
                    "Cannot write to '{}' (try moving the AppImage to a writable folder): {e}",
                    target_bin.display()
                ),
                None,
            )
        })?;
        fs::set_permissions(&new_tmp, fs::Permissions::from_mode(0o755)).map_err(|e| {
            let _ = fs::remove_file(&new_tmp);
            IpcError::io_conflict(format!("Failed setting executable bit: {e}"), None)
        })?;

        let _ = fs::remove_file(&bak_tmp);
        if target_bin.exists() {
            fs::rename(&target_bin, &bak_tmp).map_err(|e| {
                let _ = fs::remove_file(&new_tmp);
                IpcError::io_conflict(format!("Failed backing up current AppImage: {e}"), None)
            })?;
        }
        if let Err(e) = fs::rename(&new_tmp, &target_bin) {
            let _ = fs::rename(&bak_tmp, &target_bin);
            return Err(IpcError::io_conflict(
                format!("Failed replacing AppImage (rolled back): {e}"),
                None,
            ));
        }
        let _ = fs::remove_file(&bak_tmp);

        let relaunch_path = target_bin.clone();
        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(450));
            let _ = std::process::Command::new(&relaunch_path).spawn();
            app_handle.exit(0);
        });

        Ok(UpdateApplyResult {
            restarting: true,
            target_path: target_bin.to_string_lossy().into_owned(),
            message: "AppImage updated! ChronoVault is restarting — your vault & tags are untouched."
                .to_string(),
        })
    }

    #[cfg(target_os = "macos")]
    {
        let target_app = current_exe.ok_or_else(|| {
            IpcError::io_conflict("Could not determine current ChronoVault.app bundle path.", None)
        })?;
        if target_app.extension().and_then(|e| e.to_str()) != Some("app") {
            return Err(IpcError::invalid_rule(
                "Self-update on macOS requires running from a packaged ChronoVault.app bundle.",
            ));
        }

        emit_progress(app, "staging", 50, 100, "Staging ChronoVault.app…");

        let pid = std::process::id();
        let stage_dir = std::env::temp_dir().join(format!("chronovault_update_stage_{pid}"));
        let _ = fs::remove_dir_all(&stage_dir);
        fs::create_dir_all(&stage_dir).map_err(|e| {
            IpcError::io_conflict(format!("Failed creating staging folder: {e}"), None)
        })?;
        let staged_app = stage_dir.join("ChronoVault.app");

        let ext = source_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        if ext == "dmg" && source_path.is_file() {
            let mount_point = stage_dir.join("dmg_mount");
            fs::create_dir_all(&mount_point).map_err(|e| {
                IpcError::io_conflict(format!("Failed creating DMG mount dir: {e}"), None)
            })?;
            let status = std::process::Command::new("hdiutil")
                .args([
                    "attach",
                    "-nobrowse",
                    "-readonly",
                    "-mountpoint",
                    &mount_point.to_string_lossy(),
                    &source_path.to_string_lossy(),
                ])
                .status()
                .map_err(|e| IpcError::io_conflict(format!("Failed mounting DMG: {e}"), None))?;
            if !status.success() {
                let _ = fs::remove_dir_all(&stage_dir);
                return Err(IpcError::invalid_rule("Could not mount the selected .dmg image."));
            }
            let dmg_app = mount_point.join("ChronoVault.app");
            let copy_res = if dmg_app.is_dir() {
                copy_dir_recursive(&dmg_app, &staged_app)
            } else {
                Err(IpcError::invalid_rule("ChronoVault.app was not found inside the .dmg."))
            };
            let _ = std::process::Command::new("hdiutil")
                .args(["detach", "-quiet", &mount_point.to_string_lossy()])
                .status();
            if let Err(err) = copy_res {
                let _ = fs::remove_dir_all(&stage_dir);
                return Err(err);
            }
        } else if ext == "app" && source_path.is_dir() {
            if let Err(err) = copy_dir_recursive(source_path, &staged_app) {
                let _ = fs::remove_dir_all(&stage_dir);
                return Err(err);
            }
        } else {
            let _ = fs::remove_dir_all(&stage_dir);
            return Err(IpcError::invalid_rule(
                "Please select a ChronoVault .dmg image or ChronoVault.app bundle.",
            ));
        }

        if !staged_app.join("Contents").join("MacOS").is_dir() {
            return Err(IpcError::invalid_rule(
                "Selected bundle is not a valid ChronoVault.app.",
            ));
        }

        emit_progress(app, "applying", 90, 100, "Flushing vault & restarting…");
        let _ = flush_fn(engine_arc, vault_root_lock);

        let script_path = std::env::temp_dir().join(format!("chronovault_apply_{pid}.sh"));
        let target_str = target_app.to_string_lossy().replace('\'', "'\\''");
        let staged_str = staged_app.to_string_lossy().replace('\'', "'\\''");
        let stage_dir_str = stage_dir.to_string_lossy().replace('\'', "'\\''");

        let script = format!(
            "#!/bin/sh\n\
            PID={pid}\n\
            for i in $(seq 1 30); do\n\
              kill -0 \"$PID\" 2>/dev/null || break\n\
              sleep 0.5\n\
            done\n\
            TARGET='{target_str}'\n\
            STAGED='{staged_str}'\n\
            BAK=\"${{TARGET}}.bak\"\n\
            rm -rf \"$BAK\"\n\
            mv \"$TARGET\" \"$BAK\" || exit 1\n\
            if mv \"$STAGED\" \"$TARGET\"; then\n\
              xattr -cr \"$TARGET\" 2>/dev/null || true\n\
              rm -rf \"$BAK\"\n\
            else\n\
              mv \"$BAK\" \"$TARGET\"\n\
            fi\n\
            open \"$TARGET\"\n\
            rm -rf '{stage_dir_str}' \"$0\"\n"
        );
        fs::write(&script_path, script).map_err(|e| {
            IpcError::io_conflict(format!("Failed writing macOS updater script: {e}"), None)
        })?;
        std::process::Command::new("sh")
            .arg(&script_path)
            .spawn()
            .map_err(|e| IpcError::io_conflict(format!("Failed launching updater: {e}"), None))?;

        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(450));
            app_handle.exit(0);
        });

        Ok(UpdateApplyResult {
            restarting: true,
            target_path: target_app.to_string_lossy().into_owned(),
            message: "Update staged! ChronoVault is restarting — your vault & tags are untouched."
                .to_string(),
        })
    }
}
