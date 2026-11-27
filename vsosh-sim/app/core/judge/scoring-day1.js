'use strict';
/**
 * Критерии выполнения задач подготовительного этапа (день 1), ЗЭ ВсОШ 2026.
 * Источник: docs/tasks/zakl-2026/prob_1.pdf, таблица «Критерий выполнения задания».
 * По 1 баллу за задачу, таймлимит 2 минуты на задачу. Задач 4 и 9 нет: в них груз ставится на груз,
 * а навеска «БУБЫ» груз не поднимает (решение пользователя 25.11) — остальные номера как в PDF.
 *
 * Судья работает по снимкам состояния:
 *   begin(s)   — в момент нажатия кнопки «старт»;
 *   observe(s) — на каждом шаге попытки (копит факты, которые нельзя увидеть в конце);
 *   finish(s)  — после остановки робота и заявления участника.
 *
 * Снимок s: {
 *   t_s        — время от старта, с;
 *   robot      — { poly: [[X,Y]], yaw_deg },  проекция робота в мм поля (корпус и проволока);
 *   cargo      — [{ id, poly, y_min_mm, y_max_mm, center }] из bodies.cargoBodies();
 *   display    — массив строк дисплея (необязательно; без дисплея проверка не засчитывается);
 *   moving     — робот движется (для фиксации остановки).
 * }
 */

const G = require('./geom2d.js');
const B = require('./bodies.js');

const TIME_LIMIT_S = 120;

/** Разница курсов в градусах, приведённая к диапазону 0…180. */
function headingDelta(a, b) {
  return Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
}

class Day1Judge {
  /**
   * @param field    разметка полигона (fields/zakl-2026-day1/field.json)
   * @param task     номер задачи 1..10
   * @param lottery  результат lottery.drawDay1()
   * @param opts     { time_limit_s }
   */
  constructor(field, task, lottery = { cards: [] }, opts = {}) {
    this.field = field;
    this.task = task;
    this.lottery = lottery;
    this.limit = opts.time_limit_s ?? TIME_LIMIT_S;
    this.zones = Object.fromEntries((field.zones || []).map((z) => [z.id, z]));
    this.shape = (id) => G.zoneShape(this.zones[id]);
    this.flags = { beyond70: false, beyondLine18: false, maxTurn_deg: 0, startedWithCargo: false };
    this.begun = null;
    this.ended = null;
  }

  /** Горизонтальная прямая, соединяющая центры зелёных полей №1 и №8. */
  line18Y() {
    const c = (id) => { const r = this.zones[id].rect; return r[1] + r[3] / 2; };
    return (c('G1') + c('G8')) / 2;
  }

  begin(s) {
    this.begun = { yaw_deg: s.robot.yaw_deg, poly: s.robot.poly, cargo: s.cargo || [] };
    // «с грузом» — груз касается робота или стоит вплотную (до 10 мм): участник ставит его к роботу руками
    this.flags.startedWithCargo = (s.cargo || []).some((c) => G.polyNear(s.robot.poly, c.poly, 10));
    this.observe(s);
  }

  observe(s) {
    if (!this.begun) return;
    const y70 = G.markY(this.field, 70);
    const hw = (this.field.line_width_mm || 0) / 2;
    if (G.vsLine(s.robot.poly, y70, hw).beyond) this.flags.beyond70 = true;
    if (G.vsLine(s.robot.poly, this.line18Y(), hw).beyond) this.flags.beyondLine18 = true;
    this.flags.maxTurn_deg = Math.max(this.flags.maxTurn_deg, headingDelta(s.robot.yaw_deg, this.begun.yaw_deg));
  }

