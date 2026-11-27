'use strict';
/**
 * Заглушка контроллера для проверок без прошивки и без arduino-cli: уровни выводов задаёт тест,
 * время идёт шагами. ШИМ задаётся как у analogWrite (1 кГц), АЦП читается как analogRead (10 бит). Повторяет то, что RobotSim берёт у PicoMachine: on('pin'), level, setPin,
 * setAnalog, after, nanos.
 */
class StubMachine {
  constructor() { this.nanos = 0; this.lv = {}; this.out = {}; this.handlers = []; this.edges = {}; this.q = []; this.pwm = []; this.adc = {}; }
  on(ev, fn) { if (ev === 'pin') this.handlers.push(fn); }
  level(pin) { return this.lv[pin] ?? 0; }
  /** Вывод контроллера меняет уровень (как будто его переключила программа). */
  drive(pin, v) { if (this.lv[pin] === v) return; this.lv[pin] = v; for (const h of this.handlers) h(pin, v, this.nanos); }
  /** Импульсы сервопривода: 50 Гц, заданная длительность (мкс); null — импульсов нет. */
  servo(pin, us) { this.pwm = this.pwm.filter((p) => p.pin !== pin); if (us != null) this.pwm.push({ pin, us, period: 20e6, next: this.nanos }); }
  /** analogWrite(pin, value) при ШИМ 1 кГц и диапазоне 0…255: 0 — постоянный «0», 255 — постоянная «1». */
  analogWrite(pin, value) {
    this.pwm = this.pwm.filter((p) => p.pin !== pin);
    const v = Math.max(0, Math.min(255, Math.round(value)));
    if (v === 0 || v === 255) { this.drive(pin, v ? 1 : 0); return; }
    this.pwm.push({ pin, us: v / 255 * 1000, period: 1e6, next: this.nanos });
  }
  /** analogRead(вывод GP26…GP28): 10 бит, как у Arduino-Pico по умолчанию. */
  analogRead(pin) { return Math.round(Math.max(0, Math.min(3.3, this.adc[pin - 26] || 0)) / 3.3 * 4095) >> 2; }
  setPin(pin, v) { const b = v ? 1 : 0; if (this.out[pin] !== b) this.edges[pin] = (this.edges[pin] || 0) + 1; this.out[pin] = b; }
  setAnalog(channel, volts) { this.adc[channel] = volts; }
  after(ns, fn) { this.q.push([this.nanos + ns, fn]); }
  advance(ns) {
    const end = this.nanos + ns;
    for (;;) {
      // ближайшее событие: таймер RobotSim или фронт импульса сервопривода
      let t = Infinity, kind = null, item = null;
      for (const e of this.q) if (e[0] <= end && e[0] < t) { t = e[0]; kind = 'q'; item = e; }
      for (const p of this.pwm) {
        const rise = p.next, fall = p.next + p.us * 1000;
        if (this.lv[p.pin] === 1 && fall <= end && fall < t) { t = fall; kind = 'fall'; item = p; }
        else if (this.lv[p.pin] !== 1 && rise <= end && rise < t) { t = rise; kind = 'rise'; item = p; }
      }
      if (!kind) break;
      this.nanos = t;
      if (kind === 'q') { this.q.splice(this.q.indexOf(item), 1); item[1](); }
      else if (kind === 'rise') this.drive(item.pin, 1);
      else { this.drive(item.pin, 0); item.next += item.period; }
    }
    this.nanos = end;
  }
}

/** Белое поле для датчиков линии. */
function whiteField(wMm = 3000, hMm = 2000) {
  return { width_mm: wMm, height_mm: hMm, gray: new Uint8Array(wMm * hMm).fill(255), wPx: wMm, hPx: hMm, pxPerMm: 1 };
}

module.exports = { StubMachine, whiteField };
