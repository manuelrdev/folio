mod commands;
mod covers;
mod db;
mod enrich;
mod media;
mod meta;
mod pages;
mod palette;
mod scanner;
mod sync;
mod taxonomy;
mod util;
#[cfg(test)]
mod tests;

use std::sync::Arc;
use tauri::Manager;

pub struct AppState {
    pub db: Arc<db::Db>,
    pub covers: covers::CoverCache,
    pub scanner: Arc<scanner::Scanner>,
    pub pages: Arc<pages::Pages>,
    pub enricher: Arc<enrich::Enricher>,
    pub sync: Arc<sync::SyncEngine>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppPaths {
    data_dir: String,
    cover_dir: String,
    metadata_dir: String,
}

#[tauri::command]
fn app_paths(app: tauri::AppHandle, state: tauri::State<AppState>) -> AppPaths {
    AppPaths {
        data_dir: app
            .path()
            .app_data_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        cover_dir: state.covers.dir.to_string_lossy().to_string(),
        metadata_dir: state.enricher.dir.to_string_lossy().to_string(),
    }
}

/// Linux only: base URL of the local audio server (WebKitGTK can't play media from
/// `asset://`). Elsewhere the asset protocol works and this returns None.
#[tauri::command]
fn media_base_url() -> Option<String> {
    if cfg!(target_os = "linux") {
        media::base_url()
    } else {
        None
    }
}

/// Frontend errors (uncaught exceptions, rejected promises, reader crashes) go to
/// stderr, so they show up in a terminal / `journalctl` / Console.app.
#[tauri::command]
fn frontend_log(level: String, message: String) {
    let message: String = message.chars().take(4000).collect();
    eprintln!("[folio:{level}] {message}");
}

/// Debug builds only: a test script for the UI (see src/lib/e2e.ts), from `FOLIO_E2E`.
#[tauri::command]
fn e2e_script() -> Option<String> {
    if cfg!(debug_assertions) {
        std::env::var("FOLIO_E2E").ok()
    } else {
        None
    }
}

/// The package manager that owns this installation's updates, when the in-app
/// updater can't install them itself (Arch/CachyOS: our PKGBUILD repackages the
/// `.deb`, so the updater would wrongly reach for `dpkg`).
#[tauri::command]
fn managed_updates() -> Option<&'static str> {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("APPIMAGE").is_some() {
            return None;
        }
        let exe = std::env::current_exe().ok()?;
        let pacman = exe.starts_with("/usr")
            && std::fs::read_dir("/var/lib/pacman/local")
                .ok()?
                .flatten()
                .any(|e| e.file_name().to_string_lossy().starts_with("folio-bin-"));
        if pacman {
            return Some("pacman");
        }
    }
    None
}

/// Must run before the WebView starts.
#[cfg(target_os = "linux")]
fn linux_webview_env() {
    // WebKitGTK's DMA-BUF renderer gives a blank window or "Error 71 (Protocol error)"
    // on the proprietary NVIDIA driver. Other GPUs keep the faster DMA-BUF path.
    // Set FOLIO_KEEP_DMABUF=1 to opt out on drivers where it works.
    let nvidia = std::path::Path::new("/proc/driver/nvidia/version").exists();
    if nvidia
        && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        && std::env::var_os("FOLIO_KEEP_DMABUF").is_none()
    {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    linux_webview_env();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;

            let data_dir = app.path().app_data_dir()?;
            let cache_dir = app.path().app_cache_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            std::fs::create_dir_all(&cache_dir)?;

            let db = Arc::new(db::Db::open(&data_dir.join("library.sqlite3"))?);
            // tidy genres / series / publishers of books imported before (and after) 0.3.2
            let cleaned = commands::renormalize(&db);
            if !cleaned.is_empty() {
                log::info!("library taxonomy: updated {} books", cleaned.len());
            }
            let covers = covers::CoverCache::new(cache_dir.join("covers"));
            let scanner = scanner::Scanner::new(app.handle().clone(), db.clone(), covers.clone());
            let pages = pages::Pages::new(db.clone(), cache_dir.join("extract"));
            // All app data lives in the OS app-data / cache dirs
            // (%APPDATA% / %LOCALAPPDATA% on Windows, ~/Library on macOS,
            // ~/.local/share and ~/.cache on Linux),
            // never in Documents or next to the user's books.
            let enricher = enrich::Enricher::new(app.handle().clone(), db.clone(), covers.clone(), data_dir.join("metadata"));
            let sync = sync::SyncEngine::new(app.handle().clone(), db.clone());
            scanner.set_enricher(enricher.clone());
            scanner.set_sync(sync.clone());

            // keep rayon's global pool small; disk work uses the scanner's own 2-thread pool
            let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
            let _ = rayon::ThreadPoolBuilder::new()
                .num_threads((threads / 2).clamp(2, 4))
                .build_global();

            scanner.watch();
            scanner.scan_async();
            // backfill books indexed by older versions (raw file-name titles, empty details)
            enricher.enqueue_missing();
            app.manage(AppState { db, covers, scanner, pages, enricher, sync });
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("folio", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_string();
            std::thread::spawn(move || {
                let state = app.state::<AppState>();
                responder.respond(state.pages.handle(&path));
            });
        })
        .invoke_handler(tauri::generate_handler![
            media_base_url,
            app_paths,
            managed_updates,
            frontend_log,
            e2e_script,
            commands::get_library,
            commands::get_book,
            commands::update_book,
            commands::canonical_genres,
            commands::rename_group,
            commands::assign_group,
            commands::save_progress,
            commands::touch_book,
            commands::start_session,
            commands::update_session,
            commands::get_sessions,
            commands::get_history,
            commands::get_stats,
            commands::list_highlights,
            commands::add_highlight,
            commands::update_highlight,
            commands::delete_highlight,
            commands::list_bookmarks,
            commands::add_bookmark,
            commands::delete_bookmark,
            commands::list_collections,
            commands::create_collection,
            commands::rename_collection,
            commands::delete_collection,
            commands::set_in_collection,
            commands::list_scopes,
            commands::save_scope,
            commands::delete_scope,
            commands::get_settings,
            commands::set_setting,
            commands::get_library_folders,
            commands::add_library_folder,
            commands::remove_library_folder,
            commands::rescan_library,
            commands::get_html_content,
            commands::comic_info,
            commands::set_cover,
            commands::reset_metadata_lock,
            commands::set_page_count,
            commands::fetch_book_info,
            commands::enrich_missing,
            commands::search_online,
            commands::apply_online,
            commands::get_watch_status,
            commands::sync_status,
            commands::sync_now,
            commands::sync_set_token,
            commands::sync_configure,
            commands::remote_books,
            commands::link_remote_book,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Folio")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // release every OS watcher handle before the process goes away
                if let Some(state) = app.try_state::<AppState>() {
                    state.scanner.shutdown();
                    let _ = state.sync.sync_now_if_enabled();
                }
            }
        });
}
