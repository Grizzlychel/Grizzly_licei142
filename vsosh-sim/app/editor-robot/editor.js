// Редактор робота: где стоят компоненты и какие у робота параметры.
// Расчёты и проверки — в app/core/robot-edit.js (окно получает их через preload).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeStatic } from '../renderer/model-merge.js';

const $ = (id) => document.getElementById(id);
const R = window.robotEdit;
const st = { info: null, file: '', prof: null, wires: null, sel: null, dirty: false, markers: new Map(), catalog: null };

function setStatus(text, cls = '') { $('status').textContent = text; $('status').className = 'status ' + cls; }

/* ---------- сцена ---------- */

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1b1c20);
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 10);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444450, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(0.4, 1, 0.3); scene.add(sun);
// сетка палубы 10 мм: по ней выставляют крепления
const grid = new THREE.GridHelper(0.4, 40, 0x3a3c42, 0x2a2b30); scene.add(grid);
const holder = new THREE.Group(); scene.add(holder);
const servoHolder = new THREE.Group(); holder.add(servoHolder);
const glbCache = new Map();
/** Модель по пути из профиля; одна загрузка на файл, дальше — копии. */
async function glbPart(file) {
  const name = file.split('/').pop();
  if (!glbCache.has(name)) {
    const g = (await new GLTFLoader().loadAsync(st.info.rootUrl + 'models/' + name)).scene;
    g.traverse((o) => { if (o.isMesh && o.material) { o.material.metalness = 0; o.material.roughness = 0.6; } });
    glbCache.set(name, g);
  }
  return glbCache.get(name).clone();
}

/** Точка СК робота (мм; X вперёд, Y влево, Z вверх) → сцена (м; Y вверх). */
const toScene = (p) => new THREE.Vector3(p[0] / 1000, p[2] / 1000, -p[1] / 1000);

function setView(name) {
  const t = new THREE.Vector3(0, 0.04, 0);
  const pos = { top: [0, 0.75, 0.0001], side: [0, 0.06, 0.7], iso: [0.36, 0.34, 0.42] }[name];
  camera.position.set(...pos); controls.target.copy(t); controls.update();
  document.querySelectorAll('#views button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
}

function resize() {
  const r = $('view').parentElement.getBoundingClientRect();
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($('view').parentElement);
(function loop() { requestAnimationFrame(loop); renderer.render(scene, camera); })();

/** Метка компонента: шарик в точке крепления и стрелка «куда смотрит». */
function buildMarkers() {
  for (const [, g] of st.markers) holder.remove(g);
  st.markers.clear();
  for (const [id, m] of Object.entries(st.prof.mounts.items)) {
    const on = id === st.sel;
    const color = on ? 0xffd23c : (m.placeholder ? 0xe0a060 : 0x38d16a);
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.006 : 0.0045, 16, 12),
      new THREE.MeshBasicMaterial({ color, depthTest: false }));
    ball.renderOrder = 10; g.add(ball);
    const d = R.lookDir(m);
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(d[0], d[2], -d[1]).normalize(), new THREE.Vector3(), 0.035, color, 0.01, 0.006);
    arrow.traverse((o) => { if (o.material) { o.material.depthTest = false; o.renderOrder = 10; } });
    g.add(arrow);
    g.position.copy(toScene(m.position_mm));
    g.userData.id = id;
    holder.add(g); st.markers.set(id, g);
  }
}