  /** @returns {{task, ok, points, max_points, time_s, checks:[{id,title,ok,detail}]}} */
  finish(s) {
    this.ended = s;
    const checks = [];
    const add = (title, ok, detail = '') => checks.push({ title, ok: !!ok, detail });
    const cargo = s.cargo || [];
    const robot = s.robot.poly;
    const startedIn = (id) => this.begun && G.inside(this.begun.poly, this.shape(id));
    const finishedIn = (id) => G.crosses(robot, this.shape(id));
    const noTouch = () => !cargo.some((c) => B.robotTouches(robot, c));
    const hw = (this.field.line_width_mm || 0) / 2;
    const lineHit = (c, v) => G.vsLine(c.poly, G.markY(this.field, v), hw).crosses;

    switch (this.task) {
      case 1: {
        add('старт из жёлтой зоны', startedIn('START_YELLOW'));
        add('робот стартовал с грузом', this.flags.startedWithCargo);
        const c = cargo[0];
        add('проекция груза пересекает черту 50', c && lineHit(c, 50), c ? '' : 'груза нет');
        add('ни одна часть робота не касается груза', noTouch());
        break;
      }
      case 2: {
        add('старт из жёлтой зоны', startedIn('START_YELLOW'));
        add('проекция робота целиком заходила за черту 70', this.flags.beyond70);
        add('робот развернулся на 180°', headingDelta(s.robot.yaw_deg, this.begun.yaw_deg) >= 150,
          `поворот ${headingDelta(s.robot.yaw_deg, this.begun.yaw_deg).toFixed(0)}°`);
        add('финиш в жёлтой зоне', finishedIn('START_YELLOW'));
        break;
      }
      case 3: {
        const v = (this.lottery.cards[0] || 0) * 10;
        add('старт из жёлтой зоны', startedIn('START_YELLOW'));
        const c = cargo[0];
        add('проекция груза целиком внутри жёлтого квадрата', c && G.inside(c.poly, this.shape('START_YELLOW')),
          `груз по жребию стоял на черте ${v}`);
        add('ни одна часть робота не касается груза', noTouch());
        break;
      }
      case 5: {
        add('старт из синей зоны', startedIn('START_BLUE'));
        add('проекция робота целиком заходила за прямую полей №1–№8', this.flags.beyondLine18);
        add('финиш в красной зоне', finishedIn('START_RED'));
        break;
      }
      case 6: {
        const want = String(this.lottery.cards[0] ?? '');
        const got = s.display && s.display[0] !== undefined ? String(s.display[0]).trim() : null;
        add('робот остановился', !s.moving);
        add('на дисплее номер поля по жребию', got !== null && got === want,
          got === null ? 'дисплей не подключён' : `на дисплее «${got}», по жребию «${want}»`);
        break;
      }
      case 7: {
        const n = this.lottery.cards[0];
        const opp = (this.field.opposite_fields || {})[String(n)];
        const c = cargo[0];
        add('робот остановился', !s.moving);
        add(`проекция груза пересекает зелёное поле №${opp}`, c && opp && G.crosses(c.poly, this.shape('G' + opp)),
          `груз по жребию стоял в поле №${n}`);
        add('ни одна часть робота не касается груза', noTouch());
        break;
      }
      case 8: {
        add('робот остановился', !s.moving);
        for (const n of [2, 8]) {
          const hit = cargo.filter((c) => G.crosses(c.poly, this.shape('G' + n)));
          add(`проекция груза пересекает зелёное поле №${n}`, hit.length > 0, hit.map((c) => c.id).join(', '));
        }
        add('грузы — разные', new Set(cargo.filter((c) => [2, 8].some((n) => G.crosses(c.poly, this.shape('G' + n)))).map((c) => c.id)).size >= 2);
        add('ни одна часть робота не касается груза', noTouch());
        break;
      }
      case 10: {
        add('старт из красной зоны', startedIn('START_RED'));
        add('финиш в синей зоне', finishedIn('START_BLUE'));
        const want = this.lottery.cards.join(',');
        const got = s.display && s.display[0] !== undefined ? String(s.display[0]).replace(/\s+/g, '') : null;
        add('на дисплее номера полей по жребию через запятую', got !== null && got === want,
          got === null ? 'дисплей не подключён' : `на дисплее «${got}», по жребию «${want}»`);
        break;
      }
      default:
        add('задача', false, `нет задачи ${this.task}${[4, 9].includes(this.task) ? ' (стопка грузов «БУБЕ» не по силам — задача убрана)' : ''}`);
    }

    add('таймлимит не нарушен', s.t_s <= this.limit, `${s.t_s.toFixed(1)} с из ${this.limit} с`);
    const ok = checks.every((c) => c.ok);
    return { day: 1, task: this.task, ok, points: ok ? 1 : 0, max_points: 1, time_s: +s.t_s.toFixed(1), lottery: this.lottery, checks };
  }
}

module.exports = { Day1Judge, TIME_LIMIT_S };
