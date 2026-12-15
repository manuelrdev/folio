mod commands;
mod covers;
mod db;
mod meta;
mod pages;
mod palette;
mod scanner;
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
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppPaths {
    data_dir: String,
    cover_dir: String,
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
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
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
            let covers = covers::CoverCache::new(cache_dir.join("covers"));
            let scanner = scanner::Scanner::new(app.handle().clone(), db.clone(), covers.clone());
            let pages = pages::Pages::new(db.clone(), cache_dir.join("extract"));

            // keep rayon from saturating the machine while indexing in the background
            let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
            let _ = rayon::ThreadPoolBuilder::new()
                .num_threads((threads / 2).max(2))
                .build_global();

            scanner.watch();
            scanner.scan_async();
            app.manage(AppState { db, covers, scanner, pages });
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
            app_paths,
            commands::get_library,
            commands::get_book,
            commands::update_book,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Folio");
}
