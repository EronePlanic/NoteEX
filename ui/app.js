// NoteEX 화면 로직입니다.
// 문서는 블록(문단) 단위로 표시되며, 블록을 클릭하면 그 자리에서 바로 편집할 수 있습니다.

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const api = {
  getConfig: () => invoke('get_config'),
  pickDir: () => invoke('pick_notes_dir'),
  newDoc: (name) => invoke('new_doc', { name }),
  tree: (rel) => invoke('tree', { rel }),
  render: (rel) => invoke('render_entry', { rel }),
  write: (rel, content) => invoke('write_entry', { rel, content }),
  sync: () => invoke('sync_notes'),
  startup: () => invoke('startup'),
  openFolder: () => invoke('open_notes_folder'),
  openUrl: (url) => invoke('open_url', { url }),
  version: () => invoke('app_version'),
  pendingUpdate: () => invoke('pending_update'),
  installUpdate: () => invoke('install_update'),
};

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const lastName = (rel) => rel.split('/').pop();
const MAX_DEPTH = 12;

// ---------- 아이콘 ----------
const ICONS = {
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
  sync: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  filePlus: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>',
  collapse: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  chevron: '<polyline points="9 18 15 12 9 6"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
};
const svg = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const iconBtn = (name, title, size) => { const b = el('button', 'icon'); b.innerHTML = svg(name, size); if (title) b.title = title; return b; };
document.querySelectorAll('[data-icon]').forEach((b) => { b.innerHTML = svg(b.dataset.icon, b.classList.contains('sm') ? 16 : 18); });

