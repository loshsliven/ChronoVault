mod media_server;
mod updater;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

#[cfg(target_os = "android")]
static ANDROID_APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

use chronovault_engine::error::IpcError;
use chronovault_engine::models::{
    AuditRunResult, AutoCategory, CollectionInfo, ColorLabel, CurationUpdateResult,
    DateFolderLayout, DryRunReport, DuplicateGroupsReport, EmptyQuarantineResult, ExportRequest,
    ExportResult, FolderNode, ImportMode, ImportResult, LinkedFolder, MonthBucket, OrganizeRequest, Page,
    PhotoFlag, PhotoRecord, ProgressPayload, QuarantineGroupsReport, RuleConfigFile, ScanSummary,
    SearchFacets, SearchQuery, SortMode, TagInfo, TagUpdateResult, ThumbGenResult, VaultAnalytics,
    VaultStatus, VaultSyncReport, VaultTrashItem,
};
use chronovault_engine::VaultEngine;
use tauri::{AppHandle, Emitter, State};

/// Returns the real host path of the running bundle/binary (resolving Linux `$APPIMAGE`
/// and macOS `*.app` bundles instead of transient mount or internal `Contents/MacOS` paths).
fn effective_exe_path() -> Option<PathBuf> {
    #[cfg(target_os = "linux")]
    if let Ok(appimage) = std::env::var("APPIMAGE") {
        let trimmed = appimage.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }

    let exe = std::env::current_exe().ok()?;

    #[cfg(target_os = "macos")]
    {
        // .../ChronoVault.app/Contents/MacOS/ChronoVault -> .../ChronoVault.app
        if let Some(macos_dir) = exe.parent() {
            if macos_dir.file_name().and_then(|n| n.to_str()) == Some("MacOS") {
                if let Some(contents_dir) = macos_dir.parent() {
                    if contents_dir.file_name().and_then(|n| n.to_str()) == Some("Contents") {
                        if let Some(app_bundle) = contents_dir.parent() {
                            return Some(app_bundle.to_path_buf());
                        }
                    }
                }
            }
        }
    }

    Some(exe)
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "android"))]
fn is_dir_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".chronovault_write_probe_{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(target_os = "macos")]
fn fallback_user_vault_dir() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    let dir = PathBuf::from(home)
        .join("Library")
        .join("Application Support")
        .join("ChronoVault");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

#[cfg(target_os = "linux")]
fn fallback_user_vault_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_DATA_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))?;
    let dir = base.join("ChronoVault");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

#[cfg(target_os = "android")]
fn fallback_user_vault_dir() -> Option<PathBuf> {
    let ext = PathBuf::from("/storage/emulated/0/ChronoVault");
    if std::fs::create_dir_all(&ext).is_ok() && is_dir_writable(&ext) {
        return Some(ext);
    }
    if let Some(app_data) = ANDROID_APP_DATA_DIR.get() {
        let dir = app_data.join("ChronoVault");
        let _ = std::fs::create_dir_all(&dir);
        return Some(dir);
    }
    let dir = PathBuf::from("/data/data/com.chronovault.desktop/files/ChronoVault");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AndroidStorageRoot {
    label: String,
    path: String,
    exists: bool,
    writable: bool,
}

#[tauri::command]
fn get_android_storage_roots() -> Vec<AndroidStorageRoot> {
    #[cfg(target_os = "android")]
    {
        let mut roots: Vec<AndroidStorageRoot> = Vec::new();
        let candidates = [
            ("Camera (DCIM/Camera)", "/storage/emulated/0/DCIM/Camera"),
            ("DCIM (All Camera)", "/storage/emulated/0/DCIM"),
            ("Pictures", "/storage/emulated/0/Pictures"),
            ("Downloads", "/storage/emulated/0/Download"),
            ("ChronoVault Folder", "/storage/emulated/0/ChronoVault"),
        ];
        for (label, path_str) in candidates {
            let p = Path::new(path_str);
            let exists = p.is_dir();
            let writable = exists && is_dir_writable(p);
            roots.push(AndroidStorageRoot {
                label: label.to_string(),
                path: path_str.to_string(),
                exists,
                writable,
            });
        }
        // Detect removable SD cards / USB-C OTG drives under /storage/<UUID>
        if let Ok(entries) = std::fs::read_dir("/storage") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name == "emulated" || name == "self" || name.starts_with('.') {
                    continue;
                }
                let p = entry.path();
                if p.is_dir() {
                    let writable = is_dir_writable(&p);
                    roots.push(AndroidStorageRoot {
                        label: format!("External Drive ({name})"),
                        path: p.to_string_lossy().into_owned(),
                        exists: true,
                        writable,
                    });
                }
            }
        }
        roots
    }
    #[cfg(not(target_os = "android"))]
    {
        Vec::new()
    }
}

