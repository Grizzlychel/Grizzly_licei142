// Редактор поля: чертёж организатора → баннер «1 пиксель = 1 мм» и разметка.
// Шаги идут слева направо в шапке: открыть чертёж, задать масштаб, обвести поле, сохранить.
import * as pdfjs from '../node_modules/pdfjs-dist/build/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.min.mjs';

const $ = (id) => document.getElementById(id);
const view = $('view');
const g = view.getContext('2d');

const st = {
  src: null,          // холст с чертежом в исходном разрешении
  pdf: null, page: 1,
  tool: null,
  scalePts: [],       // две точки для масштаба, в пикселях чертежа
  scale: null,        // { px_per_mm, mm_per_px }
  rect: null,         // границы поля в пикселях чертежа
  dragFrom: null,
  fit: { k: 1, dx: 0, dy: 0 },
  sourceName: '',
  zones: [],          // разметка в миллиметрах поля
  scaleLines: null,   // шкала подписанных черт
  sel: null,          // id выбранной зоны
  objects: [],        // предметы полигона
  selObj: null,       // id выбранного предмета
  moveFrom: null,     // точка начала перетаскивания, мм
  clicks: [],         // точки рисования по щелчкам (ломаная, дуга)
  undo: null,         // холст до последнего штриха
  tasks: [],          // задания поля
  selTask: null,      // номер выбранного задания
  loaded: null,       // разметка открытого поля, если редактируем готовое
};

const OBJ_TOOLS = { o_wall: 'wall', o_box: 'box', o_cylinder: 'cylinder' };

function setStatus(t, cls = '') { const s = $('status'); s.textContent = t; s.className = 'status ' + cls; }

/* ---------- отрисовка ---------- */

function fit() {
  const w = view.clientWidth, h = view.clientHeight, dpr = window.devicePixelRatio || 1;
  if (view.width !== w * dpr || view.height !== h * dpr) { view.width = w * dpr; view.height = h * dpr; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!st.src) return;
  const k = Math.min(w / st.src.width, h / st.src.height);
  st.fit = { k, dx: (w - st.src.width * k) / 2, dy: (h - st.src.height * k) / 2 };
}

const toView = (p) => [st.fit.dx + p[0] * st.fit.k, st.fit.dy + p[1] * st.fit.k];
const toSrc = (ev) => {
  const r = view.getBoundingClientRect();
  return [(ev.clientX - r.left - st.fit.dx) / st.fit.k, (ev.clientY - r.top - st.fit.dy) / st.fit.k];
};

/**
 * Подпись зоны или предмета: цветной текст на тёмной подложке — читается и на белом баннере.
 * Зоны подписаны над точкой, предметы — под ней: предмет на позиции не закрывает имя позиции.
 */
function tag(text, at, color, below = false) {
  g.font = '12px system-ui';
  const w = g.measureText(text).width, top = below ? at[1] + 4 : at[1] - 17;
  g.fillStyle = 'rgba(20,22,26,0.78)';
  g.fillRect(at[0] + 2, top, w + 6, 16);
  g.fillStyle = color; g.fillText(text, at[0] + 5, top + 12);
}

function draw() {
  fit();
  if (!st.src) return;
  g.drawImage(st.src, st.fit.dx, st.fit.dy, st.src.width * st.fit.k, st.src.height * st.fit.k);

  if (st.scalePts.length) {
    g.strokeStyle = '#ffd23c'; g.fillStyle = '#ffd23c'; g.lineWidth = 2;
    g.beginPath();
    st.scalePts.forEach((p, i) => { const v = toView(p); i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1]); });
    if (st.scalePts.length === 2) g.stroke();
    for (const p of st.scalePts) { const v = toView(p); g.beginPath(); g.arc(v[0], v[1], 4, 0, 7); g.fill(); }
  }
  if (st.rect) {
    const a = toView([st.rect.x, st.rect.y]);
    g.strokeStyle = '#4f8cf7'; g.lineWidth = 2;
    g.strokeRect(a[0], a[1], st.rect.w * st.fit.k, st.rect.h * st.fit.k);
    drawZones();
  }
}

/** Точка поля (мм) → точка холста. */
const mmToView = (p) => toView(window.fieldImport.mmToSrc(p, st.rect, st.scale));

function drawZones() {
  if (!st.scale) return;
  g.lineWidth = 2;
  for (const z of st.zones) {
    const on = z.id === st.sel;
    g.strokeStyle = on ? '#ffd23c' : '#38d16a';
    g.fillStyle = on ? 'rgba(255,210,60,0.18)' : 'rgba(56,209,106,0.12)';
    g.beginPath();
    if (z.kind === 'circle') {
      const c = mmToView(z.center);
      g.arc(c[0], c[1], z.r * st.scale.px_per_mm * st.fit.k, 0, 7);
    } else {
      const pts = z.rect
        ? [[z.rect[0], z.rect[1]], [z.rect[0] + z.rect[2], z.rect[1]],
           [z.rect[0] + z.rect[2], z.rect[1] + z.rect[3]], [z.rect[0], z.rect[1] + z.rect[3]]]
        : window.fieldImport.rotRectPts(z);
      pts.map(mmToView).forEach((v, i) => (i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1])));
      g.closePath();
    }
    g.fill(); g.stroke();
    tag(z.label || z.id, mmToView(z.center || [z.rect[0], z.rect[1]]), on ? '#ffd23c' : '#38d16a');
  }
  for (const o of st.objects) {
    const on = o.id === st.selObj;
    g.strokeStyle = on ? '#ffd23c' : (o.fixed ? '#8a8f98' : '#e0a060');
    g.fillStyle = on ? 'rgba(255,210,60,0.25)' : 'rgba(224,160,96,0.20)';
    const f = window.fieldImport.objectFootprint(o);
    g.beginPath();
    if (f.kind === 'circle') { const c = mmToView(f.center); g.arc(c[0], c[1], f.r * st.scale.px_per_mm * st.fit.k, 0, 7); }
    else window.fieldImport.rotRectPts(f).map(mmToView).forEach((v, i) => (i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1])));
    g.closePath(); g.fill(); g.stroke();
    tag(o.id, mmToView(o.center), on ? '#ffd23c' : '#e0a060', true);
  }
  if (st.clicks.length) {
    g.strokeStyle = '#ffd23c'; g.fillStyle = '#ffd23c'; g.lineWidth = 1;
    g.beginPath();
    st.clicks.map(toView).forEach((v, i) => (i ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1])));
    g.stroke();
    for (const v of st.clicks.map(toView)) { g.beginPath(); g.arc(v[0], v[1], 3, 0, 7); g.fill(); }
  }
  if (st.scaleLines) {
    g.strokeStyle = '#4f8cf7'; g.fillStyle = '#4f8cf7'; g.lineWidth = 1; g.font = '11px system-ui';
    const [x1, x2] = st.scaleLines.x_range;
    for (const m of st.scaleLines.marks) {
      const a = mmToView([x1, m.y]), b = mmToView([x2, m.y]);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      g.fillText(String(m.value), b[0] + 4, b[1] + 4);
    }
  }
}
new ResizeObserver(draw).observe($('view'));

