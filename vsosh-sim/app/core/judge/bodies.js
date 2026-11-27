'use strict';
/**
 * Проекции робота и грузов на полигон — из состояния симуляции в СК полигона (мм).
 *
 * Сцена: метры, оси X и Z в плоскости пола, Y вверх; робот в позе (x, z, yaw).
 * Полигон: миллиметры, начало в левом верхнем углу баннера, X вправо, Y вниз.
 *   X_поля = x_сцены * 1000 + ширина/2;  Y_поля = z_сцены * 1000 + высота/2.
 *
 * Проекция робота — выпуклая оболочка корпуса и проволоки: по правилам тура жюри проверяет
 * проекцию робота планшетом, поставленным вертикально, то есть учитывается всё, что выступает.
 */

const G = require('./geom2d.js');

/** Точка сцены (м) → точка полигона (мм). */
function toField(field, x, z) {
  return [x * 1000 + field.size_mm[0] / 2, z * 1000 + field.size_mm[1] / 2];
}

/** Точка полигона (мм) → точка сцены (м) { x, z }. */
function toScene(field, X, Y) {
  return { x: (X - field.size_mm[0] / 2) / 1000, z: (Y - field.size_mm[1] / 2) / 1000 };
}

/** Углы корпуса робота в СК полигона. */
function chassisCorners(field, geometry, x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const hx = geometry.length_mm / 2000, hy = geometry.width_mm / 2000;
  return [[hx, hy], [hx, -hy], [-hx, -hy], [-hx, hy]].map(([fx, fy]) => {
    const lx = fx, lz = -fy;                       // робот: X вперёд, Y влево → сцена
    return toField(field, x + c * lx + s * lz, z - s * lx + c * lz);
  });
}

/**
 * Проекция робота: корпус плюс проволока (если передана).
 * @param wireScene — результат World.wireScenePoints(): [{ r, pts: [{x,y,z}] }] в метрах.
 */
function robotFootprint(field, geometry, pose, wireScene = []) {
  const pts = chassisCorners(field, geometry, pose.x, pose.z, pose.yaw);
  for (const w of wireScene) {
    const rmm = (w.r || 0) * 1000;
    for (const p of w.pts) {
      const [X, Y] = toField(field, p.x, p.z);
      // толщина проволоки учитывается квадратом вокруг точки оси — оценка сверху, безопасная для судьи
      pts.push([X - rmm, Y - rmm], [X + rmm, Y - rmm], [X + rmm, Y + rmm], [X - rmm, Y + rmm]);
    }
  }
  return G.convexHull(pts);
}

/** Поворот вектора кватернионом [x, y, z, w]. */
function qrot(q, v) {
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0]);
  return [v[0] + qw * tx + qy * tz - qz * ty, v[1] + qw * ty + qz * tx - qx * tz, v[2] + qw * tz + qx * ty - qy * tx];
}

/**
 * Груз из World.cargoState(): проекция на полигон и высоты.
 * @returns {{id, poly, y_min_mm, y_max_mm, center:[X,Y]}}
 */
function cargoBody(field, entry, preset) {
  const [L, W, H] = preset.size_mm;
  const corners = [];
  if (preset.shape === 'cylinder') {
    // цилиндр — 24 точки по окружности сверху и снизу (ось — вертикаль тела)
    for (let k = 0; k < 24; k++) for (const sz of [-0.5, 0.5]) {
      const a = k * Math.PI / 12;
      corners.push(qrot(entry.q, [L / 2 * Math.cos(a) / 1000, H * sz / 1000, L / 2 * Math.sin(a) / 1000]));
    }
  } else {
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5])
      corners.push(qrot(entry.q, [L * sx / 1000, H * sz / 1000, W * sy / 1000]));
  }
  const world = corners.map((c) => [entry.p[0] + c[0], entry.p[1] + c[1], entry.p[2] + c[2]]);
  const poly = G.convexHull(world.map((w) => toField(field, w[0], w[2])));
  const ys = world.map((w) => w[1] * 1000);
  return {
    id: entry.id, poly,
    y_min_mm: Math.min(...ys), y_max_mm: Math.max(...ys),
    center: toField(field, entry.p[0], entry.p[2]),
  };
}

/** Все грузы: cargoState() + карта id → пресет. */
function cargoBodies(field, cargoState, presets) {
  return cargoState.map((e) => cargoBody(field, e, presets[e.id] || presets.default));
}

/** Робот касается груза: проекции перекрываются (оценка сверху — жюри проверяет касание). */
function robotTouches(robotPoly, body) { return G.polyHitsPoly(robotPoly, body.poly); }

module.exports = { toField, toScene, chassisCorners, robotFootprint, cargoBody, cargoBodies, robotTouches };