// Щелчок по метке выбирает компонент, а если тянуть — переносит его. Плоскость переноса — та, на которую
// камера смотрит прямее всего: сверху и в обзоре — палуба, сбоку — вертикальная. Крепление на посадочном месте
// ездит только вдоль своей направляющей.
const ray = new THREE.Raycaster();
function aim(ev) {
  const r = $('view').getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
}
/** Переставить компонент в точку СК робота (мм): на посадочном месте — по направляющим, в том числе за угол. */
function moveTo(id, pos) {
  const m = st.prof.mounts.items[id];
  const seat = seatOf(m, id);
  if (seat) {
    const to = R.nearestSeat(st.catalog, id, pos, seat.id, st.prof);
    st.prof = R.seatMount(st.prof, id, st.catalog, to.seat, to.along);
    if (to.seat !== seat.id) compForm();
  }
  else {
    const g = +$('grid').value;
    st.prof = R.setMount(st.prof, id, [R.snap(pos[0], g), R.snap(pos[1], g), Math.max(0, Math.round(pos[2]))], m.rotation_deg);
  }
  changed();
}
let drag = null;
$('view').addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  aim(ev);
  let best = null, bestD = 0.012;                       // ближайшая метка к лучу, в пределах 12 мм
  for (const [id, g] of st.markers) {
    const d = ray.ray.distanceToPoint(g.position);
    if (d < bestD) { best = id; bestD = d; }
  }
  if (!best) return;
  select(best);
  const at = st.markers.get(best).position.clone();
  const d = camera.getWorldDirection(new THREE.Vector3());
  const seat = seatOf(st.prof.mounts.items[best], best);
  // на шасси деталь ездит по палубе; по опоре — вверх-вниз, поэтому плоскость переноса вертикальная, лицом к камере
  const n = seat && seat.slide === 'z' ? new THREE.Vector3(d.x, 0, d.z).normalize()
    : seat || Math.abs(d.y) >= Math.max(Math.abs(d.x), Math.abs(d.z)) ? new THREE.Vector3(0, 1, 0)
      : Math.abs(d.x) > Math.abs(d.z) ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, at);
  const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return;
  drag = { id: best, plane, shift: at.sub(hit), next: null };
  controls.enabled = false;
  try { $('view').setPointerCapture(ev.pointerId); } catch { /* указатель уже отпущен */ }
});
$('view').addEventListener('pointermove', (ev) => {
  if (!drag) return;
  aim(ev);
  const hit = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
  if (!hit) return;
  hit.add(drag.shift);
  const first = !drag.next;
  drag.next = [hit.x * 1000, -hit.z * 1000, hit.y * 1000];
  if (first) requestAnimationFrame(() => { if (drag && drag.next) { const p = drag.next; drag.next = null; moveTo(drag.id, p); } });
});
const dragEnd = () => { drag = null; controls.enabled = true; };
$('view').addEventListener('pointerup', dragEnd);
$('view').addEventListener('pointercancel', dragEnd);

/** Сервоприводы с креплениями и хватами — как в симуляторе, вал на угле старта (или в нейтрали). */
let servoBuild = 0;
async function buildServos() {
  const my = ++servoBuild;
  const units = [['servo', st.prof.servo], ['servo2', st.prof.servo2 ? { ...st.prof.servo, ...st.prof.servo2 } : null]];
  const groups = [];
  for (const [key, spec] of units) {
    const m = st.prof.mounts.items[key], asm = spec && spec.assembly;
    if (!m || !asm || !asm.model_glb) continue;
    const [ex, ey, ez] = R.rotMatrix(m.rotation_deg).map((v) => new THREE.Vector3(v[0], v[2], -v[1]));
    const g = new THREE.Group();
    g.position.copy(toScene(m.position_mm));
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez));
    g.add(await glbPart(asm.model_glb.body));
    const shaft = new THREE.Group(); g.add(shaft);
    for (const k of ['horn', 'grip']) if (asm.model_glb[k]) shaft.add(await glbPart(asm.model_glb[k]));
    const neutral = spec.neutral_deg ?? 90, at = asm.start_deg ?? neutral;
    shaft.rotation.z = THREE.MathUtils.degToRad(at - neutral);
    groups.push(g);
  }
  // датчики в держателях (модель — в СК датчика)
  for (const [id, m] of Object.entries(st.prof.mounts.items)) {
    if (!m.model || id === 'display' || /^servo/.test(id)) continue;
    const [ex, ey, ez] = R.rotMatrix(m.rotation_deg).map((v) => new THREE.Vector3(v[0], v[2], -v[1]));
    const g = new THREE.Group();
    g.position.copy(toScene(m.position_mm));
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez));
    g.add(await glbPart(m.model));
    groups.push(g);
  }
  if (my !== servoBuild) return;            // пока грузилось, профиль сменили
  servoHolder.clear();
  for (const g of groups) servoHolder.add(g);
}

