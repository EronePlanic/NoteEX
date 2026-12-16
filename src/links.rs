// {{강조 텍스트}}를 해석합니다.
//
//  {{코끼리}}          → 하위 항목 "코끼리"에 연결됩니다.
//  {{풀}}이 여러 번     → 하위에 "풀 1", "풀 2"가 있으면 나온 순서대로 연결됩니다.
//  {{칠하는 풀|풀 2}}   → 보이는 글자 | 연결할 항목을 직접 지정합니다.
//  {{/문서 2/항목}}     → 맨 앞의 /는 노트 폴더를 기준으로 합니다.
use std::collections::{HashMap, HashSet};

pub const MARK: char = '\u{2063}'; // 보이지 않는 구분 문자입니다.

#[derive(Debug, Clone, PartialEq)]
pub struct Link { pub label: String, pub name: String, pub rel: String, pub exists: Option<bool> }

#[cfg(test)]
pub fn resolve(text: &str, base: &str, children: &[String]) -> (String, Vec<Link>) {
    resolve_with(text, base, children, &mut HashMap::new())
}

/// 문서를 여러 블록으로 나눠 처리할 때, 같은 단어의 등장 횟수를 블록 사이에서 이어서 셉니다.
pub fn resolve_with(text: &str, base: &str, children: &[String], count: &mut HashMap<String, u32>) -> (String, Vec<Link>) {
    let kids: HashSet<&str> = children.iter().map(String::as_str).collect();
    let mut links = Vec::new();
    let mut out = String::with_capacity(text.len());
    let mut rest = text;

    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        let inner = &after[..end];
        if inner.trim().is_empty() || inner.contains(['{', '}', '\n']) {
            out.push_str(&rest[..start + 2]);
            rest = after;
            continue;
        }
        out.push_str(&rest[..start]);

        let (label, target) = match inner.split_once('|') {
            Some((l, t)) => (l.trim().to_string(), Some(t.trim().to_string())),
            None => (inner.trim().to_string(), None),
        };
        let name = match target {
            Some(t) if !t.is_empty() => t,
            _ => {
                let n = count.entry(label.clone()).or_insert(0);
                *n += 1;
                let numbered = format!("{label} {n}");
                let prefix = format!("{label} ");
                let has_numbered = kids.iter().any(|k| k.strip_prefix(&prefix).is_some_and(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit())));
                if kids.contains(numbered.as_str()) || (has_numbered && !kids.contains(label.as_str())) { numbered } else { label.clone() }
            }
        };
        let (rel, exists) = if let Some(abs) = name.strip_prefix('/') {
            (abs.to_string(), None)
        } else {
            (if base.is_empty() { name.clone() } else { format!("{base}/{name}") }, Some(kids.contains(name.as_str())))
        };
        out.push(MARK);
        out.push_str(&format!("EX{}", links.len()));
        out.push(MARK);
        links.push(Link { label, name, rel, exists });
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    (out, links)
}

pub fn escape(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c { '&' => o.push_str("&amp;"), '<' => o.push_str("&lt;"), '>' => o.push_str("&gt;"), '"' => o.push_str("&quot;"), '\'' => o.push_str("&#39;"), _ => o.push(c) }
    }
    o
}

pub fn inject(html: &str, links: &[Link]) -> String {
    let mut out = String::with_capacity(html.len());
    let mut parts = html.split(MARK);
    if let Some(first) = parts.next() { out.push_str(first); }
    let mut inside = true; // MARK 다음 조각은 "EX{n}"입니다.
    for part in parts {
        if inside {
            match part.strip_prefix("EX").and_then(|n| n.parse::<usize>().ok()).and_then(|i| links.get(i)) {
                Some(l) => {
                    let miss = if l.exists == Some(false) { " missing" } else { "" };
                    out.push_str(&format!(
                        r#"<span class="ex{miss}" data-rel="{}" data-name="{}" tabindex="0">{}</span>"#,
                        escape(&l.rel), escape(&l.name), escape(&l.label)
                    ));
                }
                None => out.push_str(part),
            }
        } else {
            out.push_str(part);
        }
        inside = !inside;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn elephant_example() {
        let kids: Vec<String> = ["코끼리", "풀 1", "풀 2"].iter().map(|s| s.to_string()).collect();
        let (_, l) = resolve("{{코끼리}}는 {{풀}}을 먹는다. 칠하는 {{풀}}도. {{없는거}} {{바른 풀|풀 2}} {{/다른/항목}}", "문서 1", &kids);
        let got: Vec<(&str, &str, Option<bool>)> = l.iter().map(|x| (x.label.as_str(), x.rel.as_str(), x.exists)).collect();
        assert_eq!(got, vec![
            ("코끼리", "문서 1/코끼리", Some(true)),
            ("풀", "문서 1/풀 1", Some(true)),
            ("풀", "문서 1/풀 2", Some(true)),
            ("없는거", "문서 1/없는거", Some(false)),
            ("바른 풀", "문서 1/풀 2", Some(true)),
            ("/다른/항목", "다른/항목", None),
        ]);
    }
    #[test]
    fn single_and_inject() {
        let (t, l) = resolve("{{풀}} {{풀}} {{ }} {{a<b}}", "", &["풀".to_string()]);
        assert_eq!(l[0].rel, "풀"); assert_eq!(l[1].rel, "풀");
        let h = inject(&t, &l);
        assert!(h.contains(r#"data-rel="풀""#) && h.contains("{{ }}") && h.contains("a&lt;b"));
    }
}
