'use strict';
/**
 * Наложение предметов на полу (вид сверху): робот, грузы, предметы полигона.
 * Пока питание выключено, физика не считается — без этих правил груз можно было положить в робота
 * или в другой груз, а при включении питания тела разлетались.
 *
 * Фигура: { x, z, yaw, L, W, cyl } — центр (м, СК сцены three.js), поворот вокруг Y (как rotation.y у меша),
 * L — длина (или диаметр цилиндра) вдоль локальной X, W — ширина вдоль локальной Z.
 * Можно задать смещение центра в локальной СК: ox, oz (габарит робота не симметричен относительно его центра).
 */

const CYL_SIDES = 16;

/** Вершины многоугольника фигуры (выпуклый, по кругу). */
function poly(s) {
  const c = Math.cos(s.yaw || 0), sn = Math.sin(s.yaw || 0);
  const ox = s.ox || 0, oz = s.oz || 0;
  const pts = [];
  if (s.cyl) {
    const r = s.L / 2;
    for (let k = 0; k < CYL_SIDES; k++) { const a = (2 * Math.PI * k) / CYL_SIDES; pts.push([ox + r * Math.cos(a), oz + r * Math.sin(a)]); }
  } else {
    const hl = s.L / 2, hw = s.W / 2;
    pts.push([ox - hl, oz - hw], [ox + hl, oz - hw], [ox + hl, oz + hw], [ox - hl, oz + hw]);
  }
  // поворот как у Object3D.rotation.y: x' = x·cos + z·sin, z' = −x·sin + z·cos
  return pts.map(([x, z]) => [s.x + x * c + z * sn, s.z - x * sn + z * c]);
}

function axes(p) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const nx = -(b[1] - a[1]), nz = b[0] - a[0], l = Math.hypot(nx, nz);
    if (l > 1e-12) out.push([nx / l, nz / l]);
  }
  return out;
}
function project(p, ax) {
  let lo = Infinity, hi = -Infinity;
  for (const v of p) { const d = v[0] * ax[0] + v[1] * ax[1]; if (d < lo) lo = d; if (d > hi) hi = d; }
  return [lo, hi];
}
const center = (p) => p.reduce((a, v) => [a[0] + v[0] / p.length, a[1] + v[1] / p.length], [0, 0]);

/**
 * Пересечение двух фигур (теорема о разделяющей оси).
 * @returns null — не пересекаются (зазор gap учитывается как часть фигур); иначе { dx, dz, depth } —
 *          на сколько сдвинуть фигуру a, чтобы она вышла из b (с зазором gap).
 */
function mtv(a, b, gap = 0) {
  const pa = poly(a), pb = poly(b);
  let best = null;
  for (const ax of axes(pa).concat(axes(pb))) {
    const [a0, a1] = project(pa, ax), [b0, b1] = project(pb, ax);
    const o = Math.min(a1, b1) - Math.max(a0, b0) + gap;
    if (o <= 0) return null;
    if (!best || o < best.depth) best = { ax, depth: o };
  }
  const ca = center(pa), cb = center(pb);
  let [nx, nz] = best.ax;
  if ((ca[0] - cb[0]) * nx + (ca[1] - cb[1]) * nz < 0) { nx = -nx; nz = -nz; }
  return { dx: nx * best.depth, dz: nz * best.depth, depth: best.depth };
}
const overlaps = (a, b, gap = 0) => mtv(a, b, gap) !== null;

/** Удержать фигуру внутри поля: |x| ≤ hx, |z| ≤ hz (по её описанному кругу). */
function clampIn(s, hx, hz) {
  const r = s.cyl ? s.L / 2 : Math.hypot(s.L, s.W) / 2;
  const cx = (s.ox || 0) * Math.cos(s.yaw || 0) + (s.oz || 0) * Math.sin(s.yaw || 0);
  const cz = -(s.ox || 0) * Math.sin(s.yaw || 0) + (s.oz || 0) * Math.cos(s.yaw || 0);
  const lim = (v, c, h) => (h > r ? Math.min(Math.max(v + c, -h + r), h - r) - c : v);
  return { ...s, x: lim(s.x, cx, hx), z: lim(s.z, cz, hz) };
}