/* ---------- загрузка чертежа ---------- */

async function renderPdfPage(n) {
  const page = await st.pdf.getPage(n);
  // разрешение с запасом, но без гигантских холстов: длинная сторона около 4000 пикселей
  const base = page.getViewport({ scale: 1 });
  const k = Math.max(1, Math.min(6, 4000 / Math.max(base.width, base.height)));
  const vp = page.getViewport({ scale: k });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  st.src = c; st.page = n;
  $('pageOut').textContent = `${n} из ${st.pdf.numPages}`;
  reset();
  // чертежи организаторов обычно печатаются 1:1, поэтому масштаб берётся из самого PDF;
  // две точки нужны только чтобы его поправить
  st.scale = { px_per_mm: (k * 72) / 25.4, mm_per_px: 25.4 / (k * 72), from_pdf: true };
  st.rect = { x: 0, y: 0, w: c.width, h: c.height };
  setTool('pick');
  updateSide(); draw();
}

/**
 * Несохранённые изменения: «отпечаток» того, что попадёт в field.json, плюс счётчик штрихов рисунка.
 * Перед тем как открыть другое поле, чертёж или чистый лист — спросить, если отпечаток изменился.
 */
function fingerprint() {
  return JSON.stringify([st.zones, st.objects, st.tasks, st.scaleLines, st.strokes || 0,
    ...['fId', 'fTitle', 'tW', 'tH', 'wH', 'wT'].map((id) => $(id).value)]);
}
function markClean() { st.clean = fingerprint(); }
function leaveOk() {
  if (st.selftest || st.clean === undefined || st.clean === fingerprint()) return true;
  return window.confirm('Изменения поля не сохранены. Продолжить без сохранения?');
}

function reset() {
  st.scalePts = []; st.rect = null; st.scale = null;
  st.zones = []; st.scaleLines = null; st.sel = null;
  st.objects = []; st.selObj = null; st.clicks = []; st.undo = null;
  st.tasks = []; st.selTask = null; st.loaded = null;
  zoneList(); zoneForm(); objList(); objForm(); taskList(); taskForm(); updateSide();
}

function scaleText() {
  if (!st.scale) return '—';
  return `${st.scale.px_per_mm.toFixed(3)} пикс/мм` + (st.scale.from_pdf ? ' · из PDF' : '');
}

async function openSource() {
  const f = await window.sim.pickFieldSource();
  if (!f) return;
  st.sourceName = f.name;
  const bytes = new Uint8Array(f.bytes);
  if (f.ext === 'pdf') {
    st.pdf = await pdfjs.getDocument({ data: bytes }).promise;
    $('fPage').max = st.pdf.numPages;
    await renderPdfPage(1);
  } else {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([bytes]));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    st.src = c; st.pdf = null;
    $('pageOut').textContent = 'картинка';
    reset(); draw();
  }
  document.querySelectorAll('[data-tool]').forEach((b) => (b.disabled = false));
  if (!$('fTitle').value) $('fTitle').value = f.name.replace(/\.[^.]+$/, '');
  markClean();
  if (st.scale && st.scale.from_pdf) setStatus('Обведите границы поля; масштаб взят из PDF');
  else { setTool('scale'); setStatus('Отметьте две точки с известным расстоянием'); }
}

/* ---------- инструменты ---------- */

function setTool(t) {
  st.tool = t;
  if (typeof TOOL_TAB !== 'undefined' && TOOL_TAB[t]) sideTab(TOOL_TAB[t]);
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
}

const mmAt = (ev) => window.fieldImport.srcToMm(toSrc(ev), st.rect, st.scale);
// у синтетических событий самопроверки нет настоящего указателя
const capture = (ev) => { try { view.setPointerCapture(ev.pointerId); } catch { /* самопроверка */ } };
const ZONE_TOOLS = ['rect', 'circle', 'rect_rot'];

