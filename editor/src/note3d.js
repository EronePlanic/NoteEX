// Note3D: 노트를 3D 공간에 카드로 띄우고, 노트 사이의 관계를 선으로 보여 줍니다.
//
// 조작
//  - 빈 곳 왼쪽 드래그: 이동 / 오른쪽 드래그: 회전 / 휠: 확대·축소
//  - 카드 위에서 휠: 카드 내용 스크롤 / Shift+휠: 그 카드만 크기 조절
//  - 카드 제목 끌기: 옮기기 / 제목 클릭: 가까이 보기 / Shift+클릭: 선택
//  - 카드 오른쪽 점 끌기: 연결
//  - Shift+빈 곳 드래그: 범위 선택 / 빈 곳 더블클릭: 새 노트
//  - 그룹 이름표 끌기: 그룹째 옮기기
//
// 배치·크기·그룹은 opts.store 에 담기고 opts.save(store) 로 저장됩니다.

import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const CARD_W = 460;
const RES = 2;            // 카드를 2배 크기로 그린 뒤 줄여서, 가까이 봐도 글자가 선명하게 보이게 합니다.
const SHADE = { child: 92, link: 165, hot: 245, dim: 56 };
export const GROUP_COLORS = { 회색: [200, 200, 200], 노랑: [222, 190, 110], 초록: [130, 190, 140], 빨강: [214, 120, 110], 보라: [175, 140, 210] };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 3D 자동 배치 (힘 기반) ----------
function layout(nodes, edges, fixed, iterations = 420) {
  const idx = new Map(nodes.map((n, i) => [n.rel, i]));
  const P = nodes.map((n) => n.pos.clone());
  const free = nodes.map((n) => !fixed.has(n.rel));
  const E = edges.map((e) => [idx.get(e.from), idx.get(e.to), e.kind]).filter((e) => e[0] != null && e[1] != null);
  const n = nodes.length;
  const d = new THREE.Vector3();
  for (let it = 0; it < iterations; it++) {
    const temp = 90 * (1 - it / iterations) + 3;
    const F = P.map(() => new THREE.Vector3());
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        d.subVectors(P[i], P[j]);
        const len = d.length() || 0.01;
        if (len > 4000) continue;
        const f = 2200000 / (len * len) + (len < 820 ? (820 - len) * 2.5 : 0);   // 서로 밀어내기 (카드가 겹치지 않게)
        d.multiplyScalar(f / len); F[i].add(d); F[j].sub(d);
      }
    }
    for (const [a, b, kind] of E) {
      d.subVectors(P[b], P[a]);
      const len = d.length() || 0.01;
      const rest = kind === 'child' ? 820 : 1150;
      const k = kind === 'child' ? 0.09 : 0.035;
      d.multiplyScalar(((len - rest) * k) / len); F[a].add(d); F[b].sub(d);
    }
    for (let i = 0; i < n; i++) {
      if (!free[i]) continue;
      F[i].addScaledVector(P[i], -0.01);
      F[i].y -= P[i].y * 0.012;
      const l = F[i].length();
      if (l > temp) F[i].multiplyScalar(temp / l);
      P[i].add(F[i]);
    }
  }
  nodes.forEach((nd, i) => { if (free[i]) nd.pos.copy(P[i]); });
}

