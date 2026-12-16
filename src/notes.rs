// 노트 파일 구조입니다.
//   항목 X의 내용은 "X.md" 또는 "X/index.md"입니다.
//   항목 X의 하위 항목은 "X/" 폴더 안에 있습니다.
//   "_" 또는 "."으로 시작하는 파일과 폴더는 무시합니다.
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Node { pub name: String, pub rel: String, pub children: Vec<Node> }

/// rel("문서 1/코끼리")을 노트 폴더 안의 실제 경로로 바꿉니다. 폴더 밖으로 나가는 경로는 거부합니다.
pub fn safe(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let mut p = root.to_path_buf();
    for part in rel.split('/').filter(|s| !s.is_empty()) {
        if part == "." || part == ".." || part.contains(['\\', ':', '*', '?', '"', '<', '>', '|']) {
            return Err(format!("사용할 수 없는 경로입니다: {rel}"));
        }
        p.push(part);
    }
    Ok(p)
}

fn hidden(name: &str) -> bool { name.starts_with('.') || name.starts_with('_') }

pub fn children(root: &Path, rel: &str) -> Vec<String> {
    let Ok(dir) = safe(root, rel) else { return vec![] };
    let Ok(rd) = fs::read_dir(&dir) else { return vec![] };
    let mut names: Vec<String> = Vec::new();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if hidden(&name) { continue; }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            names.push(name);
        } else if ft.is_file() && name.ends_with(".md") {
            let stem = name.trim_end_matches(".md").to_string();
            if stem != "index" && !stem.eq_ignore_ascii_case("readme") { names.push(stem); }
        }
    }
    names.sort_by(|a, b| natural_cmp(a, b));
    names.dedup();
    names
}

/// "풀 2" < "풀 10"처럼 숫자는 숫자로 비교합니다.
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let (mut x, mut y) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, _) => return std::cmp::Ordering::Less,
            (_, None) => return std::cmp::Ordering::Greater,
            (Some(c), Some(d)) if c.is_ascii_digit() && d.is_ascii_digit() => {
                let mut n1 = String::new(); while let Some(c) = x.peek().copied().filter(char::is_ascii_digit) { n1.push(c); x.next(); }
                let mut n2 = String::new(); while let Some(c) = y.peek().copied().filter(char::is_ascii_digit) { n2.push(c); y.next(); }
                let o = n1.parse::<u64>().unwrap_or(0).cmp(&n2.parse::<u64>().unwrap_or(0));
                if o != std::cmp::Ordering::Equal { return o; }
            }
            (Some(c), Some(d)) => { if c != d { return c.cmp(&d); } x.next(); y.next(); }
        }
    }
}

pub fn entry_file(root: &Path, rel: &str) -> Option<PathBuf> {
    let base = safe(root, rel).ok()?;
    let a = base.with_file_name(format!("{}.md", base.file_name()?.to_string_lossy()));
    if a.is_file() { return Some(a); }
    let b = base.join("index.md");
    if b.is_file() { return Some(b); }
    None
}

pub fn read(root: &Path, rel: &str) -> Option<String> {
    entry_file(root, rel).and_then(|f| fs::read_to_string(f).ok())
}

pub fn write(root: &Path, rel: &str, content: &str) -> Result<(), String> {
    let f = match entry_file(root, rel) {
        Some(f) => f,
        None => {
            let base = safe(root, rel)?;
            let name = base.file_name().ok_or("이름이 비어 있습니다.")?.to_string_lossy().to_string();
            // 최상위 문서는 폴더형(문서/index.md), 하위 항목은 파일형(항목.md)으로 만듭니다.
            if rel.contains('/') { base.with_file_name(format!("{name}.md")) } else { base.join("index.md") }
        }
    };
    if let Some(dir) = f.parent() { fs::create_dir_all(dir).map_err(|e| e.to_string())?; }
    fs::write(&f, content).map_err(|e| format!("저장하지 못했습니다: {e}"))
}

pub fn tree(root: &Path, rel: &str, depth: usize) -> Vec<Node> {
    if depth > 8 { return vec![]; }
    children(root, rel).into_iter().map(|name| {
        let r = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        let kids = tree(root, &r, depth + 1);
        Node { name, rel: r, children: kids }
    }).collect()
}