/// Resolves `"."` or empty roots to the directory containing the running executable/bundle
/// (so double-clicking ChronoVault on a LaCie/USB drive always opens that drive's vault),
/// falling back to a writable user data directory when launched from `/Applications`, read-only
/// DMGs, read-only AppImage locations, or Android app sandboxes, and strips Windows verbatim `\\?\` prefixes.
fn resolve_vault_root(raw: &str) -> String {
    let trimmed = raw.trim();
    let candidate = if trimmed.is_empty() || trimmed == "." {
        #[cfg(target_os = "android")]
        let resolved = fallback_user_vault_dir().unwrap_or_else(|| PathBuf::from("."));

        #[cfg(not(target_os = "android"))]
        let resolved = {
            let exe_dir = effective_exe_path()
                .and_then(|p| p.parent().map(|d| d.to_path_buf()))
                .or_else(|| std::env::current_dir().ok())
                .unwrap_or_else(|| PathBuf::from("."));

            #[cfg(target_os = "macos")]
            let resolved = {
                let in_applications = exe_dir == Path::new("/Applications")
                    || exe_dir.starts_with("/Applications/")
                    || exe_dir.to_string_lossy().contains("/AppTranslocation/");
                if in_applications || !is_dir_writable(&exe_dir) {
                    fallback_user_vault_dir().unwrap_or(exe_dir)
                } else {
                    exe_dir
                }
            };

            #[cfg(target_os = "linux")]
            let resolved = {
                let in_system_bin = exe_dir.starts_with("/usr")
                    || exe_dir.starts_with("/opt")
                    || exe_dir.starts_with("/tmp/.mount_");
                if in_system_bin || !is_dir_writable(&exe_dir) {
                    fallback_user_vault_dir().unwrap_or(exe_dir)
                } else {
                    exe_dir
                }
            };

            #[cfg(not(any(target_os = "macos", target_os = "linux")))]
            let resolved = exe_dir;

            resolved
        };

        resolved
    } else {
        PathBuf::from(trimmed)
    };
    let abs = std::fs::canonicalize(&candidate).unwrap_or(candidate);
    let s = abs.to_string_lossy().into_owned();
    s.strip_prefix(r"\\?\")
        .map(|stripped| stripped.to_string())
        .unwrap_or(s)
}

pub struct AppState {
    engine: Arc<Mutex<Option<VaultEngine>>>,
    vault_root: Arc<RwLock<Option<PathBuf>>>,
    media_server_base: String,
}

#[tauri::command]
fn get_media_server_base(state: State<'_, AppState>) -> String {
    state.media_server_base.clone()
}

#[tauri::command]
fn open_file_externally(state: State<'_, AppState>, rel_path: String) -> Result<(), IpcError> {
    with_engine(&state, |e| {
        let vault_root = e.vault_root();
        let links = chronovault_engine::links::load_links(vault_root);
        let abs = chronovault_engine::links::resolve_photo_abs_path(vault_root, &links, &rel_path)?;
        if !abs.exists() {
            return Err(IpcError::missing_file(
                format!("File does not exist on disk: {}", abs.display()),
                Some(rel_path),
            ));
        }
        #[cfg(target_os = "windows")]
        {
            std::process::Command::new("cmd")
                .args(["/C", "start", ""])
                .arg(&abs)
                .spawn()
                .map_err(|err| {
                    IpcError::io_conflict(format!("Failed to open with default player: {err}"), None)
                })?;
        }
        #[cfg(target_os = "linux")]
        {
            std::process::Command::new("xdg-open")
                .arg(&abs)
                .spawn()
                .map_err(|err| {
                    IpcError::io_conflict(format!("Failed to open with default player: {err}"), None)
                })?;
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&abs)
                .spawn()
                .map_err(|err| {
                    IpcError::io_conflict(format!("Failed to open with default player: {err}"), None)
                })?;
        }
        Ok(())
    })
}

fn emit_progress(app: &AppHandle, task: &str, phase: &str, current: u64, total: u64, detail: &str) {
    let _ = app.emit(
        "chronovault://progress",
        ProgressPayload {
            task: task.to_string(),
            phase: phase.to_string(),
            current,
            total,
            detail: detail.to_string(),
        },
    );
}

fn with_engine<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&VaultEngine) -> Result<T, IpcError>,
) -> Result<T, IpcError> {
    let guard = state
        .engine
        .lock()
        .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
    let engine = guard.as_ref().ok_or_else(|| {
        IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
    })?;
    f(engine)
}