// ---------- 상태 ----------
const state = { tabs: [], active: -1, reading: false, openNodes: new Set(), config: null };
const currentRel = () => (state.active >= 0 ? state.tabs[state.active] : null);
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? def; } catch { return def; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
function persist() { save('noteex.tabs', { tabs: state.tabs, active: state.active }); save('noteex.open', [...state.openNodes]); save('noteex.reading', state.reading); }

let statusTimer;
function status(msg, err = false, sticky = false) {
  const s = $('#status'); s.textContent = msg || ''; s.classList.toggle('err', err);
  clearTimeout(statusTimer); if (msg && !err && !sticky) statusTimer = setTimeout(() => { s.textContent = ''; }, 5000);
}

function ask(title, value = '') {
  return new Promise((resolve) => {
    const m = $('#modal'), input = $('#modalInput');
    $('#modalTitle').textContent = title; input.value = value; m.classList.remove('hidden'); input.focus(); input.select();
    const done = (v) => { m.classList.add('hidden'); input.onkeydown = null; $('#modalOk').onclick = null; $('#modalCancel').onclick = null; resolve(v); };
    input.onkeydown = (e) => { if (e.key === 'Enter') done(input.value.trim() || null); if (e.key === 'Escape') done(null); };
    $('#modalOk').onclick = () => done(input.value.trim() || null);
    $('#modalCancel').onclick = () => done(null);
  });
}

// ---------- 파일 트리 (사이드바) ----------
let treeGen = 0;
async function drawTree() {
  const gen = ++treeGen;
  let tree = [];
  try { tree = await api.tree(''); } catch (e) { status('문서 목록을 읽지 못했습니다: ' + e, true); }
  if (gen !== treeGen) return;
  const cur = currentRel();
  if (cur) { const parts = cur.split('/'); for (let i = 1; i < parts.length; i++) state.openNodes.add(parts.slice(0, i).join('/')); }
  const box = document.createDocumentFragment();
  if (!tree.length) box.appendChild(el('div', 'tree-empty', '문서가 없습니다.'));
  const build = (nodes, parent) => nodes.forEach((n) => {
    const node = el('div', 'tn'); const row = el('div', 'row' + (n.rel === cur ? ' active' : ''));
    const open = state.openNodes.has(n.rel);
    const chev = el('span', 'chev' + (n.children.length ? (open ? ' open' : '') : ' none')); chev.innerHTML = svg('chevron', 14);
    chev.onclick = (e) => { e.stopPropagation(); if (open) state.openNodes.delete(n.rel); else state.openNodes.add(n.rel); persist(); drawTree(); };
    row.append(chev, el('span', 'nm', n.name)); row.title = n.rel;
    row.onclick = () => { if (n.children.length) state.openNodes.add(n.rel); openTab(n.rel); };
    node.appendChild(row);
    if (n.children.length && open) { const kids = el('div', 'kids'); build(n.children, kids); node.appendChild(kids); }
    parent.appendChild(node);
  });
  build(tree, box);
  $('#tree').replaceChildren(box);
}

// ---------- 탭 ----------
function openTab(rel) {
  let i = state.tabs.indexOf(rel);
  if (i < 0) { state.tabs.push(rel); i = state.tabs.length - 1; }
  state.active = i; refresh();
}
function closeTab(i) {
  state.tabs.splice(i, 1);
  if (state.active >= state.tabs.length) state.active = state.tabs.length - 1;
  else if (i < state.active) state.active--;
  refresh();
}
function drawTabs() {
  const bar = $('#tabs'); bar.innerHTML = '';
  state.tabs.forEach((rel, i) => {
    const t = el('div', 'tab' + (i === state.active ? ' active' : '')); t.title = rel;
    t.appendChild(el('span', 't', lastName(rel)));
    const x = el('span', 'x'); x.innerHTML = svg('x', 12); x.onclick = (e) => { e.stopPropagation(); closeTab(i); };
    t.appendChild(x);
    t.onclick = () => { if (state.active !== i) { state.active = i; refresh(); } };
    t.onauxclick = (e) => { if (e.button === 1) closeTab(i); };
    bar.appendChild(t);
  });
}
function drawCrumb() {
  const c = $('#crumb'); c.innerHTML = '';
  const rel = currentRel(); if (!rel) return;
  const parts = rel.split('/');
  parts.forEach((p, i) => {
    if (i) c.appendChild(document.createTextNode(' / '));
    if (i === parts.length - 1) c.appendChild(el('b', null, p));
    else { const s = el('span', null, p); s.onclick = () => openTab(parts.slice(0, i + 1).join('/')); c.appendChild(s); }
  });
}
function drawMode() {
  document.body.classList.toggle('reading', state.reading);
  const b = $('#modeBtn');
  b.innerHTML = svg(state.reading ? 'pencil' : 'book');
  b.title = state.reading ? '편집 모드로 전환 (Ctrl+E)' : '보기 전용으로 전환 (Ctrl+E)';
  b.classList.toggle('hidden', !currentRel());
}

let refreshGen = 0;
async function refresh() {
  const gen = ++refreshGen;
  await commitEdit();
  persist(); drawTabs(); drawCrumb(); drawMode(); drawTree();
  const rel = currentRel();
  const page = el('div', 'page');
  if (!rel) {
    const e = el('div', 'empty-page'); const b = el('button', null, '새 문서 만들기'); b.onclick = newDocument;
    e.append('열린 문서가 없습니다. ', b); page.appendChild(e);
  } else {
    page.appendChild(el('div', 'inline-title', lastName(rel)));
    const holder = el('div'); page.appendChild(holder);
    await renderEntry(rel, holder, 0);
  }
  if (gen !== refreshGen) return;
  $('#content').replaceChildren(page);
  if (rel && !state.reading) { const top = page.querySelector('.entry'); if (top && top._srcs.length === 0) startEdit(top, 0); }
}

// ---------- 항목 렌더링 (블록 단위) ----------
async function renderEntry(rel, container, depth) {
  const entry = el('div', 'entry'); entry.dataset.rel = rel; entry._depth = depth; entry._srcs = [];
  container.appendChild(entry);
  await fillEntry(entry);
  return entry;
}
async function fillEntry(entry) {
  let data;
  try { data = await api.render(entry.dataset.rel); }
  catch (e) { entry.replaceChildren(el('div', 'blk', '읽지 못했습니다: ' + e)); return; }
  entry._srcs = data.blocks.map((b) => b.src);
  const frag = document.createDocumentFragment();
  data.blocks.forEach((b, i) => { const d = el('div', 'blk'); d.dataset.i = i; d.innerHTML = b.html; frag.appendChild(d); });
  frag.appendChild(el('div', 'blk-tail'));
  entry.classList.toggle('empty', data.blocks.length === 0);
  entry.replaceChildren(frag);
}

// ---------- 편집 ----------
let edit = null;       // { entry, i, ta, blk, original }
let committing = null; // 진행 중인 저장

function autosize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

function startEdit(entry, i, caret = 'end') {
  if (state.reading || !entry.isConnected) return;
  const blk = entry.querySelector(`:scope > .blk[data-i="${i}"]`);
  const original = entry._srcs[i] ?? '';
  const ta = el('textarea', 'blk-edit'); ta.value = original; ta.spellcheck = false; ta.rows = 1;
  if (blk) { blk.after(ta); blk.classList.add('hidden'); }
  else entry.querySelector(':scope > .blk-tail').before(ta);
  autosize(ta); ta.focus();
  const pos = caret === 'start' ? 0 : ta.value.length; ta.setSelectionRange(pos, pos);
  edit = { entry, i, ta, blk, original };

  ta.addEventListener('input', () => autosize(ta));
  ta.addEventListener('blur', () => { if (edit && edit.ta === ta) commitEdit(); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); ta.blur(); return; }
    if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); autosize(ta); return; }
    const atStart = ta.selectionStart === 0 && ta.selectionEnd === 0;
    const atEnd = ta.selectionStart === ta.value.length && ta.selectionEnd === ta.value.length;
    if (e.key === 'ArrowUp' && atStart && i > 0) { e.preventDefault(); moveEdit(entry, i - 1, 'end'); }
    else if (e.key === 'ArrowDown' && atEnd && i < entry._srcs.length) { e.preventDefault(); moveEdit(entry, i + 1, 'start'); }
  });
}
async function moveEdit(entry, i, caret) {
  const shift = await commitEdit();
  startEdit(entry, Math.max(0, Math.min(i + (shift && i > (shift.at) ? shift.delta : 0), entry._srcs.length)), caret);
}