view.addEventListener('pointerdown', (ev) => {
  if (!st.src) return;
  const p = toSrc(ev);
  if (st.tool === 'scale') {
    if (st.scalePts.length === 2) st.scalePts = [];
    st.scalePts.push(p);
    if (st.scalePts.length === 2) computeScale();
    draw();
  } else if (st.tool === 'd_line') {
    if (ev.detail > 1) { strokePolyline(st.clicks); st.clicks = []; return; }   // двойной щелчок — закончить
    st.clicks.push(p); draw();
  } else if (st.tool === 'd_arc') {
    st.clicks.push(p);
    if (st.clicks.length === 3) { strokeArc3(...st.clicks); st.clicks = []; }
    draw();
  } else if (st.tool === 'field' || ZONE_TOOLS.includes(st.tool) || st.tool === 'marks'
             || OBJ_TOOLS[st.tool] || st.tool === 'd_rect' || st.tool === 'd_circle') {
    if (st.tool === 'field' && st.rect) st.rectBefore = { ...st.rect };
    st.dragFrom = p; capture(ev);
  } else if (st.tool === 'pick') {
    const m = mmAt(ev), F = window.fieldImport;
    // сверху лежит то, что добавлено позже; предметы выше зон
    const o = [...st.objects].reverse().find((q) => F.zoneHit(F.objectFootprint(q), m));
    const z = o ? null : [...st.zones].reverse().find((q) => F.zoneHit(q, m));
    selectObject(o ? o.id : null); selectZone(z ? z.id : null);
    if (o || z) { st.moveFrom = m; capture(ev); }
    draw();
  }
});
view.addEventListener('pointermove', (ev) => {
  if (st.moveFrom) {
    const m = mmAt(ev), F = window.fieldImport, dx = m[0] - st.moveFrom[0], dy = m[1] - st.moveFrom[1];
    const i = st.zones.findIndex((z) => z.id === st.sel);
    if (i >= 0) { st.zones[i] = F.moveZone(st.zones[i], dx, dy); zoneForm(); }
    const j = st.objects.findIndex((o) => o.id === st.selObj);
    if (j >= 0) { st.objects[j] = F.moveZone(st.objects[j], dx, dy); objForm(); }
    st.moveFrom = m; draw();
    return;
  }
  if (!st.dragFrom) return;
  if (st.tool === 'field') { st.rect = window.fieldImport.normRect(st.dragFrom, toSrc(ev)); updateSide(); }
  draw();
  dragPreview(toSrc(ev));
});
view.addEventListener('pointerup', (ev) => {
  st.moveFrom = null;
  if (!st.dragFrom) return;
  const from = st.dragFrom; st.dragFrom = null;
  const to = toSrc(ev);
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 3) { draw(); return; }
  const F = window.fieldImport;
  if (st.tool === 'field' && st.rectBefore) { shiftMarkup(st.rectBefore); st.rectBefore = null; }
  const a = F.srcToMm(from, st.rect, st.scale), b = F.srcToMm(to, st.rect, st.scale);
  if (st.tool === 'd_rect' || st.tool === 'd_circle') {
    strokeShape(st.tool, from, to);
    return;
  }
  if (ZONE_TOOLS.includes(st.tool)) {
    const z = F.makeZone(st.tool, a, b, F.nextZoneId(st.zones));
    st.zones.push(z); selectZone(z.id);
  } else if (OBJ_TOOLS[st.tool]) {
    const o = F.makeObject(OBJ_TOOLS[st.tool], a, b, F.nextZoneId(st.objects, 'P'));
    st.objects.push(o); selectObject(o.id);
  } else if (st.tool === 'marks') {
    st.scaleLines = F.makeScale(a, b, +$('mFrom').value, +$('mTo').value, +$('mStep').value);
    $('marksOut').textContent = st.scaleLines ? `${st.scaleLines.marks.length} черт` : 'проверьте подписи и шаг';
    $('marksOut').className = 'val' + (st.scaleLines ? ' ok' : '');
  }
  updateSide(); draw();
});

/** Границы поля переобвели: разметка остаётся на тех же местах чертежа. */
function shiftMarkup(before) {
  const dx = (st.rect.x - before.x) * st.scale.mm_per_px, dy = (st.rect.y - before.y) * st.scale.mm_per_px;
  if (!dx && !dy) return;
  st.zones = st.zones.map((z) => window.fieldImport.moveZone(z, -dx, -dy));
  if (st.scaleLines) {
    st.scaleLines.x_range = st.scaleLines.x_range.map((v) => Math.round((v - dx) * 10) / 10);
    st.scaleLines.marks = st.scaleLines.marks.map((m) => ({ ...m, y: Math.round((m.y - dy) * 10) / 10 }));
  }
}

/** Предпросмотр того, что сейчас тянут мышью. */
function dragPreview(to) {
  if (!st.dragFrom || st.tool === 'field') return;
  const a = toView(st.dragFrom), b = toView(to);
  g.strokeStyle = '#ffd23c'; g.lineWidth = 2;
  g.beginPath();
  if (st.tool === 'circle') g.arc(a[0], a[1], Math.hypot(b[0] - a[0], b[1] - a[1]), 0, 7);
  else g.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  g.stroke();
}

/* ---------- список и свойства зон ---------- */

function selectZone(id) { st.sel = id; zoneList(); zoneForm(); }

function zoneList() {
  $('zoneList').innerHTML = st.zones.length
    ? st.zones.map((z) => `<button class="zoneRow${z.id === st.sel ? ' on' : ''}" data-id="${z.id}">`
        + `${z.label ? z.label + ' · ' : ''}${z.id}</button>`).join('')
    : '<div class="val">обведите зону инструментом выше</div>';
  $('zoneList').querySelectorAll('.zoneRow').forEach((b) => (b.onclick = () => { selectZone(b.dataset.id); draw(); }));
}

// какие числа показывать для каждого вида зоны: подпись → путь в объекте
const ZONE_FIELDS = {
  rect: [['X', 'rect.0'], ['Y', 'rect.1'], ['Ширина', 'rect.2'], ['Высота', 'rect.3']],
  circle: [['X центра', 'center.0'], ['Y центра', 'center.1'], ['Радиус', 'r']],
  rect_outline_rotated: [['X центра', 'center.0'], ['Y центра', 'center.1'],
    ['Длина', 'length_mm'], ['Ширина', 'width_mm'], ['Угол, °', 'angle_deg']],
};
const getPath = (o, path) => path.split('.').reduce((v, k) => v[k], o);
const setPath = (o, path, v) => { const k = path.split('.'); const last = k.pop(); k.reduce((x, i) => x[i], o)[last] = v; };

function zoneForm() {
  const z = st.zones.find((q) => q.id === st.sel);
  const box = $('zoneForm');
  if (!z) { box.innerHTML = ''; return; }
  const rows = (ZONE_FIELDS[z.kind] || []).map(([label, path]) =>
    `<div class="row"><label>${label}</label><input type="number" step="0.1" data-path="${path}" value="${getPath(z, path)}"></div>`).join('');
  box.innerHTML = `<div class="row"><label>Код</label><input data-key="id" value="${z.id}"></div>`
    + `<div class="row"><label>Подпись</label><input data-key="label" value="${z.label || ''}"></div>`
    + rows + '<button class="danger" id="zoneDel">Удалить зону</button>';
  box.querySelectorAll('input[data-path]').forEach((inp) => (inp.onchange = () => {
    setPath(z, inp.dataset.path, +inp.value); draw();
  }));
  box.querySelectorAll('input[data-key]').forEach((inp) => (inp.onchange = () => {
    const v = inp.value.trim();
    if (inp.dataset.key === 'id') {
      if (!v || st.zones.some((q) => q !== z && q.id === v)) { inp.value = z.id; return; }
      z.id = v; st.sel = v;
    } else if (v) z.label = v; else delete z.label;
    zoneList(); draw();
  }));
  $('zoneDel').onclick = () => { st.zones = st.zones.filter((q) => q !== z); selectZone(null); updateSide(); draw(); };
}

function computeScale() {
  const mm = +$('fMm').value;
  st.scale = window.fieldImport.scaleFromPoints(st.scalePts[0], st.scalePts[1], mm);
  updateSide();
  if (st.scale) { setTool('field'); setStatus('Обведите границы поля'); }
}