#[tauri::command]
fn get_vault_status(state: State<'_, AppState>) -> Result<VaultStatus, IpcError> {
    with_engine(&state, |e| e.status())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SafeEjectResult {
    vault_root: String,
    exe_on_vault: bool,
}

fn normalize_path_for_prefix(p: &Path) -> String {
    let abs = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let s = abs.to_string_lossy().into_owned();
    let stripped = s.strip_prefix(r"\\?\").unwrap_or(&s);
    let normalized = stripped.replace('\\', "/").trim_end_matches('/').to_string();
    #[cfg(windows)]
    {
        normalized.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        normalized
    }
}

fn flush_and_drop_state(
    engine_arc: &Arc<Mutex<Option<VaultEngine>>>,
    vault_root_lock: &Arc<RwLock<Option<PathBuf>>>,
) -> SafeEjectResult {
    // Stop media_server from touching the drive immediately.
    if let Ok(mut vr) = vault_root_lock.write() {
        *vr = None;
    }
    let taken = engine_arc.lock().ok().and_then(|mut g| g.take());
    if let Some(engine) = taken {
        let vault_root_str = engine.vault_root().to_string_lossy().into_owned();
        let exe_on_vault = effective_exe_path()
            .map(|exe| {
                let exe_norm = normalize_path_for_prefix(&exe);
                let root_norm = normalize_path_for_prefix(engine.vault_root());
                !root_norm.is_empty()
                    && (exe_norm == root_norm
                        || exe_norm.starts_with(&format!("{root_norm}/")))
            })
            .unwrap_or(false);
        let _ = engine.flush_vault();
        drop(engine);
        chronovault_engine::scanner::close_thumb_reader();
        SafeEjectResult {
            vault_root: vault_root_str,
            exe_on_vault,
        }
    } else {
        chronovault_engine::scanner::close_thumb_reader();
        SafeEjectResult {
            vault_root: String::new(),
            exe_on_vault: false,
        }
    }
}

#[tauri::command]
fn flush_vault(state: State<'_, AppState>) -> Result<(), IpcError> {
    with_engine(&state, |e| e.flush_vault())
}

#[tauri::command]
fn unmount_and_flush_vault(state: State<'_, AppState>) -> Result<SafeEjectResult, IpcError> {
    Ok(flush_and_drop_state(&state.engine, &state.vault_root))
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle, state: State<'_, AppState>) {
    let _ = flush_and_drop_state(&state.engine, &state.vault_root);
    app.exit(0);
}

#[tauri::command]
fn mount_vault(
    state: State<'_, AppState>,
    vault_root: String,
    portable: bool,
) -> Result<VaultStatus, IpcError> {
    let resolved = resolve_vault_root(&vault_root);
    let engine = VaultEngine::mount_with_link_only(&resolved, portable, true)?;
    let status = engine.status()?;
    if let Ok(mut vr) = state.vault_root.write() {
        *vr = Some(PathBuf::from(&status.vault_root));
    }
    let mut guard = state
        .engine
        .lock()
        .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
    *guard = Some(engine);
    Ok(status)
}

#[tauri::command]
async fn scan_vault(
    app: AppHandle,
    state: State<'_, AppState>,
    vault_root: String,
    incremental: bool,
) -> Result<ScanSummary, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    let vr_arc = Arc::clone(&state.vault_root);
    let resolved = resolve_vault_root(&vault_root);
    chronovault_engine::reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "scan", "Scanning folders", 0, 0, "Walking files...");
        let mut guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        if guard
            .as_ref()
            .map(|e| e.vault_root().to_string_lossy() != resolved)
            .unwrap_or(true)
        {
            let mounted = VaultEngine::mount_with_link_only(&resolved, true, true)?;
            if let Ok(mut vr) = vr_arc.write() {
                *vr = Some(mounted.vault_root().to_path_buf());
            }
            *guard = Some(mounted);
        }
        let engine = guard.as_ref().unwrap();
        let app_ref = &app;
        engine.scan_with_progress(incremental, |cur, tot, detail| {
            emit_progress(app_ref, "scan", "Analyzing & indexing photos", cur, tot, detail);
        })
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Background scan failed: {e}"), None))?
}

#[tauri::command]
fn search_photos(
    state: State<'_, AppState>,
    query: SearchQuery,
) -> Result<Page<PhotoRecord>, IpcError> {
    with_engine(&state, |e| e.search_photos(&query))
}

#[tauri::command]
fn set_photo_tags(
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    add_tags: Vec<String>,
    remove_tags: Vec<String>,
    sync_xmp: bool,
) -> Result<TagUpdateResult, IpcError> {
    with_engine(&state, |e| {
        e.set_photo_tags(&photo_ids, &add_tags, &remove_tags, sync_xmp)
    })
}

#[tauri::command]
fn run_dry_run(
    state: State<'_, AppState>,
    mode: SortMode,
    rule_ids: Option<Vec<String>>,
) -> Result<DryRunReport, IpcError> {
    with_engine(&state, |e| e.run_dry_run(mode, rule_ids.as_deref()))
}

