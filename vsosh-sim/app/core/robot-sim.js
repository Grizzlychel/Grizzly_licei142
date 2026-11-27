'use strict';
/**
 * RobotSim — физика робота в одном потоке с эмулятором Pico, шаг 1 мс времени эмуляции.
 *
 *   ШИМ на входах IN1/IN2 → драйвер DRV8870 (падение напряжения по документации) →
 *   модель коллекторного мотора с редуктором → сила тяги колёс с ограничением по сцеплению →
 *   движение дифференциального шасси (ось колёс смещена от центра) →
 *   энкодеры (фронты A/B в точные моменты внутри шага) и датчики линии (по текстуре поля).
 *
 * Положение робота — в СК сцены, м: x вправо, z вниз по полю, yaw — поворот вокруг вертикали
 * (как robot.rotation.y в three.js), вперёд = (cos yaw, −sin yaw).
 * Все параметры берутся из профиля робота (robots/robot-buba-2627.json → drive, sensors, mounts).
 */
const { PulseMeter } = require('./pico-machine.js');

const G = 9.81, KGFCM = 0.0980665;     // 1 кгс·см = 0,0980665 Н·м
const RPM = (2 * Math.PI) / 60;

const Drivers = require('./drivers.js');
const { servoUnits, servoPin } = require('./servos.js');

class Motor {
  /** Модель на выходном валу редуктора: I = (Vм − E)/R, M = Mст·(I − I0)/(Iст − I0). */
  constructor(p, drv, supply) {
    this.R = p.resistance_ohm;
    this.I0 = p.no_load_current_a;
    this.Is = p.stall_current_a_12v;
    this.kE = (12 - this.I0 * this.R) / (p.no_load_rpm_12v * RPM);          // В·с/рад на выходном валу
    this.kT = (p.stall_torque_kgfcm_12v * KGFCM) / (this.Is - this.I0);    // Н·м/А на выходном валу
    this.d0 = drv.drop_v.at_0A; this.d1 = drv.drop_v.per_A;
    this.Vb = supply.battery_v;
    this.Ilim = drv.current_limit_a || Infinity;            // DRV8870 ограничивает ток по резистору ISEN
  }
  /** Торможение: обмотка замкнута долю времени b, ток гонит противо-ЭДС. */
  evalBrake(b, w) {
    const I = Math.max(-this.Ilim, Math.min(this.Ilim, -this.kE * w / this.R)) * b;
    const Ieff = Math.sign(I) * Math.max(0, Math.abs(I) - this.I0);
    return { I, M: this.kT * Ieff };
  }
  /** Ток и момент при скважности duty (0…1), направлении sgn (±1) и скорости вала w (рад/с). */
  eval(duty, sgn, w) {
    if (duty <= 0) return { I: 0, M: 0 };                                // выход отключён — свободное вращение
    const E = this.kE * w;
    // Vм = duty·(Vb − d0 − d1·|I|)·sgn; решаем относительно I (знак тока совпадает с sgn при разгоне)
    const Vs = duty * Math.max(0, this.Vb - this.d0);
    let I = (sgn * Vs - E) / (this.R + duty * this.d1);
    if (Math.sign(I) !== sgn && I !== 0) I = (sgn * Vs - E) / this.R;   // торможение противо-ЭДС
    if (Math.abs(I) > this.Ilim) I = Math.sign(I) * this.Ilim;
    const Ieff = Math.sign(I) * Math.max(0, Math.abs(I) - this.I0);
    return { I, M: this.kT * Ieff };
  }
  /** Скорость вала, при которой момент равен M (для проскальзывания). */
  speedForTorque(duty, sgn, M) {
    if (duty <= 0) return null;
    const Vs = duty * Math.max(0, this.Vb - this.d0);
    const I = Math.sign(M) * (Math.abs(M) / this.kT + this.I0);
    const Vm = sgn * Vs - this.d1 * duty * I;
    return (Vm - I * this.R) / this.kE;
  }
}

