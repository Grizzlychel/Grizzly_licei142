'use strict';
/**
 * World — объекты полигона на физическом движке Rapier (столкновения, толкание грузов) и лучи для датчиков.
 *
 * Координаты сцены, м: x вправо, y вверх, z вниз по полю (как в three.js).
 * Робот — кинематическое тело: его движение задаёт RobotSim, грузы он толкает, но обратного действия
 * грузов на робота пока нет (груз 100 г против робота 0,4 кг — допустимое упрощение, отмечено в docs).
 * Вал каждого сервопривода (с качалкой, хватом, проволокой) — отдельное кинематическое тело:
 * его поза = поза робота × крепление × угол вала.
 */
const RAPIER = require('@dimforge/rapier3d-compat');
const W = require('./geom/wire.js');
const { resolveTable } = require('./field-table.js');
const { servoUnits, attachedPoints } = require('./servos.js');

/** Точка полигона (мм от левого верхнего угла баннера) → точка сцены (м). */
function toScene(field, c) {
  const [W, H] = field.size_mm;
  return { x: c[0] / 1000 - W / 2000, z: c[1] / 1000 - H / 2000 };
}

let ready = null;
function init() { if (!ready) ready = RAPIER.init(); return ready; }

const quatY = (yaw) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
// робот (X вперёд, Y влево, Z вверх, мм) → локальные координаты three/Rapier (м): (x, z, −y)
const r2l = (p) => ({ x: p[0] / 1000, y: p[2] / 1000, z: -p[1] / 1000 });

/** Кватернион из матрицы 3×3 (столбцы ex, ey, ez). */
function quatFromBasis(ex, ey, ez) {
  const m00 = ex.x, m10 = ex.y, m20 = ex.z, m01 = ey.x, m11 = ey.y, m21 = ey.z, m02 = ez.x, m12 = ez.y, m22 = ez.z;
  const tr = m00 + m11 + m22; let x, y, z, w;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = s / 4; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = s / 4; y = (m01 + m10) / s; z = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = s / 4; z = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = s / 4; }
  return { x, y, z, w };
}
function qmul(a, b) {
  return { w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w };
}
function qrot(q, v) {
  const { x, y, z, w } = q, ix = w * v.x + y * v.z - z * v.y, iy = w * v.y + z * v.x - x * v.z, iz = w * v.z + x * v.y - y * v.x, iw = -x * v.x - y * v.y - z * v.z;
  return { x: ix * w + iw * -x + iy * -z - iz * -y, y: iy * w + iw * -y + iz * -x - ix * -z, z: iz * w + iw * -z + ix * -y - iy * -x };
}

class World {
  /** Перед созданием: await World.init(). */
  static init() { return init(); }

  constructor(prof, fieldSizeMm, field = null) {
    this.prof = prof;
    this.w = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.w.timestep = 0.002;
    // пол — стол полигона и пространство вокруг; бортики, если они заданы в разметке
    const t = resolveTable(field || { size_mm: fieldSizeMm });
    const [Wm, Hm] = t.table_mm.map((v) => v / 1000);
    this.floor = this.w.createCollider(RAPIER.ColliderDesc.cuboid(Wm / 2 + 1, 0.01, Hm / 2 + 1).setTranslation(0, -0.01, 0).setFriction(0.5));
    this.walls = [];
    for (const p of (t.walls ? t.walls.parts : [])) {
      this.walls.push(this.w.createCollider(RAPIER.ColliderDesc
        .cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
        .setTranslation(p.center[0], p.center[1], p.center[2]).setFriction(0.4)));
    }
    this._placed = false;
    this.cargo = new Map();
    this.objects = new Map();
    this.setObjects(field);
    this._buildRobot();
  }

