// NoteEX 화면 로직입니다.
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const api = {
  getConfig: () => invoke('get_config'),
  setBoxed: (on) => invoke('set_boxed', { on }),
  pickDir: () => invoke('pick_notes_dir'),
  docs: () => invoke('list_docs'),
  tree: (rel) => invoke('tree', { rel }),
  render: (rel) => invoke('render_entry', { rel }),
  raw: (rel) => invoke('read_raw', { rel }),
  write: (rel, content) => invoke('write_entry', { rel, content }),
  sync: () => invoke('sync_notes'),
  startup: () => invoke('startup'),
  openFolder: () => invoke('open_notes_folder'),
  openUrl: (url) => invoke('open_url', { url }),
  version: () => invoke('app_version'),
};
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const lastName = (rel) => rel.split('/').pop();
const MAX_DEPTH = 12;

const state = { tabs: [], active: -1, editing: false, subOpen: false, config: null };

// ---------- 상태줄 / 모달 ----------
function status(msg, err = false) { const s = $('#status'); s.textContent = msg; s.classList.toggle('err', err); }
function ask(title, value = '') {
  return new Promise((resolve) => {
    const m = $('#modal'), input = $('#modalInput');
    $('#modalTitle').textContent = title; input.value = value; m.classList.remove('hidden'); input.focus(); input.select();
    const done = (v) => { m.classList.add('hidden'); cleanup(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Enter') done(input.value.trim() || null); if (e.key === 'Escape') done(null); };
    const ok = () => done(input.value.trim() || null), no = () => done(null);
    input.addEventListener('keydown', onKey); $('#modalOk').addEventListener('click', ok); $('#modalCancel').addEventListener('click', no);
    function cleanup() { input.removeEventListener('keydown', onKey); $('#modalOk').removeEventListener('click', ok); $('#modalCancel').removeEventListener('click', no); }
  });
}
const badName = (n) => /[\\:*?"<>|]/.test(n) || n.startsWith('.') || n.startsWith('_');

// ---------- 저장 (탭 상태) ----------
function persist() { try { localStorage.setItem('noteex.tabs', JSON.stringify({ tabs: state.tabs, active: state.active })); } catch {} }
function restore() { try { const s = JSON.parse(localStorage.getItem('noteex.tabs')); if (s && Array.isArray(s.tabs)) { state.tabs = s.tabs; state.active = Math.min(s.active, s.tabs.length - 1); } } catch {} }

// ---------- 문서 목록 ----------
let docsGen = 0;
async function loadDocs() {
  const gen = ++docsGen;
  const list = document.createDocumentFragment();
  let docs = [];
  try { docs = await api.docs(); } catch (e) { status('문서 목록을 읽지 못했습니다: ' + e, true); }
  if (!docs.length) list.appendChild(el('div', 'doc', '문서가 없습니다'));
  const cur = currentRel();
  for (const d of docs) {
    const item = el('div', 'doc', d); item.title = d;
    if (cur && (cur === d || cur.startsWith(d + '/'))) item.classList.add('active');
    item.onclick = () => openTab(d);
    list.appendChild(item);
  }
  if (gen === docsGen) $('#docList').replaceChildren(list);
}

// ---------- 탭 ----------
const currentRel = () => (state.active >= 0 ? state.tabs[state.active] : null);
function openTab(rel) {
  let i = state.tabs.indexOf(rel);
  if (i < 0) { state.tabs.push(rel); i = state.tabs.length - 1; }
  state.active = i; state.editing = false; refresh();
}
function closeTab(i) {
  state.tabs.splice(i, 1);
  if (state.active >= state.tabs.length) state.active = state.tabs.length - 1;
  else if (i < state.active) state.active--;
  state.editing = false; refresh();
}
function drawTabs() {
  const bar = $('#tabs'); bar.innerHTML = '';
  state.tabs.forEach((rel, i) => {
    const t = el('div', 'tab' + (i === state.active ? ' active' : '')); t.title = rel;
    t.appendChild(el('span', 't', lastName(rel)));
    const x = el('span', 'x', '✕'); x.onclick = (e) => { e.stopPropagation(); closeTab(i); };
    t.appendChild(x);
    t.onclick = () => { state.active = i; state.editing = false; refresh(); };
    t.onauxclick = (e) => { if (e.button === 1) closeTab(i); };
    bar.appendChild(t);
  });
}
function drawCrumb() {
  const c = $('#crumb'); c.innerHTML = '';
  const rel = currentRel(); if (!rel || !rel.includes('/')) return; // 하위 항목일 때만 경로를 표시합니다.
  const parts = rel.split('/');
  parts.forEach((p, i) => {
    if (i) c.appendChild(document.createTextNode('  /  '));
    const node = i === parts.length - 1 ? el('b', null, p) : el('span', null, p);
    if (i < parts.length - 1) { node.style.cursor = 'pointer'; node.onclick = () => openTab(parts.slice(0, i + 1).join('/')); }
    c.appendChild(node);
  });
}

let refreshGen = 0;
async function refresh() {
  const gen = ++refreshGen;
  persist(); drawTabs(); drawCrumb(); loadDocs();
  $('#editBtn').textContent = state.editing ? '보기' : '편집';
  const box = el('div'); // 다 그린 뒤 한 번에 교체합니다. (연속 호출 시 겹침 방지)
  const rel = currentRel();
  if (!rel) box.appendChild(el('div', 'empty', '문서를 선택하거나 새로 만들어 주세요.'));
  else if (state.editing) await drawEditor(box, rel);
  else {
    box.appendChild(el('div', 'doc-title', lastName(rel)));
    const body = el('div'); box.appendChild(body);
    await renderEntry(rel, body, 0);
  }
  if (gen !== refreshGen) return;
  const content = $('#content'); content.innerHTML = ''; content.appendChild(box);
  const ta = box.querySelector('textarea'); if (ta) ta.focus();
  drawSub();
}

// ---------- 항목 렌더링 ----------
async function renderEntry(rel, container, depth) {
  let entry;
  try { entry = await api.render(rel); } catch (e) { container.appendChild(el('div', 'missing-box', '읽지 못했습니다: ' + e)); return; }
  if (!entry.exists) {
    const m = el('div', 'missing-box', '아직 내용이 없습니다.');
    const b = el('button', null, '만들기'); b.onclick = () => { openTab(rel); state.editing = true; refresh(); };
    m.appendChild(b); container.appendChild(m); return;
  }
  const body = el('div', 'entry-body'); body.innerHTML = entry.html; body.dataset.depth = depth;
  container.appendChild(body);
}

// 강조 텍스트를 클릭하면 그 문단 바로 아래에 펼칩니다. 다시 누르면 접고, Ctrl+클릭하면 새 탭으로 엽니다.
async function toggleExpand(span) {
  if (span._exp) { span._exp.remove(); span._exp = null; span.classList.remove('open'); return; }
  const body = span.closest('.entry-body');
  const depth = Number(body.dataset.depth || 0) + 1;
  if (depth > MAX_DEPTH) { status('너무 깊게 이어져 있습니다. Ctrl+클릭으로 탭에서 열어 주세요.'); return; }
  // 펼칠 위치는 span이 속한 블록(문단, 목록 항목 등)의 바로 뒤입니다.
  let block = span;
  while (block.parentElement && block.parentElement !== body && !/^(LI|TD|TH)$/.test(block.tagName)) block = block.parentElement;
  // 같은 문단에서 여러 개를 펼치면 글에 나온 순서대로 쌓이도록 합니다.
  let anchor = block;
  while (anchor.nextElementSibling && anchor.nextElementSibling._from === block &&
         (anchor.nextElementSibling._span.compareDocumentPosition(span) & Node.DOCUMENT_POSITION_FOLLOWING)) anchor = anchor.nextElementSibling;

  const rel = span.dataset.rel;
  const exp = el('div', 'exp'); exp._from = block; exp._span = span;
  const head = el('div', 'exp-head');
  head.appendChild(el('span', 'name', span.dataset.name));
  const act = el('div', 'act');
  const go = el('button', null, '열기'); go.title = '탭으로 열기'; go.onclick = () => openTab(rel);
  const ed = el('button', null, '편집'); ed.onclick = () => { openTab(rel); state.editing = true; refresh(); };
  const cl = el('button', null, '접기'); cl.onclick = () => toggleExpand(span);
  act.append(go, ed, cl); head.appendChild(act); exp.appendChild(head);
  const inner = el('div'); exp.appendChild(inner);
  anchor.after(exp); span._exp = exp; span.classList.add('open');
  await renderEntry(rel, inner, depth);
  // 펼쳐진 본문 안의 강조 텍스트도 같은 방식으로 동작하도록 깊이를 표시합니다.
  const b = inner.querySelector('.entry-body'); if (b) b.dataset.depth = depth;
}

// 일반 링크는 외부 브라우저로 엽니다.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]'); if (!a) return;
  e.preventDefault(); if (/^https?:/.test(a.href)) api.openUrl(a.href).catch(() => {});
});
$('#content').addEventListener('click', (e) => {
  const span = e.target.closest('.ex'); if (!span) return;
  if (e.ctrlKey || e.metaKey) openTab(span.dataset.rel); else toggleExpand(span);
});
$('#content').addEventListener('keydown', (e) => { const s = e.target.closest('.ex'); if (s && e.key === 'Enter') toggleExpand(s); });
$('#content').addEventListener('auxclick', (e) => { const s = e.target.closest('.ex'); if (s && e.button === 1) { e.preventDefault(); openTab(s.dataset.rel); } });

// ---------- 편집기 ----------
async function drawEditor(box, rel) {
  const entry = await api.raw(rel);
  const wrap = el('div', 'editor');
  const hint = el('div', 'hint', '{{항목}} 연결 · {{보이는 글|항목}} 직접 지정 · Ctrl+S 저장');
  const ta = el('textarea'); ta.value = entry.exists ? entry.content : ''; ta.spellcheck = false;
  if (!entry.exists) ta.placeholder = `${lastName(rel)}에 대한 내용을 입력해 주세요.\n\n예) {{코끼리}}는 {{풀}}을 먹는다.`;
  const row = el('div', 'row');
  const cancel = el('button', null, '취소'); cancel.onclick = () => { state.editing = false; refresh(); };
  const save = el('button', 'save', '저장'); save.onclick = () => saveEditor(rel, ta.value);
  row.append(cancel, save);
  ta.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveEditor(rel, ta.value); }
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); }
  });
  wrap.append(hint, ta, row); box.appendChild(wrap); ta.focus();
}
async function saveEditor(rel, text) {
  try { await api.write(rel, text); status('저장되었습니다 · ' + rel); state.editing = false; refresh(); }
  catch (e) { status('저장하지 못했습니다: ' + e, true); }
}

