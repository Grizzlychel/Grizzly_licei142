'use strict';
/**
 * PicoMachine — Raspberry Pi Pico (RP2040) на эмуляторе rp2040js с поправками,
 * найденными при проверке распиновки (docs/pinout.md, раздел 4):
 *   1. такт ядра берётся из прошивки (Arduino-Pico по умолчанию 200 МГц), а не 125 МГц;
 *   2. автоматы PIO шагают синхронно с ядром с учётом делителя (библиотека Servo работает через PIO);
 *   3. на входы подаются только реальные изменения уровня (rp2040js ставит флаг фронта на любой вызов);
 *   4. Serial (USB CDC) и Serial1/Serial2 (UART0/UART1) выводятся как текст.
 *
 * Время эмуляции (clock.nanos) не связано с реальным: вызывающий код шагает run(ns)
 * и сам решает, как синхронизировать с физикой и экраном.
 */
const { StringDecoder } = require('string_decoder');
const { EventEmitter } = require('events');
const { Simulator, USBCDC, GPIOPinState, ConsoleLogger, LogLevel } = require('rp2040js');
const bootromB1 = require('./bootrom-b1.js');

// rp2040js не знает регистра SIO FIFO_ST (смещение 0x50) и на каждую запись в него печатает предупреждение.
// Ядро Arduino-Pico пишет туда при старте, чтобы сбросить флаги очереди между ядрами, — это безвредно.
// Убираем только это сообщение; остальные предупреждения эмулятора видны как раньше.
if (!console.warn.__vsoshSio) {
  const warn = console.warn;
  console.warn = Object.assign((...a) => { if (typeof a[0] === 'string' && a[0].startsWith('Write to invalid SIO address: 50,')) return; warn(...a); }, { __vsoshSio: true });
}

