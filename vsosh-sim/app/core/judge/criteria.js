'use strict';
/**
 * Конструктор критериев: задание описывается в разметке поля готовыми проверками,
 * и судья считает баллы без программирования.
 *
 * В разметке задание выглядит так:
 *   { "n": 1, "title": "…", "text": "…", "time_limit_s": 120,
 *     "score": [ { "points": 1, "check": "cargo_crosses_line", "args": { "mark": 50 } } ] }
 *
 * Каждая проверка либо смотрит на положение в конце попытки (at: 'end'), либо копит факт
 * на каждом шаге физики (at: 'any') — так ловятся вещи, которых в конце уже не видно:
 * заезд за черту, разворот, касание груза.
 */

const G = require('./geom2d.js');

const zoneOf = (field, id) => (field.zones || []).find((z) => z.id === id);
const shapeOf = (field, id) => { const z = zoneOf(field, id); return z ? G.zoneShape(z) : null; };
const bodies = (s, kind, id) => {
  const list = (kind === 'object' ? s.objects : s.cargo) || [];
  return id ? list.filter((b) => b.id === id) : list;
};
const halfLine = (field) => (field.line_width_mm || 30) / 2;
const angleDelta = (a, b) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);

/**
 * Словарь проверок. У каждой: название для редактора, какие нужны значения и как считать.
 * args: zone — код зоны, mark — подпись черты, cargo/object — код предмета (пусто = любой),
 * deg и n — числа.
 */
const CHECKS = {
  robot_in_zone: {
    title: 'робот целиком внутри зоны', args: ['zone'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); return !!z && G.inside(s.robot.poly, z); },
  },
  robot_crosses_zone: {
    title: 'робот касается зоны', args: ['zone'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); return !!z && G.crosses(s.robot.poly, z); },
  },
  robot_beyond_line: {
    title: 'робот целиком за чертой', args: ['mark'], at: 'any',
    run: (f, s, a) => G.vsLine(s.robot.poly, G.markY(f, +a.mark), halfLine(f)).beyond,
  },
  robot_crosses_line: {
    title: 'робот пересекает черту', args: ['mark'], at: 'any',
    run: (f, s, a) => G.vsLine(s.robot.poly, G.markY(f, +a.mark), halfLine(f)).crosses,
  },
  robot_turned: {
    title: 'робот развернулся на угол', args: ['deg'], at: 'any',
    run: (f, s, a, run) => run.begun && angleDelta(s.robot.yaw_deg, run.begun.robot.yaw_deg) >= +a.deg - 5,
  },
  robot_stopped: {
    title: 'робот стоит на месте', args: [], at: 'end',
    run: (f, s) => !s.moving,
  },
  robot_touches: {
    title: 'робот касается предмета', args: ['cargo'], at: 'end',
    run: (f, s, a) => bodies(s, 'cargo', a.cargo).some((c) => G.polyHitsPoly(s.robot.poly, c.poly)),
  },
  cargo_in_zone: {
    title: 'груз целиком внутри зоны', args: ['zone', 'cargo'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); return !!z && bodies(s, 'cargo', a.cargo).some((c) => G.inside(c.poly, z)); },
  },
  cargo_crosses_zone: {
    title: 'груз касается зоны', args: ['zone', 'cargo'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); return !!z && bodies(s, 'cargo', a.cargo).some((c) => G.crosses(c.poly, z)); },
  },
  cargo_crosses_line: {
    title: 'груз пересекает черту', args: ['mark', 'cargo'], at: 'end',
    run: (f, s, a) => bodies(s, 'cargo', a.cargo).some((c) => G.vsLine(c.poly, G.markY(f, +a.mark), halfLine(f)).crosses),
  },
  cargo_beyond_line: {
    title: 'груз целиком за чертой', args: ['mark', 'cargo'], at: 'end',
    run: (f, s, a) => bodies(s, 'cargo', a.cargo).some((c) => G.vsLine(c.poly, G.markY(f, +a.mark), halfLine(f)).beyond),
  },
  cargo_on_cargo: {
    title: 'один груз стоит на другом', args: [], at: 'end',
    run: (f, s) => {
      const cs = s.cargo || [];
      return cs.some((a) => cs.some((b) => a !== b && b.y_min_mm >= a.y_max_mm - 5 && G.polyHitsPoly(a.poly, b.poly)));
    },
  },
  object_in_zone: {
    title: 'предмет целиком внутри зоны', args: ['zone', 'object'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); const b = bodies(s, 'object', a.object); return !!z && b.length > 0 && b.every((o) => G.inside(o.poly, z)); },
  },
  object_outside_zone: {
    title: 'предмет вытолкнут за зону', args: ['zone', 'object'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); return !!z && bodies(s, 'object', a.object).every((o) => !G.crosses(o.poly, z)); },
  },
  objects_outside_zone_count: {
    title: 'за зоной оказалось предметов не менее', args: ['zone', 'n'], at: 'end',
    run: (f, s, a) => { const z = shapeOf(f, a.zone); if (!z) return false;
      return bodies(s, 'object').filter((o) => !G.crosses(o.poly, z)).length >= +a.n; },
  },
  display_line: {
    title: 'строка дисплея содержит текст', args: ['n', 'text'], at: 'end',
    run: (f, s, a) => String((s.display || [])[+a.n - 1] || '').includes(String(a.text ?? '')),
  },
};

