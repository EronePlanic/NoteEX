// NoteEX 화면 로직입니다.

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const api = {
  getConfig: () => invoke('get_config'),
  pickDir: () => invoke('pick_notes_dir'),
  newDoc: (name) => invoke('new_doc', { name }),
  tree: (rel) => invoke('tree', { rel }),
  read: (rel) => invoke('read_entry', { rel }),
  write: (rel, content) => invoke('write_entry', { rel, content }),
  rename: (rel, name) => invoke('rename_entry', { rel, name }),
  remove: (rel) => invoke('delete_entry', { rel }),
  search: (query) => invoke('search', { query }),
  sync: () => invoke('sync_notes'),
  startup: () => invoke('startup'),
  openFolder: () => invoke('open_notes_folder'),
  openUrl: (url) => invoke('open_url', { url }),
  version: () => invoke('app_version'),
  pendingUpdate: () => invoke('pending_update'),
  installUpdate: () => invoke('install_update'),
  fullscreen: () => invoke('toggle_fullscreen'),
  graph: () => invoke('graph_data'),
  connect: (from, to) => invoke('connect_notes', { from, to }),
  disconnect: (from, to) => invoke('disconnect_notes', { from, to }),
  loadSpace: () => invoke('load_space'),
  saveSpace: (data) => invoke('save_space', { data }),
};

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const lastName = (rel) => rel.split('/').pop();
const parentOf = (rel) => rel.split('/').slice(0, -1).join('/');
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_DEPTH = 10;

// ---------- 아이콘 ----------
const ICONS = {
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>',
  search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.2" y2="16.2"/>',
  sync: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  filePlus: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>',
  collapse: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
  chevron: '<polyline points="9 18 15 12 9 6"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
  bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
  italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" y1="12" x2="20" y2="12"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  bullet: '<line x1="9" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="9" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  ordered: '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  task: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m9 12 2 2 4-4"/>',
  quote: '<path d="M7 17h3l2-4V7H6v6h3z"/><path d="M15 17h3l2-4V7h-6v6h3z"/>',
  codeblock: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 10-2 2 2 2"/><path d="m14 14 2-2-2-2"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="12" y1="3" x2="12" y2="21"/>',
  hr: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6" opacity=".35"/><line x1="3" y1="18" x2="21" y2="18" opacity=".35"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  clear: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
};
const svg = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const iconBtn = (name, title, size) => { const b = el('button', 'icon'); b.innerHTML = svg(name, size); if (title) b.title = title; return b; };
document.querySelectorAll('[data-icon]').forEach((b) => { b.innerHTML = svg(b.dataset.icon, b.classList.contains('sm') ? 16 : 18); });

// ---------- 상태 ----------
const state = { tabs: [], active: -1, mode: 'edit', reading: false, view3d: false, tex: true, openNodes: new Set(), config: null };
const currentRel = () => (state.active >= 0 ? state.tabs[state.active] : null);
function load(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? def; } catch { return def; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
function persist() { save('noteex.tabs', { tabs: state.tabs, active: state.active }); save('noteex.open', [...state.openNodes]); save('noteex.mode', state.mode); save('noteex.view3d', state.view3d); save('noteex.tex', state.tex); }

let statusTimer;
function status(msg, err = false, sticky = false) {
  const s = $('#status'); s.textContent = msg || ''; s.classList.toggle('err', err);
  clearTimeout(statusTimer); if (msg && !sticky) statusTimer = setTimeout(() => { s.textContent = ''; }, err ? 8000 : 4000);
}

function ask(title, value = '', { confirm = false } = {}) {
  return new Promise((resolve) => {
    const m = $('#modal'), input = $('#modalInput');
    $('#modalTitle').textContent = title; input.value = value; input.classList.toggle('hidden', confirm);
    m.classList.remove('hidden'); (confirm ? $('#modalOk') : input).focus(); if (!confirm) input.select();
    const done = (v) => { m.classList.add('hidden'); document.removeEventListener('keydown', onKey, true); $('#modalOk').onclick = null; $('#modalCancel').onclick = null; resolve(v); };
    const ok = () => done(confirm ? true : (input.value.trim() || null));
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } if (e.key === 'Escape') { e.preventDefault(); done(confirm ? false : null); } };
    document.addEventListener('keydown', onKey, true);
    $('#modalOk').onclick = ok; $('#modalCancel').onclick = () => done(confirm ? false : null);
  });
}

