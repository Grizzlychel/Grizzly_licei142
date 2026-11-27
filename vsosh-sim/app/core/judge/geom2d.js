'use strict';
/**
 * Плоская геометрия судейства практического тура.
 *
 * Все координаты — в СК полигона: миллиметры, начало в левом верхнем углу баннера,
 * X вправо, Y вниз (как в fields/<id>/field.json). Проекция тела на полигон — выпуклый
 * многоугольник (массив точек [x, y] против часовой стрелки не требуется, порядок любой
 * для выпуклых оболочек, строимся через convexHull).
 *
 * Правила тура оперируют тремя отношениями проекции и зоны:
 *   inside    — проекция целиком внутри зоны («груз целиком внутри жёлтого квадрата»);
 *   crosses   — проекция пересекает зону, то есть имеет с ней общие точки
 *               («проекция пересекает круг», «проекция пересекает черту»);
 *   beyond    — проекция целиком по одну сторону от прямой («целиком за чертой 70»).
 *
 * Зона задаётся объектом: { kind: 'rect', rect: [x, y, w, h] } — ось-ориентированный
 * прямоугольник; { kind: 'circle', center: [x, y], r } — круг; { kind: 'poly', pts }.
 * Для зон поля используется zoneShape(): он понимает разметку field.json.
 */

const EPS = 1e-9;

/* ---------- базовые операции ---------- */

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Выпуклая оболочка набора точек (обход Эндрю). Возвращает вершины против часовой стрелки. */
function convexHull(pts) {
  const p = pts.slice().sort((u, v) => (u[0] - v[0]) || (u[1] - v[1]));
  if (p.length < 3) return p;
  const half = (src) => {
    const h = [];
    for (const q of src) {
      while (h.length >= 2 && cross(sub(h[h.length - 1], h[h.length - 2]), sub(q, h[h.length - 2])) <= EPS) h.pop();
      h.push(q);
    }
    return h;
  };
  const lower = half(p), upper = half(p.slice().reverse());
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Прямоугольник с поворотом: центр, длина вдоль angle_deg, ширина поперёк. */
function rectPoly(center, len, wid, angleDeg = 0) {
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const hx = len / 2, hy = wid / 2;
  return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]]
    .map(([u, v]) => [center[0] + u * c - v * s, center[1] + u * s + v * c]);
}

/** Ось-ориентированный прямоугольник [x, y, w, h] (левый верхний угол) → многоугольник. */
function aabbPoly([x, y, w, h]) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }

/** Точка внутри выпуклого многоугольника (с границей). */
function pointInPoly(pt, poly) {
  let neg = false, pos = false;
  for (let i = 0; i < poly.length; i++) {
    const d = cross(sub(poly[(i + 1) % poly.length], poly[i]), sub(pt, poly[i]));
    if (d < -EPS) neg = true; else if (d > EPS) pos = true;
    if (neg && pos) return false;
  }
  return true;
}

/** Пересечение отрезков (с касанием). */
function segIntersect(a, b, c, d) {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  const on = (p, q, r) => Math.abs(cross(sub(q, p), sub(r, p))) <= EPS &&
    Math.min(p[0], q[0]) - EPS <= r[0] && r[0] <= Math.max(p[0], q[0]) + EPS &&
    Math.min(p[1], q[1]) - EPS <= r[1] && r[1] <= Math.max(p[1], q[1]) + EPS;
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

/** Расстояние от точки до отрезка. */
function distPointSeg(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy;
  if (L2 < EPS) return dist(p, a);
  let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

/* ---------- отношения многоугольника и зоны ---------- */

function polyInPoly(poly, zone) { return poly.every((p) => pointInPoly(p, zone)); }

function polyHitsPoly(poly, zone) {
  if (poly.some((p) => pointInPoly(p, zone))) return true;
  if (zone.some((p) => pointInPoly(p, poly))) return true;
  for (let i = 0; i < poly.length; i++)
    for (let j = 0; j < zone.length; j++)
      if (segIntersect(poly[i], poly[(i + 1) % poly.length], zone[j], zone[(j + 1) % zone.length])) return true;
  return false;
}

/** Многоугольники пересекаются или между ними не больше tol (мм). */
function polyNear(a, b, tol = 0) {
  if (polyHitsPoly(a, b)) return true;
  const near = (p, q) => q.some((_, j) => distPointSeg(p, q[j], q[(j + 1) % q.length]) <= tol);
  return a.some((p) => near(p, b)) || b.some((p) => near(p, a));
}

function polyInCircle(poly, c, r) { return poly.every((p) => dist(p, c) <= r + EPS); }

function polyHitsCircle(poly, c, r) {
  if (poly.some((p) => dist(p, c) <= r + EPS)) return true;
  if (pointInPoly(c, poly)) return true;
  for (let i = 0; i < poly.length; i++)
    if (distPointSeg(c, poly[i], poly[(i + 1) % poly.length]) <= r + EPS) return true;
  return false;
}

/** Зона из разметки field.json → описание для inside/crosses. */
function zoneShape(z) {
  if (z.kind === 'circle_outline') return { kind: 'circle', center: z.center, r: z.r_stroke_center ?? z.r_outer };
  if (z.kind === 'circle') return { kind: 'circle', center: z.center, r: z.r };
  if (z.kind === 'square_outline' || z.kind === 'field_green' || z.rect) return { kind: 'poly', pts: aabbPoly(z.rect) };
  if (z.kind === 'rect_outline_rotated') return { kind: 'poly', pts: rectPoly(z.center, z.length_mm, z.width_mm, z.angle_deg) };
  throw new Error(`неизвестный тип зоны: ${z.kind} (${z.id})`);
}

/** Проекция целиком внутри зоны. */
function inside(poly, shape) {
  return shape.kind === 'circle' ? polyInCircle(poly, shape.center, shape.r) : polyInPoly(poly, shape.pts);
}

/** Проекция имеет с зоной общие точки. */
function crosses(poly, shape) {
  return shape.kind === 'circle' ? polyHitsCircle(poly, shape.center, shape.r) : polyHitsPoly(poly, shape.pts);
}

/* ---------- черты дня 1 ---------- */

/**
 * Положение проекции относительно горизонтальной черты y = Y.
 * @returns {{crosses:boolean, beyond:boolean, near:boolean}} beyond — целиком выше черты
 *          (меньшие Y: дальше от стартовой стороны, так как зоны старта внизу баннера).
 */
function vsLine(poly, Y, halfWidth = 0) {
  const ys = poly.map((p) => p[1]);
  return {
    crosses: Math.min(...ys) <= Y + halfWidth + EPS && Math.max(...ys) >= Y - halfWidth - EPS,
    beyond: Math.max(...ys) < Y - halfWidth - EPS,
    before: Math.min(...ys) > Y + halfWidth + EPS,
  };
}

/** Y черты с подписью v (см) по формуле поля дня 1. */
function markY(field, v) {
  const m = (field.scale.marks || []).find((q) => q.value === v);
  if (m) return m.y;
  return 1100 - 10 * v;     // формула из field.json
}

module.exports = { convexHull, aabbPoly, pointInPoly, distPointSeg, polyHitsPoly, polyNear, polyInCircle, zoneShape, inside, crosses, vsLine, markY, dist };