#[tauri::command]
async fn apply_sort_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    confirm_moves: bool,
) -> Result<AuditRunResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "apply", "Applying folder moves & rules", 0, 0, "Staging atomic transaction...");
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.apply_sort_plan(&run_id, confirm_moves)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Background apply failed: {e}"), None))?
}

#[tauri::command]
fn undo_last_run(state: State<'_, AppState>, run_id: String) -> Result<AuditRunResult, IpcError> {
    with_engine(&state, |e| e.undo_last_run(&run_id))
}

#[tauri::command]
fn find_duplicates(
    state: State<'_, AppState>,
    phash_threshold: u32,
) -> Result<DuplicateGroupsReport, IpcError> {
    with_engine(&state, |e| e.find_duplicates(phash_threshold))
}

#[tauri::command]
fn dismiss_duplicate_group(
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    kind: String,
) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.dismiss_duplicate_group(&photo_ids, &kind))
}

#[tauri::command]
fn count_ignored_duplicate_pairs(state: State<'_, AppState>) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.count_ignored_duplicate_pairs())
}

#[tauri::command]
fn reset_ignored_duplicate_pairs(state: State<'_, AppState>) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.reset_ignored_duplicate_pairs())
}

#[tauri::command]
fn quarantine_photos(
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    reason: String,
) -> Result<AuditRunResult, IpcError> {
    with_engine(&state, |e| e.quarantine_photos(&photo_ids, &reason))
}

#[tauri::command]
fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagInfo>, IpcError> {
    with_engine(&state, |e| e.list_tags())
}

#[tauri::command]
fn list_folders(state: State<'_, AppState>) -> Result<Vec<FolderNode>, IpcError> {
    with_engine(&state, |e| e.list_folders())
}

#[tauri::command]
fn get_rules(state: State<'_, AppState>) -> Result<RuleConfigFile, IpcError> {
    with_engine(&state, |e| e.get_rules())
}

#[tauri::command]
fn set_photo_curation(
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    flag: Option<PhotoFlag>,
    rating: Option<u8>,
    color_label: Option<ColorLabel>,
) -> Result<CurationUpdateResult, IpcError> {
    with_engine(&state, |e| {
        e.set_photo_curation(&photo_ids, flag, rating, color_label)
    })
}

#[tauri::command]
async fn import_media(
    app: AppHandle,
    state: State<'_, AppState>,
    source_paths: Vec<String>,
    subfolder: Option<String>,
    mode: Option<ImportMode>,
    date_layout: Option<DateFolderLayout>,
    skip_exact_duplicates: Option<bool>,
) -> Result<ImportResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    let import_mode = mode.unwrap_or(ImportMode::Copy);
    let skip_dups = skip_exact_duplicates.unwrap_or(false);
    chronovault_engine::reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "import", "Preparing import", 0, 0, "Collecting media files...");
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        let app_ref = &app;
        engine.import_media_with_options(
            &source_paths,
            subfolder.as_deref(),
            import_mode,
            date_layout,
            skip_dups,
            |phase, cur, tot, detail| {
                emit_progress(app_ref, "import", phase, cur, tot, detail);
            },
        )
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Background import failed: {e}"), None))?
}

#[tauri::command]
fn link_folders(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<LinkedFolder>, IpcError> {
    with_engine(&state, |e| e.link_folders(&paths))
}

#[tauri::command]
fn unlink_folder(state: State<'_, AppState>, link_id: String) -> Result<(), IpcError> {
    with_engine(&state, |e| e.unlink_folder(&link_id))
}

#[tauri::command]
fn unlink_subfolder(state: State<'_, AppState>, folder_rel_path: String) -> Result<(), IpcError> {
    with_engine(&state, |e| e.unlink_subfolder(&folder_rel_path))
}

#[tauri::command]
fn restore_subfolder(
    state: State<'_, AppState>,
    link_id: String,
    sub_path: String,
) -> Result<Vec<LinkedFolder>, IpcError> {
    with_engine(&state, |e| e.restore_subfolder(&link_id, &sub_path))
}

#[tauri::command]
fn save_rules(
    state: State<'_, AppState>,
    config: RuleConfigFile,
) -> Result<RuleConfigFile, IpcError> {
    with_engine(&state, |e| e.save_rules(&config))
}

#[tauri::command]
fn quarantine_rejected(
    state: State<'_, AppState>,
    reason: String,
) -> Result<AuditRunResult, IpcError> {
    with_engine(&state, |e| e.quarantine_rejected(&reason))
}

#[tauri::command]
fn list_collections(state: State<'_, AppState>) -> Result<Vec<CollectionInfo>, IpcError> {
    with_engine(&state, |e| e.list_collections())
}

#[tauri::command]
fn create_collection(
    state: State<'_, AppState>,
    name: String,
) -> Result<CollectionInfo, IpcError> {
    with_engine(&state, |e| e.create_collection(&name))
}

#[tauri::command]
fn delete_collection(state: State<'_, AppState>, collection_id: i64) -> Result<(), IpcError> {
    with_engine(&state, |e| e.delete_collection(collection_id))
}

#[tauri::command]
fn set_collection_photos(
    state: State<'_, AppState>,
    collection_id: i64,
    photo_ids: Vec<i64>,
    add: bool,
) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.set_collection_photos(collection_id, &photo_ids, add))
}