// ---------- 편집기 관리 ----------
// 열려 있는 모든 편집기(탭 본문 + 펼친 칸)를 기록합니다.
const editors = new Set();
let lastEditor = null;

async function renderEntry(rel, container, depth) {
  const rec = { rel, depth, api: null, embeds: new Map(), exists: false };
  editors.add(rec);
  let data = { exists: false, content: '', children: [] };
  try { data = await api.read(rel); } catch (e) { status('읽지 못했습니다: ' + e, true); }
  rec.exists = data.exists;
  const host = el('div', 'entry'); container.appendChild(host);
  rec.api = NXEditor.create({
    parent: host, doc: data.content, base: rel, children: data.children, readOnly: state.reading, tex: state.tex,
    onChange: (text) => saveEntry(rec, text),
    onFocus: () => { lastEditor = rec; updateCount(); },
    onLink: (link, how) => { if (how === 'tab') openTab(link.rel); },
    embed: (r, name) => embedFor(rec, r, name),
    closeEmbed: (r) => closeEmbed(rec, r),
  });
  rec.host = host;
  return rec;
}

function embedFor(rec, rel, name) {
  if (rec.embeds.has(rel)) return rec.embeds.get(rel).el;
  const box = el('div', 'exp');
  const head = el('div', 'exp-head');
  head.appendChild(el('span', 'name', name));
  const go = iconBtn('external', '탭으로 열기', 14); go.onclick = () => openTab(rel);
  const cl = iconBtn('x', '접기', 14); cl.onclick = () => rec.api.closeEmbedRel ? rec.api.closeEmbedRel(rel) : closeEmbedByClick(rec, rel);
  head.append(go, cl); box.appendChild(head);
  const body = el('div'); box.appendChild(body);
  const entry = { el: box, child: null };
  rec.embeds.set(rel, entry);
  if (rec.depth + 1 > MAX_DEPTH) body.appendChild(el('div', 'empty-page', '너무 깊게 이어져 있습니다. 탭으로 열어 주세요.'));
  else renderEntry(rel, body, rec.depth + 1).then((c) => { entry.child = c; });
  return box;
}
// 칸의 닫기 버튼: 그 칸을 연 링크를 다시 누른 것과 같게 처리합니다.
function closeEmbedByClick(rec, rel) {
  const link = rec.host.querySelector(`.ex[data-rel="${CSS.escape(rel)}"]`);
  if (link) link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
}
function destroyRec(rec) {
  for (const [, e] of rec.embeds) if (e.child) destroyRec(e.child);
  rec.embeds.clear();
  if (rec.api) rec.api.destroy();
  editors.delete(rec); if (lastEditor === rec) lastEditor = null;
}
function closeEmbed(rec, rel) {
  const e = rec.embeds.get(rel); if (!e) return;
  if (e.child) destroyRec(e.child);
  rec.embeds.delete(rel);
}
function destroyAll() { for (const r of [...editors]) if (r.depth === 0) destroyRec(r); editors.clear(); }

async function saveEntry(rec, text) {
  try {
    await api.write(rec.rel, text);
    const created = !rec.exists; rec.exists = true;
    // 같은 항목이 다른 곳에도 열려 있으면 내용을 맞춥니다.
    for (const o of editors) if (o !== rec && o.rel === rec.rel && !o.api.view.hasFocus) o.api.text = text;
    if (created) {
      drawTree();
      const p = parentOf(rec.rel);
      const data = await api.read(p).catch(() => null);
      if (data) for (const o of editors) if (o.rel === p) o.api.setChildren(data.children);
    }
    if (rec === lastEditor || rec.depth === 0) updateCount();
  } catch (e) { status('저장하지 못했습니다: ' + e, true); }
}
function flushAll() { for (const r of editors) r.api && r.api.flush(); }

function updateCount() {
  const rec = lastEditor && editors.has(lastEditor) ? lastEditor : [...editors].find((r) => r.depth === 0);
  if (!rec || !rec.api) { $('#count').textContent = ''; return; }
  const t = rec.api.text;
  const chars = t.replace(/\s/g, '').length;
  const words = (t.match(/\S+/g) || []).length;
  $('#count').textContent = `${rec.depth ? lastName(rec.rel) + ' · ' : ''}글자 ${chars.toLocaleString()} · 단어 ${words.toLocaleString()}`;
}