/** Выбор навески из каталога профиля (profile.attachments). */
function attachmentForm() {
  const has = !!(st.catalog && st.catalog.items && st.catalog.items.length);
  $('attWrap').hidden = !has;
  if (!has) return;
  const sel = $('attachment');
  sel.innerHTML = '';
  for (const it of st.catalog.items) {
    const o = document.createElement('option'); o.value = it.id; o.textContent = it.title; sel.append(o);
  }
  if (!st.prof.attachment) { const o = document.createElement('option'); o.value = ''; o.textContent = 'своя'; sel.prepend(o); }
  sel.value = st.prof.attachment || '';
  const it = st.catalog.items.find((i) => i.id === st.prof.attachment);
  const servos = it ? (it.servo2 ? 'две сервы: GP20 и GP21' : 'одна серва: GP20') : '';
  $('attNote').textContent = it ? servos : '';
  // опоры 100 / 180 мм и перекладина Г
  const P = st.catalog.posts;
  $('postWrap').hidden = !P;
  if (P) {
    const fill = (selId, cur, none) => {
      const el = $(selId); el.innerHTML = '';
      el.add(new Option(none, ''));
      for (const L of Object.keys(P.lengths)) el.add(new Option(L + ' мм', L));
      el.value = cur ? String(cur) : '';
    };
    const post = st.prof.mounts.items.post, arm = st.prof.mounts.items.post_arm;
    fill('post', post && post.length_mm, 'без опоры');
    fill('postArm', arm && arm.length_mm, 'без перекладины');
    $('postArm').disabled = !post;
  }
}
$('post').onchange = () => {
  st.prof = R.setPost(st.prof, st.catalog, +$('post').value || null);
  if (!st.prof.mounts.items[st.sel]) st.sel = 'servo';
  if (+$('post').value) st.sel = 'post';
  attachmentForm(); buildServos(); changed();
};
$('postArm').onchange = () => {
  st.prof = R.setArm(st.prof, st.catalog, +$('postArm').value || null);
  st.sel = st.prof.mounts.items.post_arm ? 'post_arm' : 'post';
  attachmentForm(); buildServos(); changed();
};
$('attachment').onchange = () => {
  const it = st.catalog.items.find((i) => i.id === $('attachment').value);
  if (!it) return;
  st.prof = R.applyAttachment(st.prof, it, st.catalog);
  if (!st.prof.mounts.items[st.sel]) st.sel = 'servo';
  attachmentForm(); buildServos(); changed();
};

/* ---------- список и свойства ---------- */

function compList() {
  $('compList').innerHTML = '';
  for (const [id, m] of Object.entries(st.prof.mounts.items)) {
    const b = document.createElement('button');
    b.className = 'comp' + (id === st.sel ? ' on' : '');
    b.innerHTML = `<span>${R.titleOf(id)}</span>${m.placeholder ? '<span class="rough">условно</span>' : ''}`;
    b.onclick = () => select(id);
    $('compList').append(b);
  }
}

function select(id) { st.sel = id; compList(); compForm(); buildMarkers(); sideTab('comp'); }

const AXES = [['Вперёд (X)', 'position_mm', 0, 'мм'], ['Влево (Y)', 'position_mm', 1, 'мм'], ['Высота (Z)', 'position_mm', 2, 'мм'],
  ['Поворот', 'rotation_deg', 0, '°'], ['Наклон', 'rotation_deg', 1, '°'], ['Крен', 'rotation_deg', 2, '°']];

/** Посадочное место крепления (catalog.seats) или null, если компонент стоит свободно. */
function seatOf(m, id = st.sel) {
  const set = m && m.seat && R.seatSet(st.catalog, id, st.prof);
  return (set && set.seats.find((q) => q.id === m.seat)) || null;
}
/** Можно ли посадить компонент на направляющую: это сервопривод навески, у которой в каталоге есть место. */
function seatable(id) {
  if (!R.seatSet(st.catalog, id, st.prof)) return false;
  if (!/^servo/.test(id)) return true;                   // датчик в держателе, опора, перекладина
  const it = st.catalog.items.find((i) => i.id === st.prof.attachment);
  return !!(it && it[id] && it[id].mount && it[id].mount.seat);
}