/**
 * Свободное место для фигуры s возле желаемого центра: сначала сам центр, затем дальше по направлению dir
 * (единичный [dx, dz]), затем по спирали вокруг. obstacles — фигуры, с которыми нельзя пересекаться.
 * @returns { x, z } или null, если места нет в радиусе maxR.
 */
function freeSpot(s, obstacles, { dir = null, gap = 0.01, hx = Infinity, hz = Infinity, step = 0.02, maxR = 1.5 } = {}) {
  const ok = (x, z) => {
    const t = clampIn({ ...s, x, z }, hx, hz);
    if (Math.abs(t.x - x) > 1e-9 || Math.abs(t.z - z) > 1e-9) return false;
    return !obstacles.some((o) => overlaps(t, o, gap));
  };
  if (ok(s.x, s.z)) return { x: s.x, z: s.z };
  if (dir) for (let d = step; d <= maxR / 2; d += step) if (ok(s.x + dir[0] * d, s.z + dir[1] * d)) return { x: s.x + dir[0] * d, z: s.z + dir[1] * d };
  for (let r = step; r <= maxR; r += step) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n, x = s.x + r * Math.cos(a), z = s.z + r * Math.sin(a);
      if (ok(x, z)) return { x, z };
    }
  }
  return null;
}

/**
 * Толкатель pusher (робот) выталкивает подвижные фигуры movable (грузы) из себя; вытолкнутые грузы толкают
 * друг друга и упираются в неподвижные fixed (стенки) — тогда груз скользит вдоль них.
 * Фигуры в movable меняются на месте (и возвращаются). @returns { shapes, moved, stuck } — moved: индексы сдвинутых грузов,
 * stuck: грузы, которые некуда вытолкнуть (зажаты) — робот должен отступить из них сам (slideOut).
 */
function pushOut(pusher, movable, fixed = [], { gap = 0.002, hx = Infinity, hz = Infinity, iters = 8 } = {}) {
  const moved = new Set();
  for (let it = 0; it < iters; it++) {
    let any = false;
    movable.forEach((m, i) => {
      const solid = [pusher].concat(fixed);
      for (const o of solid) {
        const v = mtv(m, o, gap);
        if (v) { m.x += v.dx; m.z += v.dz; any = true; moved.add(i); }
      }
      movable.forEach((q, j) => {
        if (j <= i) return;
        const v = mtv(m, q, gap);
        if (v) { m.x += v.dx / 2; m.z += v.dz / 2; q.x -= v.dx / 2; q.z -= v.dz / 2; any = true; moved.add(i); moved.add(j); }
      });
      const c = clampIn(m, hx, hz);
      if (c.x !== m.x || c.z !== m.z) { m.x = c.x; m.z = c.z; }
    });
    if (!any) break;
  }
  // груз, которому некуда деться (зажат между роботом и стенкой), остаётся вне стенки, а дальше не пускает робота
  const stuck = [];
  movable.forEach((m, i) => {
    if (fixed.some((o) => overlaps(m, o))) { const t = slideOut(m, fixed, { hx, hz }); m.x = t.x; m.z = t.z; }
    if (overlaps(m, pusher)) stuck.push(i);
  });
  return { shapes: movable, moved: [...moved], stuck };
}

/** Фигура выходит из всех препятствий (скольжение при перетаскивании мышью). */
function slideOut(s, obstacles, { gap = 0.002, hx = Infinity, hz = Infinity, iters = 6 } = {}) {
  let t = { ...s };
  for (let it = 0; it < iters; it++) {
    let any = false;
    for (const o of obstacles) { const v = mtv(t, o, gap); if (v) { t.x += v.dx; t.z += v.dz; any = true; } }
    t = clampIn(t, hx, hz);
    if (!any) break;
  }
  return t;
}

module.exports = { poly, mtv, overlaps, clampIn, freeSpot, pushOut, slideOut };
