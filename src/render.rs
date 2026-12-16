// 마크다운을 HTML로 변환합니다. (노트 안의 HTML 태그는 실행되지 않도록 글자로 처리합니다.)
use crate::links;
use pulldown_cmark::{html, Event, Options, Parser};

pub fn render(text: &str, base: &str, children: &[String]) -> String {
    let (t, ls) = links::resolve(text, base, children);
    let opts = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let events = Parser::new_ext(&t, opts).map(|e| match e {
        Event::Html(s) | Event::InlineHtml(s) => Event::Text(s),
        Event::SoftBreak => Event::HardBreak, // 줄바꿈이 그대로 보이도록 합니다.
        other => other,
    });
    let mut out = String::new();
    html::push_html(&mut out, events);
    links::inject(&out, &ls)
}