// ---------- 툴바 ----------
const TOOLS = [
  ['undo', '실행 취소 (Ctrl+Z)'], ['redo', '다시 실행 (Ctrl+Y)'], '|',
  ['p', '본문', '본문'], ['h1', '제목 1', 'H1'], ['h2', '제목 2', 'H2'], ['h3', '제목 3', 'H3'], '|',
  ['bold', '굵게 (Ctrl+B)'], ['italic', '기울임 (Ctrl+I)'], ['strike', '취소선 (Ctrl+Shift+X)'], ['underline', '밑줄 (Ctrl+U)'], ['highlight', '형광펜 (Ctrl+Shift+H)'], ['code', '인라인 코드'], '|',
  ['bullet', '글머리 기호 목록'], ['ordered', '번호 목록'], ['task', '체크리스트'], ['quote', '인용'], ['codeblock', '코드 블록'], ['table', '표'], ['hr', '구분선'], '|',
  ['link', '하위 항목으로 연결 (Ctrl+K)'], ['clear', '서식 지우기'], '|',
  ['fullscreen', '전체 화면 (F11)', null, 'maximize'],
];
function buildToolbar() {
  const box = $('#tools');
  for (const t of TOOLS) {
    if (t === '|') { box.appendChild(el('span', 'sep')); continue; }
    const [cmd, title, text, icon] = t;
    const b = el('button', 'icon' + (text ? ' txt' : '')); b.title = title;
    if (text) { b.textContent = text; b.style.width = text.length > 2 ? '38px' : '30px'; }
    else b.innerHTML = svg(icon || cmd, 17);
    b.addEventListener('mousedown', (e) => e.preventDefault()); // 편집기 포커스를 유지합니다.
    b.onclick = () => runTool(cmd);
    box.appendChild(b);
  }
}
function setTex(on) {
  state.tex = on; persist();
  $('#texBtn').classList.toggle('on', on);
  for (const r of editors) r.api && r.api.setTex(on);
  if (state.view3d) reload3D();
  status(on ? '수식(TeX)을 그려서 보여 줍니다.' : '수식(TeX)을 원문 그대로 보여 줍니다.');
}
function runTool(cmd) {
  if (cmd === 'fullscreen') { api.fullscreen().catch((e) => status(String(e), true)); return; }
  if (cmd === 'tex') { setTex(!state.tex); return; }
  if (state.reading) return;
  const rec = lastEditor && editors.has(lastEditor) ? lastEditor : [...editors].find((r) => r.depth === 0);
  if (rec && rec.api) rec.api.run(cmd);
}

// ---------- 편집 / 보기 모드 + Note3D 화면 ----------
// 편집·보기는 "고칠 수 있는지", Note3D 는 "어떤 화면으로 보는지"를 정합니다. 둘은 따로 켜고 끕니다.
function drawModeLabel() {
  const m = state.mode === 'edit' ? '편집 모드' : '보기 모드 · 수정할 수 없습니다';
  $('#modeLabel').textContent = state.view3d ? `Note3D · ${m}${state.mode === 'edit' ? ' · 카드 내용을 누르면 바로 고칠 수 있습니다' : ''}` : m;
}
function setMode(mode) {
  flushAll();
  state.mode = mode; state.reading = mode !== 'edit'; persist();
  document.body.classList.toggle('reading', state.reading);
  for (const b of document.querySelectorAll('#modeSwitch button')) b.classList.toggle('on', b.dataset.mode === mode);
  drawModeLabel();
  if (state.view3d) { space && space.setEditable(!state.reading); return; }
  for (const r of editors) r.api && r.api.setReadOnly(state.reading);
  const t = $('.inline-title'); if (t) t.readOnly = state.reading;
}
function setView3D(on) {
  flushAll();
  state.view3d = on; persist();
  document.body.classList.toggle('mode-3d', on);
  $('#note3dBtn').classList.toggle('on', on);
  $('#content').classList.toggle('hidden', on);
  $('#space').classList.toggle('hidden', !on);
  drawModeLabel();
  if (on) enter3D(); else { leave3D(); refresh(); }
}
document.querySelectorAll('#modeSwitch button').forEach((b) => { b.onclick = () => { if (b.dataset.mode !== state.mode) setMode(b.dataset.mode); }; });
$('#note3dBtn').onclick = () => setView3D(!state.view3d);