/** Описание словаря для редактора: без функций, только то, что нужно нарисовать форму. */
const CHECK_LIST = Object.entries(CHECKS).map(([id, c]) => ({ id, title: c.title, args: c.args, at: c.at }));

/** Одна попытка по заданию с критериями из разметки. */
class TaskRun {
  constructor(field, task) {
    this.field = field; this.task = task;
    this.items = (task && task.score) || [];
    this.facts = this.items.map(() => false);
    this.begun = null;
  }

  /** Начало попытки: от него считается разворот. */
  start(s) { this.begun = s; }

  /**
   * Шаг физики: копим факты, которых в конце уже не увидеть.
   * Копится само событие; «ни разу не случилось» получается из него отрицанием в итоге.
   */
  step(s) {
    this.items.forEach((it, i) => {
      const c = CHECKS[it.check];
      if (!c || c.at !== 'any' || this.facts[i]) return;
      if (c.run(this.field, s, it.args || {}, this)) this.facts[i] = true;
    });
  }

  /** Итог: по каждому критерию отметка и баллы. invert — критерий «не…». */
  result(s) {
    const rows = this.items.map((it, i) => {
      const c = CHECKS[it.check];
      const raw = !c ? false : c.at === 'any' ? this.facts[i] : !!c.run(this.field, s, it.args || {}, this);
      const ok = !c ? false : (it.invert ? !raw : raw);
      return { points: +it.points || 0, ok, check: it.check, args: it.args || {}, invert: !!it.invert,
        text: it.text || (c ? (it.invert ? 'не: ' : '') + c.title : 'неизвестная проверка: ' + it.check) };
    });
    return { rows, score: rows.filter((r) => r.ok).reduce((a, r) => a + r.points, 0),
      max: rows.reduce((a, r) => a + r.points, 0) };
  }
}

/**
 * Судья задания с критериями из разметки. Интерфейс тот же, что у судьи поля 1:
 * begin — снимок на старте, observe — каждый шаг, finish — итог после остановки.
 */
class CriteriaJudge {
  constructor(field, task, opts = {}) {
    this.run = new TaskRun(field, task);
    this.task = task || {};
    this.limit = opts.time_limit_s ?? this.task.time_limit_s ?? 120;
  }
  begin(s) { this.run.start(s); this.run.step(s); }
  observe(s) { this.run.step(s); }
  finish(s) {
    const r = this.run.result(s);
    return {
      points: r.score, max_points: r.max,
      time_s: +(s.t_s ?? 0).toFixed(1), over_limit: (s.t_s ?? 0) > this.limit,
      checks: r.rows.map((x) => ({ title: x.text, ok: x.ok, detail: x.points === 1 ? '' : `${x.points} балла` })),
    };
  }
}

module.exports = { CHECKS, CHECK_LIST, TaskRun, CriteriaJudge };