function updateSide() {
  $('scaleOut').textContent = scaleText();
  $('scaleOut').className = 'val' + (st.scale ? ' ok' : '');
  const size = st.rect && st.scale ? window.fieldImport.rectSizeMm(st.rect, st.scale) : null;
  $('fieldOut').textContent = size ? `${size[0]} × ${size[1]} мм` : '—';
  if (size) { $('tW').placeholder = String(Math.round(size[0])); $('tH').placeholder = String(Math.round(size[1])); }
  $('fieldOut').className = 'val' + (size ? ' ok' : '');
  $('btnSave').disabled = !(size && $('fId').value && $('fTitle').value);
  showIssues(size);
}

function showIssues(size) {
  if (!size) { $('issues').innerHTML = ''; return; }
  const f = window.fieldImport.newField($('fId').value || 'pole', $('fTitle').value || '', size, st.sourceName);
  f.zones = st.zones;
  const v = window.fieldImport.validateField(f);
  $('issues').innerHTML = v.errors.map((t) => `<div class="err">${t}</div>`).join('')
    + v.warnings.map((t) => `<div class="warn">${t}</div>`).join('');
}

/* ---------- сохранение ---------- */

async function save() {
  const t = window.fieldImport.bannerTransform(st.rect, st.scale);
  // размер поля берём по самому баннеру: так «1 пиксель = 1 мм» выполняется точно
  const size = [t.dw, t.dh];
  const c = document.createElement('canvas');
  c.width = t.dw; c.height = t.dh;
  const cg = c.getContext('2d');
  cg.imageSmoothingQuality = 'high';
  cg.drawImage(st.src, t.sx, t.sy, t.sw, t.sh, 0, 0, t.dw, t.dh);
  const json = window.fieldImport.newField($('fId').value.trim(), $('fTitle').value.trim(), size,
    st.sourceName + (st.pdf ? `, страница ${st.page}` : ''));
  const tw = +$('tW').value, th = +$('tH').value;
  if (tw > 0 && th > 0 && (tw !== size[0] || th !== size[1])) json.table = { size_mm: [tw, th] };
  const wh = +$('wH').value;
  if (wh > 0) json.walls = { height_mm: wh, thickness_mm: +$('wT').value || 20 };
  if (st.loaded) Object.assign(json, st.loaded, { size_mm: json.size_mm, texture_px_per_mm: 1 });
  json.id = $('fId').value.trim(); json.title = $('fTitle').value.trim();
  json.zones = st.zones;
  if (st.objects.length) json.objects = st.objects; else delete json.objects;
  if (st.scaleLines) json.scale = st.scaleLines;
  json.tasks = st.tasks;
  // судья по критериям; прочие настройки (например, lessons — поле занятий) сохраняются
  if (st.tasks.length) json.tour = json.tour && json.tour.day ? json.tour : { ...(json.tour || {}), judge: 'criteria' };
  if (st.selftest) json.hidden = true;
  const dir = await window.sim.saveField(json.id, json, c.toDataURL('image/png'));
  markClean();
  setStatus('Сохранено: ' + dir, 'ok');
}


/* ---------- рисование поля ---------- */

/** Чистый баннер заданного размера: один пиксель — один миллиметр. */
function newBlank(wmm, hmm) {
  const c = document.createElement('canvas');
  c.width = Math.round(wmm); c.height = Math.round(hmm);
  const cg = c.getContext('2d');
  cg.fillStyle = '#ffffff'; cg.fillRect(0, 0, c.width, c.height);
  st.src = c; st.pdf = null; st.sourceName = 'нарисовано в редакторе';
  reset();
  st.scale = { px_per_mm: 1, mm_per_px: 1 };
  st.rect = { x: 0, y: 0, w: c.width, h: c.height };
  $('pageOut').textContent = 'чистое поле';
  document.querySelectorAll('[data-tool]').forEach((b) => (b.disabled = false));
  setTool('d_line');
  updateSide(); draw();
  markClean();
  setStatus('Рисуйте трассу: щелчки ставят точки, двойной щелчок заканчивает линию');
}

/** Снимок баннера перед штрихом — чтобы «Отменить рисунок» вернул как было. */
function snapshot() {
  st.strokes = (st.strokes || 0) + 1;
  const c = document.createElement('canvas');
  c.width = st.src.width; c.height = st.src.height;
  c.getContext('2d').drawImage(st.src, 0, 0);
  st.undo = c;
}

function undoDraw() {
  if (!st.undo) return;
  st.src.getContext('2d').drawImage(st.undo, 0, 0);
  st.undo = null; st.clicks = []; draw();
}

/** Перо по текущим настройкам; толщина задана в миллиметрах поля. */
function pen() {
  const cg = st.src.getContext('2d');
  cg.strokeStyle = $('dColor').value; cg.fillStyle = $('dColor').value;
  cg.lineWidth = Math.max(1, +$('dWidth').value * st.scale.px_per_mm);
  cg.lineCap = 'round'; cg.lineJoin = 'round';
  return cg;
}

/** Ломаная со скруглением углов заданным радиусом. */
function strokePolyline(pts) {
  if (pts.length < 2) return;
  snapshot();
  const cg = pen();
  const r = Math.max(0, +$('dRadius').value) * st.scale.px_per_mm;
  cg.beginPath(); cg.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    if (r > 0) cg.arcTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r);
    else cg.lineTo(pts[i][0], pts[i][1]);
  }
  cg.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  cg.stroke();
  draw();
}

/** Дуга по трём точкам: начало, точка на дуге, конец. */
function strokeArc3(a, m, b) {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  if (Math.abs(d) < 1e-9) { strokePolyline([a, b]); return; }
  const ua = a[0] * a[0] + a[1] * a[1], um = m[0] * m[0] + m[1] * m[1], ub = b[0] * b[0] + b[1] * b[1];
  const cx = (ua * (m[1] - b[1]) + um * (b[1] - a[1]) + ub * (a[1] - m[1])) / d;
  const cy = (ua * (b[0] - m[0]) + um * (a[0] - b[0]) + ub * (m[0] - a[0])) / d;
  const R = Math.hypot(a[0] - cx, a[1] - cy);
  const ang = (p) => Math.atan2(p[1] - cy, p[0] - cx);
  // дуга идёт через среднюю точку, поэтому направление выбирается по ней
  const sweep = (ang(b) - ang(a) + 2 * Math.PI) % (2 * Math.PI);
  const mid = (ang(m) - ang(a) + 2 * Math.PI) % (2 * Math.PI);
  snapshot();
  const cg = pen();
  cg.beginPath(); cg.arc(cx, cy, R, ang(a), ang(b), mid > sweep);
  cg.stroke();
  draw();
}

