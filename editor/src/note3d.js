// Note3D: 노트를 3D 공간에 카드로 띄우고, 노트 사이의 관계를 선으로 보여 줍니다.
// - 왼쪽 드래그: 회전 / 오른쪽 드래그: 이동 / 휠: 확대·축소
// - 카드 제목을 끌면 카드를 옮기고, 카드 오른쪽 점을 다른 카드로 끌어다 놓으면 연결합니다.

import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const CARD_W = 320;
// 선 색 (밝기 0~255)
const SHADE = { child: 82, link: 150, hot: 240, dim: 52 };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 3D 자동 배치 (힘 기반) ----------
function layout(nodes, edges, fixed, iterations = 420) {
  const idx = new Map(nodes.map((n, i) => [n.rel, i]));
  const P = nodes.map((n) => n.pos.clone());
  const free = nodes.map((n) => !fixed.has(n.rel));
  const E = edges.map((e) => [idx.get(e.from), idx.get(e.to), e.kind]).filter((e) => e[0] != null && e[1] != null);
  const n = nodes.length;
  for (let it = 0; it < iterations; it++) {
    const temp = 60 * (1 - it / iterations) + 2;
    const F = P.map(() => new THREE.Vector3());
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = new THREE.Vector3().subVectors(P[i], P[j]);
        let len = d.length() || 0.01;
        if (len > 2600) continue;
        const f = 900000 / (len * len) + (len < 560 ? (560 - len) * 2.5 : 0);   // 서로 밀어내기 (카드가 겹치지 않게)
        d.multiplyScalar(f / len); F[i].add(d); F[j].sub(d);
      }
    }
    for (const [a, b, kind] of E) {
      const d = new THREE.Vector3().subVectors(P[b], P[a]);
      const len = d.length() || 0.01;
      const rest = kind === 'child' ? 560 : 820;
      const k = kind === 'child' ? 0.09 : 0.035;
      d.multiplyScalar(((len - rest) * k) / len); F[a].add(d); F[b].sub(d);
    }
    for (let i = 0; i < n; i++) {
      if (!free[i]) continue;
      F[i].addScaledVector(P[i], -0.012);                // 가운데로 모이게
      F[i].y -= P[i].y * 0.01;                           // 너무 위아래로 퍼지지 않게
      const l = F[i].length();
      if (l > temp) F[i].multiplyScalar(temp / l);
      P[i].add(F[i]);
    }
  }
  nodes.forEach((nd, i) => { if (free[i]) nd.pos.copy(P[i]); });
}