export function create(container, opts = {}) {
  container.classList.add('n3');
  container.classList.toggle('n3-edit', !!opts.editable);
  const store = opts.store || {};
  store.pos ||= {}; store.scale ||= {}; store.groups ||= [];
  let saveTimer = 0;
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => opts.save && opts.save(store), 400); };

  // ---------- 장면 ----------
  const cssScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 200000);
  camera.position.set(0, 2200, 3600);

  const canvas = document.createElement('canvas');            // 바닥·선·그룹은 2D 캔버스에 그립니다.
  canvas.className = 'n3-gl';
  container.appendChild(canvas);
  const g2 = canvas.getContext('2d');
  let W = 1, H = 1, DPR = 1;

  const css = new CSS3DRenderer();
  css.domElement.className = 'n3-css';
  container.appendChild(css.domElement);

  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.classList.add('n3-overlay');
  const dragLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  const boxRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  overlay.append(dragLine, boxRect);
  container.appendChild(overlay);

  const hint = document.createElement('div');
  hint.className = 'n3-hint';
  hint.innerHTML = '<b>드래그</b> 이동 · <b>오른쪽 드래그</b> 회전 · <b>휠</b> 확대 · <b>Shift+휠(카드 위)</b> 카드 크기 · <b>Shift+드래그</b> 범위 선택 · <b>빈 곳 더블클릭</b> 새 노트 · <b>?</b> 도움말';
  container.appendChild(hint);

  const selBar = document.createElement('div');
  selBar.className = 'n3-selbar hidden';
  container.appendChild(selBar);

  const controls = new OrbitControls(camera, css.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true; controls.zoomSpeed = 0.9; controls.rotateSpeed = 0.6;
  controls.minDistance = 300; controls.maxDistance = 30000;
  controls.minPolarAngle = Math.PI * 0.02;
  controls.maxPolarAngle = Math.PI * 0.98;                      // 위아래 어느 쪽이든 자유롭게 볼 수 있습니다.
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };   // 왼쪽: 이동, 오른쪽: 회전

  let nodes = [];          // { rel, name, parent, obj, el, pos, scale }
  let byRel = new Map();
  let edges = [];
  let groupObjs = new Map();   // id → { obj, el }
  let hovered = null, focused = null, matches = null, isolate = false;
  const selected = new Set();
  let tween = null;
  let gridY = -800;
  let dirty = true;
  const cardRO = new ResizeObserver((entries) => { for (const e of entries) { const n = nodes.find((x) => x.obj && x.obj.element === e.target); if (n) n.h = null; } dirty = true; });
  const markDirty = () => { dirty = true; };
  controls.addEventListener('change', markDirty);
  let segs = [];               // 화면에 그려진 선분 (클릭 판정용)

  // ---------- 크기 ----------
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    W = w; H = h; DPR = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * DPR; canvas.height = h * DPR; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    css.setSize(w, h);
    overlay.setAttribute('width', w); overlay.setAttribute('height', h);
    dirty = true;
  }
  const ro = new ResizeObserver(resize); ro.observe(container);

  // ---------- 좌표 ----------
  const ray = new THREE.Raycaster();
  function pointerRay(e) {
    const r = container.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return ray;
  }
  function viewPlane(point) {
    const normal = new THREE.Vector3(); camera.getWorldDirection(normal);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
  }
  const toScreen = (p) => { const v = p.clone().project(camera); return [(v.x + 1) * W / 2, (1 - v.y) * H / 2, v.z]; };

  // ---------- 카드 ----------
  function applyScale(n) { n.obj.scale.setScalar(n.scale / RES); n.h = null; lastCam = ''; dirty = true; }
  function makeCard(n) {
    const holder = document.createElement('div');           // 3D 로 움직이는 바깥 상자
    holder.className = 'n3-obj';
    const el = document.createElement('div');
    el.className = 'n3-card' + (n.depth === 0 ? ' root' : '') + (n.exists ? '' : ' empty');
    el.dataset.rel = n.rel;
    el.style.width = CARD_W + 'px';
    el.style.zoom = RES;
    holder.appendChild(el);
    const path = n.rel.includes('/') ? n.rel.split('/').slice(0, -1).join(' / ') : '문서';
    el.innerHTML = `
      <div class="n3-head"><div class="n3-path">${esc(path)}</div><div class="n3-name">${esc(n.name)}</div></div>
      <div class="n3-body">${n.html || `<p class="n3-none">${editable() ? '비어 있습니다. 눌러서 내용을 써 보세요.' : '비어 있습니다.'}</p>`}</div>
      <div class="n3-foot"><span>${n.chars ? n.chars.toLocaleString() + '자' : ''}${n.links ? ' · 연결 ' + n.links : ''}</span><button class="n3-open">열기</button></div>
      <div class="n3-port" title="끌어서 다른 노트에 연결"></div>`;
    const obj = new CSS3DObject(holder);
    obj.position.copy(n.pos);
    cssScene.add(obj);
    n.el = el; n.obj = obj; applyScale(n);
    opts.enhance && opts.enhance(el.querySelector('.n3-body'));
    cardRO.observe(holder);

    el.addEventListener('pointerenter', () => setHover(n.rel));
    el.addEventListener('pointerleave', () => { if (hovered === n.rel) setHover(null); });
    el.querySelector('.n3-head').addEventListener('dblclick', (e) => { e.stopPropagation(); opts.onOpen && opts.onOpen(n.rel); });
    el.addEventListener('dblclick', (e) => e.stopPropagation());
    const open = el.querySelector('.n3-open');
    open.addEventListener('pointerdown', (e) => e.stopPropagation());
    open.addEventListener('click', (e) => { e.stopPropagation(); opts.onOpen && opts.onOpen(n.rel); });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (selected.size > 1 && selected.has(n.rel)) { opts.onSelectionMenu && opts.onSelectionMenu(e, [...selected]); return; }
      const out = edges.filter((x) => x.from === n.rel && x.kind === 'link').map((x) => x.to);
      opts.onMenu && opts.onMenu(e, n.rel, out);
    });
    // 카드 위 휠: 내용 스크롤 / Shift+휠: 카드 크기 조절
    const body = el.querySelector('.n3-body');
    el.addEventListener('wheel', (e) => {
      const dy = e.deltaY || e.deltaX || 0;
      if (e.shiftKey) {
        e.preventDefault(); e.stopPropagation();
        const targets = selected.has(n.rel) && selected.size > 1 ? [...selected].map((r) => byRel.get(r)).filter(Boolean) : [n];
        const k = Math.exp(-dy * 0.0015);
        for (const t of targets) { t.scale = clamp(t.scale * k, 0.4, 3.5); applyScale(t); store.scale[t.rel] = +t.scale.toFixed(3); }
        persist(); return;
      }
      const max = body.scrollHeight - body.clientHeight;
      if (max > 2 && !((dy < 0 && body.scrollTop <= 0) || (dy > 0 && body.scrollTop >= max - 1))) {
        e.preventDefault(); e.stopPropagation();
        body.scrollTop += dy / RES;
      }
      // 더 스크롤할 내용이 없으면 화면 확대·축소로 넘깁니다.
    }, { passive: false });
    body.addEventListener('pointerdown', (e) => {
      if (e.button === 0) e.stopPropagation();     // 글자 선택·편집이 되도록 회전을 막습니다.
      if (n.editor) return;                        // 편집 중에는 편집기가 처리합니다.
      const ex = e.target.closest('.ex');
      if (ex) { e.preventDefault(); const r = ex.dataset.rel; if (byRel.has(r)) flyTo(r, true); else opts.onOpen && opts.onOpen(r); return; }
      if (e.button === 0 && editable() && opts.mountEditor) {
        // 편집 모드: 누른 카드를 그 자리에서 편집합니다.
        e.preventDefault();
        body.classList.add('editing'); el.classList.add('editing');
        body.replaceChildren();
        n.editor = opts.mountEditor(body, n.rel, () => { n.editor = null; });
      }
    });
    el.querySelector('.n3-head').addEventListener('pointerdown', (e) => startMove(e, n));
    el.querySelector('.n3-port').addEventListener('pointerdown', (e) => startLink(e, n));
  }

  // ---------- 카드 옮기기 (선택된 카드는 함께 움직입니다) ----------
  function dragNodes(e, group, onClick) {
    const anchor = group[0].pos.clone();
    const plane = viewPlane(anchor);
    const hit = new THREE.Vector3(); pointerRay(e).ray.intersectPlane(plane, hit);
    const start = hit.clone();
    const origin = group.map((g) => g.pos.clone());
    const sx = e.clientX, sy = e.clientY; let moved = false;
    controls.enabled = false; group.forEach((g) => g.el.classList.add('moving'));
    const move = (ev) => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true;
      if (!moved) return;
      if (pointerRay(ev).ray.intersectPlane(plane, hit)) {
        const delta = hit.clone().sub(start);
        group.forEach((g, i) => { g.pos.copy(origin[i]).add(delta); g.obj.position.copy(g.pos); });
        dirty = true;
      }
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      controls.enabled = true; group.forEach((g) => g.el.classList.remove('moving'));
      if (moved) { for (const g of group) store.pos[g.rel] = g.pos.toArray().map(Math.round); persist(); }
      else onClick && onClick(ev);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  function startMove(e, n) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const group = selected.has(n.rel) && selected.size > 1 ? [...selected].map((r) => byRel.get(r)).filter(Boolean) : [n];
    if (group[0] !== n) { group.splice(group.indexOf(n), 1); group.unshift(n); }
    dragNodes(e, group, (ev) => {
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { toggleSelect(n.rel); return; }
      clearSelection(); flyTo(n.rel, true);
    });
  }

  // ---------- 연결하기 ----------
  function startLink(e, n) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const r = container.getBoundingClientRect();
    const pr = e.target.getBoundingClientRect();
    const x0 = pr.left + pr.width / 2 - r.left, y0 = pr.top + pr.height / 2 - r.top;
    for (const [k, v] of [['x1', x0], ['y1', y0], ['x2', x0], ['y2', y0]]) dragLine.setAttribute(k, v);
    overlay.classList.add('on', 'link'); controls.enabled = false; container.classList.add('linking');
    let target = null;
    const move = (ev) => {
      dragLine.setAttribute('x2', ev.clientX - r.left); dragLine.setAttribute('y2', ev.clientY - r.top);
      const card = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.n3-card');
      const t = card && card.dataset.rel !== n.rel ? card.dataset.rel : null;
      if (t !== target) { if (target) byRel.get(target)?.el.classList.remove('drop'); target = t; if (t) byRel.get(t)?.el.classList.add('drop'); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      overlay.classList.remove('on', 'link'); controls.enabled = true; container.classList.remove('linking');
      if (target) { byRel.get(target)?.el.classList.remove('drop'); opts.onConnect && opts.onConnect(n.rel, target); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }

  // ---------- 선택 ----------
  function toggleSelect(rel) { if (selected.has(rel)) selected.delete(rel); else selected.add(rel); applyClasses(); }
  function clearSelection() { if (!selected.size) return; selected.clear(); applyClasses(); }
  function setSelection(list) { selected.clear(); list.forEach((r) => selected.add(r)); applyClasses(); }
  function drawSelBar() {
    if (selected.size < 2) { selBar.classList.add('hidden'); return; }
    selBar.classList.remove('hidden');
    selBar.innerHTML = `<span>${selected.size}개 선택</span>`;
    const btn = (label, fn, title) => { const b = document.createElement('button'); b.textContent = label; if (title) b.title = title; b.onclick = fn; selBar.appendChild(b); };
    btn('묶기', () => groupSelected(), '선택한 노트를 그룹으로 묶습니다 (G)');
    btn('서로 연결', () => opts.onConnectMany && opts.onConnectMany([...selected]), '첫 번째로 고른 노트에 나머지를 연결합니다');
    btn('줄 맞추기', () => arrange([...selected]));
    btn('가까이 보기', () => fitTo([...selected]));
    btn('선택 해제', () => clearSelection());
  }

  // ---------- 그룹 ----------
  let gid = Date.now();
  function groupSelected(name) {
    const members = [...selected];
    if (members.length < 1) return;
    store.groups.push({ id: 'g' + (gid++), name: name || `그룹 ${store.groups.length + 1}`, color: '회색', members });
    persist(); clearSelection(); buildGroups();
  }
  function groupCenter(g) {
    const ms = g.members.map((m) => byRel.get(m)).filter(Boolean);
    if (!ms.length) return null;
    const c = new THREE.Vector3(); ms.forEach((m) => c.add(m.pos)); c.divideScalar(ms.length);
    return { c, ms };
  }
  function buildGroups() {
    for (const [, g] of groupObjs) cssScene.remove(g.obj);
    groupObjs = new Map();
    for (const g of store.groups) {
      const el = document.createElement('div');
      el.className = 'n3-group';
      const col = GROUP_COLORS[g.color] || GROUP_COLORS.회색;
      el.style.setProperty('--gc', `rgb(${col.join(',')})`);
      el.innerHTML = `<span class="n3-gname">${esc(g.name)}</span><span class="n3-gcount">${g.members.length}</span>`;
      el.style.zoom = RES;
      const holder = document.createElement('div'); holder.className = 'n3-obj'; holder.appendChild(el);
      const obj = new CSS3DObject(holder);
      obj.scale.setScalar(1 / RES);
      cssScene.add(obj);
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return; e.stopPropagation(); e.preventDefault();
        const ms = g.members.map((m) => byRel.get(m)).filter(Boolean); if (!ms.length) return;
        dragNodes(e, ms, () => fitTo(g.members));
      });
      el.addEventListener('dblclick', (e) => { e.stopPropagation(); opts.onGroupMenu && opts.onGroupMenu(e, g, 'rename'); });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); opts.onGroupMenu && opts.onGroupMenu(e, g); });
      el.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
      groupObjs.set(g.id, { obj, el, g });
    }
    dirty = true;
  }
  function updateGroupLabels() {
    for (const [, { obj, g }] of groupObjs) {
      const gc = groupCenter(g); if (!gc) { obj.visible = false; continue; }
      obj.visible = true;
      let top = -Infinity; for (const m of gc.ms) top = Math.max(top, m.pos.y + (cardHeight(m) / 2 + 40) * m.scale);
      obj.position.set(gc.c.x, top + 120, gc.c.z);
      obj.quaternion.copy(camera.quaternion);
    }
  }
  // 화면에 보이는 카드 모서리들로 그룹 영역(볼록 껍질)을 그립니다.
  function hull(pts) {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }
  const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), corner = new THREE.Vector3();
  function cardHeight(n) {
    // 카드의 실제 높이는 한 번만 재서 기억해 둡니다.
    if (n.h == null) n.h = (n.obj.element.offsetHeight || 400) / RES;
    return n.h;
  }
  function drawGroups() {
    if (!groupObjs.size) return;
    camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    for (const [, { obj, g }] of groupObjs) {
      const pts = [];
      const addCorner = (center, dx, dy) => {
        corner.copy(center).addScaledVector(camRight, dx).addScaledVector(camUp, dy).project(camera);
        if (corner.z < 1) pts.push([(corner.x + 1) * W / 2, (1 - corner.y) * H / 2]);
      };
      for (const m of g.members) {
        const n = byRel.get(m); if (!n || !n.obj) continue;
        const w = (CARD_W * n.scale) / 2 + 30, h = (cardHeight(n) * n.scale) / 2 + 30;
        addCorner(n.pos, -w, -h); addCorner(n.pos, w, -h); addCorner(n.pos, -w, h); addCorner(n.pos, w, h);
      }
      if (obj.visible) { addCorner(obj.position, -160, 60); addCorner(obj.position, 160, 60); }
      if (pts.length < 3) continue;
      const hl = hull(pts);
      const col = GROUP_COLORS[g.color] || GROUP_COLORS.회색;
      g2.beginPath(); hl.forEach((p, i) => (i ? g2.lineTo(p[0], p[1]) : g2.moveTo(p[0], p[1]))); g2.closePath();
      g2.fillStyle = `rgba(${col.join(',')},0.06)`; g2.fill();
      g2.setLineDash([10, 8]); g2.lineWidth = 1.2; g2.strokeStyle = `rgba(${col.join(',')},0.45)`; g2.stroke(); g2.setLineDash([]);
    }
  }

  // ---------- 정렬 ----------
  function arrange(list) {
    const ms = list.map((r) => byRel.get(r)).filter(Boolean); if (ms.length < 2) return;
    const c = new THREE.Vector3(); ms.forEach((m) => c.add(m.pos)); c.divideScalar(ms.length);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const cols = Math.ceil(Math.sqrt(ms.length * 1.6)), rows = Math.ceil(ms.length / cols);
    const gx = CARD_W * 1.25, gy = 420;
    ms.sort((a, b) => a.rel.localeCompare(b.rel, 'ko', { numeric: true }));
    ms.forEach((m, i) => {
      const x = (i % cols) - (cols - 1) / 2, y = Math.floor(i / cols) - (rows - 1) / 2;
      const to = c.clone().addScaledVector(right, x * gx * Math.max(1, m.scale)).addScaledVector(up, -y * gy);
      animateNode(m, to);
    });
  }
  const moving = new Map();
  function animateNode(n, to) { moving.set(n.rel, { n, from: n.pos.clone(), to, t0: performance.now() }); }

  // ---------- 오른쪽 드래그(회전) 뒤에는 오른쪽 클릭 메뉴를 막습니다 ----------
  let rightDown = null, blockMenuUntil = 0;
  container.addEventListener('pointerdown', (e) => { if (e.button === 2) rightDown = { x: e.clientX, y: e.clientY }; }, true);
  const onRightUp = (e) => {
    if (e.button !== 2 || !rightDown) return;
    if (Math.abs(e.clientX - rightDown.x) + Math.abs(e.clientY - rightDown.y) > 4) blockMenuUntil = performance.now() + 400;
    rightDown = null;
  };
  const onMenuCapture = (e) => { if (performance.now() < blockMenuUntil) { e.preventDefault(); e.stopImmediatePropagation(); blockMenuUntil = 0; } };
  addEventListener('pointerup', onRightUp, true);
  addEventListener('contextmenu', onMenuCapture, true);

  // ---------- 범위 선택 / 빈 곳 클릭 ----------
  let downInfo = null;
  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.n3-card, .n3-group, .n3-selbar, .n3-help')) { downInfo = null; return; }
    downInfo = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (!e.shiftKey) return;
    // Shift+드래그: 범위 선택
    controls.enabled = false;
    const r = container.getBoundingClientRect();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    overlay.classList.add('on', 'box');
    const draw = (x, y) => { boxRect.setAttribute('x', Math.min(x0, x)); boxRect.setAttribute('y', Math.min(y0, y)); boxRect.setAttribute('width', Math.abs(x - x0)); boxRect.setAttribute('height', Math.abs(y - y0)); };
    draw(x0, y0);
    const move = (ev) => draw(ev.clientX - r.left, ev.clientY - r.top);
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      overlay.classList.remove('on', 'box'); controls.enabled = true;
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 6) return;
      const [ax, bx, ay, by] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
      const inside = nodes.filter((n) => { const [sx, sy, sz] = toScreen(n.pos); return sz < 1 && sx >= ax && sx <= bx && sy >= ay && sy <= by; }).map((n) => n.rel);
      const next = new Set(ev.ctrlKey || ev.metaKey ? [...selected, ...inside] : inside);
      setSelection([...next]);
      downInfo = null;
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }, true);
  container.addEventListener('pointerup', (e) => {
    if (!downInfo || e.button !== 0) return;
    const moved = Math.abs(e.clientX - downInfo.x) + Math.abs(e.clientY - downInfo.y);
    downInfo = null;
    if (moved > 4) return;
    // 선을 눌렀는지 확인합니다.
    const r = container.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null, bd = 8;
    for (const s of segs) {
      const [x1, y1, x2, y2] = s.p; const dx = x2 - x1, dy = y2 - y1; const L = dx * dx + dy * dy || 1;
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / L, 0, 1);
      const dd = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
      if (dd < bd) { bd = dd; best = s.e; }
    }
    if (best) { opts.onEdgeMenu && opts.onEdgeMenu(e, best); return; }
    if (focused || selected.size) { focused = null; clearSelection(); applyClasses(); }
  });
  container.addEventListener('dblclick', (e) => {
    if (e.target.closest('.n3-card, .n3-group, .n3-selbar, .n3-help')) return;
    const pos = new THREE.Vector3();
    if (!pointerRay(e).ray.intersectPlane(viewPlane(controls.target), pos)) return;
    opts.onCreate && opts.onCreate(pos.toArray().map(Math.round));
  });

  // ---------- 강조 ----------
  function neighbors(rel) {
    const s = new Set([rel]);
    for (const e of edges) { if (e.from === rel) s.add(e.to); if (e.to === rel) s.add(e.from); }
    return s;
  }
  function applyClasses() {
    const key = hovered || focused;
    const near = key ? neighbors(key) : null;
    const iso = isolate && focused ? neighbors(focused) : null;
    for (const n of nodes) {
      const dim = (near && !near.has(n.rel)) || (matches && !matches.has(n.rel));
      n.el.classList.toggle('dim', !!dim);
      n.el.classList.toggle('gone', !!(iso && !iso.has(n.rel)));
      n.el.classList.toggle('hot', n.rel === key);
      n.el.classList.toggle('match', !!(matches && matches.has(n.rel)));
      n.el.classList.toggle('focus', n.rel === focused);
      n.el.classList.toggle('sel', selected.has(n.rel));
      n._o = null;                                              // 흐림 정도를 다시 계산하게 합니다.
    }
    lastCam = '';
    dirty = true;
    drawSelBar();
  }
  function setHover(rel) { hovered = rel; applyClasses(); }

  // ---------- 그리기 ----------
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  function project(a, b) {
    va.copy(a).applyMatrix4(camera.matrixWorldInverse);
    vb.copy(b).applyMatrix4(camera.matrixWorldInverse);
    const near = -camera.near - 1;
    if (va.z > near && vb.z > near) return null;
    if (va.z > near) va.lerp(vb, (va.z - near) / (va.z - vb.z));
    else if (vb.z > near) vb.lerp(va, (vb.z - near) / (vb.z - va.z));
    const da = -va.z, db = -vb.z;
    va.applyMatrix4(camera.projectionMatrix); vb.applyMatrix4(camera.projectionMatrix);
    return [(va.x + 1) * W / 2, (1 - va.y) * H / 2, (vb.x + 1) * W / 2, (1 - vb.y) * H / 2, da, db];
  }
  const fade = (d) => clamp(1.3 - d / 14000, 0.12, 1);

  // 끝없이 이어지는 바닥: 멀어질수록 흐려지는 격자 + 지평선 안개
  // 바닥은 카메라가 움직였을 때만 다시 그려 따로 보관합니다. (성능)
  const floorCanvas = document.createElement('canvas');
  const fg = floorCanvas.getContext('2d');
  let floorKey = '';
  function drawFloor() {
    const key = camera.matrixWorld.elements.map((v) => v.toFixed(1)).join(',') + W + 'x' + H + gridY;
    if (key !== floorKey) { floorKey = key; renderFloor(); }
    g2.drawImage(floorCanvas, 0, 0, W, H);
  }
  function renderFloor() {
    floorCanvas.width = W * DPR; floorCanvas.height = H * DPR;
    fg.setTransform(DPR, 0, 0, DPR, 0, 0);
    fg.clearRect(0, 0, W, H);
    const camDist = camera.position.distanceTo(controls.target);
    const step = 400 * Math.pow(2, Math.max(0, Math.floor(Math.log2(camDist / 5000))));
    const span = step * 40;                                       // 이 거리까지 그리고, 멀수록 흐려집니다.
    const piece = step * 6;
    const cx = Math.round(camera.position.x / step) * step, cz = Math.round(camera.position.z / step) * step;
    const alphaAt = (d) => 0.09 * Math.pow(clamp(1 - d / span, 0, 1), 1.8);
    fg.lineWidth = 1;
    // 밝기별로 묶어서 한 번에 그립니다.
    const buckets = new Map();
    for (let i = -span; i <= span; i += step) {
      for (let t = -span; t < span; t += piece) {
        for (const [a, b] of [[[cx + i, gridY, cz + t], [cx + i, gridY, cz + t + piece]], [[cx + t, gridY, cz + i], [cx + t + piece, gridY, cz + i]]]) {
          tmpA.set(...a); tmpB.set(...b);
          const p = project(tmpA, tmpB); if (!p) continue;
          const al = (alphaAt(p[4]) + alphaAt(p[5])) / 2;
          if (al < 0.003) continue;
          const k = Math.round(al * 400);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(p);
        }
      }
    }
    for (const [k, list] of buckets) {
      fg.strokeStyle = `rgba(255,255,255,${(k / 400).toFixed(4)})`;
      fg.beginPath();
      for (const p of list) { fg.moveTo(p[0], p[1]); fg.lineTo(p[2], p[3]); }
      fg.stroke();
    }
    // 지평선 안개
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) {
      fwd.normalize();
      const far = camera.position.clone().addScaledVector(fwd, 1e6); far.y = gridY;
      const v = far.project(camera);
      if (v.z < 1) {
        const hy = (1 - v.y) * H / 2;
        // 지평선 바로 아래는 격자가 촘촘해지므로 안개로 부드럽게 덮습니다.
        const gr = fg.createLinearGradient(0, hy - 120, 0, hy + 220);
        gr.addColorStop(0, 'rgba(30,30,30,0)'); gr.addColorStop(0.3, 'rgba(30,30,30,0.97)'); gr.addColorStop(0.55, 'rgba(30,30,30,0.85)'); gr.addColorStop(1, 'rgba(30,30,30,0)');
        fg.fillStyle = gr; fg.fillRect(0, hy - 120, W, 340);
      }
    }
  }
  function drawEdges() {
    segs = [];
    const key = hovered || focused;
    const iso = isolate && focused ? neighbors(focused) : null;
    for (const e of edges) {
      const a = byRel.get(e.from), b = byRel.get(e.to); if (!a || !b) continue;
      if (iso && !(iso.has(e.from) && iso.has(e.to))) continue;
      const p = project(a.pos, b.pos); if (!p) continue;
      const hot = key && (e.from === key || e.to === key);
      let shade = SHADE[e.kind] || SHADE.link;
      if (key) shade = hot ? SHADE.hot : SHADE.dim;
      const alpha = hot ? 1 : fade((p[4] + p[5]) / 2);
      g2.strokeStyle = `rgba(${shade},${shade},${shade},${alpha.toFixed(3)})`;
      g2.lineWidth = hot ? 2.2 : e.kind === 'link' ? 1.5 : 1;
      g2.setLineDash(e.manual ? [8, 6] : []);
      g2.beginPath(); g2.moveTo(p[0], p[1]); g2.lineTo(p[2], p[3]); g2.stroke();
      g2.setLineDash([]);
      // 방향 표시 (화살표)
      if (e.kind === 'link') {
        const mx = p[0] + (p[2] - p[0]) * 0.62, my = p[1] + (p[3] - p[1]) * 0.62;
        const ang = Math.atan2(p[3] - p[1], p[2] - p[0]), s = hot ? 11 : 8;
        g2.fillStyle = g2.strokeStyle;
        g2.beginPath(); g2.moveTo(mx + Math.cos(ang) * s, my + Math.sin(ang) * s);
        g2.lineTo(mx + Math.cos(ang + 2.6) * s, my + Math.sin(ang + 2.6) * s);
        g2.lineTo(mx + Math.cos(ang - 2.6) * s, my + Math.sin(ang - 2.6) * s); g2.closePath(); g2.fill();
      }
      segs.push({ p, e });
    }
  }

  // ---------- 카메라 ----------
  function animateCamera(toPos, toTarget, ms = 750) {
    tween = { t0: performance.now(), ms, fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget };
  }
  function flyTo(rel, focus = false) {
    const n = byRel.get(rel); if (!n) return false;
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0, 0.2, 1).normalize();
    animateCamera(n.pos.clone().addScaledVector(dir, 860 * n.scale), n.pos.clone());
    if (focus) { focused = rel; applyClasses(); }
    return true;
  }
  function fitTo(list) {
    const ms = (list || nodes.map((n) => n.rel)).map((r) => byRel.get(r)).filter(Boolean);
    if (!ms.length) return;
    const box = new THREE.Box3(); for (const n of ms) box.expandByPoint(n.pos);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius + CARD_W * 0.8, 700);
    const dist = (r / Math.sin((camera.fov * Math.PI) / 360)) * 0.78;
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target).setY(0).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0, 0, 1);
    dir.y = 0.62; dir.normalize();                              // 비스듬히 위에서 내려다봅니다.
    animateCamera(sphere.center.clone().addScaledVector(dir, dist), sphere.center.clone());
    if (!list) { focused = null; applyClasses(); }
  }

  let raf = 0;
  const tmp = new THREE.Vector3();
  let lastCam = '';
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (tween || moving.size) dirty = true;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms), e = ease(k);
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
      if (k >= 1) tween = null;
    }
    if (moving.size) {
      for (const [rel, m] of moving) {
        const k = Math.min(1, (now - m.t0) / 600), e = ease(k);
        m.n.pos.lerpVectors(m.from, m.to, e); m.n.obj.position.copy(m.n.pos);
        if (k >= 1) { moving.delete(rel); store.pos[rel] = m.n.pos.toArray().map(Math.round); persist(); }
      }
    }
    controls.update();                                           // 움직임이 있으면 'change' 로 dirty 가 됩니다.
    if (!dirty) return;                                          // 바뀐 것이 없으면 아무것도 다시 그리지 않습니다.
    dirty = false;
    camera.updateMatrixWorld();
    const camKey = camera.matrixWorld.elements.join(',');
    const camMoved = camKey !== lastCam; lastCam = camKey;
    if (camMoved) {
      // 화면 밖·카메라 뒤의 카드는 아예 숨겨서 그리는 양을 줄입니다.
      const halfW = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      for (const n of nodes) {
        n.obj.quaternion.copy(camera.quaternion);               // 카드는 항상 화면을 향합니다.
        tmp.copy(n.pos).applyMatrix4(camera.matrixWorldInverse);
        const dist = -tmp.z;
        const margin = (CARD_W * n.scale) * 0.9;
        const vis = dist > 50 && dist < 60000 && Math.abs(tmp.x) < dist * halfW * 1.15 + margin && Math.abs(tmp.y) < dist * (halfW / camera.aspect) * 1.15 + margin;
        if (n.obj.visible !== vis) n.obj.visible = vis;
        if (!vis) continue;
        const o = Math.round(clamp(1.5 - dist / 16000, 0.55, 1) * 10) / 10;   // 멀수록 조금 흐리게 (0.1 단위로만 바꿉니다)
        if (n._o !== o) { n.el.style.opacity = n.el.classList.contains('dim') ? (o * 0.32).toFixed(2) : o; n._o = o; }
      }
    }
    updateGroupLabels();
    css.render(cssScene, camera);
    g2.setTransform(DPR, 0, 0, DPR, 0, 0);
    g2.clearRect(0, 0, W, H);
    drawFloor();
    drawGroups();
    drawEdges();
  }

  // ---------- 데이터 ----------
  let lastData = null;
  let isEditable = !!opts.editable;
  const editable = () => isEditable;
  function closeEditors() { for (const n of nodes) if (n.editor) { n.editor.destroy(); n.editor = null; } }
  function setData(data, focusRel) {
    lastData = data;
    closeEditors();
    for (const n of nodes) { cssScene.remove(n.obj); cardRO.unobserve(n.obj.element); }
    const prev = new Map(nodes.map((n) => [n.rel, n.pos]));
    edges = data.edges || [];
    const linkCount = new Map();
    for (const e of edges) if (e.kind === 'link') { linkCount.set(e.from, (linkCount.get(e.from) || 0) + 1); linkCount.set(e.to, (linkCount.get(e.to) || 0) + 1); }
    const fixed = new Set();
    const tops = data.nodes.filter((n) => !n.parent);
    nodes = data.nodes.map((n) => ({ ...n, depth: n.rel.split('/').length - 1, links: linkCount.get(n.rel) || 0, scale: store.scale[n.rel] || (n.parent ? 1 : 1.15) }));
    byRel = new Map(nodes.map((n) => [n.rel, n]));
    const order = [...nodes].sort((a, b) => a.depth - b.depth);
    for (const n of order) {
      if (prev.has(n.rel)) { n.pos = prev.get(n.rel).clone(); fixed.add(n.rel); continue; }
      if (store.pos[n.rel]) { n.pos = new THREE.Vector3(...store.pos[n.rel]); fixed.add(n.rel); continue; }
      const p = n.parent && byRel.get(n.parent);
      if (p && p.pos) n.pos = p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 800, -300 - Math.random() * 300, (Math.random() - 0.5) * 800));
      else {
        const i = tops.findIndex((t) => t.rel === n.rel), a = (i / Math.max(1, tops.length)) * Math.PI * 2, R = 500 + tops.length * 260;
        n.pos = new THREE.Vector3(Math.cos(a) * R, (Math.random() - 0.5) * 300, Math.sin(a) * R);
      }
    }
    if (fixed.size < nodes.length) layout(nodes, edges, fixed);
    for (const n of nodes) { makeCard(n); store.pos[n.rel] = n.pos.toArray().map(Math.round); }
    // 없어진 노트는 저장 정보에서 지웁니다.
    for (const k of Object.keys(store.pos)) if (!byRel.has(k)) delete store.pos[k];
    for (const k of Object.keys(store.scale)) if (!byRel.has(k)) delete store.scale[k];
    for (const g of store.groups) g.members = g.members.filter((m) => byRel.has(m));
    store.groups = store.groups.filter((g) => g.members.length);
    for (const r of [...selected]) if (!byRel.has(r)) selected.delete(r);
    gridY = Math.min(0, ...nodes.map((n) => n.pos.y)) - 700;
    persist(); buildGroups(); applyClasses(); lastCam = ''; dirty = true;
    if (focusRel && byRel.has(focusRel)) flyTo(focusRel, true); else if (!prev.size) fitTo();
  }
  function relayout() {
    for (const n of nodes) n.pos.set((Math.random() - 0.5) * 2400, (Math.random() - 0.5) * 600, (Math.random() - 0.5) * 2400);
    layout(nodes, edges, new Set());
    for (const n of nodes) { n.obj.position.copy(n.pos); store.pos[n.rel] = n.pos.toArray().map(Math.round); }
    lastCam = ''; dirty = true;
    gridY = Math.min(0, ...nodes.map((n) => n.pos.y)) - 700;
    persist(); fitTo();
  }
  function search(q) {
    q = (q || '').trim().toLowerCase();
    matches = q ? new Set(nodes.filter((n) => n.rel.toLowerCase().includes(q) || (n.text || '').toLowerCase().includes(q)).map((n) => n.rel)) : null;
    applyClasses();
    return matches ? [...matches] : [];
  }
  function setIsolate(on) { isolate = on; applyClasses(); return isolate; }
  function resetSizes() { for (const n of nodes) { n.scale = n.parent ? 1 : 1.15; applyScale(n); } store.scale = {}; persist(); }

  // ---------- 단축키 (공간에 마우스가 있을 때) ----------
  const onKey = (e) => {
    if (!container.isConnected || container.offsetParent === null) return;
    const ae = document.activeElement;
    if (/INPUT|TEXTAREA/.test(ae?.tagName || '') || ae?.isContentEditable) return;   // 글을 쓰는 중에는 단축키를 쓰지 않습니다.
    if (e.ctrlKey || e.metaKey || e.altKey) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelection(nodes.map((n) => n.rel)); } return; }
    const k = e.key.toLowerCase();
    if (k === 'escape') { focused = null; matches = null; isolate = false; clearSelection(); applyClasses(); opts.onIsolate && opts.onIsolate(false); }
    else if (k === 'f') fitTo(selected.size ? [...selected] : null);
    else if (k === 'g' && selected.size) groupSelected();
    else if (k === 'l' && selected.size > 1) arrange([...selected]);
    else if (k === 'i' && focused) { setIsolate(!isolate); opts.onIsolate && opts.onIsolate(isolate); }
    else if (k === '?' || k === 'h') opts.onHelp && opts.onHelp();
    else return;
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  resize();
  raf = requestAnimationFrame(frame);

  return {
    setData, flyTo, fit: () => fitTo(), fitTo, relayout, search, arrange, setIsolate, resetSizes,
    setEditable(on) {
      isEditable = !!on;
      container.classList.toggle('n3-edit', isEditable);
      if (lastData) setData(lastData);           // 카드를 다시 그려 편집 상태를 맞춥니다.
    },
    get editing() { return nodes.some((n) => n.editor); },
    get focused() { return focused; },
    get selection() { return [...selected]; },
    select: setSelection, clearSelection,
    groupSelected,
    updateGroup(id, patch) { const g = store.groups.find((x) => x.id === id); if (!g) return; Object.assign(g, patch); persist(); buildGroups(); },
    removeGroup(id) { store.groups = store.groups.filter((g) => g.id !== id); persist(); buildGroups(); },
    placeNext(rel, pos) { store.pos[rel] = pos; },
    destroy() { cardRO.disconnect(); removeEventListener('pointerup', onRightUp, true); removeEventListener('contextmenu', onMenuCapture, true); closeEditors(); clearTimeout(saveTimer); opts.save && opts.save(store); cancelAnimationFrame(raf); removeEventListener('keydown', onKey); ro.disconnect(); controls.dispose(); container.replaceChildren(); container.classList.remove('n3'); },
  };
}