#[tauri::command]
fn list_years(state: State<'_, AppState>) -> Result<Vec<i32>, IpcError> {
    with_engine(&state, |e| e.list_years())
}

#[tauri::command]
fn list_months(state: State<'_, AppState>) -> Result<Vec<MonthBucket>, IpcError> {
    with_engine(&state, |e| e.list_months())
}

#[tauri::command]
fn load_action_history(state: State<'_, AppState>) -> Result<String, IpcError> {
    with_engine(&state, |e| e.load_action_history())
}

#[tauri::command]
fn save_action_history(state: State<'_, AppState>, json: String) -> Result<(), IpcError> {
    with_engine(&state, |e| e.save_action_history(&json))
}

#[tauri::command]
fn plan_custom_organize(
    state: State<'_, AppState>,
    req: OrganizeRequest,
) -> Result<DryRunReport, IpcError> {
    with_engine(&state, |e| e.plan_custom_organize(&req))
}

#[tauri::command]
fn create_tag(state: State<'_, AppState>, name: String) -> Result<TagInfo, IpcError> {
    with_engine(&state, |e| e.create_tag(&name))
}

#[tauri::command]
fn rename_tag(
    state: State<'_, AppState>,
    tag_id: i64,
    new_name: String,
) -> Result<TagInfo, IpcError> {
    with_engine(&state, |e| e.rename_tag(tag_id, &new_name))
}

#[tauri::command]
fn merge_tags(
    state: State<'_, AppState>,
    source_tag_id: i64,
    target_tag_id: i64,
) -> Result<TagInfo, IpcError> {
    with_engine(&state, |e| e.merge_tags(source_tag_id, target_tag_id))
}

#[tauri::command]
fn delete_tag(state: State<'_, AppState>, tag_id: i64) -> Result<(), IpcError> {
    with_engine(&state, |e| e.delete_tag(tag_id))
}

#[tauri::command]
async fn generate_thumbnails(
    app: AppHandle,
    state: State<'_, AppState>,
    max_cache_mb: Option<u64>,
) -> Result<ThumbGenResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    let max_mb = max_cache_mb.unwrap_or(128);
    chronovault_engine::reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "thumbs", "Building fast 320px thumbnails", 0, 0, "Scanning active photos...");
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        let app_ref = &app;
        engine.generate_thumbnails_with_progress(max_mb, |cur, tot, detail| {
            emit_progress(app_ref, "thumbs", "Building fast 320px thumbnails", cur, tot, detail);
        })
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Thumbnail generation failed: {e}"), None))?
}

#[tauri::command]
fn clear_thumb_cache(state: State<'_, AppState>) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.clear_thumb_cache())
}

#[tauri::command]
fn get_search_facets(
    state: State<'_, AppState>,
    query: SearchQuery,
) -> Result<SearchFacets, IpcError> {
    with_engine(&state, |e| e.get_search_facets(&query))
}

#[tauri::command]
fn cancel_active_operation() -> Result<(), IpcError> {
    chronovault_engine::request_cancel();
    Ok(())
}

#[tauri::command]
fn list_vault_trash(state: State<'_, AppState>) -> Result<Vec<VaultTrashItem>, IpcError> {
    with_engine(&state, |e| Ok(e.list_vault_trash()))
}

#[tauri::command]
fn restore_vault_trash(
    state: State<'_, AppState>,
    trash_rel_paths: Vec<String>,
) -> Result<u64, IpcError> {
    with_engine(&state, |e| e.restore_vault_trash(&trash_rel_paths))
}

#[tauri::command]
async fn purge_rejected_from_device(
    app: AppHandle,
    state: State<'_, AppState>,
    photo_ids: Option<Vec<i64>>,
    confirm_permanent: bool,
) -> Result<EmptyQuarantineResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(
            &app,
            "purge_rejected",
            "Deleting rejected files from device",
            0,
            0,
            "Permanently removing selected files...",
        );
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.purge_rejected_from_device(photo_ids.as_deref(), confirm_permanent)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Permanent delete failed: {e}"), None))?
}