// 편집 중인 블록을 저장하고 화면을 다시 그립니다.
function commitEdit() {
  if (committing) return committing;
  if (!edit) return Promise.resolve(null);
  const { entry, i, ta, blk, original } = edit; edit = null;
  const value = ta.value.replace(/\s+$/, '');
  committing = (async () => {
    try {
      if (value === original.replace(/\s+$/, '')) { ta.remove(); if (blk) blk.classList.remove('hidden'); return null; }
      const srcs = entry._srcs.slice();
      const before = srcs.length;
      if (i < srcs.length) srcs[i] = value; else srcs.push(value);
      const text = srcs.filter((s) => s.trim()).join('\n\n');
      await api.write(entry.dataset.rel, text ? text + '\n' : '');
      await fillEntry(entry);
      drawTree();
      return { at: i, delta: entry._srcs.length - before };
    } catch (e) { status('저장하지 못했습니다: ' + e, true); ta.remove(); if (blk) blk.classList.remove('hidden'); return null; }
    finally { committing = null; }
  })();
  return committing;
}

// ---------- 강조 텍스트 펼치기 (칸) ----------
async function toggleExpand(span) {
  if (span._exp) { span._exp.remove(); span._exp = null; span.classList.remove('open'); return; }
  const entry = span.closest('.entry'); const blk = span.closest('.blk');
  if (!entry || !blk) return;
  const depth = entry._depth + 1;
  if (depth > MAX_DEPTH) { status('너무 깊게 이어져 있습니다. Ctrl+클릭으로 탭에서 열어 주세요.'); return; }
  // 같은 블록에서 여러 개를 펼치면 글에 나온 순서대로 쌓이도록 합니다.
  let anchor = blk;
  while (anchor.nextElementSibling && anchor.nextElementSibling._from === blk &&
         (anchor.nextElementSibling._span.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)) anchor = anchor.nextElementSibling;

  const rel = span.dataset.rel;
  const exp = el('div', 'exp'); exp._from = blk; exp._span = span;
  const head = el('div', 'exp-head');
  head.appendChild(el('span', 'name', span.dataset.name));
  const go = iconBtn('external', '탭으로 열기', 14); go.onclick = () => openTab(rel);
  const cl = iconBtn('x', '접기', 14); cl.onclick = () => toggleExpand(span);
  head.append(go, cl); exp.appendChild(head);
  anchor.after(exp); span._exp = exp; span.classList.add('open');
  await renderEntry(rel, exp, depth);
}

// ---------- 클릭 처리 ----------
$('#content').addEventListener('mousedown', (e) => {
  // 링크·버튼 클릭이 편집 시작으로 이어지지 않도록 합니다.
  if (e.target.closest('.ex, a[href], button, .exp-head, input')) e.preventDefault();
});
$('#content').addEventListener('click', async (e) => {
  const a = e.target.closest('a[href]');
  if (a) { e.preventDefault(); if (/^https?:/.test(a.href)) api.openUrl(a.href).catch(() => {}); return; }
  const span = e.target.closest('.ex');
  if (span) { if (e.ctrlKey || e.metaKey) openTab(span.dataset.rel); else toggleExpand(span); return; }
  if (state.reading || e.target.closest('button, .exp-head, input, textarea')) return;
  if (window.getSelection().toString()) return; // 글자를 드래그해 선택한 경우
  const blk = e.target.closest('.blk'); const tail = e.target.closest('.blk-tail');
  const entry = (blk || tail) && (blk || tail).parentElement;
  if (!entry || !entry.classList.contains('entry')) return;
  const i = blk ? Number(blk.dataset.i) : entry._srcs.length;
  const shift = await commitEdit();
  startEdit(entry, shift && i > shift.at ? i + shift.delta : i);
});
$('#content').addEventListener('auxclick', (e) => { const s = e.target.closest('.ex'); if (s && e.button === 1) { e.preventDefault(); openTab(s.dataset.rel); } });
// 페이지 아래 빈 곳을 누르면 마지막에 새 블록을 씁니다.
$('#content').addEventListener('click', async (e) => {
  if (state.reading || e.target !== $('#content') && !e.target.classList.contains('page')) return;
  const top = $('#content .page > div > .entry'); if (!top) return;
  await commitEdit(); startEdit(top, top._srcs.length);
});

