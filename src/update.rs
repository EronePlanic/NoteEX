// 자동 업데이트입니다.
// 깃허브 Releases의 최신 버전을 확인하고, 더 새 버전이 있으면 설치 파일(setup.exe)을 내려받아
// 조용히 설치한 뒤 NoteEX를 다시 실행합니다.
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub const REPO: &str = "EronePlainc/NoteEX";

#[derive(Deserialize)]
struct Release { tag_name: String, assets: Vec<Asset> }

#[derive(Deserialize)]
struct Asset { name: String, browser_download_url: String }

#[derive(Clone)]
pub struct NewVersion { pub version: String, pub url: String, pub file: String }

/// "v0.2.1" → (0, 2, 1)
fn parse(v: &str) -> (u64, u64, u64) {
    let mut it = v.trim().trim_start_matches(['v', 'V']).split(['.', '-']).map(|s| s.parse::<u64>().unwrap_or(0));
    (it.next().unwrap_or(0), it.next().unwrap_or(0), it.next().unwrap_or(0))
}

pub fn is_newer(latest: &str, current: &str) -> bool { parse(latest) > parse(current) }

/// 최신 릴리스를 확인합니다. 새 버전이 없으면 None을 돌려줍니다.
pub fn check(current: &str) -> Result<Option<NewVersion>, String> {
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let rel: Release = ureq::get(&url)
        .set("User-Agent", "NoteEX")
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(15))
        .call()
        .map_err(|e| format!("깃허브에 연결하지 못했습니다: {e}"))?
        .into_json()
        .map_err(|e| format!("릴리스 정보를 읽지 못했습니다: {e}"))?;
    if !is_newer(&rel.tag_name, current) { return Ok(None); }
    let asset = rel.assets.into_iter().find(|a| a.name.to_lowercase().ends_with("-setup.exe"))
        .ok_or("새 버전에 설치 파일이 없습니다.")?;
    Ok(Some(NewVersion { version: rel.tag_name.trim_start_matches('v').to_string(), url: asset.browser_download_url, file: asset.name }))
}

/// 설치 파일을 임시 폴더에 내려받습니다.
pub fn download(nv: &NewVersion) -> Result<PathBuf, String> {
    let path = std::env::temp_dir().join(&nv.file);
    let resp = ureq::get(&nv.url).set("User-Agent", "NoteEX").call().map_err(|e| format!("내려받지 못했습니다: {e}"))?;
    let mut reader = resp.into_reader();
    let mut f = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    std::io::copy(&mut reader, &mut f).map_err(|e| format!("내려받지 못했습니다: {e}"))?;
    Ok(path)
}

/// NoteEX가 종료된 뒤 설치 파일을 조용히 실행하고, 설치가 끝나면 NoteEX를 다시 실행합니다.
#[cfg(windows)]
pub fn run_installer(setup: &Path, exe: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let bat = std::env::temp_dir().join("noteex-update.bat");
    let script = format!(
        "@echo off\r\nchcp 65001 >nul\r\nping -n 3 127.0.0.1 >nul\r\n\"{}\" /S\r\nstart \"\" \"{}\"\r\ndel \"%~f0\"\r\n",
        setup.display(), exe.display()
    );
    std::fs::write(&bat, script).map_err(|e| e.to_string())?;
    std::process::Command::new("cmd")
        .arg("/C").arg(&bat)
        .creation_flags(0x0800_0000 | 0x0000_0008) // 창 없이, 분리된 프로세스로 실행합니다.
        .spawn()
        .map_err(|e| format!("설치 파일을 실행하지 못했습니다: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn run_installer(_setup: &Path, _exe: &Path) -> Result<(), String> {
    Err("자동 설치는 Windows에서만 지원합니다.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions() {
        assert!(is_newer("v0.2.1", "0.2.0"));
        assert!(is_newer("v1.0.0", "0.9.9"));
        assert!(is_newer("0.10.0", "0.9.0"));
        assert!(!is_newer("v0.2.0", "0.2.0"));
        assert!(!is_newer("v0.1.9", "0.2.0"));
    }
}