#[tauri::command]
async fn delete_rejected_permanently(
    app: AppHandle,
    state: State<'_, AppState>,
    confirm_permanent: bool,
) -> Result<EmptyQuarantineResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "delete_rejected", "Deleting rejected items", 0, 0, "Removing marked files...");
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.delete_rejected_permanently(confirm_permanent)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Delete rejected failed: {e}"), None))?
}

#[tauri::command]
async fn delete_quarantined_photos(
    app: AppHandle,
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    confirm_permanent: bool,
) -> Result<EmptyQuarantineResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(
            &app,
            "delete_quarantine",
            "Deleting marked quarantine selection",
            0,
            photo_ids.len() as u64,
            "Removing marked files...",
        );
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.delete_quarantined_photos(&photo_ids, confirm_permanent)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Delete selection failed: {e}"), None))?
}

#[tauri::command]
async fn export_filtered_photos(
    app: AppHandle,
    state: State<'_, AppState>,
    request: ExportRequest,
) -> Result<ExportResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    chronovault_engine::reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "export", "Exporting media to folder", 0, 0, &request.destination_dir);
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        let app_ref = &app;
        engine.export_filtered_photos_with_progress(&request, |cur, tot, detail| {
            emit_progress(app_ref, "export", "Exporting media to folder", cur, tot, detail);
        })
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Background export failed: {e}"), None))?
}

#[tauri::command]
async fn export_photos(
    app: AppHandle,
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
    destination_dir: String,
) -> Result<ExportResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    let count = photo_ids.len() as u64;
    chronovault_engine::reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "export", "Copying keepers to folder", 0, count, &destination_dir);
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.export_photos(&photo_ids, &destination_dir)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Background export failed: {e}"), None))?
}

#[tauri::command]
async fn empty_quarantine(
    app: AppHandle,
    state: State<'_, AppState>,
    confirm_permanent: bool,
    category: Option<AutoCategory>,
) -> Result<EmptyQuarantineResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        let label = category
            .map(|c| c.as_str().to_string())
            .unwrap_or_else(|| "all".to_string());
        emit_progress(
            &app,
            "empty_quarantine",
            "Removing quarantined files",
            0,
            0,
            &format!("Category: {label}"),
        );
        let guard = engine_arc
            .lock()
            .map_err(|_| IpcError::db_busy("Vault state lock poisoned"))?;
        let engine = guard.as_ref().ok_or_else(|| {
            IpcError::missing_file("No vault is currently mounted. Call mount_vault first.", None)
        })?;
        engine.empty_quarantine_category(confirm_permanent, category)
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Empty quarantine failed: {e}"), None))?
}

#[tauri::command]
fn restore_from_quarantine(
    state: State<'_, AppState>,
    photo_ids: Vec<i64>,
) -> Result<AuditRunResult, IpcError> {
    with_engine(&state, |e| e.restore_from_quarantine(&photo_ids))
}

#[tauri::command]
fn get_quarantine_groups(
    state: State<'_, AppState>,
    phash_threshold: Option<u32>,
) -> Result<QuarantineGroupsReport, IpcError> {
    with_engine(&state, |e| e.get_quarantine_groups(phash_threshold.unwrap_or(8)))
}

#[tauri::command]
fn swap_quarantine_original(
    state: State<'_, AppState>,
    restore_id: i64,
    quarantine_id: i64,
) -> Result<AuditRunResult, IpcError> {
    with_engine(&state, |e| e.swap_quarantine_original(restore_id, quarantine_id))
}

#[tauri::command]
fn get_vault_analytics(state: State<'_, AppState>) -> Result<VaultAnalytics, IpcError> {
    with_engine(&state, |e| e.get_analytics())
}

#[tauri::command]
fn sync_from_catalog(
    state: State<'_, AppState>,
    source_path: String,
    dry_run: bool,
) -> Result<VaultSyncReport, IpcError> {
    with_engine(&state, |e| e.sync_from_catalog(&source_path, dry_run))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), IpcError> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err(IpcError::invalid_rule("Only https:// URLs can be opened externally."));
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .spawn()
            .map_err(|err| IpcError::io_conflict(format!("Failed to open browser: {err}"), None))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|err| IpcError::io_conflict(format!("Failed to open browser: {err}"), None))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|err| IpcError::io_conflict(format!("Failed to open browser: {err}"), None))?;
    }
    Ok(())
}

