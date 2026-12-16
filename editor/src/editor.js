// NoteEX 편집기입니다. (CodeMirror 6 기반)
// - 커서가 있는 줄만 마크다운 원문이 보이고, 나머지 줄은 마크다운이 적용된 모습으로 보입니다.
// - {{항목}} 링크를 누르면 그 줄 아래에 하위 항목이 칸으로 펼쳐집니다.

import { EditorState, StateField, StateEffect, Compartment, EditorSelection } from '@codemirror/state';
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo, redo, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { autocompletion } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import katex from 'katex';

// ---------- 수식 (KaTeX) ----------
const MATH_LANGS = /^(math|latex|tex|katex)$/i;
export function renderTex(el, tex, display) {
  try { katex.render(tex, el, { throwOnError: false, displayMode: display, output: 'html' }); }
  catch (e) { el.textContent = tex; el.classList.add('tex-error'); }
}
function copyText(text, btn) {
  const done = () => { if (!btn) return; const o = btn.textContent; btn.textContent = '복사됨'; btn.classList.add('ok'); setTimeout(() => { btn.textContent = o; btn.classList.remove('ok'); }, 1200); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallback());
  else fallback();
  function fallback() { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch {} ta.remove(); }
}
// HTML 로 그려진 노트(Note3D 카드 등)에 수식과 코드 복사 버튼을 입힙니다.
export function enhanceHtml(root, { tex = true } = {}) {
  if (tex) {
    root.querySelectorAll('.math-inline, .math-display').forEach((m) => renderTex(m, m.textContent, m.classList.contains('math-display')));
    root.querySelectorAll('pre > code').forEach((c) => {
      const lang = (c.className.match(/language-(\S+)/) || [])[1] || '';
      if (MATH_LANGS.test(lang)) { const d = document.createElement('div'); d.className = 'math-display'; renderTex(d, c.textContent, true); c.parentElement.replaceWith(d); }
    });
  } else {
    root.querySelectorAll('.math-inline').forEach((m) => { m.textContent = '$' + m.textContent + '$'; });
    root.querySelectorAll('.math-display').forEach((m) => { m.textContent = '$$' + m.textContent + '$$'; });
  }
  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.querySelector('.copy-btn')) return;
    const b = document.createElement('button'); b.className = 'copy-btn'; b.textContent = '복사'; b.title = '코드 복사';
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); copyText(pre.querySelector('code')?.textContent ?? pre.textContent, b); });
    pre.appendChild(b);
  });
}

// ---------- {{링크}} 해석 (Rust 쪽 규칙과 같습니다) ----------
const LINK_RE = /\{\{([^{}|\n]+?)(?:\|([^{}\n]+?))?\}\}/g;
export function resolveLinks(text, base, children) {
  const kids = children instanceof Set ? children : new Set(children);
  const count = new Map();
  const out = [];
  for (const m of text.matchAll(LINK_RE)) {
    const label = m[1].trim();
    if (!label) continue;
    let name;
    if (m[2] && m[2].trim()) name = m[2].trim();
    else {
      const n = (count.get(label) || 0) + 1; count.set(label, n);
      const numbered = `${label} ${n}`;
      const hasNumbered = [...kids].some((k) => k.startsWith(label + ' ') && /^\d+$/.test(k.slice(label.length + 1)));
      name = kids.has(numbered) || (hasNumbered && !kids.has(label)) ? numbered : label;
    }
    const abs = name.startsWith('/');
    const rel = abs ? name.slice(1) : (base ? base + '/' + name : name);
    out.push({ from: m.index, to: m.index + m[0].length, label, name, rel, exists: abs ? null : kids.has(name) });
  }
  return out;
}