function row(label, control, unit = '') {
  const el = document.createElement('div'); el.className = 'row';
  const l = document.createElement('label'); l.textContent = label;
  const u = document.createElement('span'); u.className = 'unit'; u.textContent = unit;
  el.append(l, control, u);
  return el;
}

function compForm() {
  const m = st.prof.mounts.items[st.sel];
  $('compTitle').textContent = m ? R.titleOf(st.sel) : 'выберите компонент';
  const box = $('compForm'); box.innerHTML = '';
  if (!m) return;
  const seat = seatOf(m);
  if (seatable(st.sel)) {
    const sel = document.createElement('select'); sel.dataset.key = 'seat';
    for (const q of R.seatSet(st.catalog, st.sel, st.prof).seats) sel.add(new Option(q.title, q.id));
    if (!/^post/.test(st.sel)) sel.add(new Option('свободно, по координатам', ''));
    sel.value = seat ? seat.id : '';
    sel.onchange = () => {
      st.prof = sel.value ? R.seatMount(st.prof, st.sel, st.catalog, sel.value)
        : R.setMount(st.prof, st.sel, m.position_mm, m.rotation_deg);
      changed();
    };
    box.append(row('Место', sel));
  }
  if (seat) {
    const k = 'xyz'.indexOf(seat.slide);
    const inp = document.createElement('input');
    inp.type = 'number'; inp.step = '1'; inp.min = seat.range_mm[0]; inp.max = seat.range_mm[1]; inp.value = m.position_mm[k];
    inp.dataset.key = 'along';
    inp.title = `от ${seat.range_mm[0]} до ${seat.range_mm[1]} мм`;
    inp.onchange = () => {
      if (Number.isFinite(+inp.value)) st.prof = R.seatMount(st.prof, st.sel, st.catalog, seat.id, +inp.value);
      changed();
    };
    box.append(row(['Сдвиг вперёд (X)', 'Сдвиг влево (Y)', 'Высота (Z)'][k], inp, 'мм'));
    return;
  }
  for (const [label, key, i, unit] of AXES) {
    const inp = document.createElement('input');
    inp.type = 'number'; inp.step = key === 'position_mm' ? '1' : '5'; inp.value = m[key][i];
    inp.dataset.key = key; inp.dataset.i = i;
    inp.onchange = () => {
      let v = +inp.value;
      if (!Number.isFinite(v)) { inp.value = m[key][i]; return; }
      // сетка действует на плоскость палубы; высота задаётся свободно
      if (key === 'position_mm' && i < 2) v = R.snap(v, +$('grid').value);
      const pos = m.position_mm.slice(), rot = m.rotation_deg.slice();
      (key === 'position_mm' ? pos : rot)[i] = v;
      st.prof = R.setMount(st.prof, st.sel, pos, rot);
      changed();
    };
    box.append(row(label, inp, unit));
  }
}

function paramForm() {
  const box = $('paramForm'); box.innerHTML = '';
  for (const p of R.PARAMS) {
    const row = document.createElement('div'); row.className = 'row';
    const inp = document.createElement('input');
    inp.type = 'number'; inp.step = p.step; inp.min = p.min; inp.max = p.max; inp.value = R.getPath(st.prof, p.path);
    inp.dataset.path = p.path;
    inp.onchange = () => {
      try { st.prof = R.setParam(st.prof, p.path, +inp.value); changed(); }
      catch (e) { setStatus(String(e.message || e).replace(/^Error: /, ''), 'err'); inp.value = R.getPath(st.prof, p.path); }
    };
    row.innerHTML = `<label>${p.title}${p.estimate ? ' <span class="est" title="значение не из документации — уточните замером">оценка</span>' : ''}</label>`;
    const u = document.createElement('span'); u.className = 'unit'; u.textContent = p.unit;
    row.append(inp, u); box.append(row);
  }
}

function issues() {
  const c = R.checkProfile(st.prof, st.wires);
  const rows = c.errors.map((e) => `<div class="err">✕ ${e}</div>`)
    .concat(c.warnings.map((w) => `<div class="warn">! ${w}</div>`));
  if (c.envelope) {
    const e = c.envelope, cls = { all: 'ok', some: 'warn', none: 'err' }[e.fits];
    rows.unshift(`<div class="${cls}">Стартовый габарит до ${e.size_mm.join(' × ')} мм из ${e.limit_mm.join(' × ')}`
      + `${e.fits !== 'all' ? '' : e.at === 'start' ? ' на углах старта' : ' при любом угле вала'}</div>`);
  }
  $('issues').innerHTML = rows.join('');
  return c;
}

