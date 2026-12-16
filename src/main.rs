// NoteEX의 Rust (Tauri) 백엔드입니다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod graph;
mod space;
mod git;
mod links;
mod notes;
mod render;
mod update;

use config::Config;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

struct AppState { config: Mutex<Config>, config_path: PathBuf, home: PathBuf }

impl AppState {
    fn notes_dir(&self) -> PathBuf { self.config.lock().unwrap().notes_dir.clone() }
    fn save(&self) { let _ = self.config.lock().unwrap().save(&self.config_path); }
}

type R<T> = Result<T, String>;

/// 확인된 새 버전을 화면 쪽에서 설치를 요청할 때까지 보관합니다.
struct PendingUpdate(Mutex<Option<update::NewVersion>>);

#[derive(Serialize)]
struct Entry { rel: String, exists: bool, blocks: Vec<render::Block>, children: Vec<String> }

#[derive(Serialize)]
struct Raw { exists: bool, content: String }

#[derive(Serialize)]
struct SyncResult { ok: bool, msg: String }

#[tauri::command]
fn get_config(s: State<'_, AppState>) -> Config { s.config.lock().unwrap().clone() }

#[tauri::command]
fn set_boxed(s: State<'_, AppState>, on: bool) { s.config.lock().unwrap().boxed = on; s.save(); }

#[tauri::command]
async fn pick_notes_dir(app: AppHandle, s: State<'_, AppState>) -> R<Config> {
    if let Some(p) = app.dialog().file().set_title("노트 폴더를 선택해 주세요").blocking_pick_folder() {
        let p = p.into_path().map_err(|e| e.to_string())?;
        s.config.lock().unwrap().notes_dir = p;
        s.save();
    }
    Ok(s.config.lock().unwrap().clone())
}

#[tauri::command]
fn list_docs(s: State<'_, AppState>) -> Vec<String> { notes::children(&s.notes_dir(), "") }

#[tauri::command]
fn new_doc(s: State<'_, AppState>, name: String) -> R<()> {
    let root = s.notes_dir();
    notes::check_name(&name)?;
    if notes::entry_file(&root, &name).is_some() { return Err("같은 이름의 문서가 이미 있습니다.".into()); }
    notes::write(&root, &name, "")
}

#[tauri::command]
fn tree(s: State<'_, AppState>, rel: String) -> Vec<notes::Node> { notes::tree(&s.notes_dir(), &rel, 0) }

#[tauri::command]
fn render_entry(s: State<'_, AppState>, rel: String) -> R<Entry> {
    let root = s.notes_dir();
    notes::safe(&root, &rel)?;
    let children = notes::children(&root, &rel);
    Ok(match notes::read(&root, &rel) {
        Some(text) => Entry { blocks: render::render_blocks(&text, &rel, &children), rel, exists: true, children },
        None => Entry { blocks: vec![], rel, exists: false, children },
    })
}

/// 블록 하나만 다시 그립니다. (편집 중 미리보기용)
#[tauri::command]
fn render_block(s: State<'_, AppState>, rel: String, src: String) -> R<String> {
    let root = s.notes_dir();
    notes::safe(&root, &rel)?;
    let children = notes::children(&root, &rel);
    Ok(render::render_blocks(&src, &rel, &children).into_iter().map(|b| b.html).collect::<Vec<_>>().join(""))
}

#[derive(Serialize)]
struct RawEntry { exists: bool, content: String, children: Vec<String> }

/// 편집기용으로 원문과 하위 항목 목록을 읽습니다.
#[tauri::command]
fn read_entry(s: State<'_, AppState>, rel: String) -> R<RawEntry> {
    let root = s.notes_dir();
    notes::safe(&root, &rel)?;
    let children = notes::children(&root, &rel);
    Ok(match notes::read(&root, &rel) {
        Some(c) => RawEntry { exists: true, content: c, children },
        None => RawEntry { exists: false, content: String::new(), children },
    })
}

#[tauri::command]
fn rename_entry(s: State<'_, AppState>, rel: String, name: String) -> R<String> {
    let root = s.notes_dir();
    let new_rel = notes::rename(&root, &rel, &name)?;
    space::rename(&root, &rel, &new_rel);
    Ok(new_rel)
}

/// Note3D 배치 정보를 읽습니다.
#[tauri::command]
fn load_space(s: State<'_, AppState>) -> serde_json::Value { space::load(&s.notes_dir()) }

/// Note3D 배치 정보를 저장합니다.
#[tauri::command]
fn save_space(s: State<'_, AppState>, data: serde_json::Value) -> R<()> { space::save(&s.notes_dir(), &data) }

#[tauri::command]
fn delete_entry(s: State<'_, AppState>, rel: String) -> R<()> { notes::delete(&s.notes_dir(), &rel) }

#[tauri::command]
async fn search(s: State<'_, AppState>, query: String) -> R<Vec<notes::Hit>> { Ok(notes::search(&s.notes_dir(), &query)) }

/// Note3D: 모든 노트와 관계를 돌려줍니다.
#[tauri::command]
async fn graph_data(s: State<'_, AppState>) -> R<graph::Graph> { Ok(graph::build(&s.notes_dir())) }

/// Note3D: 두 노트를 연결합니다.
#[tauri::command]
fn connect_notes(s: State<'_, AppState>, from: String, to: String) -> R<bool> {
    let root = s.notes_dir(); notes::safe(&root, &from)?; notes::safe(&root, &to)?;
    graph::connect(&root, &from, &to)
}

/// Note3D: 연결을 끊습니다.
#[tauri::command]
fn disconnect_notes(s: State<'_, AppState>, from: String, to: String) -> R<()> {
    let root = s.notes_dir(); notes::safe(&root, &from)?;
    graph::disconnect(&root, &from, &to)
}

#[tauri::command]
fn read_raw(s: State<'_, AppState>, rel: String) -> R<Raw> {
    let root = s.notes_dir();
    notes::safe(&root, &rel)?;
    Ok(match notes::read(&root, &rel) { Some(c) => Raw { exists: true, content: c }, None => Raw { exists: false, content: String::new() } })
}

#[tauri::command]
fn write_entry(s: State<'_, AppState>, rel: String, content: String) -> R<()> { notes::write(&s.notes_dir(), &rel, &content) }

#[tauri::command]
async fn sync_notes(s: State<'_, AppState>) -> R<SyncResult> {
    let (ok, msg) = git::sync_notes(&s.notes_dir(), &s.home, true);
    Ok(SyncResult { ok, msg })
}

/// 시작할 때 노트를 받아오고 NoteEX 새 버전을 확인합니다.
#[tauri::command]
async fn startup(s: State<'_, AppState>) -> R<String> {
    let notes = s.notes_dir();
    let mut parts: Vec<String> = Vec::new();
    if config::is_dev_home(&s.home) { parts.push(git::check_app_update(&s.home)); }
    if git::is_repo(&notes) { parts.push(git::sync_notes(&notes, &s.home, false).1); }
    Ok(if parts.is_empty() { format!("NoteEX {} · 노트 폴더: {}", env!("CARGO_PKG_VERSION"), notes.display()) } else { parts.join(" · ") })
}

#[tauri::command]
fn open_notes_folder(app: AppHandle, s: State<'_, AppState>) -> R<()> {
    app.opener().open_path(s.notes_dir().to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> R<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("열 수 없는 주소입니다.".into()); }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// 깃허브 Releases에서 새 버전을 확인합니다. 새 버전이 있으면 화면에 알립니다.
async fn check_update(app: AppHandle) {
    let current = app.package_info().version.to_string();
    match tauri::async_runtime::spawn_blocking(move || update::check(&current)).await {
        Ok(Ok(Some(nv))) => {
            let version = nv.version.clone();
            *app.state::<PendingUpdate>().0.lock().unwrap() = Some(nv);
            let _ = app.emit("update-available", version);
        }
        Ok(Err(e)) => { let _ = app.emit("status", format!("업데이트를 확인하지 못했습니다: {e}")); }
        _ => {}
    }
}

/// 이미 확인된 새 버전이 있으면 그 버전을 알려 줍니다. (화면이 늦게 열린 경우를 위한 것입니다.)
#[tauri::command]
fn pending_update(p: State<'_, PendingUpdate>) -> Option<String> {
    p.0.lock().unwrap().as_ref().map(|u| u.version.clone())
}

/// 새 버전을 내려받고, NoteEX를 종료한 뒤 설치하고 다시 실행합니다.
#[tauri::command]
async fn install_update(app: AppHandle, p: State<'_, PendingUpdate>) -> R<()> {
    let nv = p.0.lock().unwrap().take().ok_or("설치할 업데이트가 없습니다.")?;
    let setup = tauri::async_runtime::spawn_blocking(move || update::download(&nv)).await.map_err(|e| e.to_string())??;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    update::run_installer(&setup, &exe)?;
    app.exit(0);
    Ok(())
}

/// F11: 전체 화면을 켜고 끕니다.
#[tauri::command]
fn toggle_fullscreen(window: tauri::WebviewWindow) -> R<()> {
    let on = window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(!on).map_err(|e| e.to_string())
}

#[tauri::command]
fn app_version(app: AppHandle) -> String { app.package_info().version.to_string() }

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let home = config::app_home();
            let config_path = app.path().app_config_dir()?.join("config.json");
            // 기본 노트 폴더는 소스 폴더에서 실행하면 notes/, 설치판이면 문서\NoteEX를 사용합니다.
            let default_notes = if config::is_dev_home(&home) {
                home.join("notes")
            } else {
                app.path().document_dir().map(|d| d.join("NoteEX")).unwrap_or_else(|_| home.join("notes"))
            };
            let config = Config::load(&config_path, default_notes);
            let dev = config::is_dev_home(&home);
            app.manage(AppState { config: Mutex::new(config), config_path, home });
            app.manage(PendingUpdate(Mutex::new(None)));
            // 설치판에서만 실행할 때마다 업데이트를 확인합니다. (소스 실행은 NoteEX.bat이 처리합니다.)
            if !dev {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(check_update(handle));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config, set_boxed, pick_notes_dir, list_docs, new_doc, tree, render_entry, render_block, read_raw,
            write_entry, sync_notes, startup, open_notes_folder, open_url, app_version,
            pending_update, install_update, toggle_fullscreen, read_entry, rename_entry, delete_entry, search,
            graph_data, connect_notes, disconnect_notes, load_space, save_space
        ])
        .run(tauri::generate_context!())
        .expect("NoteEX를 실행하지 못했습니다.");
}