/** Прямоугольник или круг: контур или заливка. */
function strokeShape(kind, a, b) {
  snapshot();
  const cg = pen();
  const fill = $('dFill').checked;
  cg.beginPath();
  if (kind === 'd_circle') cg.arc(a[0], a[1], Math.hypot(b[0] - a[0], b[1] - a[1]), 0, 7);
  else cg.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  if (fill) cg.fill(); else cg.stroke();
  draw();
}

/* ---------- предметы полигона ---------- */

function selectObject(id) { st.selObj = id; objList(); objForm(); }

function objList() {
  $('objList').innerHTML = st.objects.length
    ? st.objects.map((o) => `<button class="zoneRow${o.id === st.selObj ? ' on' : ''}" data-id="${o.id}">`
        + `${o.id}${o.fixed ? ' · закреплён' : ''}</button>`).join('')
    : '<div class="val">обведите предмет инструментом выше</div>';
  $('objList').querySelectorAll('.zoneRow').forEach((b) => (b.onclick = () => { selectObject(b.dataset.id); draw(); }));
}

const OBJ_FIELDS = [['X центра', 'center.0'], ['Y центра', 'center.1'], ['Длина', 'size_mm.0'],
  ['Ширина', 'size_mm.1'], ['Высота', 'size_mm.2'], ['Угол, °', 'angle_deg'], ['Масса, г', 'mass_g']];

function objForm() {
  const o = st.objects.find((q) => q.id === st.selObj);
  const box = $('objForm');
  if (!o) { box.innerHTML = ''; return; }
  const rows = OBJ_FIELDS
    .filter(([, path]) => !(o.shape === 'cylinder' && (path === 'size_mm.1' || path === 'angle_deg')))
    .map(([label, path]) => `<div class="row"><label>${label === 'Длина' && o.shape === 'cylinder' ? 'Диаметр' : label}</label>`
      + `<input type="number" step="0.1" data-path="${path}" value="${getPath(o, path)}"></div>`).join('');
  const shapeRow = o.shape === 'wall' ? '' : `<div class="row"><label>Форма</label><select data-key="shape">`
    + `<option value="box"${o.shape === 'box' ? ' selected' : ''}>брусок (куб)</option>`
    + `<option value="cylinder"${o.shape === 'cylinder' ? ' selected' : ''}>цилиндр</option></select></div>`;
  box.innerHTML = `<div class="row"><label>Код</label><input data-key="id" value="${o.id}"></div>` + shapeRow + rows
    + `<div class="row"><label>Закреплён</label><input type="checkbox" data-key="fixed"${o.fixed ? ' checked' : ''}></div>`
    + `<div class="row"><label>Цвет</label><input type="color" data-key="color" value="${o.color || '#ffffff'}"></div>`
    + '<div class="row"><button id="objCopy">Копия рядом</button><button class="danger" id="objDel">Удалить предмет</button></div>';
  box.querySelectorAll('input[data-path]').forEach((inp) => (inp.onchange = () => {
    setPath(o, inp.dataset.path, +inp.value);
    if (o.shape === 'cylinder' && inp.dataset.path === 'size_mm.0') o.size_mm[1] = o.size_mm[0];
    draw();
  }));
  box.querySelectorAll('[data-key]').forEach((inp) => (inp.onchange = () => {
    const k = inp.dataset.key;
    if (k === 'shape') { o.shape = inp.value; if (o.shape === 'cylinder') { o.size_mm[1] = o.size_mm[0]; o.angle_deg = 0; } objForm(); }
    else if (k === 'fixed') { o.fixed = inp.checked; if (o.fixed) o.mass_g = 0; objList(); objForm(); }
    else if (k === 'color') o.color = inp.value;
    else {
      const v = inp.value.trim();
      if (!v || st.objects.some((q) => q !== o && q.id === v)) { inp.value = o.id; return; }
      o.id = v; st.selObj = v; objList();
    }
    draw();
  }));
  $('objDel').onclick = () => { st.objects = st.objects.filter((q) => q !== o); selectObject(null); draw(); };
  $('objCopy').onclick = () => {
    const c = JSON.parse(JSON.stringify(o));
    c.id = window.cargoKit.nextId(st.objects, o.id.replace(/\d+$/, '') || 'P');
    c.center = freeOnField(c, [o.center[0] + o.size_mm[0] + 20, o.center[1]], [1, 0]) || [o.center[0] + o.size_mm[0] + 20, o.center[1]];
    st.objects.push(c); selectObject(c.id); draw();
  };
}

/**
 * Свободное место на поле для предмета o возле точки at [X, Y] мм (dir — куда сначала смотреть): не на других предметах,
 * не за краем поля. @returns [X, Y] или null.
 */
function freeOnField(o, at, dir = null) {
  if (!(st.rect && st.scale)) return at;
  const size = window.fieldImport.rectSizeMm(st.rect, st.scale), cx = size[0] / 2, cy = size[1] / 2;
  const shape = (q, c) => ({ x: c[0] - cx, z: c[1] - cy, yaw: -(q.angle_deg || 0) * Math.PI / 180, L: q.size_mm[0], W: q.size_mm[1], cyl: q.shape === 'cylinder' });
  const p = window.overlap.freeSpot(shape(o, at), st.objects.filter((q) => q !== o).map((q) => shape(q, q.center)),
    { dir, gap: 10, step: 20, maxR: Math.max(...size), hx: cx, hz: cy });
  return p && [p.x + cx, p.z + cy];
}