function changed() {
  st.dirty = true;
  compList(); compForm(); paramForm(); buildMarkers(); buildServos();
  const c = issues();
  $('btnSave').disabled = c.errors.length > 0;
  setStatus(c.errors.length ? 'есть ошибки — сохранить нельзя' : 'не сохранено');
}

function sideTab(name) {
  document.querySelectorAll('.sideTabs button').forEach((b) => b.classList.toggle('active', b.dataset.side === name));
  document.querySelectorAll('.sidePage').forEach((p) => (p.hidden = p.dataset.side !== name));
}

/* ---------- загрузка и сохранение ---------- */

async function loadProfile(file, fromFactory = false) {
  st.file = file;
  st.prof = await window.sim.readJson(fromFactory ? `robots/factory/${file}` : `robots/${file}`);
  st.wires = st.prof.wire && st.prof.wire.config ? await window.sim.readJson(`robots/${st.prof.wire.config}`) : null;
  // модель робота — та же, что в симуляторе
  holder.clear(); st.markers.clear(); holder.add(servoHolder); servoHolder.clear();
  st.catalog = st.prof.attachments ? await window.sim.readJson(`robots/${st.prof.attachments}`) : null;
  const gltf = await new GLTFLoader().loadAsync(st.info.rootUrl + 'models/' + st.prof.model_glb.file.split('/').pop());
  const model = mergeStatic(gltf.scene);
  model.traverse((o) => { if (o.isMesh && o.material) { o.material.metalness = 0; o.material.roughness = 0.65; o.material.transparent = true; o.material.opacity = 0.55; } });
  model.position.y = st.prof.model_glb.lift_mm / 1000;
  holder.add(model);
  st.sel = Object.keys(st.prof.mounts.items)[0];
  st.dirty = false;
  compList(); compForm(); paramForm(); buildMarkers(); issues(); attachmentForm();
  await buildServos();
  $('btnSave').disabled = true;
  setStatus(st.prof.title || file);
  if (fromFactory) {                       // заводская сборка ещё не записана: сохранить — по кнопке
    st.dirty = true; $('btnSave').disabled = issues().errors.length > 0;
    setStatus('Заводская сборка загружена — нажмите «Сохранить», чтобы записать её', 'ok');
  }
}

async function save() {
  const c = issues();
  if (c.errors.length) return;
  const written = await window.sim.saveRobot(st.file, st.prof);
  st.dirty = false; $('btnSave').disabled = true;
  setStatus('Сохранено: robots/' + written, 'ok');
  return written;
}

/* ---------- запуск ---------- */

document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
document.querySelectorAll('.sideTabs button').forEach((b) => (b.onclick = () => sideTab(b.dataset.side)));
$('btnSave').onclick = save;
$('btnFactory').onclick = () => {
  if (!window.confirm('Вернуть робота к заводской сборке? Ваши перестановки датчиков и навески заменятся (запишутся после «Сохранить»).')) return;
  loadProfile(st.file || 'robot-buba-2627.json', true);
};
$('profile').onchange = () => {
  // несохранённые правки не теряются молча
  if (st.dirty && !window.confirm('Изменения робота не сохранены. Перейти к другому роботу без сохранения?')) {
    $('profile').value = st.file; return;
  }
  loadProfile($('profile').value);
};

(async () => {
  st.info = await window.sim.info();
  for (const f of st.info.robots) {
    const o = document.createElement('option'); o.value = f; o.textContent = f.replace(/\.json$/, '');
    try { const j = await window.sim.readJson(`robots/${f}`); o.textContent = j.short_title || j.title || o.textContent; } catch { /* имя файла */ }
    $('profile').append(o);
  }
  const first = st.info.robots.includes('robot-buba-2627.json') ? 'robot-buba-2627.json' : st.info.robots[0];
  resize(); setView('iso');
  if (!first) { setStatus('Нет профиля робота robots/robot-buba-2627.json и заводской копии robots/factory', 'err'); return; }
  $('profile').value = first;
  await loadProfile(first);
})();