// ---------- 위젯 ----------
class LinkWidget extends WidgetType {
  constructor(link, open) { super(); this.link = link; this.open = open; }
  eq(o) { return o.link.rel === this.link.rel && o.link.label === this.link.label && o.open === this.open && o.link.exists === this.link.exists; }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'ex' + (this.open ? ' open' : '') + (this.link.exists === false ? ' missing' : '');
    s.textContent = this.link.label;
    s.dataset.rel = this.link.rel; s.dataset.name = this.link.name;
    s.title = this.link.exists === false ? `${this.link.name} (아직 내용이 없습니다)` : this.link.name;
    return s;
  }
  ignoreEvent() { return false; }
}
class BulletWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-bullet'; s.textContent = '•'; return s; }
}
class CheckWidget extends WidgetType {
  constructor(checked) { super(); this.checked = checked; }
  eq(o) { return o.checked === this.checked; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-task' + (this.checked ? ' done' : ''); return s; }
  ignoreEvent() { return false; }
}
class HrWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-hr'; return s; }
}
class MathWidget extends WidgetType {
  constructor(tex, display) { super(); this.tex = tex; this.display = display; }
  eq(o) { return o.tex === this.tex && o.display === this.display; }
  toDOM() { const e = document.createElement(this.display ? 'div' : 'span'); e.className = this.display ? 'cm-math-block' : 'cm-math'; renderTex(e, this.tex, this.display); return e; }
  ignoreEvent() { return false; }
}
// 표: 마크다운 표를 실제 표로 그립니다.
function inlineMd(s) {
  return escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>').replace(/==([^=]+)==/g, '<mark>$1</mark>').replace(/\{\{([^{}|]+?)(?:\|[^{}]+)?\}\}/g, '<u>$1</u>');
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function splitRow(line) {
  let s = line.trim(); if (s.startsWith('|')) s = s.slice(1); if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}
class TableWidget extends WidgetType {
  constructor(src) { super(); this.src = src; }
  eq(o) { return o.src === this.src; }
  toDOM() {
    const lines = this.src.split('\n').filter((l) => l.trim());
    const head = splitRow(lines[0] || ''), align = splitRow(lines[1] || '').map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : 'left'));
    const rows = lines.slice(2).map(splitRow);
    const wrap = document.createElement('div'); wrap.className = 'cm-table-render';
    wrap.innerHTML = `<table><thead><tr>${head.map((h, i) => `<th style="text-align:${align[i] || 'left'}">${inlineMd(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, i) => `<td style="text-align:${align[i] || 'left'}">${inlineMd(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    wrap.title = '눌러서 표 편집';
    return wrap;
  }
  ignoreEvent() { return false; }
}
class CopyWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const b = document.createElement('button'); b.className = 'cm-copy copy-btn'; b.textContent = '복사'; b.title = '코드 복사'; return b; }
  ignoreEvent() { return false; }
}

class EmbedWidget extends WidgetType {
  constructor(rel, name, ctx) { super(); this.rel = rel; this.name = name; this.ctx = ctx; }
  eq(o) { return o.rel === this.rel; }
  toDOM() { return this.ctx.embed(this.rel, this.name); }
  ignoreEvent() { return true; }
  get estimatedHeight() { return 80; }
  destroy() {}
}

// ---------- 펼친 칸 (블록 위젯) ----------
const toggleEmbed = StateEffect.define();
const refresh = StateEffect.define();

function embedField(ctx) {
  return StateField.define({
    create() { return Decoration.none; },
    update(deco, tr) {
      deco = deco.map(tr.changes);
      for (const e of tr.effects) {
        if (!e.is(toggleEmbed)) continue;
        const { pos, rel, name, order = 0 } = e.value;
        let found = false;
        deco = deco.update({ filter: (_f, _t, d) => { if (d.spec.rel === rel) { found = true; return false; } return true; } });
        if (found) { ctx.open.delete(rel); ctx.closeEmbed(rel); }
        else {
          ctx.open.add(rel);
          deco = deco.update({ add: [Decoration.widget({ widget: new EmbedWidget(rel, name, ctx), block: true, side: 1 + order, rel }).range(pos)] });
        }
      }
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ---------- 여러 줄 블록 (표, 수식) ----------
// 커서가 블록 안에 없으면 표·수식을 그린 모습으로 바꿉니다.
function blockField(ctx) {
  const build = (state) => {
    const out = []; const doc = state.doc;
    const touched = (from, to) => state.selection.ranges.some((r) => r.to >= from && r.from <= to);
    const taken = [];
    syntaxTree(state).iterate({
      enter(node) {
        if (node.name === 'Table') {
          const a = doc.lineAt(node.from), b = doc.lineAt(node.to);
          taken.push([a.from, b.to]);
          if (!touched(a.from, b.to)) out.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(a.from, b.to)), block: true }).range(a.from, b.to));
          return false;
        }
        if (node.name === 'FencedCode') {
          const a = doc.lineAt(node.from), b = doc.lineAt(node.to);
          taken.push([a.from, b.to]);
          const info = node.node.getChild('CodeInfo');
          const lang = info ? doc.sliceString(info.from, info.to).trim() : '';
          if (ctx.tex && MATH_LANGS.test(lang) && !touched(a.from, b.to) && b.number > a.number) {
            const body = doc.sliceString(doc.line(a.number + 1).from, b.number - 1 >= a.number + 1 ? doc.line(b.number - 1).to : doc.line(a.number + 1).from);
            out.push(Decoration.replace({ widget: new MathWidget(body, true), block: true }).range(a.from, b.to));
          }
          return false;
        }
      },
    });
    if (ctx.tex) {
      const text = doc.toString();
      for (const m of text.matchAll(/(^|\n)[ \t]*\$\$([\s\S]+?)\$\$[ \t]*(?=\n|$)/g)) {
        const from = m.index + m[1].length, to = m.index + m[0].length;
        if (taken.some(([a, b]) => from <= b && to >= a)) continue;
        const a = doc.lineAt(from), b = doc.lineAt(to);
        if (!touched(a.from, b.to)) out.push(Decoration.replace({ widget: new MathWidget(m[2].trim(), true), block: true }).range(a.from, b.to));
      }
    }
    return Decoration.set(out, true);
  };
  return StateField.define({
    create: (state) => build(state),
    update(deco, tr) {
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refresh))) return build(tr.state);
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ---------- 라이브 프리뷰 ----------
const hide = Decoration.replace({});
const mark = (cls) => Decoration.mark({ class: cls });
const line = (cls) => Decoration.line({ class: cls });

function activeLines(view, ctx) {
  const set = new Set();
  if (ctx.readOnly || !view.hasFocus) return set;
  for (const r of view.state.selection.ranges) {
    const a = view.state.doc.lineAt(r.from).number, b = view.state.doc.lineAt(r.to).number;
    for (let i = a; i <= b; i++) set.add(i);
  }
  return set;
}

function buildDecorations(view, ctx) {
  const { state } = view; const doc = state.doc;
  const act = activeLines(view, ctx);
  const isAct = (pos) => act.has(doc.lineAt(pos).number);
  const out = [];
  const add = (from, to, d) => { if (from <= to) out.push(d.range(from, to)); };
  const lineDeco = (from, to, cls) => {
    for (let p = from; p <= to;) { const l = doc.lineAt(p); out.push(line(cls).range(l.from)); p = l.to + 1; }
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter(node) {
        const n = node.name;
        const h = /^(ATXHeading|SetextHeading)(\d)$/.exec(n);
        if (h) { lineDeco(node.from, node.to, 'cm-h cm-h' + h[2]); return; }
        switch (n) {
          case 'HeaderMark': {
            if (isAct(node.from)) { add(node.from, node.to, mark('cm-mark')); break; }
            let end = node.to; if (doc.sliceString(end, end + 1) === ' ') end++;
            add(node.from, end, hide); break;
          }
          case 'Emphasis': add(node.from, node.to, mark('cm-em')); break;
          case 'StrongEmphasis': add(node.from, node.to, mark('cm-strong')); break;
          case 'Strikethrough': add(node.from, node.to, mark('cm-strike')); break;
          case 'InlineCode': add(node.from, node.to, mark('cm-code')); break;
          case 'EmphasisMark': case 'StrikethroughMark':
            add(node.from, node.to, isAct(node.from) ? mark('cm-mark') : hide); break;
          case 'CodeMark': {
            const parent = node.node.parent;
            if (parent && parent.name === 'InlineCode') add(node.from, node.to, isAct(node.from) ? mark('cm-mark') : hide);
            else if (!isAct(node.from)) add(node.from, node.to, hide);
            break;
          }
          case 'CodeInfo': if (!isAct(node.from)) add(node.from, node.to, hide); break;
          case 'FencedCode': {
            lineDeco(node.from, node.to, 'cm-codeblock');
            const first = doc.lineAt(node.from);
            out.push(line('cm-codefence cm-codetop').range(first.from));
            out.push(line('cm-codefence').range(doc.lineAt(node.to).from));
            out.push(Decoration.widget({ widget: new CopyWidget(), side: 1 }).range(first.to));   // 오른쪽 위 복사 버튼
            break;
          }
          case 'Blockquote': lineDeco(node.from, node.to, 'cm-quote'); break;
          case 'QuoteMark': {
            if (isAct(node.from)) { add(node.from, node.to, mark('cm-mark')); break; }
            let end = node.to; if (doc.sliceString(end, end + 1) === ' ') end++;
            add(node.from, end, hide); break;
          }
          case 'ListMark': {
            const txt = doc.sliceString(node.from, node.to);
            if (isAct(node.from)) { add(node.from, node.to, mark('cm-mark')); break; }
            const after = doc.sliceString(node.to, node.to + 4);
            if (/^ \[[ xX]\]/.test(after)) { add(node.from, node.to + 1, hide); break; }   // 체크리스트는 기호를 숨깁니다.
            if (/^[-*+]$/.test(txt)) add(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }));
            else add(node.from, node.to, mark('cm-olist'));
            break;
          }
          case 'TaskMarker': {
            const checked = /x/i.test(doc.sliceString(node.from, node.to));
            if (checked) { const l = doc.lineAt(node.from); add(node.to, l.to, mark('cm-done')); }
            if (!isAct(node.from)) add(node.from, node.to, Decoration.replace({ widget: new CheckWidget(checked) }));
            break;
          }
          case 'HorizontalRule':
            if (!isAct(node.from)) add(node.from, node.to, Decoration.replace({ widget: new HrWidget() }));
            break;
          case 'Table': lineDeco(node.from, node.to, 'cm-table'); break;
          case 'URL': add(node.from, node.to, mark('cm-url')); break;
        }
      },
    });

    // ==형광펜==, <u>밑줄</u>
    for (let p = from; p <= to;) {
      const l = doc.lineAt(p); const text = l.text; const a = act.has(l.number);
      for (const m of text.matchAll(/==([^=\n]+)==/g)) {
        const s = l.from + m.index, e = s + m[0].length;
        add(s, e, mark('cm-hl'));
        if (!a) { add(s, s + 2, hide); add(e - 2, e, hide); } else { add(s, s + 2, mark('cm-mark')); add(e - 2, e, mark('cm-mark')); }
      }
      for (const m of text.matchAll(/<u>(.+?)<\/u>/g)) {
        const s = l.from + m.index, e = s + m[0].length;
        add(s, e, mark('cm-u'));
        if (!a) { add(s, s + 3, hide); add(e - 4, e, hide); } else { add(s, s + 3, mark('cm-mark')); add(e - 4, e, mark('cm-mark')); }
      }
      p = l.to + 1;
    }
  }

  // $인라인 수식$
  if (ctx.tex) {
    for (const { from, to } of view.visibleRanges) {
      for (let p = from; p <= to;) {
        const l = doc.lineAt(p);
        if (!/^\s*\$\$/.test(l.text)) {
          for (const m of l.text.matchAll(/(?<![\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\$)/g)) {
            const s = l.from + m.index, e = s + m[0].length;
            const node = syntaxTree(state).resolveInner(s + 1, 1);
            if (/Code/.test(node.name)) continue;
            if (act.has(l.number)) add(s, e, mark('cm-math-raw'));
            else add(s, e, Decoration.replace({ widget: new MathWidget(m[1], false) }));
          }
        }
        p = l.to + 1;
      }
    }
  }

  // {{링크}}
  for (const l of resolveLinks(doc.toString(), ctx.base, ctx.children)) {
    if (!view.visibleRanges.some((r) => l.to >= r.from && l.from <= r.to)) continue;
    if (isAct(l.from)) add(l.from, l.to, mark('cm-ex-raw'));
    else add(l.from, l.to, Decoration.replace({ widget: new LinkWidget(l, ctx.open.has(l.rel)) }));
  }

  return Decoration.set(out, true);
}

function livePreview(ctx) {
  return ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = buildDecorations(view, ctx); }
    update(u) {
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged ||
          u.transactions.some((tr) => tr.effects.some((e) => e.is(refresh) || e.is(toggleEmbed)))) {
        this.decorations = buildDecorations(u.view, ctx);
      }
    }
  }, { decorations: (v) => v.decorations });
}

// ---------- 서식 명령 ----------
function wrap(view, open, close = open) {
  const { state } = view;
  const tr = state.changeByRange((r) => {
    const before = state.sliceDoc(r.from - open.length, r.from), after = state.sliceDoc(r.to, r.to + close.length);
    if (before === open && after === close) {
      return { changes: [{ from: r.from - open.length, to: r.from }, { from: r.to, to: r.to + close.length }],
               range: EditorSelection.range(r.from - open.length, r.to - open.length) };
    }
    const inner = state.sliceDoc(r.from, r.to);
    if (inner.startsWith(open) && inner.endsWith(close) && inner.length >= open.length + close.length) {
      return { changes: { from: r.from, to: r.to, insert: inner.slice(open.length, inner.length - close.length) },
               range: EditorSelection.range(r.from, r.to - open.length - close.length) };
    }
    return { changes: [{ from: r.from, insert: open }, { from: r.to, insert: close }],
             range: EditorSelection.range(r.from + open.length, r.to + open.length) };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' })); view.focus(); return true;
}

const PREFIX_RE = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/;
function eachLine(view, fn) {
  const { state } = view; const changes = []; const seen = new Set(); let i = 0;
  for (const r of state.selection.ranges) {
    for (let p = r.from; p <= r.to;) {
      const l = state.doc.lineAt(p);
      if (!seen.has(l.number)) { seen.add(l.number); const c = fn(l, i++); if (c) changes.push(c); }
      p = l.to + 1;
    }
  }
  view.dispatch({ changes, userEvent: 'input' }); view.focus(); return true;
}
function setPrefix(view, make, test) {
  const { state } = view;
  const lines = [];
  for (const r of state.selection.ranges) for (let p = r.from; p <= r.to;) { const l = state.doc.lineAt(p); lines.push(l); p = l.to + 1; }
  const all = lines.length && lines.every((l) => test(l.text));
  return eachLine(view, (l, i) => {
    const m = PREFIX_RE.exec(l.text); const cut = m ? m[0].length : 0; const indent = m ? m[1] : '';
    return { from: l.from, to: l.from + cut, insert: all ? indent : indent + make(i) };
  });
}
function heading(view, n) {
  return eachLine(view, (l) => {
    const m = /^(#{1,6})\s+/.exec(l.text);
    const cur = m ? m[1].length : 0;
    const level = cur === n ? 0 : n;
    return { from: l.from, to: l.from + (m ? m[0].length : 0), insert: level ? '#'.repeat(level) + ' ' : '' };
  });
}
function insertBlock(view, text) {
  const { state } = view; const r = state.selection.main; const l = state.doc.lineAt(r.from);
  const pre = l.text.trim() ? '\n\n' : '';
  const pos = l.text.trim() ? l.to : l.from;
  view.dispatch({ changes: { from: pos, to: l.text.trim() ? pos : l.to, insert: pre + text },
                  selection: { anchor: pos + pre.length + text.length }, userEvent: 'input', scrollIntoView: true });
  view.focus(); return true;
}
function codeBlock(view) {
  const { state } = view; const r = state.selection.main;
  const a = state.doc.lineAt(r.from), b = state.doc.lineAt(r.to);
  const body = state.sliceDoc(a.from, b.to);
  view.dispatch({ changes: { from: a.from, to: b.to, insert: '```\n' + body + '\n```' }, selection: { anchor: a.from + 4 + body.length }, userEvent: 'input' });
  view.focus(); return true;
}
function clearFormat(view) {
  const { state } = view;
  const ranges = state.selection.ranges.map((r) => {
    if (!r.empty) return r;
    const l = state.doc.lineAt(r.from); return EditorSelection.range(l.from, l.to);
  });
  const changes = ranges.map((r) => {
    const a = state.doc.lineAt(r.from), b = state.doc.lineAt(r.to);
    const text = state.sliceDoc(a.from, b.to).split('\n').map((s) => s.replace(PREFIX_RE, '$1'))
      .join('\n').replace(/<\/?u>/g, '').replace(/(\*\*|__|~~|==|`)/g, '').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2');
    return { from: a.from, to: b.to, insert: text };
  });
  view.dispatch({ changes, userEvent: 'input' }); view.focus(); return true;
}