/* ---------- грузы из списка симулятора: положить на поле как предмет ---------- */
let cargoTypes = [];
async function fillObjCargo() {
  cargoTypes = (await window.sim.cargoTypes()).cargo;
  const sel = $('objCargo'), cur = sel.value;
  const opt = (c) => `<option value="${c.id}">${c.title || c.id} · ${c.shape === 'cylinder' ? 'Ø' + c.size_mm[0] : c.size_mm[0] + '×' + c.size_mm[1]}×${c.size_mm[2]}</option>`;
  // сначала «Куб», «Цилиндр» и свои грузы, затем — грузы заданий тура
  const tour = cargoTypes.filter((c) => c.tour);
  sel.innerHTML = cargoTypes.filter((c) => !c.tour).map(opt).join('')
    + (tour.length ? `<optgroup label="Грузы заданий">${tour.map(opt).join('')}</optgroup>` : '');
  if (cargoTypes.some((c) => c.id === cur)) sel.value = cur;
}
function addCargoObject() {
  const c = cargoTypes.find((q) => q.id === $('objCargo').value);
  if (!c) return;
  if (!(st.rect && st.scale)) { setStatus('Сначала откройте поле или чертёж — предмет кладётся на поле', 'err'); return; }
  const size = window.fieldImport.rectSizeMm(st.rect, st.scale);
  // в середину поля; если место занято — ближайшее свободное (предметы не накладываются друг на друга)
  const spot = freeOnField({ shape: c.shape, size_mm: c.size_mm, angle_deg: 0 }, [size[0] / 2, size[1] / 2]);
  if (!spot) { setStatus('На поле нет свободного места для этого груза', 'err'); return; }
  const o = window.cargoKit.makeObject(c, spot, window.cargoKit.nextId(st.objects, 'GR'));
  st.objects.push(o); selectObject(o.id); draw();
  setStatus(`Груз «${c.title || c.id}» положен на поле как предмет ${o.id}: перетащите его инструментом «Выбрать»`, 'ok');
}
$('objAddCargo').onclick = addCargoObject;
fillObjCargo();
window.sim.onCargoChanged(fillObjCargo);


/* ---------- открыть готовое поле ---------- */

