// git 명령 실행, 노트 동기화, 업데이트 확인을 담당합니다.
use std::path::{Path, PathBuf};
use std::process::Command;

pub struct Out { pub ok: bool, pub out: String, pub err: String }

pub fn run(cwd: &Path, args: &[&str]) -> Out {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(cwd).env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // 콘솔 창을 띄우지 않습니다.
    }
    match cmd.output() {
        Ok(o) => Out {
            ok: o.status.success(),
            out: String::from_utf8_lossy(&o.stdout).trim().to_string(),
            err: String::from_utf8_lossy(&o.stderr).trim().to_string(),
        },
        Err(e) => Out { ok: false, out: String::new(), err: format!("git을 실행하지 못했습니다 ({e}). Git이 설치되어 있는지 확인해 주세요.") },
    }
}

fn first_line(s: &str) -> &str { s.lines().next().unwrap_or("") }

pub fn is_repo(dir: &Path) -> bool {
    dir.is_dir() && { let r = run(dir, &["rev-parse", "--is-inside-work-tree"]); r.ok && r.out == "true" }
}

pub fn repo_root(dir: &Path) -> Option<PathBuf> {
    let r = run(dir, &["rev-parse", "--show-toplevel"]);
    if r.ok { std::fs::canonicalize(&r.out).ok() } else { None }
}

/// 앱 저장소에 새 버전이 있는지 확인합니다. (실제 다운로드와 빌드는 NoteEX.bat이 실행 시 처리합니다.)
pub fn check_app_update(home: &Path) -> String {
    if !is_repo(home) { return "NoteEX 폴더가 git 저장소가 아니어서 업데이트 확인을 건너뛰었습니다.".into(); }
    let f = run(home, &["fetch", "--quiet"]);
    if !f.ok { return format!("업데이트를 확인하지 못했습니다: {}", first_line(&f.err)); }
    let behind = run(home, &["rev-list", "--count", "HEAD..@{u}"]);
    match behind.out.parse::<u32>() {
        Ok(0) => "NoteEX가 최신 버전입니다.".into(),
        Ok(n) => format!("NoteEX 새 버전이 있습니다 ({n}개 변경). NoteEX.bat으로 다시 실행하면 적용됩니다."),
        Err(_) => "원격 저장소에 연결되어 있지 않아 업데이트를 확인할 수 없습니다.".into(),
    }
}

/// 노트를 동기화합니다: 로컬 변경 commit → pull --rebase → (push일 때) push
pub fn sync_notes(notes: &Path, home: &Path, push: bool) -> (bool, String) {
    if !is_repo(notes) { return (false, "노트 폴더가 git 저장소가 아닙니다.".into()); }
    // 노트가 앱 저장소 안에 있으면 시작할 때 NoteEX.bat이 이미 pull합니다.
    let same = repo_root(notes).is_some() && repo_root(notes) == repo_root(home);
    if same && !push { return (true, "노트가 최신 상태입니다.".into()); }

    let st = run(notes, &["status", "--porcelain", "--", "."]);
    if !st.out.is_empty() {
        run(notes, &["add", "-A", "--", "."]);
        let c = run(notes, &["commit", "-m", "NoteEX: 노트를 수정했습니다"]);
        if !c.ok && !c.out.contains("nothing to commit") {
            return (false, format!("커밋하지 못했습니다: {}", first_line(if c.err.is_empty() { &c.out } else { &c.err })));
        }
    }
    let p = run(notes, &["pull", "--rebase"]);
    if !p.ok { return (false, format!("노트를 받아오지 못했습니다: {}", first_line(&p.err))); }
    if !push { return (true, "노트를 받아왔습니다.".into()); }

    let ahead = run(notes, &["rev-list", "--count", "@{u}..HEAD"]);
    if ahead.ok && ahead.out == "0" { return (true, "노트 동기화가 완료되었습니다. (올릴 변경 사항 없음)".into()); }
    let r = run(notes, &["push"]);
    if r.ok { (true, "노트 동기화가 완료되었습니다.".into()) } else { (false, format!("노트를 올리지 못했습니다: {}", first_line(&r.err))) }
}