export function create(container, opts = {}) {
  container.classList.add('n3');
  // ---------- 장면 ----------
  const cssScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 40000);
  camera.position.set(0, 420, 2600);

  // 연결선과 바닥 격자는 2D 캔버스에 그립니다. (그래픽 카드 없이도 동작합니다)
  const canvas = document.createElement('canvas');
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
  overlay.appendChild(dragLine);
  container.appendChild(overlay);

  const hint = document.createElement('div');
  hint.className = 'n3-hint';
  hint.innerHTML = '<b>왼쪽 드래그</b> 회전 · <b>오른쪽 드래그</b> 이동 · <b>휠</b> 확대 · <b>제목 끌기</b> 카드 옮기기 · <b>오른쪽 점 끌기</b> 연결 · <b>더블클릭</b> 열기';
  container.appendChild(hint);

  const controls = new OrbitControls(camera, css.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true; controls.zoomSpeed = 0.9; controls.rotateSpeed = 0.6;
  controls.minDistance = 250; controls.maxDistance = 16000;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

  let gridY = -600;
  let nodes = [];          // { rel, name, parent, obj, el, pos }
  let byRel = new Map();
  let edges = [];
  let hovered = null, focused = null, matches = null;
  let tween = null;
  const layoutKey = opts.layoutKey || 'noteex.note3d.layout';

  // ---------- 크기 ----------
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    W = w; H = h; DPR = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * DPR; canvas.height = h * DPR; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    css.setSize(w, h);
    overlay.setAttribute('width', w); overlay.setAttribute('height', h);
  }
  const ro = new ResizeObserver(resize); ro.observe(container);

  // ---------- 저장된 배치 ----------
  function loadLayout() { try { return JSON.parse(localStorage.getItem(layoutKey)) || {}; } catch { return {}; } }
  function saveLayout() {
    const o = {}; for (const n of nodes) o[n.rel] = [Math.round(n.pos.x), Math.round(n.pos.y), Math.round(n.pos.z)];
    try { localStorage.setItem(layoutKey, JSON.stringify(o)); } catch {}
  }

  // ---------- 카드 ----------
  function makeCard(n) {
    const el = document.createElement('div');
    el.className = 'n3-card' + (n.depth === 0 ? ' root' : '') + (n.exists ? '' : ' empty');
    el.dataset.rel = n.rel;
    el.style.width = CARD_W + 'px';
    const path = n.rel.includes('/') ? n.rel.split('/').slice(0, -1).join(' / ') : '문서';
    el.innerHTML = `
      <div class="n3-head"><div class="n3-path">${esc(path)}</div><div class="n3-name">${esc(n.name)}</div></div>
      <div class="n3-body">${n.html || '<p class="n3-none">비어 있습니다.</p>'}</div>
      <div class="n3-foot"><span>${n.chars ? n.chars.toLocaleString() + '자' : ''}${n.links ? ' · 연결 ' + n.links : ''}</span><button class="n3-open">열기</button></div>
      <div class="n3-port" title="끌어서 다른 노트에 연결"></div>`;
    const obj = new CSS3DObject(el);
    obj.position.copy(n.pos);
    cssScene.add(obj);
    n.el = el; n.obj = obj;

    el.addEventListener('pointerenter', () => setHover(n.rel));
    el.addEventListener('pointerleave', () => { if (hovered === n.rel) setHover(null); });
    el.addEventListener('dblclick', (e) => { e.stopPropagation(); opts.onOpen && opts.onOpen(n.rel); });
    el.querySelector('.n3-open').addEventListener('pointerdown', (e) => e.stopPropagation());
    el.querySelector('.n3-open').addEventListener('click', (e) => { e.stopPropagation(); opts.onOpen && opts.onOpen(n.rel); });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      const out = edges.filter((x) => x.kind === 'link' && x.from === n.rel && x.manual).map((x) => x.to);
      opts.onMenu && opts.onMenu(e, n.rel, out);
    });
    // 본문: 스크롤은 카드 안에서만, 링크를 누르면 그 카드로 이동합니다.
    const body = el.querySelector('.n3-body');
    body.addEventListener('wheel', (e) => { if (body.scrollHeight > body.clientHeight + 2) e.stopPropagation(); }, { passive: true });
    body.addEventListener('pointerdown', (e) => {
      const ex = e.target.closest('.ex');
      if (ex) { e.stopPropagation(); e.preventDefault(); const r = ex.dataset.rel; if (byRel.has(r)) flyTo(r, true); else opts.onOpen && opts.onOpen(r); return; }
      if (e.button === 0) e.stopPropagation();     // 글자 선택이 되도록 회전을 막습니다.
    });
    // 제목을 끌어 옮기기 / 누르면 가까이 보기
    el.querySelector('.n3-head').addEventListener('pointerdown', (e) => startMove(e, n));
    // 오른쪽 점을 끌어 연결하기
    el.querySelector('.n3-port').addEventListener('pointerdown', (e) => startLink(e, n));
  }

  // ---------- 카드 옮기기 ----------
  const ray = new THREE.Raycaster();
  function pointerRay(e) {
    const r = container.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return ray;
  }
  function startMove(e, n) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const normal = new THREE.Vector3(); camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, n.pos);
    const hit = new THREE.Vector3(); pointerRay(e).ray.intersectPlane(plane, hit);
    const offset = new THREE.Vector3().subVectors(n.pos, hit);
    const sx = e.clientX, sy = e.clientY; let moved = false;
    controls.enabled = false; n.el.classList.add('moving');
    const move = (ev) => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true;
      if (!moved) return;
      if (pointerRay(ev).ray.intersectPlane(plane, hit)) { n.pos.copy(hit).add(offset); n.obj.position.copy(n.pos); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      controls.enabled = true; n.el.classList.remove('moving');
      if (moved) saveLayout(); else flyTo(n.rel, true);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }

  // ---------- 연결하기 ----------
  function startLink(e, n) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const r = container.getBoundingClientRect();
    const pr = e.target.getBoundingClientRect();
    const x0 = pr.left + pr.width / 2 - r.left, y0 = pr.top + pr.height / 2 - r.top;
    dragLine.setAttribute('x1', x0); dragLine.setAttribute('y1', y0); dragLine.setAttribute('x2', x0); dragLine.setAttribute('y2', y0);
    overlay.classList.add('on'); controls.enabled = false; container.classList.add('linking');
    let target = null;
    const move = (ev) => {
      dragLine.setAttribute('x2', ev.clientX - r.left); dragLine.setAttribute('y2', ev.clientY - r.top);
      const card = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.n3-card');
      const t = card && card.dataset.rel !== n.rel ? card.dataset.rel : null;
      if (t !== target) { if (target) byRel.get(target)?.el.classList.remove('drop'); target = t; if (t) byRel.get(t)?.el.classList.add('drop'); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      overlay.classList.remove('on'); controls.enabled = true; container.classList.remove('linking');
      if (target) { byRel.get(target)?.el.classList.remove('drop'); opts.onConnect && opts.onConnect(n.rel, target); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }

  // ---------- 강조 ----------
  function neighbors(rel) {
    const s = new Set([rel]);
    for (const e of edges) { if (e.from === rel) s.add(e.to); if (e.to === rel) s.add(e.from); }
    return s;
  }
  function applyClasses() {
    const near = hovered ? neighbors(hovered) : focused ? neighbors(focused) : null;
    for (const n of nodes) {
      const dimByHover = near && !near.has(n.rel);
      const dimBySearch = matches && !matches.has(n.rel);
      n.el.classList.toggle('dim', !!(dimByHover || dimBySearch));
      n.el.classList.toggle('hot', !!(near && near.has(n.rel) && (n.rel === hovered || n.rel === focused)));
      n.el.classList.toggle('match', !!(matches && matches.has(n.rel)));
      n.el.classList.toggle('focus', n.rel === focused);
    }
  }
  function setHover(rel) { hovered = rel; applyClasses(); }

  // ---------- 선 ----------
  // 3D 선분을 화면 좌표로 바꿉니다. 카메라 뒤로 넘어가는 부분은 잘라 냅니다.
  const va = new THREE.Vector3(), vb = new THREE.Vector3();
  function project(a, b) {
    va.copy(a).applyMatrix4(camera.matrixWorldInverse);
    vb.copy(b).applyMatrix4(camera.matrixWorldInverse);
    const near = -camera.near - 1;
    if (va.z > near && vb.z > near) return null;
    if (va.z > near) va.lerp(vb, (va.z - near) / (va.z - vb.z));
    else if (vb.z > near) vb.lerp(va, (vb.z - near) / (vb.z - va.z));
    const da = -va.z, db = -vb.z;
    va.applyMatrix4(camera.projectionMatrix); vb.applyMatrix4(camera.projectionMatrix);
    return [(va.x + 1) * W / 2, (1 - va.y) * H / 2, (vb.x + 1) * W / 2, (1 - vb.y) * H / 2, (da + db) / 2];
  }
  const fade = (d) => Math.max(0.12, Math.min(1, 1.3 - d / 9000));
  function drawLines() {
    g2.setTransform(DPR, 0, 0, DPR, 0, 0);
    g2.clearRect(0, 0, W, H);
    // 바닥 격자
    const step = 300, span = 5400;
    const cx = Math.round(controls.target.x / step) * step, cz = Math.round(controls.target.z / step) * step;
    g2.lineWidth = 1;
    for (let i = -span; i <= span; i += step) {
      for (const [a, b] of [[[cx + i, gridY, cz - span], [cx + i, gridY, cz + span]], [[cx - span, gridY, cz + i], [cx + span, gridY, cz + i]]]) {
        const p = project(tmpA.set(...a), tmpB.set(...b)); if (!p) continue;
        g2.strokeStyle = `rgba(255,255,255,${(0.05 * fade(p[4])).toFixed(3)})`;
        g2.beginPath(); g2.moveTo(p[0], p[1]); g2.lineTo(p[2], p[3]); g2.stroke();
      }
    }
    // 연결선
    const key = hovered || focused;
    for (const e of edges) {
      const a = byRel.get(e.from), b = byRel.get(e.to); if (!a || !b) continue;
      const p = project(a.pos, b.pos); if (!p) continue;
      let shade = SHADE[e.kind] || SHADE.link;
      if (key) shade = e.from === key || e.to === key ? SHADE.hot : SHADE.dim;
      const hot = key && (e.from === key || e.to === key);
      g2.strokeStyle = `rgba(${shade},${shade},${shade},${(hot ? 1 : fade(p[4])).toFixed(3)})`;
      g2.lineWidth = hot ? 2 : e.kind === 'link' ? 1.4 : 1;
      g2.setLineDash(e.manual ? [7, 5] : []);
      g2.beginPath(); g2.moveTo(p[0], p[1]); g2.lineTo(p[2], p[3]); g2.stroke();
    }
    g2.setLineDash([]);
  }
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();

  // ---------- 카메라 ----------
  function animateCamera(toPos, toTarget, ms = 700) {
    tween = { t0: performance.now(), ms, fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget };
  }
  function flyTo(rel, focus = false) {
    const n = byRel.get(rel); if (!n) return false;
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0, 0.15, 1).normalize();
    animateCamera(n.pos.clone().addScaledVector(dir, 760), n.pos.clone());
    if (focus) { focused = rel; applyClasses(); }
    return true;
  }
  function fit() {
    if (!nodes.length) return;
    const box = new THREE.Box3(); for (const n of nodes) box.expandByPoint(n.pos);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius + CARD_W, 600);
    const dist = r / Math.sin((camera.fov * Math.PI) / 360) * 0.8;
    const dir = new THREE.Vector3(0, 0.28, 1).normalize();
    animateCamera(sphere.center.clone().addScaledVector(dir, dist), sphere.center.clone());
    focused = null; applyClasses();
  }

  // ---------- 그리기 ----------
  let raf = 0;
  const tmp = new THREE.Vector3();
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms), e = ease(k);
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
      if (k >= 1) tween = null;
    }
    controls.update();
    // 카드는 항상 화면을 향하고, 멀리 있을수록 흐려집니다.
    for (const n of nodes) {
      n.obj.quaternion.copy(camera.quaternion);
      const d = tmp.subVectors(n.pos, camera.position).length();
      const o = Math.max(0.18, Math.min(1, 1.35 - d / 7000));
      if (Math.abs((n._o || 0) - o) > 0.02) { n.el.style.setProperty('--depth', o.toFixed(2)); n._o = o; }
    }
    camera.updateMatrixWorld();
    drawLines();
    css.render(cssScene, camera);
  }

  // ---------- 데이터 ----------
  function setData(data, focusRel) {
    for (const n of nodes) cssScene.remove(n.obj);
    const saved = loadLayout();
    const prev = new Map(nodes.map((n) => [n.rel, n.pos]));
    edges = data.edges || [];
    const linkCount = new Map();
    for (const e of edges) if (e.kind === 'link') { linkCount.set(e.from, (linkCount.get(e.from) || 0) + 1); linkCount.set(e.to, (linkCount.get(e.to) || 0) + 1); }
    const fixed = new Set();
    const tops = data.nodes.filter((n) => !n.parent);
    nodes = data.nodes.map((n) => ({ ...n, depth: n.rel.split('/').length - 1, links: linkCount.get(n.rel) || 0 }));
    byRel = new Map(nodes.map((n) => [n.rel, n]));
    // 처음 위치: 이전 위치 → 저장된 위치 → 상위 항목 근처 → 문서별로 원형 배치
    const order = [...nodes].sort((a, b) => a.depth - b.depth);
    for (const n of order) {
      if (prev.has(n.rel)) { n.pos = prev.get(n.rel).clone(); fixed.add(n.rel); continue; }
      if (saved[n.rel]) { n.pos = new THREE.Vector3(...saved[n.rel]); fixed.add(n.rel); continue; }
      const p = n.parent && byRel.get(n.parent);
      if (p && p.pos) n.pos = p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 500, -200 - Math.random() * 200, (Math.random() - 0.5) * 500));
      else {
        const i = tops.findIndex((t) => t.rel === n.rel), a = (i / Math.max(1, tops.length)) * Math.PI * 2, R = 300 + tops.length * 160;
        n.pos = new THREE.Vector3(Math.cos(a) * R, (Math.random() - 0.5) * 200, Math.sin(a) * R);
      }
    }
    if (fixed.size < nodes.length) layout(nodes, edges, fixed);
    for (const n of nodes) makeCard(n);
    gridY = Math.min(0, ...nodes.map((n) => n.pos.y)) - 420;
    saveLayout(); applyClasses();
    if (focusRel && byRel.has(focusRel)) flyTo(focusRel, true); else if (!prev.size) fit();
  }
  function relayout() {
    for (const n of nodes) n.pos.set((Math.random() - 0.5) * 1500, (Math.random() - 0.5) * 400, (Math.random() - 0.5) * 1500);
    layout(nodes, edges, new Set());
    for (const n of nodes) n.obj.position.copy(n.pos);
    gridY = Math.min(0, ...nodes.map((n) => n.pos.y)) - 420;
    saveLayout(); fit();
  }
  function search(q) {
    q = (q || '').trim().toLowerCase();
    matches = q ? new Set(nodes.filter((n) => n.rel.toLowerCase().includes(q) || (n.text || '').toLowerCase().includes(q)).map((n) => n.rel)) : null;
    applyClasses();
    return matches ? [...matches] : [];
  }

  // 빈 곳을 누르면 가까이 보기를 해제합니다.
  css.domElement.addEventListener('pointerdown', (e) => { if (!e.target.closest('.n3-card') && focused) { focused = null; applyClasses(); } });

  resize();
  raf = requestAnimationFrame(frame);

  return {
    setData, flyTo, fit, relayout, search,
    destroy() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); container.replaceChildren(); container.classList.remove('n3'); },
  };
}