/** Загрузка поля из fields/<id>: баннер уже «1 пиксель = 1 мм», масштаб известен. */
async function openField(id) {
  const info = await window.sim.info();
  const f = await window.sim.readJson(`fields/${id}/field.json`);
  const img = new Image();
  img.src = info.rootUrl + `fields/${id}/${f.texture || 'field.png'}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  st.src = c; st.pdf = null; st.sourceName = f.source || `поле ${id}`;
  reset();
  st.scale = { px_per_mm: 1, mm_per_px: 1 };
  st.rect = { x: 0, y: 0, w: c.width, h: c.height };
  st.zones = JSON.parse(JSON.stringify(f.zones || []));
  st.objects = JSON.parse(JSON.stringify(f.objects || []));
  st.tasks = JSON.parse(JSON.stringify(f.tasks || []));
  st.scaleLines = f.scale || null;
  st.loaded = f;
  $('fId').value = id; $('fTitle').value = f.title || id;
  $('tW').value = f.table && f.table.size_mm ? f.table.size_mm[0] : '';
  $('tH').value = f.table && f.table.size_mm ? f.table.size_mm[1] : '';
  $('wH').value = f.walls ? f.walls.height_mm : 0;
  $('wT').value = (f.walls && f.walls.thickness_mm) || 20;
  $('pageOut').textContent = 'готовое поле';
  document.querySelectorAll('[data-tool]').forEach((b) => (b.disabled = false));
  setTool('pick');
  zoneList(); objList(); taskList(); updateSide(); draw();
  markClean();
  setStatus(`Открыто поле «${f.title || id}»`);
}

/* ---------- задания и критерии ---------- */

function selectTask(n) { st.selTask = n; taskList(); taskForm(); }

function taskList() {
  $('taskList').innerHTML = st.tasks.length
    ? st.tasks.map((t) => `<button class="zoneRow${t.n === st.selTask ? ' on' : ''}" data-n="${t.n}">`
        + `${t.n}. ${t.title || 'без названия'}</button>`).join('')
    : '<div class="val">заданий нет</div>';
  $('taskList').querySelectorAll('.zoneRow').forEach((b) => (b.onclick = () => selectTask(+b.dataset.n)));
}

function addTask() {
  const n = st.tasks.length ? Math.max(...st.tasks.map((t) => t.n)) + 1 : 1;
  st.tasks.push({ n, title: 'Задание ' + n, text: '', time_limit_s: 120, start: {}, score: [] });
  selectTask(n);
}

/** Поле ввода для одного значения критерия: зоны и предметы выбираются списком. */
function argInput(kind, value, onChange) {
  const el = document.createElement(kind === 'zone' || kind === 'cargo' || kind === 'object' ? 'select' : 'input');
  if (el.tagName === 'SELECT') {
    const list = kind === 'zone' ? st.zones.map((z) => z.id) : st.objects.map((o) => o.id);
    el.innerHTML = '<option value="">любой</option>' + list.map((id) => `<option value="${id}">${id}</option>`).join('');
    el.value = value ?? '';
  } else {
    el.type = kind === 'text' ? 'text' : 'number';
    el.value = value ?? '';
    el.placeholder = { mark: 'подпись черты', deg: 'градусы', n: 'число', text: 'текст' }[kind] || '';
  }
  el.onchange = () => onChange(el.tagName === 'SELECT' || kind === 'text' ? el.value : +el.value);
  return el;
}

function taskForm() {
  const t = st.tasks.find((q) => q.n === st.selTask);
  const box = $('taskForm');
  box.innerHTML = '';
  if (!t) return;
  const row = (label, el) => {
    const d = document.createElement('div'); d.className = 'row';
    const l = document.createElement('label'); l.textContent = label;
    d.append(l, el); box.append(d); return el;
  };
  const inp = (val, on, type = 'text') => { const e = document.createElement('input'); e.type = type; e.value = val ?? ''; e.onchange = () => on(type === 'number' ? +e.value : e.value); return e; };
  row('Номер', inp(t.n, (v) => { if (v > 0 && !st.tasks.some((q) => q !== t && q.n === v)) { t.n = v; st.selTask = v; taskList(); } }, 'number'));
  row('Название', inp(t.title, (v) => { t.title = v; taskList(); }));
  const area = document.createElement('textarea');
  area.rows = 3; area.value = t.text || ''; area.onchange = () => (t.text = area.value);
  row('Текст', area);
  row('Время, с', inp(t.time_limit_s, (v) => (t.time_limit_s = v), 'number'));
  const zs = document.createElement('select');
  zs.innerHTML = '<option value="">не задана</option>' + st.zones.map((z) => `<option value="${z.id}">${z.id}</option>`).join('');
  zs.value = (t.start && t.start.zone) || '';
  zs.onchange = () => { t.start = zs.value ? { ...t.start, zone: zs.value } : {}; };
  row('Старт в зоне', zs);
  // курс робота на старте: 0 — вправо по полю, 90 — вверх; пусто — как стоит
  const yaw = inp(t.start && t.start.yaw_deg != null ? t.start.yaw_deg : '', (v) => {
    t.start = t.start || {};
    if (v === '' || Number.isNaN(+v)) delete t.start.yaw_deg; else t.start.yaw_deg = +v;
  });
  yaw.placeholder = 'как стоит'; yaw.title = '0 — вправо по полю, 90 — вверх, 180 — влево';
  row('Курс на старте, °', yaw);
  // жеребьёвка: какие предметы и по каким зонам-положениям расставляет жребий
  const ids = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
  const lot = t.lottery || { objects: [], positions: [] };
  const setLot = () => { if (lot.objects.length || lot.positions.length) t.lottery = lot; else delete t.lottery; };
  const lo = inp(lot.objects.join(', '), (v) => { lot.objects = ids(v); setLot(); });
  lo.placeholder = 'K1, K2, …'; lo.title = 'предметы, которые расставляет жребий';
  row('Жребий: предметы', lo);
  const lp = inp(lot.positions.join(', '), (v) => { lot.positions = ids(v); setLot(); });
  lp.placeholder = 'POS1, POS2, …'; lp.title = 'зоны, по центрам которых встают предметы';
  row('Жребий: зоны', lp);

  const head = document.createElement('b'); head.textContent = `Критерии — ${t.score.reduce((a, c) => a + (+c.points || 0), 0)} балла`;
  box.append(head);
  t.score.forEach((c, i) => {
    const wrap = document.createElement('div'); wrap.className = 'crit';
    const sel = document.createElement('select');
    sel.innerHTML = window.judge.checks.map((k) => `<option value="${k.id}">${k.title}</option>`).join('');
    sel.value = c.check;
    sel.onchange = () => { c.check = sel.value; c.args = {}; taskForm(); };
    wrap.append(sel);
    const meta = window.judge.checks.find((k) => k.id === c.check);
    for (const a of (meta ? meta.args : [])) {
      c.args = c.args || {};
      wrap.append(argInput(a, c.args[a], (v) => { c.args[a] = v; }));
    }
    const pts = document.createElement('input'); pts.type = 'number'; pts.step = '0.5'; pts.value = c.points ?? 1;
    pts.title = 'баллы'; pts.className = 'pts'; pts.onchange = () => { c.points = +pts.value; taskForm(); };
    const inv = document.createElement('label'); inv.className = 'inv';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!c.invert;
    cb.onchange = () => { c.invert = cb.checked; };
    inv.append(cb, document.createTextNode('не'));
    const del = document.createElement('button'); del.className = 'danger'; del.textContent = '✕';
    del.onclick = () => { t.score.splice(i, 1); taskForm(); };
    wrap.append(pts, inv, del);
    box.append(wrap);
  });
  const add = document.createElement('button');
  add.textContent = 'Добавить критерий';
  add.onclick = () => { t.score.push({ points: 1, check: window.judge.checks[0].id, args: {} }); taskForm(); };
  const del = document.createElement('button'); del.className = 'danger'; del.textContent = 'Удалить задание';
  del.onclick = () => { st.tasks = st.tasks.filter((q) => q !== t); selectTask(null); };
  box.append(add, del);
}

/* ---------- запуск ---------- */

$('btnOpenSrc').onclick = () => { if (leaveOk()) openSource(); };
$('btnNew').onclick = () => { if (leaveOk()) newBlank(+$('nW').value, +$('nH').value); };
$('btnAddTask').onclick = addTask;
// вкладки правой колонки: по одному делу за раз
function sideTab(name) {
  document.querySelectorAll('.sideTabs button').forEach((b) => b.classList.toggle('active', b.dataset.side === name));
  document.querySelectorAll('.sidePage').forEach((p) => (p.hidden = p.dataset.side !== name));
}
document.querySelectorAll('.sideTabs button').forEach((b) => (b.onclick = () => sideTab(b.dataset.side)));
// выбран инструмент — показываем вкладку, которой он принадлежит
const TOOL_TAB = { d_line: 'risunok', d_arc: 'risunok', d_rect: 'risunok', d_circle: 'risunok',
  rect: 'razmetka', circle: 'razmetka', rect_rot: 'razmetka', marks: 'razmetka',
  o_wall: 'razmetka', o_box: 'razmetka', o_cylinder: 'razmetka' };
$('openField').onchange = () => {
  const id = $('openField').value;
  if (!id) return;
  if (leaveOk()) openField(id); else $('openField').value = '';
};
(async () => {
  const info = await window.sim.info();
  for (const id of info.fields || []) {
    const o = document.createElement('option'); o.value = id; o.textContent = id;
    $('openField').append(o);
  }
})();
$('btnUndo').onclick = undoDraw;
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { st.clicks = []; draw(); }
  if (e.key === 'Enter' && st.tool === 'd_line' && st.clicks.length > 1) { strokePolyline(st.clicks); st.clicks = []; }
});
$('btnSave').onclick = save;
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('fMm').onchange = () => { if (st.scalePts.length === 2) computeScale(); };
for (const id of ['fId', 'fTitle']) $(id).oninput = updateSide;
$('fPage').onchange = () => { if (st.pdf) renderPdfPage(Math.min(st.pdf.numPages, Math.max(1, +$('fPage').value))); };
window.addEventListener('resize', draw);

// Самопроверка редактора: тот же путь, что проходит пользователь, но без мыши.
/** Доля тёмных пикселей — чтобы самопроверка видела, что на баннере что-то нарисовано. */
function pixelsDark(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 100) n++;
  return n;
}

window.sim.onSelftestField(async () => {
  const info = await window.sim.info();
  if (info.importField) {        // ввоз чертежа организатора без окна
    const [id, title] = info.importField.split('|');
    await openSource();
    $('fId').value = id; $('fTitle').value = title || id;
    updateSide(); draw();
    await save();
    await window.sim.selftestDone({ imported: id, size: $('fieldOut').textContent, status: $('status').textContent });
    return;
  }
  st.selftest = true;            // поля самопроверки не попадают в список полигонов
  const rep = { errors: [] };
  window.addEventListener('error', (e) => rep.errors.push(String(e.message)));
  await openSource();
  rep.source = { name: st.sourceName, pages: st.pdf ? st.pdf.numPages : null,
    src: st.src ? [st.src.width, st.src.height] : null };
  rep.scale = st.scale && +st.scale.px_per_mm.toFixed(3);
  rep.fromPdf = !!(st.scale && st.scale.from_pdf);
  rep.pageSize = $('fieldOut').textContent;
  $('fId').value = 'proverka-importa'; $('fTitle').value = 'Проверка импорта';
  $('wH').value = '100'; $('wT').value = '20';
  updateSide(); draw();
  rep.size = $('fieldOut').textContent;

  // разметка зон: тем же путём, что и мышью
  const [W, H] = window.fieldImport.rectSizeMm(st.rect, st.scale);
  const drag = (a, b) => {
    const r = view.getBoundingClientRect();
    const pt = (m) => { const v = mmToView(m); return { clientX: r.left + v[0], clientY: r.top + v[1], bubbles: true }; };
    view.dispatchEvent(new PointerEvent('pointerdown', pt(a)));
    view.dispatchEvent(new PointerEvent('pointermove', pt(b)));
    view.dispatchEvent(new PointerEvent('pointerup', pt(b)));
  };
  setTool('rect'); drag([0.05 * W, 0.05 * H], [0.25 * W, 0.25 * H]);
  setTool('circle'); drag([0.5 * W, 0.5 * H], [0.6 * W, 0.5 * H]);
  setTool('rect_rot'); drag([0.7 * W, 0.6 * H], [0.9 * W, 0.8 * H]);
  $('mFrom').value = '100'; $('mTo').value = '10'; $('mStep').value = '10';
  setTool('marks'); drag([0.80 * W, 0.05 * H], [0.95 * W, 0.45 * H]);
  rep.zones = st.zones.map((z) => z.kind);
  rep.marks = st.scaleLines && st.scaleLines.marks.length;
  // выбрать круг мышью и сдвинуть его на 50 мм вправо
  setTool('pick');
  const r0 = view.getBoundingClientRect(), c0 = mmToView([0.5 * W, 0.5 * H]), c1 = mmToView([0.5 * W + 50, 0.5 * H]);
  view.dispatchEvent(new PointerEvent('pointerdown', { clientX: r0.left + c0[0], clientY: r0.top + c0[1], bubbles: true }));
  rep.picked = st.sel;
  view.dispatchEvent(new PointerEvent('pointermove', { clientX: r0.left + c1[0], clientY: r0.top + c1[1], bubbles: true }));
  view.dispatchEvent(new PointerEvent('pointerup', { clientX: r0.left + c1[0], clientY: r0.top + c1[1], bubbles: true }));
  const moved = st.zones.find((z) => z.id === rep.picked);
  rep.movedBy = moved && +(moved.center[0] - 0.5 * W).toFixed(1);
  rep.form = $('zoneForm').querySelectorAll('input').length;

  rep.canSave = !$('btnSave').disabled;
  await window.sim.capture('editor_field');
  if (rep.canSave) { await save(); rep.saved = $('status').textContent; }
  rep.walls = { height: +$('wH').value, thickness: +$('wT').value };
  // проверка записанного файла: зоны и шкала должны попасть в разметку
  const txt = await window.sim.readText(`fields/${$('fId').value}/field.json`);
  if (txt) {
    const f = JSON.parse(txt);
    rep.savedZones = (f.zones || []).map((z) => z.id);
    rep.savedMarks = f.scale && f.scale.marks.length;
  }

  // второй путь: поле с нуля — рисование трассы и предметы
  $('nW').value = '2000'; $('nH').value = '1500';
  newBlank(2000, 1500);
  const px = (m) => { const r = view.getBoundingClientRect(); const v = mmToView(m);
    return { clientX: r.left + v[0], clientY: r.top + v[1], bubbles: true }; };
  const click = (m, detail = 1) => view.dispatchEvent(new PointerEvent('pointerdown', { ...px(m), detail }));
  const drag2 = (a, b) => {
    view.dispatchEvent(new PointerEvent('pointerdown', px(a)));
    view.dispatchEvent(new PointerEvent('pointermove', px(b)));
    view.dispatchEvent(new PointerEvent('pointerup', px(b)));
  };
  $('dWidth').value = '50'; $('dRadius').value = '300'; $('dColor').value = '#000000';
  setTool('d_line'); click([200, 200]); click([1800, 200]); click([1800, 1300]); click([1800, 1300], 2);
  setTool('d_arc'); click([200, 400]); click([600, 700]); click([200, 1000]);
  $('dFill').checked = true; setTool('d_rect'); drag2([900, 900], [1100, 1100]);
  rep.drawn = pixelsDark(st.src);
  setTool('o_wall'); drag2([300, 1200], [900, 1200]);
  setTool('o_box'); drag2([1200, 400], [1300, 500]);
  setTool('o_cylinder'); drag2([1500, 900], [1535, 900]);
  rep.objects = st.objects.map((o) => ({ id: o.id, shape: o.shape, fixed: o.fixed, size: o.size_mm }));
  $('fId').value = 'proverka-risovaniya'; $('fTitle').value = 'Проверка рисования';
  updateSide(); draw();
  await window.sim.capture('editor_draw');
  await save();
  const txt2 = await window.sim.readText('fields/proverka-risovaniya/field.json');
  if (txt2) {
    const f = JSON.parse(txt2);
    rep.savedObjects = (f.objects || []).map((o) => o.id);
    rep.savedSize = f.size_mm;
  }
  // третий путь: открыть готовое поле и собрать задание из критериев
  await openField('kegelring-makro');
  rep.opened = { id: $('fId').value, zones: st.zones.length, objects: st.objects.length, tasks: st.tasks.length };
  addTask();
  const t = st.tasks.find((q) => q.n === st.selTask);
  t.title = 'Проверка критериев'; t.time_limit_s = 45;
  t.score.push({ points: 2, check: 'objects_outside_zone_count', args: { zone: 'RING', n: 4 } });
  t.score.push({ points: 1, check: 'robot_crosses_zone', args: { zone: 'RING' }, invert: true });
  taskForm();
  rep.tabs = { pages: document.querySelectorAll('.sidePage').length,
    visible: [...document.querySelectorAll('.sidePage')].filter((p) => !p.hidden).map((p) => p.dataset.side) };
  rep.builder = { tasks: st.tasks.length, criteria: t.score.length,
    rows: $('taskForm').querySelectorAll('.crit').length,
    checksInList: $('taskForm').querySelector('.crit select').options.length };
  sideTab('zadaniya');
  $('fId').value = 'proverka-zadaniy'; $('fTitle').value = 'Проверка заданий';
  updateSide(); draw();
  await window.sim.capture('editor_tasks');
  await save();
  const txt3 = await window.sim.readText('fields/proverka-zadaniy/field.json');
  if (txt3) {
    const f = JSON.parse(txt3);
    rep.savedTasks = (f.tasks || []).map((x) => ({ n: x.n, criteria: (x.score || []).length }));
    rep.savedTour = f.tour;
  }
  await window.sim.selftestDone(rep);
});
