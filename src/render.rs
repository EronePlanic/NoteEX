// 마크다운을 HTML로 변환합니다. (노트 안의 HTML 태그는 실행되지 않도록 글자로 처리합니다.)
use crate::links;
use pulldown_cmark::{html, Event, Options, Parser};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize, Debug)]
pub struct Block { pub src: String, pub html: String }

fn md(text: &str) -> String {
    let opts = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS | Options::ENABLE_MATH;
    let events = Parser::new_ext(text, opts).map(|e| match e {
        Event::Html(s) | Event::InlineHtml(s) => Event::Text(s),
        // 수식은 화면 쪽(KaTeX)에서 그리도록 표시만 해 둡니다.
        Event::InlineMath(s) => Event::InlineHtml(format!(r#"<span class="math-inline">{}</span>"#, crate::links::escape(&s)).into()),
        Event::DisplayMath(s) => Event::InlineHtml(format!(r#"<span class="math-display">{}</span>"#, crate::links::escape(&s)).into()),
        Event::SoftBreak => Event::HardBreak, // 줄바꿈이 그대로 보이도록 합니다.
        other => other,
    });
    let mut out = String::new();
    html::push_html(&mut out, events);
    out
}

/// 문서를 빈 줄 기준으로 블록(문단)으로 나눕니다. 코드 블록(```) 안의 빈 줄은 나누지 않습니다.
pub fn split_blocks(text: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let mut cur: Vec<&str> = Vec::new();
    let mut fence: Option<&str> = None;
    let text = text.replace("\r\n", "\n");
    for line in text.lines() {
        let t = line.trim_start();
        if let Some(f) = fence {
            cur.push(line);
            if t.starts_with(f) { fence = None; }
            continue;
        }
        if t.starts_with("```") || t.starts_with("~~~") {
            fence = Some(if t.starts_with("```") { "```" } else { "~~~" });
            cur.push(line);
            continue;
        }
        if t.is_empty() {
            if !cur.is_empty() { blocks.push(cur.join("\n")); cur.clear(); }
        } else {
            cur.push(line);
        }
    }
    if !cur.is_empty() { blocks.push(cur.join("\n")); }
    blocks.into_iter().map(|b| b.to_string()).collect()
}

/// 블록별로 HTML을 만듭니다. 같은 단어 링크({{풀}})의 순서는 문서 전체 기준으로 셉니다.
pub fn render_blocks(text: &str, base: &str, children: &[String]) -> Vec<Block> {
    let mut count = HashMap::new();
    split_blocks(text)
        .into_iter()
        .map(|src| {
            let (t, ls) = links::resolve_with(&src, base, children, &mut count);
            let html = links::inject(&md(&t), &ls);
            Block { src, html }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_and_counting() {
        let text = "# 제목\n\n{{풀}} 하나\n\n```\na\n\nb\n```\n\n> 인용 {{풀}}";
        let kids: Vec<String> = vec!["풀 1".into(), "풀 2".into()];
        let b = render_blocks(text, "문서", &kids);
        assert_eq!(b.len(), 4);
        assert!(b[0].html.contains("<h1>"));
        assert!(b[1].html.contains("문서/풀 1"));
        assert!(b[2].src.contains("a\n\nb"));
        assert!(b[3].html.contains("<blockquote>") && b[3].html.contains("문서/풀 2"));
    }
    #[test]
    fn math_and_html() {
        let b = render_blocks("$a<b$ 와 $$x^2$$ <script>x</script>", "", &[]);
        assert!(b[0].html.contains(r#"<span class="math-inline">a&lt;b</span>"#));
        assert!(b[0].html.contains(r#"<span class="math-display">x^2</span>"#));
        assert!(!b[0].html.contains("<script>"));
    }
}
