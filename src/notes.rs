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

/// 이름에 쓸 수 없는 문자가 있는지 확인합니다.
pub fn check_name(name: &str) -> Result<(), String> {
    let n = name.trim();
    if n.is_empty() { return Err("이름이 비어 있습니다.".into()); }
    if n.starts_with('.') || n.starts_with('_') || n.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|', '{', '}']) {
        return Err("이름에 사용할 수 없는 문자가 있습니다.".into());
    }
    Ok(())
}

fn parent_of(rel: &str) -> (&str, &str) {
    match rel.rfind('/') { Some(i) => (&rel[..i], &rel[i + 1..]), None => ("", rel) }
}

/// 문서 안의 {{이전 이름}} 링크를 새 이름으로 바꿉니다. 보이는 글자는 그대로 둡니다.
pub fn relink(text: &str, old: &str, new: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(s) = rest.find("{{") {
        let after = &rest[s + 2..];
        let Some(e) = after.find("}}") else { break };
        let inner = &after[..e];
        out.push_str(&rest[..s]);
        let (label, target) = match inner.split_once('|') { Some((l, t)) => (l.trim(), Some(t.trim())), None => (inner.trim(), None) };
        let replaced = match target {
            Some(t) if t == old => format!("{{{{{label}|{new}}}}}"),
            None if label == old => format!("{{{{{label}|{new}}}}}"),
            _ => format!("{{{{{inner}}}}}"),
        };
        out.push_str(&replaced);
        rest = &after[e + 2..];
    }
    out.push_str(rest);
    out
}

/// 항목 이름을 바꿉니다. (X.md 와 X/ 폴더를 함께 옮기고, 상위 문서의 링크도 고칩니다.) 새 경로를 돌려줍니다.
pub fn rename(root: &Path, rel: &str, new_name: &str) -> Result<String, String> {
    let new_name = new_name.trim();
    check_name(new_name)?;
    let (parent, old) = parent_of(rel);
    if old == new_name { return Ok(rel.to_string()); }
    let new_rel = if parent.is_empty() { new_name.to_string() } else { format!("{parent}/{new_name}") };
    let src = safe(root, rel)?;
    let dst = safe(root, &new_rel)?;
    let src_md = src.with_file_name(format!("{old}.md"));
    let dst_md = dst.with_file_name(format!("{new_name}.md"));
    if dst.exists() || dst_md.exists() { return Err("같은 이름이 이미 있습니다.".into()); }
    if src_md.is_file() { fs::rename(&src_md, &dst_md).map_err(|e| format!("이름을 바꾸지 못했습니다: {e}"))?; }
    if src.is_dir() { fs::rename(&src, &dst).map_err(|e| format!("이름을 바꾸지 못했습니다: {e}"))?; }
    if !parent.is_empty() {
        if let Some(text) = read(root, parent) {
            let fixed = relink(&text, old, new_name);
            if fixed != text { write(root, parent, &fixed)?; }
        }
    }
    Ok(new_rel)
}

/// 항목을 휴지통(노트 폴더/.trash)으로 옮깁니다.
pub fn delete(root: &Path, rel: &str) -> Result<(), String> {
    let (_, name) = parent_of(rel);
    let src = safe(root, rel)?;
    let src_md = src.with_file_name(format!("{name}.md"));
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let trash = root.join(".trash").join(format!("{stamp}_{}", rel.replace('/', "_")));
    fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let mut moved = false;
    if src_md.is_file() { fs::rename(&src_md, trash.join(format!("{name}.md"))).map_err(|e| e.to_string())?; moved = true; }
    if src.is_dir() { fs::rename(&src, trash.join(name)).map_err(|e| e.to_string())?; moved = true; }
    if !moved { return Err("삭제할 항목이 없습니다.".into()); }
    Ok(())
}

#[derive(Serialize)]
pub struct Hit { pub rel: String, pub name: String, pub snippet: String }

/// 모든 항목의 이름과 내용에서 검색합니다. 이름이 맞는 항목이 먼저 나옵니다.
pub fn search(root: &Path, query: &str) -> Vec<Hit> {
    let q = query.trim().to_lowercase();
    let mut all = Vec::new();
    fn walk(nodes: Vec<Node>, out: &mut Vec<(String, String)>) {
        for n in nodes { out.push((n.rel.clone(), n.name.clone())); walk(n.children, out); }
    }
    walk(tree(root, "", 0), &mut all);
    let mut by_name = Vec::new();
    let mut by_text = Vec::new();
    for (rel, name) in all {
        if q.is_empty() || rel.to_lowercase().contains(&q) {
            by_name.push(Hit { rel, name, snippet: String::new() });
            continue;
        }
        if let Some(text) = read(root, &rel) {
            let lower = text.to_lowercase();
            if let Some(i) = lower.find(&q) {
                let chars: Vec<char> = text.chars().collect();
                let ci = lower[..i].chars().count();
                let a = ci.saturating_sub(24);
                let b = (ci + q.chars().count() + 40).min(chars.len());
                let snip: String = chars[a..b].iter().collect::<String>().replace('\n', " ");
                by_text.push(Hit { rel, name, snippet: snip.trim().to_string() });
            }
        }
    }
    by_name.extend(by_text);
    by_name.truncate(60);
    by_name
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn relink_keeps_label() {
        assert_eq!(relink("{{코끼리}}는 {{큰 코끼리|코끼리}} {{풀}}", "코끼리", "엘리펀트"),
                   "{{코끼리|엘리펀트}}는 {{큰 코끼리|엘리펀트}} {{풀}}");
    }
    #[test]
    fn rename_delete_search() {
        let root = std::env::temp_dir().join(format!("noteex-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        write(&root, "문서", "{{코끼리}} 이야기").unwrap();
        write(&root, "문서/코끼리", "큰 동물").unwrap();
        let r = rename(&root, "문서/코끼리", "엘리펀트").unwrap();
        assert_eq!(r, "문서/엘리펀트");
        assert_eq!(read(&root, "문서").unwrap(), "{{코끼리|엘리펀트}} 이야기");
        assert_eq!(search(&root, "동물")[0].rel, "문서/엘리펀트");
        delete(&root, "문서/엘리펀트").unwrap();
        assert!(read(&root, "문서/엘리펀트").is_none());
        assert!(children(&root, "").iter().all(|c| !c.starts_with('.')));
        let _ = fs::remove_dir_all(&root);
    }
}
