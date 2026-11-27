'use strict';
/**
 * Режим «Тур»: машина состояний зачётной попытки практического тура.
 *
 * Порядок попытки (prob_1.pdf, prob_2.pdf):
 *   setup    — новая попытка, ждём жеребьёвку;
 *   ready    — робот и грузы выставлены по жребию, ждём кнопку «старт»;
 *   running  — идёт попытка, таймлимит 2 мин (день 1) или 3 мин (день 2);
 *   finished — время вышло либо участник заявил о досрочном завершении;
 *   scored   — судья посчитал баллы.
 *
 *   setup ─draw→ ready ─start→ running ─(таймлимит | declareFinish)→ finished ─score→ scored
 *                  ↑──────── restart (день 2, один раз, первые 30 с) ──┘
 * Новая попытка — новый объект Tour (TourRunner.configure).
 *
 * Калибровку (день 2, не более минуты до жеребьёвки) симулятор не ведёт: освещение в нём не меняется.
 *
 * Время берётся из симуляции (секунды модельного времени), а не из часов компьютера.
 */

const { Day1Judge, TIME_LIMIT_S: T1 } = require('./scoring-day1.js');
const { Day2Judge, TIME_LIMIT_S: T2, RESTART_WINDOW_S } = require('./scoring-day2.js');
const L = require('./lottery.js');
const { CriteriaJudge } = require('./criteria.js');


class Tour {
  /**
   * @param field  разметка полигона
   * @param cfg    { day: 1|2, task?: 1..10, roles?: {cargoId: 'hypothesis'|'discovery'}, seed?, time_limit_s? }
   */
  constructor(field, cfg) {
    this.field = field;
    this.day = cfg.day;
    this.task = cfg.task ?? null;
    this.roles = cfg.roles || {};
    this.seed = cfg.seed ?? L.randomSeed();
    // задание с собственными критериями задаёт и свой таймлимит
    this.taskSpec = (field.tasks || []).find((q) => q.n === this.task) || null;
    this.criteria = !!(this.taskSpec && Array.isArray(this.taskSpec.score));
    this.limit = cfg.time_limit_s ?? (this.criteria ? this.taskSpec.time_limit_s : null)
      ?? (this.day === 1 ? T1 : T2);
    this.state = 'setup';
    this.t0 = null;              // модельное время старта, с
    this.lottery = null;
    this.restarts = 0;
    this.result = null;
    this.log = [];
    this.judge = null;
  }

  _say(event, t, extra = {}) { this.log.push({ event, t_s: t === null ? null : +t.toFixed(2), ...extra }); }
  _need(...states) { if (!states.includes(this.state)) throw new Error(`действие недоступно в состоянии «${this.state}»`); }

  /** Время от старта попытки, с. */
  elapsed(t) { return this.t0 === null ? 0 : Math.max(0, t - this.t0); }

  /** Жеребьёвка. Проводится после заявления участника о готовности. */
  draw(t = null) {
    this._need('setup');
    this.lottery = this.criteria ? L.drawMarkup(this.taskSpec, this.seed)
      : this.day === 1 ? L.drawDay1(this.task, this.seed) : L.drawDay2(this.seed);
    this.state = 'ready';
    this._say('жеребьёвка', t, { cards: this.lottery.cards || this.lottery.order || this.lottery.places, seed: this.seed });
    return this.lottery;
  }

  /** Нажата кнопка «старт». s — снимок состояния в этот момент. */
  start(t, s) {
    this._need('ready');
    this.t0 = t; this.state = 'running';
    this.judge = this.criteria
      ? new CriteriaJudge(this.field, this.taskSpec, { time_limit_s: this.limit })
      : this.day === 1
        ? new Day1Judge(this.field, this.task, this.lottery, { time_limit_s: this.limit })
        : new Day2Judge(this.field, this.lottery, this.roles, { time_limit_s: this.limit });
    if (this.criteria || this.day === 1) this.judge.begin({ ...s, t_s: 0 });
    this._say('старт', t, { restart_no: this.restarts });
    return this.state;
  }