// ---------- Note3D ----------
let space = null;
async function enter3D() {
  destroyAll(); $('#content').replaceChildren();
  if (!space) {
    const store = await api.loadSpace().catch(() => ({}));
    space = NX3D.create($('#space'), {
      store,
      editable: !state.reading,
      mountEditor: mountCardEditor,
      enhance: (el) => NXEditor.enhanceHtml(el, { tex: state.tex }),
      save: (data) => api.saveSpace(data).catch((e) => status(String(e), true)),
      onOpen: (rel) => { openTabRaw(rel); setView3D(false); },
      onConnect: connectNotes,
      onConnectMany: connectMany,
      onMenu: cardMenu,
      onSelectionMenu: selectionMenu,
      onEdgeMenu: edgeMenu,
      onGroupMenu: groupMenu,
      onCreate: createAt,
      onHelp: () => $('#help').classList.remove('hidden'),
      onIsolate: (on) => $('#iso3d').classList.toggle('on', on),
    });
  }
  await reload3D(currentRel());
}
function leave3D() { if (space) { space.destroy(); space = null; } $('#find3d').value = ''; $('#iso3d').classList.remove('on'); }
// Note3D 카드 안에서 바로 편집하는 편집기입니다.
function mountCardEditor(host, rel, onClosed) {
  let api3 = null, closed = false, lastWrite = Promise.resolve();
  const handle = { destroy() { closed = true; if (api3) api3.destroy(); onClosed && onClosed(); }, flush() { api3 && api3.flush(); } };
  api.read(rel).then((d) => {
    if (closed) return;
    api3 = NXEditor.create({
      parent: host, doc: d.content, base: rel, children: d.children, readOnly: false, tex: state.tex,
      onChange: (text) => { lastWrite = api.write(rel, text).catch((e) => status('저장하지 못했습니다: ' + e, true)); },
      linkClick: (link) => { if (space && !space.flyTo(link.rel, true)) { openTabRaw(link.rel); setView3D(false); } },
      onLink: (link) => { openTabRaw(link.rel); setView3D(false); },
      onBlur: () => {
        // 편집을 마치면 카드와 연결선을 새 내용으로 다시 그립니다.
        setTimeout(async () => { if (!closed && api3 && !api3.view.hasFocus) { handle.destroy(); await lastWrite; reload3D(); } }, 200);
      },
    });
    api3.focus(true);
  }).catch((e) => status('읽지 못했습니다: ' + e, true));
  return handle;
}
async function reload3D(focusRel) {
  if (!space) return;
  try { const g = await api.graph(); space.setData(g, focusRel); $('#count').textContent = `노트 ${g.nodes.length} · 연결 ${g.edges.length}`; }
  catch (e) { status('노트를 불러오지 못했습니다: ' + e, true); }
}
async function connectNotes(from, to) {
  try {
    const added = await api.connect(from, to);
    status(added ? `연결했습니다: ${lastName(from)} → ${lastName(to)}` : '이미 연결되어 있습니다.');
    if (added) await reload3D();
  } catch (e) { status(String(e), true); }
}
async function connectMany(list) {
  const [hub, ...rest] = list; let n = 0;
  for (const r of rest) { try { if (await api.connect(hub, r)) n++; } catch {} }
  status(n ? `${lastName(hub)}에 ${n}개를 연결했습니다.` : '새로 연결할 노트가 없습니다.');
  if (n) await reload3D();
}
async function disconnectNotes(from, to) {
  try { await api.disconnect(from, to); status(`연결을 끊었습니다: ${lastName(from)} → ${lastName(to)}`); await reload3D(); }
  catch (e) { status(String(e), true); }
}
function cardMenu(e, rel, outgoing) {
  const items = [
    ['페이지로 열기', () => { openTabRaw(rel); setView3D(false); }],
    ['가까이 보기', () => space && space.flyTo(rel, true)],
    ['이웃만 보기', () => { if (!space) return; space.flyTo(rel, true); $('#iso3d').classList.toggle('on', space.setIsolate(true)); }],
  ];
  if (outgoing.length) {
    items.push('|');
    for (const to of outgoing) items.push([`연결 끊기: ${lastName(to)}`, () => disconnectNotes(rel, to)]);
  }
  items.push('|', ['새 하위 항목', async () => { await newChild(rel, true); reload3D(); }], ['이름 바꾸기', async () => { await renamePrompt(rel); reload3D(); }], '|', ['삭제', async () => { await deleteEntry(rel); reload3D(); }, true]);
  showMenu(e, items);
}
function selectionMenu(e, list) {
  showMenu(e, [
    [`${list.length}개 묶기`, () => space && space.groupSelected()],
    ['서로 연결 (첫 노트에)', () => connectMany(list)],
    ['줄 맞추기', () => space && space.arrange(list)],
    ['맞춰 보기', () => space && space.fitTo(list)],
    '|',
    ['선택 해제', () => space && space.clearSelection()],
  ]);
}
function edgeMenu(e, edge) {
  const items = [
    [`${lastName(edge.from)} 로 이동`, () => space && space.flyTo(edge.from, true)],
    [`${lastName(edge.to)} 로 이동`, () => space && space.flyTo(edge.to, true)],
  ];
  if (edge.kind === 'link') items.push('|', [`연결 끊기: ${lastName(edge.from)} → ${lastName(edge.to)}`, () => disconnectNotes(edge.from, edge.to), true]);
  else items.push('|', ['상위·하위 관계는 끊을 수 없습니다', () => {}]);
  showMenu(e, items);
}
async function groupMenu(e, g, action) {
  const rename = async () => { const n = await ask('그룹 이름을 입력해 주세요', g.name); if (n && space) space.updateGroup(g.id, { name: n }); };
  if (action === 'rename') return rename();
  const items = [['그룹 보기', () => space && space.fitTo(g.members)], ['그룹 안 노트 선택', () => space && space.select(g.members)], ['이름 바꾸기', rename], ['줄 맞추기', () => space && space.arrange(g.members)], '|'];
  for (const c of Object.keys(NX3D.GROUP_COLORS)) items.push([`색: ${c}${g.color === c ? ' ✓' : ''}`, () => space && space.updateGroup(g.id, { color: c })]);
  items.push('|', ['묶음 풀기', () => space && space.removeGroup(g.id), true]);
  showMenu(e, items);
}
async function createAt(pos) {
  const name = await ask('새 노트 이름을 입력해 주세요'); if (!name) return;
  try { await api.newDoc(name); space && space.placeNext(name, pos); await reload3D(name); status('새 노트를 만들었습니다: ' + name); }
  catch (e) { status(String(e), true); }
}
$('#find3d').addEventListener('input', (e) => { if (space) { const m = space.search(e.target.value); $('#count').textContent = e.target.value ? `찾은 노트 ${m.length}` : ''; } });
$('#find3d').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && space) { const m = space.search(e.target.value); if (m[0]) space.flyTo(m[0], true); if (e.shiftKey && m.length) space.select(m); }
  if (e.key === 'Escape') { e.target.value = ''; space && space.search(''); e.target.blur(); }
});
$('#fit3d').onclick = () => space && space.fit();
$('#layout3d').onclick = async () => { if (space && await ask('모든 카드를 다시 배치할까요? 직접 옮긴 위치가 바뀝니다.', '', { confirm: true })) space.relayout(); };
$('#here3d').onclick = () => { const r = currentRel(); if (space && r) space.flyTo(r, true); };
$('#iso3d').onclick = () => {
  if (!space) return;
  if (!space.focused) { status('먼저 카드 제목을 눌러 노트를 골라 주세요.'); return; }
  $('#iso3d').classList.toggle('on', space.setIsolate(!$('#iso3d').classList.contains('on')));
};
$('#new3d').onclick = async () => {
  const name = await ask('새 노트 이름을 입력해 주세요'); if (!name) return;
  try { await api.newDoc(name); await reload3D(name); } catch (e) { status(String(e), true); }
};
$('#size3d').onclick = () => space && space.resetSizes();
$('#texBtn').onclick = () => setTex(!state.tex);
$('#help3d').onclick = () => $('#help').classList.remove('hidden');
$('#helpClose').onclick = () => $('#help').classList.add('hidden');
$('#help').addEventListener('mousedown', (e) => { if (e.target.id === 'help') $('#help').classList.add('hidden'); });
$('#space').addEventListener('contextmenu', (e) => e.preventDefault());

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
    row.oncontextmenu = (e) => { e.preventDefault(); treeMenu(e, n.rel); };
    node.appendChild(row);
    if (n.children.length && open) { const kids = el('div', 'kids'); build(n.children, kids); node.appendChild(kids); }
    parent.appendChild(node);
  });
  build(tree, box);
  $('#tree').replaceChildren(box);
}
$('#tree').oncontextmenu = (e) => { if (e.target.closest('.row')) return; e.preventDefault(); showMenu(e, [['새 문서', newDocument]]); };