class PicoMachine extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.cpuHz = opts.cpuHz || 200e6;
    this.cycleNanos = 1e9 / this.cpuHz;
    this.sim = new Simulator();
    this.mcu = this.sim.rp2040;
    this.clock = this.sim.clock;
    this.mcu.logger = new ConsoleLogger(opts.logLevel ?? LogLevel.Error);
    this.mcu.loadBootrom(bootromB1);
    this._inState = new Map();
    this._pinT = null;                          // время текущего шага PIO — для отметки изменений выводов
    this._pinLevel = new Array(30).fill(-1);
    this.i2cDevices = [new Map(), new Map()];
    this._setupPIO();
    this._setupSerial();
    this._setupI2C();
    this._setupPinEvents();
  }

  /** Загрузить прошивку (.bin из arduino-cli) и сбросить ядро на начало флеш-памяти. */
  load(bin) {
    this.mcu.flash.set(bin, 0);
    this.mcu.core.PC = 0x10000000;
  }

  get nanos() { return this.clock.nanos; }

  /** Выполнять до момента времени эмуляции untilNanos. */
  runUntil(untilNanos) {
    const { mcu, clock } = this;
    while (clock.nanos < untilNanos) {
      if (mcu.core.waiting) {
        const d = clock.nanosToNextAlarm;
        const step = isFinite(d) && d > 0 ? Math.min(d, 1000, untilNanos - clock.nanos) : Math.min(1000, untilNanos - clock.nanos);
        clock.tick(step);
        this._stepPIO(step / this.cycleNanos);
      } else {
        const c = mcu.core.executeInstruction();
        clock.tick(c * this.cycleNanos);
        this._stepPIO(c);
      }
    }
  }

  /** Выполнять ns наносекунд времени эмуляции. */
  run(ns) { this.runUntil(this.clock.nanos + ns); }

  // --- Входы -----------------------------------------------------------------
  /** Цифровой вход: true — 3,3 В, false — 0 В. Повторный тот же уровень игнорируется. */
  setPin(n, high) {
    high = !!high;
    if (this._inState.get(n) === high) return;
    this._inState.set(n, high);
    this.mcu.gpio[n].setInputValue(high);
  }

  /** Аналоговый вход: канал 0–3 (GP26–GP29), напряжение 0–3,3 В. */
  setAnalog(channel, volts) {
    const v = Math.max(0, Math.min(3.3, volts));
    this.mcu.adc.channelValues[channel] = Math.round(v / 3.3 * 4095);
  }

  /** Уровень вывода: 1, 0 или −1 (вход / не управляется). */
  level(n) {
    const s = this.mcu.gpio[n].value;
    return s === GPIOPinState.High ? 1 : s === GPIOPinState.Low ? 0 : -1;
  }

  /** Подключить устройство I2C: handler = { write(byte) → ack, read() → byte, start?(), stop?() }. */
  /** Устройство на шине I²C (дисплей, датчик ориентации): без него адрес не отвечает (NACK), как на пустой шине. */
  addI2CDevice(bus, addr, handler) { this.i2cDevices[bus].set(addr, handler); }

  /** Таймер в шкале эмуляции: вызвать fn через ns наносекунд. */
  after(ns, fn) { const a = this.clock.createAlarm(fn); a.schedule(ns); return a; }

  // --- Внутреннее ------------------------------------------------------------
  _setupPIO() {
    for (const pio of this.mcu.pio) pio.run = () => {};
  }

  /**
   * Шаги автоматов PIO за cycles тактов ядра (часы уже продвинуты). У каждого автомата — запас тактов PIO
   * (m._vsoshAcc): команда тратит 1 + задержку [n] тактов. rp2040js считает задержку только в счётчике
   * cycles, а step() выполняет команду сразу — без этого учёта импульсы с задержками (адресные светодиоды:
   * 0,3 и 0,6 мкс) были бы одинаковой длины. Изменение вывода получает время своей команды, а не конца
   * пачки (пока ядро ждёт, пачка длится до 1 мкс).
   */
  _stepPIO(cycles) {
    for (const pio of this.mcu.pio) {
      for (const m of pio.machines) {
        if (!m.enabled) { m._vsoshAcc = 0; continue; }
        const div = (m.clockDivInt || 65536) + m.clockDivFrac / 256;
        let acc = (m._vsoshAcc || 0) + cycles / div;     // запас тактов PIO; команда с задержкой уводит в долг
        while (acc >= 1) {
          const before = m.cycles;
          m.step();
          if (pio.pinValues !== pio.oldPinValues || pio.pinDirections !== pio.oldPinDirections) {
            this._pinT = this.clock.nanos - (acc - 1) * div * this.cycleNanos;   // момент начала этой команды
            pio.checkChangedPins();
          }
          const used = m.cycles - before;
          acc -= used > 1 ? used : 1;
        }
        m._vsoshAcc = acc;
      }
    }
    this._pinT = null;
  }

  _setupSerial() {
    // Программа шлёт текст в UTF-8 (так его сохраняет Arduino IDE): русские буквы — по два байта,
    // декодер собирает их и не рвёт символ на границе порции.
    const dec = (port) => {
      const utf8 = new StringDecoder('utf8');
      let buf = '';
      return (b) => {
        buf += utf8.write(Buffer.from([b]));
        if (b === 10 || buf.length > 256) { this.emit('serial', port, buf); buf = ''; }
      };
    };
    this.mcu.uart[0].onByte = dec('Serial1');
    this.mcu.uart[1].onByte = dec('Serial2');
    this.cdc = new USBCDC(this.mcu.usbCtrl);
    const usbDec = dec('Serial');
    this.cdc.onSerialData = (bytes) => { for (const b of bytes) usbDec(b); };
    this.cdc.onDeviceConnected = () => this.emit('usb-connected');
  }

  /** Отправить текст в Serial (USB) программы. */
  serialWrite(text) { for (const ch of Buffer.from(text, 'utf8')) this.cdc.sendSerialByte(ch); }

  _setupI2C() {
    this.mcu.i2c.forEach((i2c, bus) => {
      let cur = null;
      i2c.onStart = () => i2c.completeStart();
      i2c.onConnect = (addr, mode) => {
        cur = this.i2cDevices[bus].get(addr) || null;
        if (cur && cur.start) cur.start(mode);
        i2c.completeConnect(!!cur);
      };
      i2c.onWriteByte = (b) => i2c.completeWrite(cur ? cur.write(b) !== false : false);
      i2c.onReadByte = () => i2c.completeRead(cur ? cur.read() & 0xff : 0xff);
      i2c.onStop = () => { if (cur && cur.stop) cur.stop(); cur = null; i2c.completeStop(); };
    });
  }

  _setupPinEvents() {
    this.mcu.gpio.forEach((pin, n) => {
      if (n > 29) return;
      pin.addListener(() => {
        const lv = this.level(n);
        if (lv === this._pinLevel[n]) return;
        this._pinLevel[n] = lv;
        this.emit('pin', n, lv, this._pinT != null ? this._pinT : this.clock.nanos);
      });
    });
  }
}

/**
 * Измеритель импульсов на выводе: скважность ШИМ, длительность импульса сервопривода, период.
 */
class PulseMeter {
  constructor(machine, pin) {
    this.m = machine; this.pin = pin;
    this.lv = machine.level(pin); this.since = machine.nanos;
    this.lastRise = null; this.lastPulseNs = null; this.lastPeriodNs = null;
    this.highNs = 0; this.totalNs = 0;
    machine.on('pin', (n, lv, t) => {
      if (n !== pin) return;
      if (this.lv === 1) this.highNs += t - this.since;
      if (this.lv >= 0) this.totalNs += t - this.since;
      if (lv === 1) { if (this.lastRise !== null) this.lastPeriodNs = t - this.lastRise; this.lastRise = t; }
      if (lv === 0 && this.lastRise !== null) this.lastPulseNs = t - this.lastRise;
      this.lv = lv; this.since = t;
    });
  }
  /** Доля времени в «1» с момента прошлого вызова (для ШИМ моторов). */
  takeDuty() {
    const t = this.m.nanos, extraHigh = this.lv === 1 ? t - this.since : 0, extra = this.lv >= 0 ? t - this.since : 0;
    const total = this.totalNs + extra, d = total > 0 ? (this.highNs + extraHigh) / total : (this.lv === 1 ? 1 : 0);
    this.highNs = 0; this.totalNs = 0; this.since = t;
    return d;
  }
  get pulseUs() { return this.lastPulseNs === null ? null : this.lastPulseNs / 1000; }
  get periodUs() { return this.lastPeriodNs === null ? null : this.lastPeriodNs / 1000; }
}

module.exports = { PicoMachine, PulseMeter };