  /** Шаг попытки. Возвращает 'running' | 'finished' (по таймлимиту). */
  tick(t, s) {
    if (this.state !== 'running') return this.state;
    const e = this.elapsed(t);
    if ((this.criteria || this.day === 1) && this.judge) this.judge.observe({ ...s, t_s: e });
    if (e >= this.limit) { this.state = 'finished'; this._say('таймлимит', t, { elapsed_s: +e.toFixed(1) }); }
    return this.state;
  }

  /** Перезапуск: только день 2, один раз, в первые 30 секунд. */
  restart(t) {
    if (this.day !== 2) return { ok: false, reason: 'перезапуск предусмотрен только на основном этапе' };
    if (this.state !== 'running') return { ok: false, reason: `недоступно в состоянии «${this.state}»` };
    const e = this.elapsed(t);
    if (e > RESTART_WINDOW_S) return { ok: false, reason: `заявка позже ${RESTART_WINDOW_S} с (${e.toFixed(1)} с)` };
    if (this.restarts >= 1) return { ok: false, reason: 'перезапуск уже был использован' };
    this.restarts++; this.state = 'ready'; this.t0 = null; this.judge = null;
    this._say('перезапуск', t, { at_s: +e.toFixed(1) });
    return { ok: true, restarts: this.restarts };
  }

  /** Участник заявил о досрочном завершении. */
  declareFinish(t) {
    this._need('running');
    this.state = 'finished'; this._say('заявлено завершение', t, { elapsed_s: +this.elapsed(t).toFixed(1) });
    return this.state;
  }

  /** Подсчёт баллов по снимку после остановки робота. */
  score(t, s) {
    if (this.state === 'running') this.declareFinish(t);
    this._need('finished');
    const snap = { ...s, t_s: Math.min(this.elapsed(t), this.limit + 0.01), restarted: this.restarts > 0 };
    this.result = this.judge.finish(snap);
    this.state = 'scored';
    this._say('оценено', t, { points: this.result.points });
    return this.result;
  }

  /** Протокол попытки — «карта контроля» для участника и жюри. */
  protocol() {
    const r = this.result;
    const t1 = (this.day === 1 || this.criteria) ? (this.taskSpec || {}) : null;
    const head = t1
      ? `${this.field.title || this.field.id}, задание ${this.task}${t1.title ? ' — ' + t1.title : ''}`
      : `Поле 2 — ${(this.field.task && this.field.task.title) || '«Колмогоровград»'}`;
    const lines = [`# Протокол попытки — ${head}`, ''];
    lines.push(`Полигон: ${this.field.title || this.field.id}`);
    const descr = t1 ? (t1.text || '') : ((this.field.task && this.field.task.text) || '');
    if (descr) lines.push('', descr, '');
    lines.push(`Жребий (seed ${this.seed}): ${this.lottery ? (this.lottery.note || JSON.stringify({
      'города с гипотезой и открытием': this.lottery.with_discovery,
      'города только с гипотезой': this.lottery.hypothesis_only,
      'контрольная сумма': this.lottery.checksum,
    })) : '—'}`);
    if (!r) { lines.push('', 'Попытка не оценена.'); return lines.join('\n'); }
    lines.push(`Время: ${r.time_s} с из ${this.limit} с`);
    if (this.day === 2 && this.restarts) lines.push(`Перезапусков: ${this.restarts}`);
    lines.push('');
    if (this.day === 1 || this.criteria) {
      lines.push(`Результат: ${r.points} из ${r.max_points} балла`, '');
      lines.push('| Критерий | Выполнен | Примечание |', '| --- | --- | --- |');
      for (const c of r.checks) lines.push(`| ${c.title} | ${c.ok ? 'да' : 'нет'} | ${c.detail || ''} |`);
    } else {
      lines.push(`Результат: ${r.points} из ${r.max_points_auto} баллов, которые проверяет симулятор (всего по регламенту ${r.max_points})`, '');
      lines.push('| Критерий | Баллы | Примечание |', '| --- | --- | --- |');
      for (const i of r.items) lines.push(`| ${i.title} | ${i.points === null ? '—' : `${i.points} из ${i.max_points}`} | ${i.detail || ''} |`);
    }
    lines.push('', '## Ход попытки', '');
    for (const e of this.log) lines.push(`- ${e.t_s === null ? '—' : e.t_s + ' с'}: ${e.event}`);
    return lines.join('\n');
  }
}

module.exports = { Tour };