export const COMMANDS = {
  undo: (v) => undo(v), redo: (v) => redo(v),
  h1: (v) => heading(v, 1), h2: (v) => heading(v, 2), h3: (v) => heading(v, 3), h4: (v) => heading(v, 4), p: (v) => heading(v, 0),
  bold: (v) => wrap(v, '**'), italic: (v) => wrap(v, '*'), strike: (v) => wrap(v, '~~'), underline: (v) => wrap(v, '<u>', '</u>'),
  highlight: (v) => wrap(v, '=='), code: (v) => wrap(v, '`'), link: (v) => wrap(v, '{{', '}}'),
  bullet: (v) => setPrefix(v, () => '- ', (s) => /^\s*[-*+]\s+(?!\[[ xX]\])/.test(s)),
  ordered: (v) => setPrefix(v, (i) => `${i + 1}. `, (s) => /^\s*\d+[.)]\s+/.test(s)),
  task: (v) => setPrefix(v, () => '- [ ] ', (s) => /^\s*[-*+]\s+\[[ xX]\]\s+/.test(s)),
  quote: (v) => setPrefix(v, () => '> ', (s) => /^\s*>/.test(s)),
  codeblock: codeBlock,
  table: (v) => insertBlock(v, '| 제목 | 제목 |\n| --- | --- |\n| 내용 | 내용 |'),
  hr: (v) => insertBlock(v, '---\n'),
  clear: clearFormat,
};

