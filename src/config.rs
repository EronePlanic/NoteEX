// 설정(노트 폴더 위치, 칸 켜짐 여부)을 관리합니다.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Config {
    pub notes_dir: PathBuf,
    #[serde(default = "yes")]
    pub boxed: bool,
}
fn yes() -> bool { true }

impl Config {
    pub fn load(path: &Path, default_notes: PathBuf) -> Config {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(Config { notes_dir: default_notes, boxed: true })
    }
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() { std::fs::create_dir_all(dir)?; }
        std::fs::write(path, serde_json::to_string_pretty(self).unwrap_or_default())
    }
}

/// 소스 폴더(개발 환경)에서 실행 중인지 확인합니다.
pub fn is_dev_home(home: &Path) -> bool {
    home.join("Cargo.toml").is_file() && home.join("tauri.conf.json").is_file()
}

/// NoteEX 저장소 위치를 찾습니다: NOTEEX_HOME 환경 변수 → 실행 파일 위쪽에서 Cargo.toml이 있는 폴더 → 실행 파일 폴더 순서입니다.
pub fn app_home() -> PathBuf {
    if let Ok(h) = std::env::var("NOTEEX_HOME") {
        if !h.is_empty() { return PathBuf::from(h); }
    }
    let exe = std::env::current_exe().unwrap_or_default();
    for dir in exe.ancestors().skip(1) {
        if dir.join("Cargo.toml").is_file() && dir.join("tauri.conf.json").is_file() {
            return dir.to_path_buf();
        }
    }
    exe.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."))
}