// ---------- 하위 항목 패널 (한번에 보기) ----------
async function drawSub() {
  const panel = $('#subPanel'); panel.classList.toggle('hidden', !state.subOpen);
  $('#subToggle').classList.toggle('on', state.subOpen);
  if (!state.subOpen) return;
  const treeBox = $('#subTree'); treeBox.innerHTML = '';
  const rel = currentRel(); if (!rel) return;
  let tree = [];
  try { tree = await api.tree(rel); } catch {}
  if (!tree.length) { treeBox.appendChild(el('div', 'sub-empty', '없음')); return; }
  const build = (nodes, parent) => nodes.forEach((n) => {
    const node = el('div', 'node'); const row = el('div', 'row');
    const car = el('span', 'car', n.children.length ? '›' : '');
    const nm = el('span', 'nm', n.name); nm.title = n.rel;
    const go = el('button', 'go', '열기'); go.title = '탭으로 열기';
    go.onclick = (e) => { e.stopPropagation(); openTab(n.rel); };
    row.append(car, nm, go); node.appendChild(row);
    let peek = null, kids = null;
    row.onclick = async () => {
      if (peek) { peek.remove(); peek = null; row.classList.remove('open'); if (kids) kids.classList.add('hidden'); car.textContent = n.children.length ? '›' : ''; return; }
      peek = el('div', 'peek'); row.after(peek); await renderEntry(n.rel, peek, MAX_DEPTH); // 패널 미리보기 안에서는 다시 펼치지 않습니다.
      row.classList.add('open'); if (kids) kids.classList.remove('hidden'); if (n.children.length) car.textContent = '⌄';
    };
    if (n.children.length) { kids = el('div', 'kids hidden'); build(n.children, kids); node.appendChild(kids); }
    parent.appendChild(node);
  });
  build(tree, treeBox);
}
$('#subTree').addEventListener('click', (e) => { const s = e.target.closest('.ex'); if (s) openTab(s.dataset.rel); });

