'use strict';
/**
 * Оценивание основного этапа (день 2) ЗЭ ВсОШ 2026 — «Колмогоровград».
 * Источник: docs/tasks/zakl-2026/prob_2.pdf, таблица «Оценивание задания», максимум 30 баллов; пункт «открытия сложены стопкой»
 * (3 балла) убран: навеска «БУБЫ» груз не поднимает (решение пользователя 25.11) — максимум 27.
 *
 *   6  — «гипотезы» по одной в городах, где изначально не было открытия (по 1 за гипотезу);
 *   9  — все «открытия» в столице (по 3 за открытие);
 *   4  — робот финишировал в столице;
 *   3  — «открытия» сложены друг на друга (полигона касается только один груз);
 *   4  — на дисплее строки 1, 3 и 5 (города с открытиями, города с гипотезами, контрольная сумма);
 *   2  — полнота электрической схемы Э3 (оценивает жюри, не симулятор);
 *   2  — управляющие алгоритмы и комментарии в программе (оценивает жюри).
 *
 * Таймлимит попытки — 3 минуты; перезапуск возможен один раз в первые 30 секунд.
 */

const G = require('./geom2d.js');

const TIME_LIMIT_S = 180;
const RESTART_WINDOW_S = 30;

/** Кольцо (нарисованная граница круга) пересекается проекцией. */
function crossesRing(poly, z) {
  const c = z.center, rIn = z.r_inner ?? z.r_stroke_center, rOut = z.r_outer ?? z.r_stroke_center;
  let minD = Infinity, maxD = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    minD = Math.min(minD, G.distPointSeg(c, a, b));
    maxD = Math.max(maxD, G.dist(c, a));
  }
  if (G.pointInPoly(c, poly)) minD = 0;
  return minD <= rOut && maxD >= rIn;       // не целиком снаружи и не целиком внутри
}

class Day2Judge {
  /**
   * @param field   fields/zakl-2026-day2/field.json
   * @param lot     результат lottery.drawDay2()
   * @param roles   { cargoId: 'hypothesis' | 'discovery' }
   */
  constructor(field, lot, roles, opts = {}) {
    this.field = field;
    this.lot = lot;
    this.roles = roles;
    this.limit = opts.time_limit_s ?? TIME_LIMIT_S;
    this.zones = Object.fromEntries((field.zones || []).map((z) => [z.id, z]));
    this.cities = Object.keys(this.zones).filter((id) => /^CITY\d+$/.test(id))
      .sort((a, b) => +a.slice(4) - +b.slice(4));
    this.capital = this.zones.CAPITAL;
  }

  /** Город груза по правилу тура, либо null. */
  cityOf(body) {
    const rings = [this.capital, ...this.cities.map((id) => this.zones[id])];
    const hit = this.cities.filter((id) => G.crosses(body.poly, G.zoneShape(this.zones[id])));
    if (hit.length !== 1) return null;
    const own = hit[0];
    for (const z of rings) if (z.id !== own && crossesRing(body.poly, z)) return null;
    return +own.slice(4);
  }

  inCapital(body) {
    const z = this.capital;
    return G.polyInCircle(body.poly, z.center, z.r_stroke_center);
  }

  /**
   * @param s снимок в конце попытки: { t_s, robot:{poly}, cargo:[...], display:[строки], restarted }
   */
  finish(s) {
    const items = [];
    const cargo = s.cargo || [];
    const hyp = cargo.filter((c) => this.roles[c.id] === 'hypothesis');
    const dis = cargo.filter((c) => this.roles[c.id] === 'discovery');

    // 1. Гипотезы по одной в целевых городах
    const placed = new Map();
    for (const c of hyp) { const n = this.cityOf(c); if (n) placed.set(n, (placed.get(n) || 0) + 1); }
    const okCities = this.lot.targets.filter((n) => placed.get(n) === 1);
    items.push({
      id: 'hypotheses', title: 'гипотезы по одной в городах, где изначально не было открытия',
      points: okCities.length, max_points: 6,
      detail: `засчитано городов: ${okCities.length ? okCities.join(', ') : '—'} из ${this.lot.targets.join(', ')}`,
    });

    // 2. Открытия в столице
    const inCap = dis.filter((c) => this.inCapital(c));
    items.push({
      id: 'discoveries', title: 'все «открытия» в Колмогоровграде',
      points: inCap.length * 3, max_points: 9,
      detail: `в столице ${inCap.length} из ${dis.length}`,
    });

    // 3. Финиш в столице
    const finCross = G.crosses(s.robot.poly, G.zoneShape(this.capital));
    const finYellow = this.cities.filter((id) => G.crosses(s.robot.poly, G.zoneShape(this.zones[id])));
    items.push({
      id: 'finish', title: 'робот финишировал в Колмогоровграде',
      points: finCross && finYellow.length === 0 ? 4 : 0, max_points: 4,
      detail: finCross ? (finYellow.length ? `проекция задевает ${finYellow.join(', ')}` : 'в столице') : 'проекция не пересекает красный круг',
    });

    // 4. Дисплей
    const norm = (v) => (v === undefined || v === null ? null : String(v).replace(/\s+/g, ''));
    const d = s.display || [];
    const want = this.lot.display;
    const lines = [[1, norm(d[0]), want.line1], [3, norm(d[2]), want.line3], [5, norm(d[4]), want.line5]];
    const okLines = lines.filter(([, got, exp]) => got !== null && got === exp);
    items.push({
      id: 'display', title: 'индикация изначальной расстановки на дисплее (строки 1, 3, 5)',
      points: okLines.length === 3 ? 4 : 0, max_points: 4,
      detail: d.length === 0 ? 'дисплей не подключён'
        : lines.map(([n, got, exp]) => `стр. ${n}: «${got ?? '—'}» (ожидалось «${exp}»)`).join('; '),
    });

    // 5–6. Оценивает жюри
    items.push({ id: 'scheme', title: 'полнота схемы Э3, соответствие ГОСТ', points: null, max_points: 2, detail: 'оценивает жюри' });
    items.push({ id: 'code', title: 'управляющие алгоритмы и комментарии в программе', points: null, max_points: 2, detail: 'оценивает жюри' });

    const timeOk = s.t_s <= this.limit;
    const auto = items.filter((i) => i.points !== null);
    const points = timeOk ? auto.reduce((a, i) => a + i.points, 0) : 0;
    return {
      day: 2, points, max_points_auto: auto.reduce((a, i) => a + i.max_points, 0), max_points: 27,
      time_s: +s.t_s.toFixed(1), time_ok: timeOk, restarted: !!s.restarted,
      lottery: this.lot, items,
      note: timeOk ? null : `таймлимит нарушен: ${s.t_s.toFixed(1)} с из ${this.limit} с`,
    };
  }
}

module.exports = { Day2Judge, TIME_LIMIT_S, RESTART_WINDOW_S };