  /** Поле сменили: пересобрать пол и бортики под новый стол. */
  setTable(field) {
    for (const c of this.walls || []) this.w.removeCollider(c, false);
    this.walls = [];
    const t = resolveTable(field);
    const [Wm, Hm] = t.table_mm.map((v) => v / 1000);
    this.w.removeCollider(this.floor, false);
    this.floor = this.w.createCollider(RAPIER.ColliderDesc.cuboid(Wm / 2 + 1, 0.01, Hm / 2 + 1).setTranslation(0, -0.01, 0).setFriction(0.5));
    for (const p of (t.walls ? t.walls.parts : [])) {
      this.walls.push(this.w.createCollider(RAPIER.ColliderDesc
        .cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
        .setTranslation(p.center[0], p.center[1], p.center[2]).setFriction(0.4)));
    }
    this.setObjects(field);
  }

  /**
   * Предметы полигона из разметки: стенки, кубы, цилиндры.
   * Закреплённые стоят намертво, свободные можно сбить и толкнуть.
   */
  setObjects(field) {
    for (const [, o] of this.objects || []) this.w.removeRigidBody(o.body);
    this.objects = new Map();
    for (const o of (field && field.objects) || []) {
      const pos = toScene(field, o.center);
      this.objects.set(o.id, { body: this._solid(o, pos, (o.angle_deg || 0) * Math.PI / 180), spec: o });
    }
  }

  /**
   * Вернуть предметы на места из разметки; centers — новые центры (мм) для тех, кого
   * переставил жребий. Заодно поднимает сбитое: новая жеребьёвка — чистое поле.
   */
  placeObjects(field, centers = {}) {
    this.setObjects({ ...field, objects: (field.objects || []).map((o) => (centers[o.id] ? { ...o, center: centers[o.id] } : o)) });
  }

  /** Тело предмета или груза: форма, масса, трение и признак закреплённости. */
  _solid(spec, pos, yaw) {
    const [L, Wd, H] = spec.size_mm.map((v) => v / 1000);
    const desc = spec.fixed
      ? RAPIER.RigidBodyDesc.fixed()
      : RAPIER.RigidBodyDesc.dynamic().setCanSleep(true);
    const body = this.w.createRigidBody(desc.setTranslation(pos.x, H / 2 + 0.0005, pos.z).setRotation(quatY(yaw)));
    const col = spec.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(H / 2, L / 2) : RAPIER.ColliderDesc.cuboid(L / 2, H / 2, Wd / 2);
    this.w.createCollider(col.setMass(Math.max(spec.mass_g || 0, 1) / 1000).setFriction(spec.friction ?? 0.5), body);
    return body;
  }

  /** Положения предметов для сцены. */
  objectState() {
    const out = [];
    for (const [id, o] of this.objects) { const t = o.body.translation(), r = o.body.rotation(); out.push({ id, p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }); }
    return out;
  }