// ---------- 툴바 / 사이드 버튼 ----------
$('#boxToggle').onclick = async () => {
  const on = !document.body.classList.contains('boxed');
  document.body.classList.toggle('boxed', on); $('#boxToggle').classList.toggle('on', on);
  try { await api.setBoxed(on); } catch {}
};
$('#expandAll').onclick = async () => {
  const top = $('#content > div > div > .entry-body'); if (!top) return;
  for (const s of top.querySelectorAll('.ex:not(.open)')) if (s.closest('.entry-body') === top) await toggleExpand(s);
};
$('#collapseAll').onclick = () => { $('#content').querySelectorAll('.ex.open').forEach((s) => { if (s._exp) { s._exp.remove(); s._exp = null; s.classList.remove('open'); } }); };
$('#subToggle').onclick = () => { state.subOpen = !state.subOpen; try { localStorage.setItem('noteex.sub', state.subOpen ? '1' : ''); } catch {} drawSub(); };
$('#editBtn').onclick = () => { if (!currentRel()) return; state.editing = !state.editing; refresh(); };
$('#newDoc').onclick = async () => {
  const name = await ask('새 문서 이름을 입력해 주세요'); if (!name) return;
  if (badName(name) || name.includes('/')) { status('이름에 사용할 수 없는 문자가 있습니다.', true); return; }
  openTab(name); state.editing = true; refresh();
};
$('#syncBtn').onclick = async () => {
  status('동기화하는 중입니다...');
  try { const r = await api.sync(); status(r.msg, !r.ok); } catch (e) { status('동기화하지 못했습니다: ' + e, true); }
  refresh();
};
$('#folderBtn').onclick = async () => {
  const before = state.config && state.config.notes_dir;
  try { state.config = await api.pickDir(); } catch (e) { status(String(e), true); return; }
  if (state.config.notes_dir !== before) { state.tabs = []; state.active = -1; status('노트 폴더가 변경되었습니다: ' + state.config.notes_dir); refresh(); }
};
$('#openFolderBtn').onclick = () => api.openFolder().catch((e) => status(String(e), true));

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && currentRel()) { e.preventDefault(); state.editing = !state.editing; refresh(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w' && state.active >= 0) { e.preventDefault(); closeTab(state.active); }
});

// ---------- 시작 ----------
(async () => {
  status('시작하는 중입니다...');
  api.startup().then((m) => status(m)).then(() => loadDocs()).catch((e) => status(String(e), true));
  state.config = await api.getConfig();
  document.body.classList.toggle('boxed', state.config.boxed !== false);
  $('#boxToggle').classList.toggle('on', state.config.boxed !== false);
  try { state.subOpen = localStorage.getItem('noteex.sub') === '1'; } catch {}
  restore();
  if (!state.tabs.length) { const docs = await api.docs().catch(() => []); if (docs[0]) { state.tabs = [docs[0]]; state.active = 0; } }
  refresh();
  api.version().then((v) => document.title = 'NoteEX ' + v).catch(() => {});
})();