function showMenu(e, items) {
  const m = $('#menu'); m.innerHTML = '';
  for (const it of items) {
    if (it === '|') { m.appendChild(el('div', 'sep')); continue; }
    const [label, fn, danger] = it; const b = el('button', danger ? 'danger' : null, label);
    b.onclick = () => { hideMenu(); fn(); }; m.appendChild(b);
  }
  m.classList.remove('hidden');
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
}
function hideMenu() { $('#menu').classList.add('hidden'); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu')) hideMenu(); });

function treeMenu(e, rel) {
  showMenu(e, [
    ['열기', () => openTab(rel)],
    ['새 하위 항목', () => newChild(rel)],
    ['이름 바꾸기', () => renamePrompt(rel)],
    '|',
    ['삭제', () => deleteEntry(rel), true],
  ]);
}

// ---------- 문서 / 항목 관리 ----------
async function newDocument() {
  const name = await ask('새 문서 이름을 입력해 주세요'); if (!name) return;
  try { await api.newDoc(name); openTab(name); } catch (e) { status(String(e), true); }
}
async function newChild(rel, stay = false) {
  const name = await ask(`'${lastName(rel)}' 아래에 만들 항목 이름을 입력해 주세요`); if (!name) return;
  const child = rel + '/' + name;
  try {
    const d = await api.read(child);
    if (!d.exists) await api.write(child, '');
    // 상위 문서 끝에 링크를 붙여 바로 찾아갈 수 있게 합니다.
    const p = await api.read(rel);
    if (!p.content.includes(`{{${name}}}`)) await api.write(rel, (p.content.trimEnd() ? p.content.trimEnd() + '\n\n' : '') + `{{${name}}}\n`);
    state.openNodes.add(rel);
    if (stay) { drawTree(); return; }
    openTab(child);
  } catch (e) { status(String(e), true); }
}
async function renamePrompt(rel) {
  const name = await ask('새 이름을 입력해 주세요', lastName(rel)); if (!name) return;
  await renameEntry(rel, name);
}
async function renameEntry(rel, name) {
  if (name === lastName(rel)) return true;
  flushAll();
  try {
    const nr = await api.rename(rel, name);
    const fix = (r) => (r === rel ? nr : r.startsWith(rel + '/') ? nr + r.slice(rel.length) : r);
    state.tabs = state.tabs.map(fix);
    state.openNodes = new Set([...state.openNodes].map(fix));
    status('이름을 바꿨습니다: ' + name);
    refresh();
    return true;
  } catch (e) { status(String(e), true); return false; }
}
async function deleteEntry(rel) {
  const ok = await ask(`'${lastName(rel)}'와(과) 그 하위 항목을 삭제할까요? (노트 폴더의 .trash 로 옮겨집니다)`, '', { confirm: true });
  if (!ok) return;
  flushAll();
  try {
    await api.remove(rel);
    const gone = (r) => r === rel || r.startsWith(rel + '/');
    const cur = currentRel();
    state.tabs = state.tabs.filter((r) => !gone(r));
    state.active = Math.min(cur && !gone(cur) ? state.tabs.indexOf(cur) : state.active, state.tabs.length - 1);
    status('삭제했습니다: ' + lastName(rel));
    refresh();
  } catch (e) { status(String(e), true); }
}

// ---------- 탭 ----------
function openTabRaw(rel) {
  let i = state.tabs.indexOf(rel);
  if (i < 0) { state.tabs.push(rel); i = state.tabs.length - 1; }
  state.active = i;
}
function openTab(rel) { openTabRaw(rel); refresh(); }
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
    t.oncontextmenu = (e) => { e.preventDefault(); showMenu(e, [['닫기', () => closeTab(i)], ['다른 탭 모두 닫기', () => { state.tabs = [rel]; state.active = 0; refresh(); }], '|', ['이름 바꾸기', () => renamePrompt(rel)]]); };
    bar.appendChild(t);
  });
}