// Самопроверка без человека: переставить датчик, поменять параметр, сохранить и прочитать обратно.
window.sim.onSelftestRobot(async () => {
  const rep = { errors: [] };
  window.addEventListener('error', (e) => { if (!/ResizeObserver/.test(e.message)) rep.errors.push(String(e.message)); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 100 && !st.markers.size; i++) await wait(100);
  rep.loaded = { file: st.file, components: Object.keys(st.prof.mounts.items).length, markers: st.markers.size, params: R.PARAMS.length };
  rep.before = issues();
  // свободный компонент (датчик ориентации): вводим 93 мм при сетке 10 мм — должен встать на 90
  select('imu');
  const x = $('compForm').querySelector('input[data-key="position_mm"][data-i="0"]');
  x.value = '93'; x.onchange();
  rep.snapped = st.prof.mounts.items.imu.position_mm[0];
  rep.roughCleared = st.prof.mounts.items.imu.placeholder === undefined;
  // параметр вне диапазона не принимается, в диапазоне — принимается и пересчитывает зависимое
  sideTab('params');
  const g = $('paramForm').querySelector('input[data-path="drive.motor.gear_ratio"]');
  g.value = '9999'; g.onchange();
  rep.rejected = st.prof.drive.motor.gear_ratio;
  const g2 = $('paramForm').querySelector('input[data-path="drive.motor.gear_ratio"]');
  g2.value = '60'; g2.onchange();
  rep.accepted = { ratio: st.prof.drive.motor.gear_ratio, edges: st.prof.drive.encoder.edges_per_wheel_rev };
  rep.canSave = !$('btnSave').disabled;
  // навеска из каталога: два двойных Г-образных хвата — появляется второй сервопривод
  if (st.catalog) {
    $('attachment').value = 'grip-2g'; $('attachment').onchange();
    for (let i = 0; i < 50 && servoHolder.children.length < 2; i++) await wait(100);
    rep.attachment = { id: st.prof.attachment, servo2: !!st.prof.mounts.items.servo2, models: servoHolder.children.length,
      listed: $('compList').textContent.includes('Сервопривод 2'), note: $('attNote').textContent, envelope: issues().envelope };
  }
  // посадочные места: сервопривод переезжает на левую балку, сдвиг держится в пределах хода; перенос мышью
  if (st.catalog && st.catalog.seats) {
    select('servo');
    const place = $('compForm').querySelector('select[data-key="seat"]');
    place.value = 'beam-left'; place.onchange();
    const m1 = JSON.parse(JSON.stringify(st.prof.mounts.items.servo));
    const along = $('compForm').querySelector('input[data-key="along"]');
    along.value = '500'; along.onchange();
    const seat = st.catalog.seats.find((q) => q.id === 'beam-left');
    rep.seat = { id: m1.seat, yaw: m1.rotation_deg[0], y: m1.position_mm[1], clamped: st.prof.mounts.items.servo.position_mm[0] === seat.range_mm[1],
      coordsHidden: !$('compForm').querySelector('input[data-key="position_mm"]') };
    place.value = 'front'; $('compForm').querySelector('select[data-key="seat"]').value = 'front';
    $('compForm').querySelector('select[data-key="seat"]').onchange();
    // мышью (вид сверху): свободный компонент едет за указателем, сервопривод и датчик в держателе — вдоль стенки
    setView('top'); await wait(200);
    const pull = async (id, dx, dy) => {
      const v = st.markers.get(id).position.clone().project(camera), r = $('view').getBoundingClientRect();
      const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
      const ev = (type, px, py) => $('view').dispatchEvent(new PointerEvent(type, { clientX: px, clientY: py, button: 0, pointerId: 1, bubbles: true }));
      ev('pointerdown', x, y);
      for (let i = 1; i <= 5; i++) { ev('pointermove', x + dx * i / 5, y + dy * i / 5); await wait(40); }
      ev('pointerup', x + dx, y + dy);
    };
    const before = { free: st.prof.mounts.items.imu.position_mm.slice(), line: st.prof.mounts.items.line_R.position_mm.slice(),
      servo: st.prof.mounts.items.servo.position_mm.slice() };
    await pull('imu', 0, -60);
    await pull('line_R', 30, 40);
    await pull('servo', 10, 25);     // у левого конца хода: тянем вправо, поперёк стенки крепление не сдвигается
    const after = { free: st.prof.mounts.items.imu.position_mm, line: st.prof.mounts.items.line_R.position_mm, servo: st.prof.mounts.items.servo.position_mm };
    rep.drag = { before, after, freeMoved: after.free[0] !== before.free[0] || after.free[1] !== before.free[1],
      lineSlid: after.line[1] !== before.line[1] && after.line[0] === before.line[0] && after.line[2] === before.line[2],
      servoSlid: after.servo[1] !== before.servo[1] && after.servo[0] === before.servo[0] && after.servo[2] === before.servo[2],
      orbitBack: controls.enabled, conflict: issues().errors.filter((e) => /мешают/.test(e)).length };
    // датчик линии уехал под крепление сервопривода — редактор это заметил; возвращаем детали на места
    st.prof = R.seatMount(st.prof, 'line_R', st.catalog, 'front', before.line[1]);
    st.prof = R.seatMount(st.prof, 'servo', st.catalog, 'front', before.servo[1]);
    changed(); await wait(100);
    // мышью по периметру: сервопривод тянем с передней стенки к задней, датчик линии — на левый бок
    const toScreen = (p) => {
      const v = toScene(p).project(camera), r = $('view').getBoundingClientRect();
      return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
    };
    const pullTo = async (id, p) => {
      const v = st.markers.get(id).position.clone().project(camera), r = $('view').getBoundingClientRect();
      const [x0, y0] = [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height], [x1, y1] = toScreen(p);
      await pull(id, x1 - x0, y1 - y0);
    };
    await pullTo('servo', [-125, 30, 63.27]);
    await pullTo('line_L', [0, 125, 8.4]);
    rep.perimeter = { servo: st.prof.mounts.items.servo.seat, line: st.prof.mounts.items.line_L.seat,
      form: !!$('compForm').querySelector('select[data-key="seat"]') && $('compForm').querySelector('select[data-key="seat"]').value };
    st.prof = R.seatMount(st.prof, 'servo', st.catalog, 'front', before.servo[1]);
    st.prof = R.seatMount(st.prof, 'line_L', st.catalog, 'front', 9);
    changed();
    // опора 180 мм с перекладиной 100 мм, дальномер на перекладине смотрит вниз; затем опора убирается
    $('post').value = '180'; $('post').onchange();
    $('postArm').value = '100'; $('postArm').onchange();
    select('ultrasonic');
    const where = $('compForm').querySelector('select[data-key="seat"]');
    const offered = [...where.options].map((o) => o.value);
    where.value = 'arm-a'; where.onchange();
    await wait(1500);
    camera.position.set(0.42, 0.30, 0.38); controls.target.set(0.03, 0.10, -0.03); controls.update(); await wait(700);
    await window.sim.capture('editor_posts');
    rep.posts = { listed: $('compList').textContent.includes('Опора') && $('compList').textContent.includes('Перекладина'),
      offered: offered.filter((v) => /^(post|arm)/.test(v)), us: st.prof.mounts.items.ultrasonic.seat,
      height: st.prof.mounts.items.ultrasonic.position_mm[2], errors: issues().errors };
    $('post').value = ''; $('post').onchange();
    rep.posts.removed = !st.prof.mounts.items.post && !st.prof.mounts.items.post_arm && st.prof.mounts.items.ultrasonic.seat === 'side-left';
  }
  select('servo'); setView('iso'); await wait(400);
  await window.sim.capture('editor_robot');
  rep.beforeSave = issues().errors;
  const written = await save();
  const back = await window.sim.readJson(`robots/${written}`);
  rep.saved = { x: back.mounts.items.line_L.position_mm[0], ratio: back.drive.motor.gear_ratio, status: $('status').textContent,
    attachment: back.attachment || null, servo2: !!(back.servo2 && back.mounts.items.servo2) };
  await window.sim.selftestDone(rep);
});