  _buildRobot() {
    const g = this.prof.geometry;
    this.robotBody = this.w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    // корпус: от низа нижней плиты (23,7 мм) до 65 мм; плиты 200 × 196,6 мм (STEP)
    // размеры корпуса и колёс — из профиля; значения по умолчанию соответствуют прежнему роботу
    const zb = g.model_step_transform.z_offset_mm / 1000, zt = (g.body_top_mm ?? 65) / 1000;
    const hy = (g.body_width_mm ?? 196.6) / 2000;
    this.w.createCollider(RAPIER.ColliderDesc.cuboid(g.length_mm / 2000, (zt - zb) / 2, hy).setTranslation(0, (zt + zb) / 2, 0).setFriction(0.4), this.robotBody);
    // колёса: цилиндры с осями вдоль Y робота
    const r = g.wheels.diameter_mm / 2000, hw = (g.wheels.width_mm ?? 40.5) / 2000, ax = g.wheels.axle_x_mm / 1000, cy = g.wheels.center_y_mm / 1000;
    const qWheel = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };   // ось цилиндра Y → Z
    for (const s of [1, -1]) {
      this.w.createCollider(RAPIER.ColliderDesc.cylinder(hw, r).setTranslation(ax, r, -s * cy).setRotation(qWheel).setFriction(0.8), this.robotBody);
    }
    // Сервоприводы (app/core/servos.js). Корпус и крепление неподвижны относительно робота — коллайдеры
    // на теле робота; коробки заданы в СК качалки при нейтральном угле (assembly.collision_boxes_mm),
    // без них — паспортный габарит body_mm под качалкой.
    const Mn = require('./geom/mounts.js');
    const toL = (v) => ({ x: v[0], y: v[2], z: -v[1] });
    this.units = servoUnits(this.prof);
    for (const u of this.units) {
      const R = Mn.rotMatrix(u.mount.rotation_deg);
      const qb = quatFromBasis(toL(R[0]), toL(R[1]), toL(R[2]));
      const boxes = (u.assembly && u.assembly.collision_boxes_mm) || [{ center: [-10, 0, -u.spec.body_mm[2] / 2 - 4], size: u.spec.body_mm }];
      for (const b of boxes) {
        const c = r2l(Mn.toRobot(u.mount, b.center));
        this.w.createCollider(RAPIER.ColliderDesc.cuboid(...b.size.map((v) => v / 2000))
          .setTranslation(c.x, c.y, c.z).setRotation(qb).setFriction(0.4), this.robotBody);
      }
    }
    // держатели датчиков, опора с перекладиной (box_mm в своей СК) и скользящие опоры (коробки в СК робота) — тоже
    // часть робота: о них задевает груз
    for (const [id, m] of Object.entries(this.prof.mounts.items)) {
      if (/^servo/.test(id) || !m.box_mm) continue;
      const R = Mn.rotMatrix(m.rotation_deg), c = r2l(Mn.toRobot(m, m.box_mm.center));
      this.w.createCollider(RAPIER.ColliderDesc.cuboid(...m.box_mm.size.map((v) => v / 2000))
        .setTranslation(c.x, c.y, c.z).setRotation(quatFromBasis(toL(R[0]), toL(R[1]), toL(R[2]))).setFriction(0.4), this.robotBody);
    }
    for (const sp of g.supports || []) {
      for (const b of sp.boxes_mm || []) {
        const c = r2l(b.min.map((v, i) => (v + b.max[i]) / 2));
        this.w.createCollider(RAPIER.ColliderDesc.cuboid(...b.min.map((v, i) => (b.max[i] - v) / 2000))
          .setTranslation(c.x, c.y, c.z).setFriction(0.1), this.robotBody);
      }
    }
    this.robotColliders = new Set();
    for (let i = 0; i < this.robotBody.numColliders(); i++) this.robotColliders.add(this.robotBody.collider(i).handle);
    // вал каждого сервопривода — отдельное кинематическое тело: качалка, хват, проволока поворачиваются с ним
    this.servoColliders = new Set();
    this.wireColliders = [];
    this.wireDefs = [];
    for (const u of this.units) {
      u.body = this.w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      const horn = u.assembly && u.assembly.horn_mm;
      if (horn) {
        // диск качалки: цилиндр вдоль Z качалки (ось Rapier Y → Z качалки = поворот на +90° вокруг X)
        const rd = horn.disk_diameter / 2000, hd = horn.disk_thickness / 2000;
        const col = this.w.createCollider(RAPIER.ColliderDesc.cylinder(hd, rd).setTranslation(0, 0, -hd)
          .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }).setFriction(0.3), u.body);
        this.servoColliders.add(col.handle);
      }
      // жёсткий хват (assembly.grip): капсулы в СК качалки
      u.gripCaps = (u.assembly && u.assembly.grip && u.assembly.grip.capsules) || [];
      for (const c of u.gripCaps) {
        const col = this._capsule(u.body, c.a, c.b, c.diameter_mm / 2000, 0.4);
        if (col) this.servoColliders.add(col.handle);
      }
    }
  }

  /** Капсула a → b (мм, СК качалки) на теле вала. */
  _capsule(body, a, b, rad, fr) {
    const mid = { x: (a[0] + b[0]) / 2000, y: (a[1] + b[1]) / 2000, z: (a[2] + b[2]) / 2000 };
    const d = { x: (b[0] - a[0]) / 1000, y: (b[1] - a[1]) / 1000, z: (b[2] - a[2]) / 1000 };
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1e-6) return null;
    // капсула Rapier вдоль Y: поворот Y → d
    const u = { x: d.x / len, y: d.y / len, z: d.z / len };
    const c = { x: u.z, y: 0, z: -u.x };                // ось = Y × u
    const sn = Math.hypot(c.x, c.z), cs = u.y;
    const half = Math.atan2(sn, cs) / 2;
    const q = sn < 1e-9 ? (cs > 0 ? { x: 0, y: 0, z: 0, w: 1 } : { x: 1, y: 0, z: 0, w: 0 })
      : { x: c.x / sn * Math.sin(half), y: 0, z: c.z / sn * Math.sin(half), w: Math.cos(half) };
    return this.w.createCollider(RAPIER.ColliderDesc.capsule(len / 2, rad).setTranslation(mid.x, mid.y, mid.z).setRotation(q).setFriction(fr), body);
  }

  /** Проволока на валу первого сервопривода: капсулы по участкам ломаной (СК качалки). */
  setWires(wireSet) {
    for (const c of this.wireColliders) { this.servoColliders.delete(c.handle); this.w.removeCollider(c, false); }
    this.wireColliders = [];
    this.wireDefs = (wireSet && wireSet.wires) || [];
    const body = this.units[0] && this.units[0].body;
    if (!body) return;
    const capsule = (a, b, rad, fr) => {
      const col = this._capsule(body, a, b, rad, fr);
      if (col) { this.wireColliders.push(col); this.servoColliders.add(col.handle); }
    };
    for (const wd of this.wireDefs) {
      const w = W.buildWire(wd), P = w.points;
      for (let i = 0; i < P.length - 1; i++) capsule(P[i], P[i + 1], wd.diameter_mm / 2000, 0.3);
      if (w.tip_end) capsule(w.tip, w.tip_end, wd.tip.diameter_mm / 2000, 0.4);   // насадка
    }
  }

  /**
   * Поза робота и углы сервоприводов → кинематические тела.
   * angles — угол или массив углов по списку servoUnits(prof).
   * Хват и проволока заданы в СК качалки (X — рычаг, Y влево, Z — ось вала); в Rapier переводятся так же, как СК робота.
   */
  setRobotPose(x, z, yaw, angles, teleport = false) {
    // первая установка и перенос мышью — мгновенно (без «пролёта» сквозь грузы); иначе — движение, толкающее грузы
    const jump = teleport || !this._placed; this._placed = true;
    const q = quatY(yaw);
    if (jump) { this.robotBody.setTranslation({ x, y: 0, z }, true); this.robotBody.setRotation(q, true); }
    this.robotBody.setNextKinematicTranslation({ x, y: 0, z });
    this.robotBody.setNextKinematicRotation(q);
    const list = Array.isArray(angles) ? angles : [angles];
    const M = require('./geom/mounts.js');
    const toL = (v) => ({ x: v[0], y: v[2], z: -v[1] });
    this.units.forEach((u, k) => {
      // базис качалки в СК робота, повёрнутый на (угол − нейтраль) вокруг оси вала
      const R = M.rotMatrix(u.mount.rotation_deg);
      const a = ((list[k] ?? u.neutral) - u.neutral) * Math.PI / 180;
      const ex = R[0].map((v, i) => v * Math.cos(a) + R[1][i] * Math.sin(a));
      const ey = R[1].map((v, i) => -R[0][i] * Math.sin(a) + v * Math.cos(a));
      const qm = quatFromBasis(toL(ex), toL(ey), toL(R[2]));
      const pw = qrot(q, r2l(u.mount.position_mm));
      const ts = { x: x + pw.x, y: pw.y, z: z + pw.z }, rs = qmul(q, qm);
      if (jump) { u.body.setTranslation(ts, true); u.body.setRotation(rs, true); }
      u.body.setNextKinematicTranslation(ts);
      u.body.setNextKinematicRotation(rs);
    });
  }

  /**
   * Проволока и хваты в сцене (м): [{ r, pts: [{x,y,z}] }]; поза робота x, z, yaw.
   * angles — угол или массив углов по списку сервоприводов. Прежняя форма вызова
   * (x, z, yaw, угол, крепление, нейтраль) — только для первого сервопривода с заданным креплением.
   */
  wireScenePoints(x, z, yaw, angles, mount, neutral) {
    const list = Array.isArray(angles) ? angles : [angles];
    const out = [];
    this.units.forEach((u, k) => {
      if (k > 0 && !Array.isArray(angles)) return;
      const m = k === 0 && mount ? mount : u.mount, n = k === 0 && neutral != null ? neutral : u.neutral;
      out.push(...this._unitPoints(x, z, yaw, k, list[k] ?? u.neutral, m, n, true));
    });
    // крепления и держатели датчиков, выступающие за шасси, — тоже проекция робота
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const fixed = attachedPoints(this.prof).map((p) => {
      const lx = p[0] / 1000, lz = -p[1] / 1000;
      return { x: x + c * lx + s * lz, y: p[2] / 1000, z: z - s * lx + c * lz };
    });
    if (fixed.length) out.push({ r: 0, pts: fixed, fixed: true });
    return out;
  }

  /**
   * Отрезки одного сервопривода (проволока — только у первого) в сцене.
   * withHull — хват выпуклой оболочкой (точный контур для проекции робота), иначе капсулами (для упоров).
   */
  _unitPoints(x, z, yaw, k, angle, mount, neutral, withHull = false) {
    const M = require('./geom/mounts.js');
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const toScene = (p) => {
      const lx = p[0] / 1000, ly = p[2] / 1000, lz = -p[1] / 1000;
      return { x: x + c * lx + s * lz, y: ly, z: z - s * lx + c * lz };
    };
    const out = [];
    if (k === 0) {
      for (const wd of this.wireDefs) {
        out.push({ r: wd.diameter_mm / 2000, pts: M.wireInRobot(mount, wd, angle, neutral).map(toScene) });
        // насадка на конце — отдельный «участок» со своим радиусом
        const w = W.wireAtServoAngle(wd, angle, neutral);
        if (w.tip_end) out.push({ r: wd.tip.diameter_mm / 2000, pts: [w.tip, w.tip_end].map((p) => toScene(M.toRobot(mount, p))) });
      }
    }
    const hull = withHull && this.units[k].assembly && this.units[k].assembly.grip && this.units[k].assembly.grip.hull_mm;
    if (hull) out.push({ r: 0, pts: M.gripHullInRobot(mount, hull, angle, neutral).map(toScene), hull: true });
    else for (const g of M.gripInRobot(mount, this.units[k].gripCaps, angle, neutral)) out.push({ r: g.r / 1000, pts: g.pts.map(toScene) });
    return out;
  }

  /**
   * Упор при повороте вала сервопривода k из angle0 в angle1 (момент сервопривода ограничен):
   *  'floor' — проволока или хват ушли бы ниже пола; 'press' — давят на груз сверху (груз упирается в пол);
   *  null — движение возможно (боковой толчок груза разрешён — груз сдвинется).
   */
  servoBlocked(k, x, z, yaw, angle0, angle1) {
    const u = this.units[k];
    if (!u) return null;
    const A = this._unitPoints(x, z, yaw, k, angle0, u.mount, u.neutral), B = this._unitPoints(x, z, yaw, k, angle1, u.mount, u.neutral);
    for (let j = 0; j < B.length; j++) {
      const r = B[j].r, P1 = B[j].pts, P0 = A[j].pts;
      for (const p of P1) if (p.y < r) return 'floor';
      for (const [, cg] of this.cargo) {
        const t = cg.body.translation(), q = cg.body.rotation();
        const [L, Wd, H] = cg.preset.size_mm.map((v) => v / 2000);
        const qi = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
        for (let i = 0; i < P1.length - 1; i++) {
          const n = Math.max(2, Math.ceil(Math.hypot(P1[i + 1].x - P1[i].x, P1[i + 1].y - P1[i].y, P1[i + 1].z - P1[i].z) / 0.005));
          for (let m = 0; m <= n; m++) {
            const f = m / n;
            const b = { x: P1[i].x + (P1[i + 1].x - P1[i].x) * f, y: P1[i].y + (P1[i + 1].y - P1[i].y) * f, z: P1[i].z + (P1[i + 1].z - P1[i].z) * f };
            const l = qrot(qi, { x: b.x - t.x, y: b.y - t.y, z: b.z - t.z });
            if (Math.abs(l.x) > L + r || Math.abs(l.y) > H + r || Math.abs(l.z) > Wd + r) continue;
            const a = { x: P0[i].x + (P0[i + 1].x - P0[i].x) * f, y: P0[i].y + (P0[i + 1].y - P0[i].y) * f, z: P0[i].z + (P0[i + 1].z - P0[i].z) * f };
            const dy = b.y - a.y, dh = Math.hypot(b.x - a.x, b.z - a.z);
            if (dy < 0 && -dy >= dh) return 'press';
          }
        }
      }
    }
    return null;
  }

  addCargo(id, preset, pos, yaw = 0) {
    const [L, Wd, H] = preset.size_mm.map((v) => v / 1000);
    const body = this.w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, (pos.y ?? 0) + H / 2 + 0.0005, pos.z).setRotation(quatY(yaw)).setCanSleep(true));
    const desc = preset.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(H / 2, L / 2) : RAPIER.ColliderDesc.cuboid(L / 2, H / 2, Wd / 2);
    this.w.createCollider(desc.setMass(preset.mass_g / 1000).setFriction(preset.friction ?? 0.5), body);
    this.cargo.set(id, { body, preset });
    return id;
  }
  removeCargo(id) { const c = this.cargo.get(id); if (c) { this.w.removeRigidBody(c.body); this.cargo.delete(id); } }
  moveCargo(id, pos, yaw) {
    const c = this.cargo.get(id); if (!c) return;
    const H = c.preset.size_mm[2] / 1000;
    c.body.setTranslation({ x: pos.x, y: (pos.y ?? 0) + H / 2 + 0.0005, z: pos.z }, true);
    if (yaw !== undefined) c.body.setRotation(quatY(yaw), true);
    c.body.setLinvel({ x: 0, y: 0, z: 0 }, true); c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  step() { this.w.step(); }

  /**
   * Луч из точки p (м, сцена) в направлении d; объекты робота пропускаются.
   * @returns расстояние, м, или null
   */
  ray(p, d, maxM) {
    const ray = new RAPIER.Ray(p, d);
    // пол не отражает, когда датчик смотрит вдоль поля (луч под скользящим углом уходит); датчик на опоре,
    // направленный вниз (круче 30° к полу), меряет расстояние до пола
    const seesFloor = -d.y > 0.5;
    const skip = (col) => (seesFloor || col.handle !== this.floor.handle) && !this.robotColliders.has(col.handle) && !this.servoColliders.has(col.handle);
    const hit = this.w.castRay(ray, maxM, true, undefined, undefined, undefined, undefined, skip);
    return hit ? hit.timeOfImpact : null;
  }

  cargoState() {
    const out = [];
    for (const [id, c] of this.cargo) { const t = c.body.translation(), r = c.body.rotation(); out.push({ id, p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }); }
    return out;
  }
}

module.exports = { World, qrot };