let refreshGen = 0;
async function refresh() {
  const gen = ++refreshGen;
  flushAll(); destroyAll();
  persist(); drawTabs(); drawTree();
  const rel = currentRel();
  if (state.view3d) { if (rel && space) space.flyTo(rel, true); return; }
  const page = el('div', 'page');
  $('#content').replaceChildren(page);
  if (!rel) {
    const e = el('div', 'empty-page'); const b = el('button', null, '새 문서 만들기'); b.onclick = newDocument;
    e.append('열린 문서가 없습니다. ', b); page.appendChild(e); updateCount(); return;
  }
  if (rel.includes('/')) {
    const c = el('div', 'crumb'); const parts = rel.split('/');
    parts.slice(0, -1).forEach((p, i) => {
      if (i) c.appendChild(document.createTextNode(' / '));
      const s = el('span', null, p); s.onclick = () => openTab(parts.slice(0, i + 1).join('/')); c.appendChild(s);
    });
    page.appendChild(c);
  }
  // 제목: 바로 고치면 파일 이름이 바뀝니다.
  const title = el('input', 'inline-title'); title.value = lastName(rel); title.spellcheck = false; title.readOnly = state.reading;
  title.title = '제목을 고치면 문서 이름이 바뀝니다';
  title.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const r = [...editors].find((x) => x.depth === 0); if (r) r.api.focus(); }
    if (e.key === 'Escape') { title.value = lastName(rel); title.blur(); }
  };
  title.onblur = async () => {
    const v = title.value.trim();
    if (!v) { title.value = lastName(rel); return; }
    if (v !== lastName(rel) && !(await renameEntry(rel, v))) title.value = lastName(rel);
  };
  page.appendChild(title);
  const holder = el('div'); page.appendChild(holder);
  await renderEntry(rel, holder, 0);
  if (gen !== refreshGen) return;
  updateCount();
}
// 본문 아래 빈 곳을 누르면 글 끝으로 이동합니다.
$('#content').addEventListener('mousedown', (e) => {
  if (state.reading || (e.target !== $('#content') && !e.target.classList.contains('page'))) return;
  const r = [...editors].find((x) => x.depth === 0); if (!r) return;
  e.preventDefault(); r.api.focus(true);
});
// 일반 링크는 외부 브라우저로 엽니다.
$('#content').addEventListener('click', (e) => {
  const a = e.target.closest('a[href]'); if (!a) return;
  e.preventDefault(); if (/^https?:/.test(a.href)) api.openUrl(a.href).catch(() => {});
});