class RobotSim {
  /**
   * @param machine PicoMachine
   * @param prof    профиль робота
   * @param pins    { MOTOR_L_IN1, MOTOR_L_IN2, MOTOR_R_IN1, MOTOR_R_IN2, ENC_L_A, ENC_L_B, ENC_R_A, ENC_R_B, LINE_L, LINE_R }
   * @param field   { width_mm, height_mm, gray: Uint8Array (1 пиксель = 1 мм), pxPerMm }
   */
  constructor(machine, prof, pins, field, pose, world) {
    this.m = machine; this.p = prof; this.pins = pins; this.field = field; this.world = world || null;
    const dr = prof.drive, g = prof.geometry;
    this.motor = new Motor(dr.motor, dr.driver, dr.supply);
    this.r = g.wheels.diameter_mm / 2000;
    this.T = g.wheels.track_mm / 1000;
    this.axleX = g.wheels.axle_x_mm / 1000;
    this.mass = prof.mass_kg;
    this.I = dr.inertia_kgm2 + this.mass * this.axleX * this.axleX;
    this.mu = dr.traction.mu; this.crr = dr.traction.rolling_resistance;
    this.Nw = dr.traction.wheel_load_share * this.mass * G / 2;        // нормальная сила на одно колесо
    this.ratio = dr.motor.gear_ratio; this.ppr = dr.encoder.pulses_per_motor_rev;
    this.encSign = { L: dr.encoder.forward_counts_up.left ? 1 : -1, R: dr.encoder.forward_counts_up.right ? 1 : -1 };
    this.fwdDir = dr.direction.forward_dir_level;
    this.lineResp = prof.sensors.line_sensors.response;
    this.lineMounts = { L: prof.mounts.items.line_L, R: prof.mounts.items.line_R };
    // состояние
    this.x = pose.x; this.z = pose.z; this.yaw = pose.yaw;
    this.v = 0; this.w = 0;                                  // скорость середины оси (м/с) и угловая (рад/с)
    this.wheelAng = { L: 0, R: 0 };                          // угол колеса, рад (вперёд — положительный)
    this.encPhase = { L: 0, R: 0 };                          // фаза энкодера в импульсах (дробная)
    this.wheelW = { L: 0, R: 0 }; this.current = { L: 0, R: 0 }; this.duty = { L: 0, R: 0 };
    this.held = false;                                       // робота держат мышью — колёса в воздухе
    // входы драйвера DRV8870: два на мотор (IN1, IN2)
    if (dr.driver.inputs !== 'in_in') throw new Error('драйвер моторов: поддерживается только DRV8870 (drive.driver.inputs = "in_in")');
    const meter = (pin) => new PulseMeter(machine, pin);
    this.drvIn = { L: [meter(pins.MOTOR_L_IN1), meter(pins.MOTOR_L_IN2)], R: [meter(pins.MOTOR_R_IN1), meter(pins.MOTOR_R_IN2)] };
    this.inF = { L: [0, 0], R: [0, 0] };                     // сглаженные доли «1» на входах
    this.brake = { L: 0, R: 0 };
    // сервоприводы: угол по длительности импульса, скорость по паспорту (app/core/servos.js)
    this.servos = servoUnits(prof).map((u) => {
      const v = u.spec.supply_v, sp = u.spec.speed_s_per_60deg;
      const sPer60 = sp['4.8V'] + (sp['6V'] - sp['4.8V']) * Math.max(0, Math.min(1, (v - 4.8) / 1.2));
      const pin = servoPin(u, pins);
      return { unit: u, angle: u.start, target: u.start, stalled: null,   // вал там, где его оставили на старте
        meter: pin == null ? null : new PulseMeter(machine, pin), rate: 60 / sPer60 };   // град/с
    });
    this.servo = this.servos[0];                              // первый сервопривод — как раньше
    // Sharp: новое значение каждые 38,3 мс, первое — через 43,3 мс после включения
    this.sharp = { nextNs: (prof.sensors.ir_distance.first_output_ms || 43.3) * 1e6, v: 0, dist: null };
    // HC-SR04: запуск по спаду TRIG после импульса ≥ 10 мкс
    this.us = { busy: false, riseNs: null, lastDist: null };
    machine.on('pin', (n, lv, t) => { if (n === pins.US_TRIG) this._onTrig(lv, t); });
    this.m.setPin(pins.US_ECHO, false);
    // начальные уровни энкодеров и датчиков
    for (const s of ['L', 'R']) this._setEnc(s, 0);
    this.updateSensors();
    this._syncWorld();
  }

