'use strict';
/**
 * Импорт полигона из чертежа организатора.
 *
 * Чертёж приходит в PDF или PNG в неизвестном масштабе. Пользователь указывает две точки
 * и расстояние между ними в миллиметрах — дальше всё считается отсюда. Симулятору нужен
 * баннер, в котором один пиксель равен одному миллиметру, поэтому картинка пересчитывается.
 *
 * Модуль без зависимостей: математику можно прогнать тестами без окна и без PDF.
 */

/** Масштаб по двум точкам и известному расстоянию между ними. */
function scaleFromPoints(a, b, mm) {
  const px = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(px > 0) || !(mm > 0)) return null;
  return { px_per_mm: px / mm, mm_per_px: mm / px, distance_px: px };
}

/** Прямоугольник поля из двух углов, в пикселях исходной картинки. */
function normRect(a, b) {
  const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
  return { x, y, w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
}

/** Размер поля в миллиметрах по прямоугольнику и масштабу. */
function rectSizeMm(rect, scale) {
  return [+(rect.w * scale.mm_per_px).toFixed(1), +(rect.h * scale.mm_per_px).toFixed(1)];
}

/**
 * Параметры пересчёта картинки в баннер «1 пиксель = 1 мм».
 * @returns {{sx, sy, sw, sh, dw, dh}} вырезать из исходника (sx, sy, sw, sh) и нарисовать в (dw, dh)
 */
function bannerTransform(rect, scale) {
  const [wmm, hmm] = rectSizeMm(rect, scale);
  return { sx: rect.x, sy: rect.y, sw: rect.w, sh: rect.h, dw: Math.round(wmm), dh: Math.round(hmm) };
}

/** Заготовка разметки поля: в неё редактор потом добавляет зоны и задания. */
function newField(id, title, sizeMm, source) {
  return {
    units: 'mm',
    origin: 'левый верхний угол баннера, ось X вправо, ось Y вниз',
    size_mm: sizeMm,
    texture: 'field.png',
    texture_px_per_mm: 1.0,
    line_width_mm: 30,
    id,
    title,
    short_title: title,
    description: '',
    source: source || '',
    zones: [],
    tour: null,
    tasks: [],
  };
}

/** Проверка разметки перед сохранением: чего не хватает, чтобы поле работало. */
function validateField(f) {
  const errors = [], warnings = [];
  if (!f.id || !/^[a-z0-9][a-z0-9-]*$/.test(f.id)) errors.push('Имя папки: латиница, цифры и дефис');
  if (!f.title) errors.push('Нужно название поля');
  if (!Array.isArray(f.size_mm) || f.size_mm.some((v) => !(v > 0))) errors.push('Размер поля не задан');
  else if (f.size_mm[0] > 6000 || f.size_mm[1] > 6000) warnings.push('Поле больше 6 м — проверьте масштаб');
  if (!(f.zones || []).length) warnings.push('Зоны не размечены: поле подойдёт для езды, но не для заданий');
  return { ok: errors.length === 0, errors, warnings };
}

/* ---------- зоны ---------- */

const r1 = (v) => Math.round(v * 10) / 10;

/** Точка чертежа (пиксели) → точка поля (мм от левого верхнего угла баннера). */
function srcToMm(p, rect, scale) {
  return [r1((p[0] - rect.x) * scale.mm_per_px), r1((p[1] - rect.y) * scale.mm_per_px)];
}

/** Точка поля (мм) → точка чертежа (пиксели). */
function mmToSrc(p, rect, scale) {
  return [rect.x + p[0] * scale.px_per_mm, rect.y + p[1] * scale.px_per_mm];
}

/** Свободный идентификатор зоны: Z1, Z2, … */
function nextZoneId(zones, prefix = 'Z') {
  const used = new Set((zones || []).map((z) => z.id));
  for (let i = 1; ; i++) if (!used.has(prefix + i)) return prefix + i;
}

/**
 * Зона по двум точкам в миллиметрах. Виды совпадают с теми, что читает судья:
 * rect — ось-ориентированный прямоугольник (a и b — противоположные углы);
 * circle — круг (a — центр, b — точка на окружности);
 * rect_rot — повёрнутый прямоугольник (угол задаётся потом числом).
 */
function makeZone(kind, a, b, id) {
  if (kind === 'rect') {
    const r = normRect(a, b);
    return { id, kind: 'rect', rect: [r1(r.x), r1(r.y), r1(r.w), r1(r.h)] };
  }
  if (kind === 'circle') {
    return { id, kind: 'circle', center: [r1(a[0]), r1(a[1])], r: r1(Math.hypot(b[0] - a[0], b[1] - a[1])) };
  }
  if (kind === 'rect_rot') {
    const r = normRect(a, b);
    return { id, kind: 'rect_outline_rotated', center: [r1(r.x + r.w / 2), r1(r.y + r.h / 2)],
      length_mm: r1(r.w), width_mm: r1(r.h), angle_deg: 0 };
  }
  throw new Error('неизвестный вид зоны: ' + kind);
}

/** Углы повёрнутого прямоугольника (мм). */
function rotRectPts(z) {
  const t = (z.angle_deg || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const hx = z.length_mm / 2, hy = z.width_mm / 2;
  return [[hx, hy], [hx, -hy], [-hx, -hy], [-hx, hy]]
    .map(([x, y]) => [z.center[0] + x * c - y * s, z.center[1] + x * s + y * c]);
}

/** Точка внутри зоны — для выбора зоны мышью. */
function zoneHit(z, p) {
  if (z.kind === 'circle') return Math.hypot(p[0] - z.center[0], p[1] - z.center[1]) <= z.r;
  if (z.kind === 'rect_outline_rotated') {
    const t = -(z.angle_deg || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    const dx = p[0] - z.center[0], dy = p[1] - z.center[1];
    return Math.abs(dx * c - dy * s) <= z.length_mm / 2 && Math.abs(dx * s + dy * c) <= z.width_mm / 2;
  }
  if (z.rect) {
    const [x, y, w, h] = z.rect;
    return p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h;
  }
  return false;
}

/** Сдвиг зоны на (dx, dy) мм — возвращает новую зону. */
function moveZone(z, dx, dy) {
  if (z.rect) return { ...z, rect: [r1(z.rect[0] + dx), r1(z.rect[1] + dy), z.rect[2], z.rect[3]] };
  if (z.center) return { ...z, center: [r1(z.center[0] + dx), r1(z.center[1] + dy)] };
  return z;
}

/**
 * Шкала подписанных черт: прямоугольник охватывает шкалу, первая черта на верхней стороне
 * со значением from, последняя на нижней со значением to, между ними шаг step.
 */
function makeScale(a, b, from, to, step) {
  const r = normRect(a, b);
  if (!(step > 0) || from === to) return null;
  const n = Math.round(Math.abs(to - from) / step);
  if (!(n > 0) || n > 500) return null;
  const dir = to > from ? 1 : -1;
  const marks = [];
  for (let i = 0; i <= n; i++) {
    const v = from + dir * i * step;
    marks.push({ value: r1(v), y: r1(r.y + (r.h * i) / n) });
  }
  return { id: 'SCALE', kind: 'scale_lines', x_range: [r1(r.x), r1(r.x + r.w)], marks, minor_step_mm: r1(step) };
}

/* ---------- предметы полигона ---------- */

/**
 * Предмет по двум точкам в миллиметрах.
 * wall — стенка вдоль отрезка a→b (закреплена), box — куб по прямоугольнику,
 * cylinder — цилиндр с центром в a и радиусом до b. Высота и масса правятся числами.
 */
function makeObject(kind, a, b, id) {
  const base = { id, center: [0, 0], angle_deg: 0, fixed: false, mass_g: 100, friction: 0.5 };
  if (kind === 'wall') {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { ...base, shape: 'box', center: [r1((a[0] + b[0]) / 2), r1((a[1] + b[1]) / 2)],
      size_mm: [r1(len), 20, 100], angle_deg: r1(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI),
      fixed: true, mass_g: 0, color: '#8a8f98' };
  }
  if (kind === 'box') {
    const r = normRect(a, b);
    return { ...base, shape: 'box', center: [r1(r.x + r.w / 2), r1(r.y + r.h / 2)],
      size_mm: [r1(r.w), r1(r.h), 100], color: '#e0a060' };
  }
  if (kind === 'cylinder') {
    const d = 2 * Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { ...base, shape: 'cylinder', center: [r1(a[0]), r1(a[1])],
      size_mm: [r1(d), r1(d), 120], mass_g: 50, friction: 0.4, color: '#ffffff' };
  }
  throw new Error('неизвестный вид предмета: ' + kind);
}

/** След предмета на поле — в том же виде, что зона: для выбора мышью и отрисовки. */
function objectFootprint(o) {
  if (o.shape === 'cylinder') return { kind: 'circle', center: o.center, r: o.size_mm[0] / 2 };
  return { kind: 'rect_outline_rotated', center: o.center,
    length_mm: o.size_mm[0], width_mm: o.size_mm[1], angle_deg: o.angle_deg || 0 };
}

module.exports = {
  scaleFromPoints, normRect, rectSizeMm, bannerTransform, newField, validateField,
  srcToMm, mmToSrc, nextZoneId, makeZone, rotRectPts, zoneHit, moveZone, makeScale,
  makeObject, objectFootprint,
};