// ---------- 빠른 열기 / 검색 (Ctrl+P) ----------
let paletteSel = 0, paletteHits = [], paletteTimer;
function openPalette() {
  $('#palette').classList.remove('hidden'); const i = $('#paletteInput'); i.value = ''; i.focus(); runSearch('');
}
function closePalette() { $('#palette').classList.add('hidden'); }
async function runSearch(q) {
  try { paletteHits = await api.search(q); } catch (e) { paletteHits = []; }
  paletteSel = 0; drawPalette(q);
}
function drawPalette(q) {
  const list = $('#paletteList'); list.innerHTML = '';
  if (!paletteHits.length) { list.appendChild(el('div', 'p-empty', q ? '찾는 내용이 없습니다. Enter 를 누르면 새 문서로 만듭니다.' : '문서가 없습니다.')); return; }
  const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
  const hl = (s) => (re ? escapeHtml(s).replace(re, (m) => `<mark>${m}</mark>`) : escapeHtml(s));
  paletteHits.forEach((h, i) => {
    const d = el('div', 'pi' + (i === paletteSel ? ' sel' : ''));
    d.innerHTML = `<span class="pn">${hl(h.name)}</span>${h.rel.includes('/') ? `<span class="pr">${escapeHtml(parentOf(h.rel))}</span>` : ''}` + (h.snippet ? `<div class="ps">${hl(h.snippet)}</div>` : '');
    d.onmousedown = (e) => { e.preventDefault(); closePalette(); openTab(h.rel); };
    list.appendChild(d);
  });
  const sel = list.children[paletteSel]; if (sel) sel.scrollIntoView({ block: 'nearest' });
}
$('#paletteInput').addEventListener('input', (e) => { clearTimeout(paletteTimer); const q = e.target.value; paletteTimer = setTimeout(() => runSearch(q), 120); });
$('#paletteInput').addEventListener('keydown', async (e) => {
  if (e.key === 'Escape') { closePalette(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); paletteSel = Math.min(paletteSel + 1, paletteHits.length - 1); drawPalette($('#paletteInput').value); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); paletteSel = Math.max(paletteSel - 1, 0); drawPalette($('#paletteInput').value); }
  else if (e.key === 'Enter') {
    e.preventDefault(); const q = $('#paletteInput').value.trim();
    const h = paletteHits[paletteSel];
    closePalette();
    if (h) openTab(h.rel);
    else if (q) { try { await api.newDoc(q); openTab(q); } catch (er) { status(String(er), true); } }
  }
});
$('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });

// ---------- 버튼 ----------
$('#newDoc').onclick = newDocument;
$('#searchBtn').onclick = openPalette;
$('#collapseTree').onclick = () => { state.openNodes.clear(); persist(); drawTree(); };
$('#sidebarBtn').onclick = () => { document.body.classList.toggle('no-side'); save('noteex.side', !document.body.classList.contains('no-side')); };
$('#syncBtn').onclick = async () => {
  const b = $('#syncBtn'); if (b.classList.contains('spin')) return;
  flushAll(); b.classList.add('spin'); status('동기화하는 중입니다...', false, true);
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
  if (!$('#modal').classList.contains('hidden')) return;
  if (!$('#help').classList.contains('hidden')) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); $('#help').classList.add('hidden'); } return; }
  if (e.target.id === 'find3d' && !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (e.key === 'F11') { e.preventDefault(); api.fullscreen().catch((er) => status(String(er), true)); }
  else if (mod && k === 'e') { e.preventDefault(); setMode(state.mode === 'edit' ? 'read' : 'edit'); }
  else if (mod && k === 'g') { e.preventDefault(); setView3D(!state.view3d); }
  else if (mod && (k === 'p' || k === 'o' || (e.shiftKey && k === 'f'))) { e.preventDefault(); openPalette(); }
  else if (mod && k === 'w' && state.active >= 0) { e.preventDefault(); closeTab(state.active); }
  else if (mod && k === 'n') { e.preventDefault(); newDocument(); }
  else if (mod && k === 's') { e.preventDefault(); flushAll(); status('저장했습니다.'); }
  else if (mod && e.key === 'Tab' && state.tabs.length > 1) { e.preventDefault(); state.active = (state.active + (e.shiftKey ? -1 : 1) + state.tabs.length) % state.tabs.length; refresh(); }
});
window.addEventListener('beforeunload', flushAll);
window.addEventListener('blur', flushAll);

