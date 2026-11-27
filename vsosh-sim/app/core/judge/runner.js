'use strict';
/**
 * Связка судьи с симуляцией: снимок состояния из RobotSim и World, управление попыткой.
 * Живёт в потоке эмуляции (app/core/emulator-worker.js) — так судья видит каждый шаг физики
 * без обмена сообщениями.
 */

const B = require('./bodies.js');
const S = require('./setup.js');
const L = require('./lottery.js');
const { Tour } = require('./tour.js');

/** Снимок состояния для судьи. */
function snapshot(robot, field, profile) {
  const wire = robot.world.wireScenePoints(robot.x, robot.z, robot.yaw, robot.servoAngles());
  const poly = B.robotFootprint(field, profile.geometry, { x: robot.x, z: robot.z, yaw: robot.yaw }, wire);
  const presets = {};
  for (const [id, c] of robot.world.cargo) presets[id] = c.preset;
  return {
    robot: { poly, yaw_deg: (robot.yaw * 180) / Math.PI },
    cargo: B.cargoBodies(field, robot.world.cargoState(), presets),
    // предметы полигона судья видит так же, как грузы (у тестовой сцены их может не быть)
    objects: robot.world.objectState ? B.cargoBodies(field, robot.world.objectState(),
      Object.fromEntries([...robot.world.objects].map(([id, o]) => [id, o.spec]))) : [],
    moving: Math.abs(robot.v) > 0.002 || Math.abs(robot.w) > 0.02,
    display: robot.display || [],
  };
}

class TourRunner {
  constructor(robot, field, profile) {
    this.robot = robot; this.field = field; this.profile = profile;
    this.tour = null; this.placements = []; this.preview = null;
  }

  /** Новая попытка. cfg: { day, task, seed } */
  configure(cfg, t) {
    this.tour = new Tour(this.field, { ...cfg, roles: {} });
    this.placements = []; this.preview = null;
    return this.status(t);
  }

  /**
   * Жеребьёвка и расчёт расстановки. Грузы на полигон ставит интерфейс (он владеет их
   * отображением), поэтому здесь только карта расстановки в сцене и роли для судьи.
   */
  draw(t, cargoPreset) {
    const lot = this._tour().draw(t);
    if (this.tour.criteria) return this._drawMarkup(lot);
    this.placements = this.tour.day === 1 ? S.placeDay1(this.field, this.tour.task, lot, cargoPreset.size_mm)
      : S.placeDay2(this.field, lot, cargoPreset.size_mm);
    this.tour.roles = S.rolesOf(this.placements);
    // старт «из произвольной точки» (задачи 6–9 дня 1): если в разметке задания указана зона (разбор задачи), — туда
    const spec = (this.field.tasks || []).find((q) => q.n === this.tour.task);
    const own = !S.startZoneId(this.tour.day, this.tour.task) && spec && spec.start && spec.start.zone;
    const ownZone = own && (this.field.zones || []).find((z) => z.id === own);
    return {
      lottery: lot,
      placements: this.placements,
      scene: S.toWorld(this.field, this.placements),
      with_robot: this.placements.filter((p) => p.with_robot).map((p) => p.id),
      start_zone: S.startZoneId(this.tour.day, this.tour.task) || (ownZone ? own : null),
      start_point: S.startPoint(this.field, this.tour.day, this.tour.task)
        || (ownZone ? (ownZone.rect ? [ownZone.rect[0] + ownZone.rect[2] / 2, ownZone.rect[1] + ownZone.rect[3] / 2] : ownZone.center.slice()) : null),
    };
  }

  /** Жребий из разметки: предметы переезжают на выпавшие положения, робот — в стартовую зону. */
  _drawMarkup(lot) {
    const centerOf = (id) => {
      const z = (this.field.zones || []).find((q) => q.id === id);
      if (!z) throw new Error(`жеребьёвка: в разметке нет зоны ${id}`);
      return z.rect ? [z.rect[0] + z.rect[2] / 2, z.rect[1] + z.rect[3] / 2] : z.center.slice();
    };
    const centers = Object.fromEntries(Object.entries(lot.places).map(([id, zone]) => [id, centerOf(zone)]));
    this.placements = [];
    this.robot.world.placeObjects(this.field, centers);
    const start = this.tour.taskSpec && this.tour.taskSpec.start && this.tour.taskSpec.start.zone;
    return {
      lottery: lot, placements: [], scene: [], with_robot: [],
      objects: this.robot.world.objectState(),
      start_zone: start || null,
      start_point: start ? centerOf(start) : null,
    };
  }

  /** Попытка должна быть начата (configure) — иначе понятная ошибка, а не обращение к null. */
  _tour() { if (!this.tour) throw new Error('попытка не начата: нажмите «Жеребьёвка»'); return this.tour; }
  start(t) { return this._tour().start(t, snapshot(this.robot, this.field, this.profile)); }
  tick(t) { return this.tour ? this.tour.tick(t, snapshot(this.robot, this.field, this.profile)) : null; }
  restart(t) { return this._tour().restart(t); }
  declareFinish(t) { return this._tour().declareFinish(t); }
  score(t) { return this._tour().score(t, snapshot(this.robot, this.field, this.profile)); }
  protocol() { return this.tour ? this.tour.protocol() : ''; }

  /** Текущее состояние для интерфейса. */
  status(t) {
    if (!this.tour) return { state: 'off' };
    const e = this.tour.t0 === null ? 0 : Math.max(0, t - this.tour.t0);
    return {
      state: this.tour.state, day: this.tour.day, task: this.tour.task,
      seed: this.tour.seed, elapsed_s: +e.toFixed(1), limit_s: this.tour.limit,
      restarts: this.tour.restarts,
      lottery: this.tour.lottery, placements: this.placements,
      result: this.tour.result,
    };
  }
}

module.exports = { TourRunner, snapshot };
