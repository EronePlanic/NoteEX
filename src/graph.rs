// Note3D 용 그래프 데이터입니다. (노트 = 점, 관계 = 선)
use crate::{links, notes, render};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Serialize)]
pub struct GNode { pub rel: String, pub name: String, pub parent: String, pub html: String, pub text: String, pub chars: usize, pub exists: bool }

#[derive(Serialize)]
pub struct GEdge { pub from: String, pub to: String, pub kind: &'static str, pub manual: bool }

#[derive(Serialize)]
pub struct Graph { pub nodes: Vec<GNode>, pub edges: Vec<GEdge> }

pub fn build(root: &Path) -> Graph {
    let mut list = Vec::new();
    fn walk(nodes: Vec<notes::Node>, parent: &str, out: &mut Vec<(String, String, String)>) {
        for n in nodes { out.push((n.rel.clone(), n.name.clone(), parent.to_string())); walk(n.children, &n.rel, out); }
    }
    walk(notes::tree(root, "", 0), "", &mut list);
    let all: HashSet<String> = list.iter().map(|x| x.0.clone()).collect();

    let mut nodes = Vec::new();
    // (from, to) → (kind, manual)
    let mut edges: HashMap<(String, String), (&'static str, bool)> = HashMap::new();
    for (rel, _, parent) in &list {
        if !parent.is_empty() { edges.insert((parent.clone(), rel.clone()), ("child", false)); }
    }
    for (rel, name, parent) in &list {
        let text = notes::read(root, rel);
        let exists = text.is_some();
        let text = text.unwrap_or_default();
        let children = notes::children(root, rel);
        let (_, ls) = links::resolve_with(&text, rel, &children, &mut HashMap::new());
        for l in ls {
            if l.rel == *rel || !all.contains(&l.rel) { continue; }
            let manual = l.name.starts_with('/');
            // 상위-하위 관계에 링크가 걸려 있으면 그 선을 밝게 표시합니다.
            let key = if edges.contains_key(&(l.rel.clone(), rel.clone())) { (l.rel.clone(), rel.clone()) } else { (rel.clone(), l.rel.clone()) };
            let e = edges.entry(key).or_insert(("link", manual));
            e.0 = "link"; e.1 = e.1 || manual;
        }
        let html = if text.trim().is_empty() { String::new() } else {
            render::render_blocks(&text, rel, &children).into_iter().map(|b| b.html).collect::<Vec<_>>().join("")
        };
        let short: String = text.chars().take(4000).collect();
        nodes.push(GNode { rel: rel.clone(), name: name.clone(), parent: parent.clone(), html, chars: text.chars().filter(|c| !c.is_whitespace()).count(), text: short, exists });
    }
    let edges = edges.into_iter().map(|((from, to), (kind, manual))| GEdge { from, to, kind, manual }).collect();
    Graph { nodes, edges }
}

/// 문서에 {{대상}} 연결을 추가합니다. 이미 연결되어 있으면 false 를 돌려줍니다.
pub fn connect(root: &Path, from: &str, to: &str) -> Result<bool, String> {
    if from == to { return Err("같은 노트끼리는 연결할 수 없습니다.".into()); }
    let text = notes::read(root, from).unwrap_or_default();
    let children = notes::children(root, from);
    let (_, ls) = links::resolve_with(&text, from, &children, &mut HashMap::new());
    if ls.iter().any(|l| l.rel == to) { return Ok(false); }
    let name = to.rsplit('/').next().unwrap_or(to);
    let line = format!("{{{{{name}|/{to}}}}}");
    let body = text.trim_end();
    let new = if body.is_empty() { format!("{line}\n") } else { format!("{body}\n\n{line}\n") };
    notes::write(root, from, &new)?;
    Ok(true)
}

/// 문서에서 대상으로 가는 연결을 없앱니다. 링크만 있는 줄은 지우고, 문장 속 링크는 글자만 남깁니다.
pub fn disconnect(root: &Path, from: &str, to: &str) -> Result<(), String> {
    let text = notes::read(root, from).ok_or("문서를 찾을 수 없습니다.")?;
    let children = notes::children(root, from);
    let (_, ls) = links::resolve_with(&text, from, &children, &mut HashMap::new());
    let hits: Vec<_> = ls.iter().filter(|l| l.rel == to).collect();
    if hits.is_empty() { return Ok(()); }
    // 원문에서 같은 순서로 {{...}} 를 찾아 대상과 맞는 것만 바꿉니다.
    let mut out = String::new();
    let mut rest = text.as_str();
    let mut idx = 0usize;
    let targets: HashSet<usize> = ls.iter().enumerate().filter(|(_, l)| l.rel == to).map(|(i, _)| i).collect();
    while let Some(s) = rest.find("{{") {
        let after = &rest[s + 2..];
        let Some(e) = after.find("}}") else { break };
        let inner = &after[..e];
        let valid = !inner.trim().is_empty() && !inner.contains(['{', '}', '\n']);
        out.push_str(&rest[..s]);
        if valid {
            if targets.contains(&idx) { out.push('\u{1}'); out.push_str(inner.split('|').next().unwrap_or("").trim()); out.push('\u{2}'); }
            else { out.push_str(&rest[s..s + 4 + e]); }
            idx += 1;
            rest = &after[e + 2..];
        } else {
            out.push_str("{{");
            rest = after;
        }
    }
    out.push_str(rest);
    // 링크만 있던 줄은 통째로 지우고, 문장 속 링크는 글자만 남깁니다.
    let mut lines: Vec<String> = Vec::new();
    for line in out.lines() {
        let t = line.trim();
        let only_link = t.starts_with('\u{1}') && t.ends_with('\u{2}') && t.matches('\u{1}').count() == 1;
        if !only_link { lines.push(line.replace(['\u{1}', '\u{2}'], "")); }
    }
    let mut new = lines.join("\n");
    while new.contains("\n\n\n") { new = new.replace("\n\n\n", "\n\n"); }
    notes::write(root, from, &(new.trim_end().to_string() + "\n"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn connect_graph_disconnect() {
        let root = std::env::temp_dir().join(format!("noteex-graph-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        notes::write(&root, "A", "{{코끼리}} 이야기").unwrap();
        notes::write(&root, "A/코끼리", "큰 동물").unwrap();
        notes::write(&root, "B", "다른 문서").unwrap();
        assert!(connect(&root, "B", "A/코끼리").unwrap());
        assert!(!connect(&root, "B", "A/코끼리").unwrap());
        let g = build(&root);
        assert_eq!(g.nodes.len(), 3);
        assert!(g.edges.iter().any(|e| e.from == "A" && e.to == "A/코끼리" && e.kind == "link"));
        assert!(g.edges.iter().any(|e| e.from == "B" && e.to == "A/코끼리" && e.manual));
        disconnect(&root, "B", "A/코끼리").unwrap();
        assert_eq!(notes::read(&root, "B").unwrap(), "다른 문서\n");
        disconnect(&root, "A", "A/코끼리").unwrap();
        assert_eq!(notes::read(&root, "A").unwrap(), "코끼리 이야기\n");
        let _ = std::fs::remove_dir_all(&root);
    }
}