// ---------- 버튼 ----------
async function newDocument() {
  const name = await ask('새 문서 이름을 입력해 주세요'); if (!name) return;
  try { await api.newDoc(name); openTab(name); } catch (e) { status(String(e), true); }
}
function toggleReading() { commitEdit().then(() => { state.reading = !state.reading; persist(); drawMode(); }); }

$('#modeBtn').onclick = toggleReading;
$('#newDoc').onclick = newDocument;
$('#collapseTree').onclick = () => { state.openNodes.clear(); persist(); drawTree(); };
$('#sidebarBtn').onclick = () => { document.body.classList.toggle('no-side'); save('noteex.side', !document.body.classList.contains('no-side')); };
$('#syncBtn').onclick = async () => {
  const b = $('#syncBtn'); if (b.classList.contains('spin')) return;
  await commitEdit(); b.classList.add('spin'); status('동기화하는 중입니다...', false, true);
  try { const r = await api.sync(); status(r.msg, !r.ok); } catch (e) { status('동기화하지 못했습니다: ' + e, true); }
  b.classList.remove('spin'); refresh();
};
$('#folderBtn').onclick = async () => {
  const before = state.config && state.config.notes_dir;
  try { state.config = await api.pickDir(); } catch (e) { status(String(e), true); return; }
  if (state.config.notes_dir !== before) { state.tabs = []; state.active = -1; state.openNodes.clear(); status('노트 폴더가 변경되었습니다: ' + state.config.notes_dir); refresh(); }
};
$('#openFolderBtn').onclick = () => api.openFolder().catch((e) => status(String(e), true));

document.addEventListener('keydown', (e) => {
  if (e.key === 'F11') { e.preventDefault(); invoke('toggle_fullscreen').catch((er) => status(String(er), true)); return; }
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'e') { e.preventDefault(); if (currentRel()) toggleReading(); }
  else if (mod && k === 'w' && state.active >= 0) { e.preventDefault(); closeTab(state.active); }
  else if (mod && k === 'n') { e.preventDefault(); newDocument(); }
  else if (mod && k === 's') { e.preventDefault(); commitEdit(); }
});
window.addEventListener('beforeunload', () => { commitEdit(); });

// ---------- 자동 업데이트 ----------
// 새 버전이 확인되면 편집 중인 내용을 저장한 뒤 바로 설치하고 다시 실행합니다.
let updating = false;
async function applyUpdate(version) {
  if (updating || !version) return; updating = true;
  status(`NoteEX ${version} 업데이트를 설치하는 중입니다...`, false, true);
  await commitEdit();
  try { await api.installUpdate(); } catch (e) { updating = false; status(String(e), true); }
}
window.__TAURI__.event.listen('update-available', (e) => applyUpdate(e.payload));
window.__TAURI__.event.listen('status', (e) => status(String(e.payload), true));

// ---------- 시작 ----------
(async () => {
  state.config = await api.getConfig();
  const t = load('noteex.tabs', null);
  if (t && Array.isArray(t.tabs)) { state.tabs = t.tabs; state.active = Math.min(t.active, t.tabs.length - 1); }
  state.openNodes = new Set(load('noteex.open', []));
  state.reading = load('noteex.reading', false) === true;
  if (load('noteex.side', true) === false) document.body.classList.add('no-side');
  if (!state.tabs.length) { const tree = await api.tree('').catch(() => []); if (tree[0]) { state.tabs = [tree[0].rel]; state.active = 0; } }
  refresh();
  api.startup().then((m) => status(m)).then(drawTree).catch((e) => status(String(e), true));
  api.version().then((v) => { document.title = 'NoteEX ' + v; }).catch(() => {});
  api.pendingUpdate().then(applyUpdate).catch(() => {});
})();