// ---------- 자동 업데이트 ----------
let updating = false;
async function applyUpdate(version) {
  if (updating || !version) return; updating = true;
  status(`NoteEX ${version} 업데이트를 설치하는 중입니다...`, false, true);
  flushAll();
  try { await api.installUpdate(); } catch (e) { updating = false; status(String(e), true); }
}
window.__TAURI__.event.listen('update-available', (e) => applyUpdate(e.payload));
window.__TAURI__.event.listen('status', (e) => status(String(e.payload), true));

// ---------- 시작 ----------
(async () => {
  buildToolbar();
  state.tex = load('noteex.tex', true) !== false;
  $('#texBtn').classList.toggle('on', state.tex);
  state.config = await api.getConfig();
  const t = load('noteex.tabs', null);
  if (t && Array.isArray(t.tabs)) { state.tabs = t.tabs; state.active = Math.min(t.active, t.tabs.length - 1); }
  state.openNodes = new Set(load('noteex.open', []));
  if (load('noteex.side', true) === false) document.body.classList.add('no-side');
  if (!state.tabs.length) { const tree = await api.tree('').catch(() => []); if (tree[0]) { state.tabs = [tree[0].rel]; state.active = 0; } }
  const mode = load('noteex.mode', 'edit');
  setMode(mode === 'read' ? 'read' : 'edit');
  if (load('noteex.view3d', false) === true || mode === '3d') { setView3D(true); drawTabs(); drawTree(); } else refresh();
  api.startup().then((m) => status(m)).then(drawTree).catch((e) => status(String(e), true));
  api.version().then((v) => { document.title = 'NoteEX ' + v; }).catch(() => {});
  api.pendingUpdate().then(applyUpdate).catch(() => {});
})();