  // ---------- точки и направления датчиков в сцене ----------
  _toScene(pmm) {   // точка в СК робота (мм) → сцена (м)
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = pmm[0] / 1000, ly = pmm[2] / 1000, lz = -pmm[1] / 1000;
    return { x: this.x + c * lx + s * lz, y: ly, z: this.z - s * lx + c * lz };
  }
  _dirScene(drob) {  // направление в СК робота → сцена
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = drob[0], ly = drob[2], lz = -drob[1];
    return { x: c * lx + s * lz, y: ly, z: -s * lx + c * lz };
  }
  _mountRay(mount, offsetDeg = [0, 0]) {
    const M = require('./geom/mounts.js');
    const rot = mount.rotation_deg.slice(); rot[0] += offsetDeg[0]; rot[1] += offsetDeg[1];
    const d = M.rotMatrix(rot)[0];
    return { p: this._toScene(mount.position_mm), d: this._dirScene(d) };
  }

  // ---------- Sharp GP2Y0A21: V = 21,7/L + 0,13 на 10–80 см; пик на ambiguous_below_mm; ближе — спад ----------
  sharpVoltage(Lcm) {
    const ir = this.p.sensors.ir_distance, c = ir.curve;
    const k = c.dv_10_80 / (1 / 10 - 1 / 80), b = c.v_at_80cm - k / 80;    // по типовым точкам 10 и 80 см
    const Lp = ir.ambiguous_below_mm / 10;
    if (Lcm === null || Lcm > 150) return Math.max(0.25, k / 150 + b);     // нет препятствия — уровень как на 150 см
    if (Lcm >= 10) return k / Lcm + b;
    if (Lcm >= Lp) return k / 10 + b + (c.v_peak - (k / 10 + b)) * (10 - Lcm) / (10 - Lp);
    return c.v_peak * Math.max(0, Lcm) / Lp;
  }
  _updateSharp() {
    if (this.m.nanos < this.sharp.nextNs) return;
    this.sharp.nextNs += this.p.sensors.ir_distance.update_period_ms * 1e6;
    let d = null;
    if (this.world) { const r = this._mountRay(this.p.mounts.items.ir_sharp); d = this.world.ray(r.p, r.d, 1.5); }
    this.sharp.dist = d === null ? null : d * 1000;
    this.sharp.v = this.sharpVoltage(d === null ? null : d * 100);
    this.m.setAnalog(this.pins.IR_SHARP - 26, this.sharp.v);
  }