// ---------- 테마 ----------
const highlight = HighlightStyle.define([
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--muted)' },
  { tag: t.url, color: 'var(--muted)', textDecoration: 'underline' },
  { tag: t.monospace, fontFamily: 'var(--mono)' },
  { tag: t.processingInstruction, color: 'var(--faint)' },
]);

// ---------- 편집기 만들기 ----------
// opts: { parent, doc, base, children, readOnly, onChange(text), onLink(link, event, open), embed(rel, name) → Element, closeEmbed(rel), onFocus(api) }
export function create(opts) {
  const ctx = {
    base: opts.base || '', children: new Set(opts.children || []), readOnly: !!opts.readOnly, open: new Set(), tex: opts.tex !== false,
    embed: opts.embed, closeEmbed: opts.closeEmbed || (() => {}),
  };
  const editable = new Compartment();
  const linkComplete = (c) => {
    const m = c.matchBefore(/\{\{[^{}|\n]*$/);
    if (!m) return null;
    const after = c.state.sliceDoc(c.pos, c.pos + 2);
    return { from: m.from + 2, validFor: /^[^{}|\n]*$/,
             options: [...ctx.children].map((n) => ({ label: n, type: 'text', apply: after === '}}' ? n : n + '}}' })) };
  };

  let timer = null;
  const flush = () => { if (timer) { clearTimeout(timer); timer = null; opts.onChange && opts.onChange(view.state.doc.toString()); } };

  const view = new EditorView({
    parent: opts.parent,
    state: EditorState.create({
      doc: opts.doc || '',
      extensions: [
        history(), drawSelection(), EditorView.lineWrapping,
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(highlight),
        embedField(ctx), blockField(ctx), livePreview(ctx),
        autocompletion({ override: [linkComplete], icons: false }),
        editable.of([EditorView.editable.of(!ctx.readOnly), EditorState.readOnly.of(ctx.readOnly)]),
        keymap.of([
          { key: 'Mod-b', run: COMMANDS.bold }, { key: 'Mod-i', run: COMMANDS.italic }, { key: 'Mod-u', run: COMMANDS.underline },
          { key: 'Mod-Shift-x', run: COMMANDS.strike }, { key: 'Mod-Shift-h', run: COMMANDS.highlight }, { key: 'Mod-k', run: COMMANDS.link },
          { key: 'Mod-s', run: () => { flush(); return true; } },
          indentWithTab, ...historyKeymap, ...defaultKeymap,
        ]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) { clearTimeout(timer); timer = setTimeout(flush, 450); timer = timer || 1; }
          if (u.focusChanged && u.view.hasFocus && opts.onFocus) opts.onFocus(api);
          if (u.focusChanged && !u.view.hasFocus) { flush(); opts.onBlur && opts.onBlur(api); }
        }),
        EditorView.domEventHandlers({
          mousedown(e, v) {
            const copy = e.target.closest && e.target.closest('.cm-copy');
            if (copy && v.contentDOM.contains(copy)) {
              e.preventDefault();
              const pos = v.posAtDOM(copy);
              let node = syntaxTree(v.state).resolveInner(pos, -1);
              while (node && node.name !== 'FencedCode') node = node.parent;
              if (node) {
                const a = v.state.doc.lineAt(node.from), b = v.state.doc.lineAt(node.to);
                const body = b.number > a.number + 1 ? v.state.sliceDoc(v.state.doc.line(a.number + 1).from, v.state.doc.line(b.number - 1).to) : '';
                copyText(body, copy);
              }
              return true;
            }
            // 그려진 표·수식을 누르면 그 자리를 편집합니다.
            const block = e.target.closest && e.target.closest('.cm-table-render, .cm-math-block, .cm-math');
            if (block && v.contentDOM.contains(block)) {
              if (ctx.readOnly) return true;
              e.preventDefault();
              const pos = v.posAtDOM(block);
              v.focus(); v.dispatch({ selection: { anchor: block.classList.contains('cm-math') ? pos + 1 : pos } });
              return true;
            }
            const ex = e.target.closest && e.target.closest('.ex');
            if (ex && v.contentDOM.contains(ex)) {
              e.preventDefault();
              const pos = v.posAtDOM(ex);
              const link = { rel: ex.dataset.rel, name: ex.dataset.name };
              if (e.ctrlKey || e.metaKey || e.button === 1) { opts.onLink && opts.onLink(link, 'tab'); return true; }
              if (opts.linkClick) { opts.linkClick(link); return true; }   // 다른 동작이 지정되어 있으면 그것을 따릅니다. (Note3D)
              const l = v.state.doc.lineAt(pos);
              // 같은 줄에서 여러 개를 펼치면 글에 나온 순서대로 쌓이도록 합니다.
              v.dispatch({ effects: toggleEmbed.of({ pos: l.to, rel: link.rel, name: link.name, order: pos - l.from }) });
              return true;
            }
            const task = e.target.closest && e.target.closest('.cm-task');
            if (task && v.contentDOM.contains(task)) {
              e.preventDefault();
              if (ctx.readOnly) return true;
              const pos = v.posAtDOM(task); const txt = v.state.sliceDoc(pos, pos + 3);
              v.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: /x/i.test(txt) ? ' ' : 'x' }, userEvent: 'input' });
              return true;
            }
            return false;
          },
        }),
      ],
    }),
  });

  const api = {
    view,
    get text() { return view.state.doc.toString(); },
    set text(s) { if (s !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: s } }); },
    setReadOnly(on) {
      ctx.readOnly = on;
      view.dispatch({ effects: [editable.reconfigure([EditorView.editable.of(!on), EditorState.readOnly.of(on)]), refresh.of(null)] });
    },
    setChildren(list) { ctx.children = new Set(list); view.dispatch({ effects: refresh.of(null) }); },
    setTex(on) { ctx.tex = !!on; view.dispatch({ effects: refresh.of(null) }); },
    run(name) { const f = COMMANDS[name]; return f ? f(view) : false; },
    focus(atEnd) { view.focus(); if (atEnd) view.dispatch({ selection: { anchor: view.state.doc.length } }); },
    flush,
    closeEmbedRel(rel) { view.dispatch({ effects: toggleEmbed.of({ pos: 0, rel, name: '' }) }); },
    destroy() { flush(); view.destroy(); },
  };
  return api;
}