#[tauri::command]
fn open_external_folder(path: String) -> Result<(), IpcError> {
    let abs = PathBuf::from(path.trim());
    if !abs.exists() {
        return Err(IpcError::missing_file(
            format!("Folder does not exist on disk: {}", abs.display()),
            None,
        ));
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&abs)
            .spawn()
            .map_err(|err| IpcError::io_conflict(format!("Failed to open Explorer: {err}"), None))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&abs)
            .spawn()
            .map_err(|err| {
                IpcError::io_conflict(format!("Failed to open file manager: {err}"), None)
            })?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&abs)
            .spawn()
            .map_err(|err| IpcError::io_conflict(format!("Failed to open Finder: {err}"), None))?;
    }
    Ok(())
}

#[tauri::command]
fn open_in_file_explorer(
    state: State<'_, AppState>,
    rel_path: Option<String>,
) -> Result<(), IpcError> {
    with_engine(&state, |e| {
        let vault_root = e.vault_root();
        let abs: PathBuf = match rel_path.as_deref().map(str::trim) {
            None | Some("") | Some(".") => vault_root.to_path_buf(),
            Some(rel) if rel.starts_with(chronovault_engine::links::LINK_PREFIX) => {
                let links = chronovault_engine::links::load_links(vault_root);
                let rest = &rel[chronovault_engine::links::LINK_PREFIX.len()..];
                if let Some((_id, _sub)) = rest.split_once('/') {
                    chronovault_engine::links::resolve_photo_abs_path(vault_root, &links, rel)?
                } else {
                    let link = links.iter().find(|l| l.id == rest).ok_or_else(|| {
                        IpcError::missing_file(
                            format!("Linked folder '{rest}' not found"),
                            Some(rel.to_string()),
                        )
                    })?;
                    PathBuf::from(&link.abs_path)
                }
            }
            Some(rel) => chronovault_engine::paths::resolve_abs_path(vault_root, rel)?,
        };

        if !abs.exists() {
            return Err(IpcError::missing_file(
                format!("Path does not exist on disk: {}", abs.display()),
                rel_path,
            ));
        }

        #[cfg(target_os = "windows")]
        {
            let mut cmd = std::process::Command::new("explorer.exe");
            if abs.is_file() {
                cmd.arg("/select,").arg(&abs);
            } else {
                cmd.arg(&abs);
            }
            cmd.spawn()
                .map_err(|err| IpcError::io_conflict(format!("Failed to open Explorer: {err}"), None))?;
        }

        #[cfg(target_os = "linux")]
        {
            let mut revealed = false;
            if abs.is_file() {
                // Highlight the exact file in GNOME Files, Dolphin, Nemo, etc. via FreeDesktop D-Bus.
                let uri = format!("file://{}", abs.to_string_lossy().replace('%', "%25").replace(' ', "%20"));
                if let Ok(status) = std::process::Command::new("dbus-send")
                    .args([
                        "--session",
                        "--dest=org.freedesktop.FileManager1",
                        "--type=method_call",
                        "/org/freedesktop/FileManager1",
                        "org.freedesktop.FileManager1.ShowItems",
                        &format!("array:string:{uri}"),
                        "string:",
                    ])
                    .status()
                {
                    revealed = status.success();
                }
            }
            if !revealed {
                let dir = if abs.is_file() {
                    abs.parent().unwrap_or(&abs)
                } else {
                    &abs
                };
                std::process::Command::new("xdg-open")
                    .arg(dir)
                    .spawn()
                    .map_err(|err| IpcError::io_conflict(format!("Failed to open file manager: {err}"), None))?;
            }
        }

        #[cfg(target_os = "macos")]
        {
            let mut cmd = std::process::Command::new("open");
            if abs.is_file() {
                cmd.arg("-R");
            }
            cmd.arg(&abs);
            cmd.spawn()
                .map_err(|err| IpcError::io_conflict(format!("Failed to open Finder: {err}"), None))?;
        }

        Ok(())
    })
}