  // ---------- HC-SR04: конус 15°, эхо = 2d / 343 м/с, без препятствия — 38 мс ----------
  ultrasonicDistance() {
    if (!this.world) return null;
    const us = this.p.sensors.ultrasonic, half = us.beam_deg / 2, mount = this.p.mounts.items.ultrasonic;
    let best = null;
    const dirs = [[0, 0]];
    for (const r of [half / 2, half]) for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; dirs.push([r * Math.cos(a), r * Math.sin(a)]); }
    for (const o of dirs) { const ray = this._mountRay(mount, o); const d = this.world.ray(ray.p, ray.d, us.range_cm[1] / 100); if (d !== null && (best === null || d < best)) best = d; }
    return best;
  }
  _onTrig(lv, t) {
    if (lv === 1) { this.us.riseNs = t; return; }
    if (lv !== 0 || this.us.riseNs === null || this.us.busy) return;
    const width = t - this.us.riseNs; this.us.riseNs = null;
    if (width < 9900) return;                                    // нужен импульс ≥ 10 мкс (допуск 1 % на округление времени)
    const us = this.p.sensors.ultrasonic;
    const d = this.ultrasonicDistance();
    const inRange = d !== null && d * 100 >= us.range_cm[0];
    const echoNs = inRange ? 2 * d / us.sound_m_s * 1e9 : us.no_echo_us * 1000;
    this.us.lastDist = inRange ? d * 1000 : null;
    this.us.busy = true;
    this.m.after(us.burst_us * 1000, () => {
      this.m.setPin(this.pins.US_ECHO, true);
      this.m.after(echoNs, () => { this.m.setPin(this.pins.US_ECHO, false); this.us.busy = false; });
    });
  }

  // ---------- сервопривод ----------
  _updateServo(dt) {
    this.servos.forEach((sv, k) => {
      const spec = sv.unit.spec, pm = sv.meter;
      if (pm && pm.lastRise !== null && pm.lastPulseNs !== null && this.m.nanos - pm.lastRise < 50e6) {
        const [p0, p1] = spec.pulse_range_us, us = pm.pulseUs;
        if (us >= 400 && us <= 2700) {
          const tgt = Math.max(0, Math.min(180, (us - p0) / (p1 - p0) * 180));
          const dead = spec.dead_band_us / (p1 - p0) * 180;
          if (Math.abs(tgt - sv.target) > dead) sv.target = tgt;
        }
      }   // импульсов нет — сервопривод держит последнее положение
      const e = sv.target - sv.angle, stepDeg = sv.rate * dt;
      const next = sv.angle + (Math.abs(e) <= stepDeg ? e : Math.sign(e) * stepDeg);
      // упор: проволока или хват в пол или давят на груз сверху — вал стоит (момент ограничен), программа об этом не знает
      const stop = next !== sv.angle && this.world ? this.world.servoBlocked(k, this.x, this.z, this.yaw, sv.angle, next) : null;
      sv.stalled = stop;
      if (!stop) sv.angle = next;
    });
  }

  /** Углы сервоприводов по порядку servoUnits(profile). */
  servoAngles() { return this.servos.map((sv) => sv.angle); }

  _syncWorld(teleport = false) {
    if (!this.world) return;
    this.world.setRobotPose(this.x, this.z, this.yaw, this.servoAngles(), teleport);
  }

  teleport(pose) { Object.assign(this, { x: pose.x, z: pose.z, yaw: pose.yaw, v: 0, w: 0 }); this._syncWorld(true); this.updateSensors(); }


  /** Один шаг физики длительностью dt (с), затем фронты энкодеров на следующий шаг. */
  step(dt) {
    // скважность ШИМ: среднее за шаг со сглаживанием 2 мс (ШИМ 500 Гц–1 кГц и выше)
    const a = Math.min(1, dt / 0.002);
    const duty = {}, sgn = {};
    for (const sd of ['L', 'R']) {
      this.drvIn[sd].forEach((mt, i) => { this.inF[sd][i] += (mt.takeDuty() - this.inF[sd][i]) * a; });
      const cmd = Drivers.inIn(this.inF[sd][0], this.inF[sd][1]);
      // мотор может быть подключён «наоборот»: тогда «вперёд» драйвера — это назад для колеса
      const flip = (sd === 'L' ? this.fwdDir.left : this.fwdDir.right) !== 1 ? -1 : 1;
      duty[sd] = cmd.duty; sgn[sd] = cmd.sgn * flip; this.brake[sd] = cmd.brake;
    }
    this.duty = { L: duty.L * sgn.L, R: duty.R * sgn.R };

    // скорости колёс по движению шасси (без проскальзывания)
    const vL = this.v - this.w * this.T / 2, vR = this.v + this.w * this.T / 2;
    const F = {}, wW = {};
    for (const [s, vs] of [['L', vL], ['R', vR]]) {
      let wheelW = vs / this.r;
      if (this.held) {
        // колесо в воздухе: крутится со скоростью холостого хода при этой скважности
        const w0 = this.motor.speedForTorque(duty[s], sgn[s], 0);
        wW[s] = w0 === null ? this.wheelW[s] * Math.exp(-dt / 0.05) : w0; F[s] = 0; continue;
      }
      const { I, M } = duty[s] === 0 && this.brake[s] > 0
        ? this.motor.evalBrake(this.brake[s], wheelW)
        : this.motor.eval(duty[s], sgn[s], wheelW);
      let f = M / this.r;
      const fmax = this.mu * this.Nw;
      if (Math.abs(f) > fmax) {                              // проскальзывание: тяга ограничена сцеплением
        f = Math.sign(f) * fmax;
        const ws = this.motor.speedForTorque(duty[s], sgn[s], f * this.r);
        if (ws !== null) wheelW = Math.sign(f) > 0 ? Math.max(wheelW, ws) : Math.min(wheelW, ws);
      }
      F[s] = f; wW[s] = wheelW; this.current[s] = I;
    }
    if (!this.held) {
      // 1) тяга моторов
      const Fx = F.L + F.R, Mz = (F.R - F.L) * this.T / 2;
      this.v += Fx / this.mass * dt; this.w += Mz / this.I * dt;
      // 2) сопротивление на каждом колесе — тормозит до нуля, но не разворачивает:
      //    качение (crr·m·g/2) и, если мотор отключён (ШИМ = 0), трение мотора с редуктором M = kT·I0
      let vLn = this.v - this.w * this.T / 2, vRn = this.v + this.w * this.T / 2;
      const res = (side) => this.crr * this.mass * G / 2 + (duty[side] === 0 ? this.motor.kT * this.motor.I0 / this.r : 0);
      const slow = (vw, R) => { const d = R / (this.mass / 2) * dt; return Math.abs(vw) <= d ? 0 : vw - Math.sign(vw) * d; };
      vLn = slow(vLn, res('L')); vRn = slow(vRn, res('R'));
      this.v = (vLn + vRn) / 2; this.w = (vRn - vLn) / this.T;
      // 3) движение: скорость центра робота = скорость оси − d·w·влево (ось впереди центра на axleX)
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      const fx = c, fz = -s, lx = -s, lz = -c;
      const vcx = this.v * fx - this.axleX * this.w * lx, vcz = this.v * fz - this.axleX * this.w * lz;
      this.x += vcx * dt; this.z += vcz * dt; this.yaw += this.w * dt;
      this._clampField();
      // колёса без проскальзывания крутятся вместе с шасси
      for (const [sd, vw] of [['L', vLn], ['R', vRn]]) if (Math.abs(F[sd]) < this.mu * this.Nw - 1e-9) wW[sd] = vw / this.r;
    } else { this.v = 0; this.w = 0; }
    this.wheelW = wW;
    // энкодеры: фазы на конец шага, фронты — в точные моменты внутри следующего шага
    for (const sd of ['L', 'R']) {
      const dAng = wW[sd] * dt;
      this.wheelAng[sd] += dAng;
      const dPh = dAng / (2 * Math.PI) * this.ratio * this.ppr * this.encSign[sd];
      this._scheduleEnc(sd, this.encPhase[sd], this.encPhase[sd] + dPh, dt);
      this.encPhase[sd] += dPh;
    }
    this._updateServo(dt);
    this._syncWorld();
    if (this.world) { this._worldAcc = (this._worldAcc || 0) + dt; if (this._worldAcc >= this.world.w.timestep - 1e-9) { this.world.step(); this._worldAcc -= this.world.w.timestep; } }
    this.updateSensors();
    this._updateSharp();
  }

  _clampField() {
    const W = this.field.width_mm / 2000, H = this.field.height_mm / 2000;
    this.x = Math.max(-W, Math.min(W, this.x)); this.z = Math.max(-H, Math.min(H, this.z));
  }

  // Квадратурный сигнал: A = 1 при frac(φ) < 0,5; B = 1 при frac(φ + 0,25) < 0,5 — B опережает A на 90°,
  // поэтому при росте φ на каждом фронте A уровни A и B равны и типовой обработчик (A == B ? +1 : −1) считает вверх.
  _levels(ph) { const f = ph - Math.floor(ph), g = (ph + 0.25) - Math.floor(ph + 0.25); return [f < 0.5, g < 0.5]; }
  _setEnc(side, ph) {
    const [A, B] = this._levels(ph);
    this.m.setPin(side === 'L' ? this.pins.ENC_L_A : this.pins.ENC_R_A, A);
    this.m.setPin(side === 'L' ? this.pins.ENC_L_B : this.pins.ENC_R_B, B);
  }
  _scheduleEnc(side, ph0, ph1, dt) {
    if (ph0 === ph1) return;
    // фронты в точках φ = k/4 между ph0 и ph1
    const dir = ph1 > ph0 ? 1 : -1;
    let k = dir > 0 ? Math.floor(ph0 * 4) + 1 : Math.ceil(ph0 * 4) - 1;
    let n = 0;
    while (dir > 0 ? k / 4 <= ph1 : k / 4 >= ph1) {
      const ph = k / 4, t = (ph - ph0) / (ph1 - ph0) * dt * 1e9;
      const target = dir > 0 ? ph + 0.01 : ph - 0.01;          // уровень сразу после фронта
      this.m.after(Math.max(1, t), () => this._setEnc(side, target));
      k += dir; if (++n > 200) break;                       // защита: не больше 200 фронтов за шаг
    }
  }

  /** Положение датчика в СК поля, мм (X вправо, Y вниз). */
  _fieldPoint(mount) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const xr = mount.position_mm[0] / 1000, yr = mount.position_mm[1] / 1000;
    const x = this.x + c * xr + (-s) * yr, z = this.z + (-s) * xr + (-c) * yr;
    return [x * 1000 + this.field.width_mm / 2, z * 1000 + this.field.height_mm / 2];
  }
  /** Отражение под датчиком: среднее по кругу диаметром spot_diameter_mm, 0 — чёрное, 1 — белое. */
  reflectance(X, Y) {
    const f = this.field, R = this.lineResp.spot_diameter_mm / 2, k = f.pxPerMm;
    let sum = 0, n = 0;
    for (let dy = -R; dy <= R; dy += 0.5) for (let dx = -R; dx <= R; dx += 0.5) {
      if (dx * dx + dy * dy > R * R) continue;
      const px = Math.floor((X + dx) * k), py = Math.floor((Y + dy) * k);
      const v = px < 0 || py < 0 || px >= f.wPx || py >= f.hPx ? 255 : f.gray[py * f.wPx + px];   // за полем — светлый пол
      sum += v; n++;
    }
    return n ? sum / n / 255 : 1;
  }
  /** Напряжение модуля TCRT5000: V = Vcc − Rpu·Ic, Ic = Ic_белое · отн.ток(высота) · отражение / 0,9. */
  lineVoltage(lum, heightMm) {
    const r = this.lineResp, h = r.height_rel;
    const refl = r.black_reflectance + (r.white_reflectance - r.black_reflectance) * lum;
    let rel;
    if (heightMm <= h.range_mm[0]) rel = h.rel_at_range_edges * Math.max(0, heightMm) / h.range_mm[0];
    else if (heightMm <= h.peak_mm) rel = h.rel_at_range_edges + (1 - h.rel_at_range_edges) * (heightMm - h.range_mm[0]) / (h.peak_mm - h.range_mm[0]);
    else rel = Math.exp(Math.log(h.rel_at_range_edges) * (heightMm - h.peak_mm) / (h.range_mm[1] - h.peak_mm));
    const ic = r.ic_white_ma / 1000 * rel * refl / r.white_reflectance;
    return Math.max(r.vce_sat_v, r.supply_v - r.pullup_ohm * ic);
  }
  updateSensors() {
    this.line = {};
    for (const [side, ch] of [['L', this.pins.LINE_L - 26], ['R', this.pins.LINE_R - 26]]) {
      const mount = this.lineMounts[side];
      const [X, Y] = this._fieldPoint(mount);
      const lum = this.reflectance(X, Y);
      const v = this.held ? this.lineResp.supply_v : this.lineVoltage(lum, mount.position_mm[2]);   // поднят — отражения нет
      this.m.setAnalog(ch, v);
      this.line[side] = { refl: lum, v, X, Y };
    }
  }

  state() {
    return {
      x: this.x, z: this.z, yaw: this.yaw, v: this.v, w: this.w,
      duty: this.duty, current: this.current, wheelAng: this.wheelAng,
      enc: { L: Math.round(this.encPhase.L * 4), R: Math.round(this.encPhase.R * 4) },
      line: { L: this.line.L.v, R: this.line.R.v },
      servo: this.servo ? this.servo.angle : null, servoStall: this.servo ? this.servo.stalled || null : null,
      servos: this.servos.map((sv) => ({ angle: sv.angle, stall: sv.stalled || null })), sharp: { v: this.sharp.v, dist: this.sharp.dist }, us: this.us.lastDist,
      cargo: this.world ? this.world.cargoState() : [],
      objects: this.world ? this.world.objectState() : [],
    };
  }
}

module.exports = { RobotSim, Motor };
