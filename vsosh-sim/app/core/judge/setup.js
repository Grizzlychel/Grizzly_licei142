'use strict';
/**
 * Расстановка грузов по жребию — то, что перед попыткой делают жюри и участник.
 *
 * Возвращает список мест: { id, role, X, Y, angle_deg, bottom_mm, with_robot, note }
 * в СК полигона (мм). Перевод в сцену — toScene() из bodies.js; высота bottom_mm —
 * низ груза над полигоном (для стопки).
 */

const G = require('./geom2d.js');
const { toScene } = require('./bodies.js');

const zoneOf = (field, id) => (field.zones || []).find((z) => z.id === id);
const rectCenter = (z) => [z.rect[0] + z.rect[2] / 2, z.rect[1] + z.rect[3] / 2];

/** Точка на шкале черт дня 1: центр полосы с чертами. */
function markPoint(field, value) {
  const xr = field.scale.x_range;
  return [(xr[0] + xr[1]) / 2, G.markY(field, value)];
}

/** Расстановка дня 1 по номеру задачи и жребию. */
function placeDay1(field, task, lottery = { cards: [] }, cargoSize = [166, 106, 50]) {
  const H = cargoSize[2];
  const out = [];
  const green = (n) => { const z = zoneOf(field, 'G' + n); return rectCenter(z); };
  const push = (id, X, Y, extra = {}) => out.push({ id, role: 'cargo', X: +X.toFixed(1), Y: +Y.toFixed(1), angle_deg: 0, bottom_mm: 0, with_robot: false, ...extra });

  switch (task) {
    case 1:
      push('c1', 0, 0, { with_robot: true, note: 'груз на роботе: участник ставит его вместе с роботом в жёлтой зоне' });
      break;
    case 3: {
      const v = (lottery.cards[0] || 1) * 10;
      const [X, Y] = markPoint(field, v);
      push('c1', X, Y, { note: `по жребию: проекция пересекает черту ${v} и не пересекает другие подписанные черты` });
      break;
    }
    case 6: case 7: {
      const n = lottery.cards[0] || 1;
      const [X, Y] = green(n);
      push('c1', X, Y, { note: `по жребию: зелёное поле №${n}` });
      break;
    }
    case 8: {
      const [X, Y] = green(1);
      push('a', X, Y, { note: 'нижний груз в поле №1' });
      push('b', X, Y, { bottom_mm: H, note: 'верхний груз в поле №1' });
      break;
    }
    case 10: {
      (lottery.cards || []).forEach((n, i) => { const [X, Y] = green(n); push('c' + (i + 1), X, Y, { note: `по жребию: поле №${n}` }); });
      break;
    }
    default: break;        // задачи 2 и 5 — без грузов
  }
  return out;
}

/**
 * Расстановка дня 2 по жребию: «гипотеза» в каждом из 6 городов жребия,
 * «открытие» — под «гипотезой» в трёх городах с открытиями.
 */
function placeDay2(field, lot, cargoSize = [166, 106, 50]) {
  const H = cargoSize[2];
  const out = [];
  const cities = [...lot.hypothesis_only, ...lot.with_discovery].sort((a, b) => a - b);
  for (const n of cities) {
    const pad = zoneOf(field, 'PAD' + n), city = zoneOf(field, 'CITY' + n);
    const c = pad ? pad.center : city.center;
    const ang = pad ? pad.angle_deg : 0;
    const hasDisc = lot.with_discovery.includes(n);
    if (hasDisc) out.push({ id: `d${n}`, role: 'discovery', X: c[0], Y: c[1], angle_deg: ang, bottom_mm: 0, city: n, note: `открытие под гипотезой, город №${n}` });
    out.push({ id: `h${n}`, role: 'hypothesis', X: c[0], Y: c[1], angle_deg: ang, bottom_mm: hasDisc ? H : 0, city: n, note: `гипотеза, город №${n}` });
  }
  return out;
}

/** Расстановка → аргументы World.addCargo(): { id, pos: {x, y, z}, yaw }. */
function toWorld(field, placements) {
  return placements.filter((p) => !p.with_robot).map((p) => ({
    id: p.id, role: p.role,
    pos: { ...toScene(field, p.X, p.Y), y: p.bottom_mm / 1000 },
    yaw: (-(p.angle_deg || 0) * Math.PI) / 180,
  }));
}

/** Карта id → роль для судьи дня 2. */
function rolesOf(placements) {
  return Object.fromEntries(placements.map((p) => [p.id, p.role]));
}

/**
 * Где стоит груз, который стартует вместе с роботом (задача 1 дня 1): вплотную к передней кромке корпуса
 * (зазор 1 мм), а не внутри него — иначе физика выбивает груз при включении питания.
 * @returns расстояние от центра робота до центра груза вдоль курса, м.
 */
function withRobotAhead(geometry, cargoSize) {
  const front = geometry && geometry.outline_mm ? geometry.outline_mm.x[1] : ((geometry && geometry.length_mm) || 210) / 2;
  return (front + cargoSize[0] / 2 + 1) / 1000;
}

/** Зона, из которой должен стартовать робот. null — старт из произвольной точки. */
function startZoneId(day, task) {
  if (day === 2) return 'CAPITAL';
  if ([1, 2, 3].includes(task)) return 'START_YELLOW';
  if (task === 5) return 'START_BLUE';
  if (task === 10) return 'START_RED';
  return null;                       // задачи 6–9: старт из произвольной точки полигона
}

/** Центр стартовой зоны в мм поля, либо null. */
function startPoint(field, day, task) {
  const id = startZoneId(day, task);
  if (!id) return null;
  const z = zoneOf(field, id);
  if (!z) return null;
  return z.rect ? rectCenter(z) : z.center.slice();
}

module.exports = { placeDay1, placeDay2, toWorld, rolesOf, startZoneId, startPoint, withRobotAhead };