#[tauri::command]
async fn install_update_from_path(
    app: AppHandle,
    state: State<'_, AppState>,
    source_path: String,
) -> Result<updater::UpdateApplyResult, IpcError> {
    let engine_arc = Arc::clone(&state.engine);
    let vault_root_lock = Arc::clone(&state.vault_root);
    let current_exe = effective_exe_path();
    let src = PathBuf::from(source_path);
    tauri::async_runtime::spawn_blocking(move || {
        updater::apply_update_from_local_path(
            &app,
            &engine_arc,
            &vault_root_lock,
            current_exe,
            &src,
            |e, vr| {
                let _ = flush_and_drop_state(e, vr);
                Ok(())
            },
        )
    })
    .await
    .map_err(|e| IpcError::io_conflict(format!("Updater task failed: {e}"), None))?
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: Option<String>,
    expected_sha256: Option<String>,
) -> Result<updater::UpdateApplyResult, IpcError> {
    #[cfg(target_os = "android")]
    {
        let _ = (app, state, url, file_name, expected_sha256);
        return Err(IpcError::invalid_rule(
            "On Android, download the .apk in your browser and tap it to update in place (do not uninstall first).",
        ));
    }
    #[cfg(not(target_os = "android"))]
    {
        let engine_arc = Arc::clone(&state.engine);
        let vault_root_lock = Arc::clone(&state.vault_root);
        let current_exe = effective_exe_path();
        tauri::async_runtime::spawn_blocking(move || {
            let downloaded = updater::download_update_to_temp(
                &app,
                &url,
                file_name.as_deref(),
                expected_sha256.as_deref(),
            )?;
            updater::apply_update_from_local_path(
                &app,
                &engine_arc,
                &vault_root_lock,
                current_exe,
                &downloaded,
                |e, vr| {
                    let _ = flush_and_drop_state(e, vr);
                    Ok(())
                },
            )
        })
        .await
        .map_err(|e| IpcError::io_conflict(format!("Updater task failed: {e}"), None))?
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine_arc: Arc<Mutex<Option<VaultEngine>>> = Arc::new(Mutex::new(None));
    let vault_root_lock: Arc<RwLock<Option<PathBuf>>> = Arc::new(RwLock::new(None));
    let media_server_base = media_server::start_media_server(Arc::clone(&vault_root_lock));

    let engine_arc_close = Arc::clone(&engine_arc);
    let vault_root_close = Arc::clone(&vault_root_lock);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                if let Ok(dir) = app.path().app_data_dir() {
                    let _ = ANDROID_APP_DATA_DIR.set(dir);
                }
            }
            #[cfg(target_os = "macos")]
            {
                use tauri::menu::{MenuBuilder, PredefinedMenuItem, SubmenuBuilder};
                let app_menu = SubmenuBuilder::new(app, "ChronoVault")
                    .item(&PredefinedMenuItem::about(app, Some("About ChronoVault"), None)?)
                    .separator()
                    .item(&PredefinedMenuItem::hide(app, None)?)
                    .item(&PredefinedMenuItem::hide_others(app, None)?)
                    .item(&PredefinedMenuItem::show_all(app, None)?)
                    .separator()
                    .item(&PredefinedMenuItem::quit(app, None)?)
                    .build()?;
                let edit_menu = SubmenuBuilder::new(app, "Edit")
                    .item(&PredefinedMenuItem::undo(app, None)?)
                    .item(&PredefinedMenuItem::redo(app, None)?)
                    .separator()
                    .item(&PredefinedMenuItem::cut(app, None)?)
                    .item(&PredefinedMenuItem::copy(app, None)?)
                    .item(&PredefinedMenuItem::paste(app, None)?)
                    .item(&PredefinedMenuItem::select_all(app, None)?)
                    .build()?;
                let menu = MenuBuilder::new(app)
                    .item(&app_menu)
                    .item(&edit_menu)
                    .build()?;
                app.set_menu(menu)?;
            }
            let _ = app;
            Ok(())
        })
        .manage(AppState {
            engine: engine_arc,
            vault_root: vault_root_lock,
            media_server_base,
        })
        .on_window_event(move |_window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                let _ = flush_and_drop_state(&engine_arc_close, &vault_root_close);
            }
        })
        .invoke_handler(tauri::generate_handler![
            mount_vault,
            get_vault_status,
            flush_vault,
            unmount_and_flush_vault,
            exit_app,
            get_media_server_base,
            get_android_storage_roots,
            open_file_externally,
            scan_vault,
            search_photos,
            set_photo_tags,
            create_tag,
            rename_tag,
            merge_tags,
            delete_tag,
            generate_thumbnails,
            clear_thumb_cache,
            export_photos,
            export_filtered_photos,
            get_search_facets,
            empty_quarantine,
            delete_rejected_permanently,
            purge_rejected_from_device,
            delete_quarantined_photos,
            list_vault_trash,
            restore_vault_trash,
            cancel_active_operation,
            restore_from_quarantine,
            get_quarantine_groups,
            swap_quarantine_original,
            get_vault_analytics,
            sync_from_catalog,
            open_external_url,
            open_external_folder,
            run_dry_run,
            plan_custom_organize,
            apply_sort_plan,
            undo_last_run,
            find_duplicates,
            dismiss_duplicate_group,
            count_ignored_duplicate_pairs,
            reset_ignored_duplicate_pairs,
            quarantine_photos,
            quarantine_rejected,
            set_photo_curation,
            import_media,
            list_collections,
            create_collection,
            delete_collection,
            set_collection_photos,
            list_years,
            list_months,
            load_action_history,
            save_action_history,
            list_tags,
            list_folders,
            get_rules,
            save_rules,
            link_folders,
            unlink_folder,
            unlink_subfolder,
            restore_subfolder,
            open_in_file_explorer,
            install_update_from_path,
            download_and_install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running ChronoVault");
}
