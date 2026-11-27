'use strict';
/**
 * «Учебное поле» для занятий с «БУБОЙ»: баннер 3000 × 1600 мм (1 пиксель = 1 мм) и разметка с шестью
 * занятиями от простого к сложному. Каждое занятие — задание с критериями судьи (как в редакторе поля)
 * и с полем lesson: уровень, цель, подсказки, заготовка скетча и решение для учителя.
 *
 * Что нарисовано (X вправо, Y вниз, мм):
 *   СТАРТ 1 — квадрат 350 × 350 внизу слева; от него вправо — ФИНИШ 1 и стенка у правого края (занятия 1, 2, 3, 5);
 *   над СТАРТОМ 1 — черта 1 (чёрная, 30 мм) для занятия «Туда и обратно»;
 *   СТАРТ 2 вверху слева — начало чёрной линии 30 мм: прямо, дуга R 300, вниз до ФИНИША 2 (занятие 4);
 *   ринг справа вверху: белый круг R 330 с чёрной границей 30 мм и кубиком (занятие 6).
 * Зоны залиты светлыми тонами: датчик линии видит их почти как белое.
 *
 * Запуск: node tools/fields/uchebnoe-pole.js   (перезаписывает fields/uchebnoe-pole/field.png и field.json)
 */
const fs = require('fs');
const path = require('path');
const { PNG } = (() => {
  for (const p of ['pngjs', '../../app/node_modules/pngjs', '../../app-win/resources/app/node_modules/pngjs']) {
    try { return require(p); } catch { /* ищем дальше */ }
  }
  throw new Error('не найдена библиотека pngjs (она в зависимостях приложения)');
})();

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'fields', 'uchebnoe-pole');
const W = 3000, H = 1600, LINE = 30;

// ---------- геометрия ----------
const START1 = [100, 1150, 350, 350];
const FINISH1 = [800, 1125, 400, 400];
const WALL = { x: 2900, y0: 1075, y1: 1525, t: 20, h: 120 };
const WALLSTOP = [2450, 1125, WALL.x - WALL.t / 2 - 2450, 400];
const MARK1_Y = 800;                                   // черта 1 над стартом 1
const MARK1_X = [80, 520];
const START2 = [100, 150, 350, 350];
const LINE_Y = 325, ARC_R = 300, ARC_C = [1300, LINE_Y + ARC_R], LINE_END_Y = 950;   // линия занятия 4
const FINISH2 = [ARC_C[0] + ARC_R - 200, 700, 400, 450];
const RING = { c: [2450, 420], r: 330 };
const START3 = [RING.c[0] - 175, RING.c[1] - 125, 250, 250];
const CUBE = { id: 'CUBE', size: 60, at: [RING.c[0] + 230, RING.c[1]] };

// ---------- баннер ----------
const png = new PNG({ width: W, height: H });
png.data.fill(255);
const put = (x, y, c) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) << 2; png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255;
};
const fillRect = (x, y, w, h, c) => { for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) put(i, j, c); };
const frame = (r, c, t = 6) => { const [x, y, w, h] = r; fillRect(x, y, w, t, c); fillRect(x, y + h - t, w, t, c); fillRect(x, y, t, h, c); fillRect(x + w - t, y, t, h, c); };
const BLACK = [20, 20, 20];
const TINT = { start: [214, 238, 214], finish: [212, 226, 250], stop: [250, 238, 196] };
const EDGE = { start: [120, 170, 120], finish: [110, 140, 200], stop: [200, 170, 80] };
const zoneArt = (r, k) => { fillRect(...r, TINT[k]); frame(r, EDGE[k]); };

zoneArt(START1, 'start'); zoneArt(START2, 'start'); zoneArt(FINISH1, 'finish'); zoneArt(FINISH2, 'finish'); zoneArt(WALLSTOP, 'stop');
// ринг: граница 30 мм снаружи круга R
for (let y = RING.c[1] - RING.r - LINE; y <= RING.c[1] + RING.r + LINE; y++) {
  for (let x = RING.c[0] - RING.r - LINE; x <= RING.c[0] + RING.r + LINE; x++) {
    const d = Math.hypot(x - RING.c[0], y - RING.c[1]);
    if (d >= RING.r && d <= RING.r + LINE) put(x, y, BLACK);
  }
}
zoneArt(START3, 'start');
// черта 1
fillRect(MARK1_X[0], MARK1_Y - LINE / 2, MARK1_X[1] - MARK1_X[0], LINE, BLACK);
// линия занятия 4: прямо от середины старта 2, дуга вниз, прямо вниз; конец линии — в финише 2
const sx = START2[0] + START2[2] / 2;
fillRect(sx, LINE_Y - LINE / 2, ARC_C[0] - sx, LINE, BLACK);
for (let y = LINE_Y - LINE; y <= ARC_C[1]; y++) {
  for (let x = ARC_C[0]; x <= ARC_C[0] + ARC_R + LINE; x++) {
    const d = Math.hypot(x - ARC_C[0], y - ARC_C[1]);
    if (Math.abs(d - ARC_R) <= LINE / 2) put(x, y, BLACK);
  }
}
fillRect(ARC_C[0] + ARC_R - LINE / 2, ARC_C[1], LINE, LINE_END_Y - ARC_C[1], BLACK);
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, 'field.png'), PNG.sync.write(png));

// ---------- разметка и занятия ----------
const rect = (id, label, r) => ({ id, label, kind: 'rect', rect: r.map((v) => Math.round(v * 10) / 10) });
const sk = (n, kind) => `${kind}/zanyatie-${n}.ino`;
const tasks = [
  {
    n: 1, title: 'Привет, экран', time_limit_s: 30, start: { zone: 'START1', yaw_deg: 0 },
    text: 'Выведите на экран робота в первой строке слово HELLO крупным или обычным шрифтом. Робот стоит в стартовом квадрате.',
    lesson: {
      level: 1, goal: 'дисплей SSD1306 по I²C, библиотека Adafruit SSD1306',
      hints: [
        'Подключите библиотеки: #include <Adafruit_GFX.h> и #include <Adafruit_SSD1306.h>. Экран 128 × 64, адрес OLED_ADDR (0x3C).',
        'В setup(): oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR); затем clearDisplay(), setTextColor(SSD1306_WHITE), setCursor(0, 0), print("HELLO") и обязательно display().',
        'Судья читает только латиницу и цифры стандартного шрифта. Русские буквы этот шрифт не выводит.',
      ],
      sketch: sk(1, 'zagotovki'), solution: sk(1, 'resheniya'),
    },
    score: [
      { points: 2, check: 'display_line', args: { n: 1, text: 'HELLO' }, text: 'в первой строке экрана — HELLO' },
      { points: 1, check: 'robot_in_zone', args: { zone: 'START1' }, text: 'робот остался в стартовом квадрате' },
    ],
  },
  {
    n: 2, title: 'Вперёд до финиша', time_limit_s: 30, start: { zone: 'START1', yaw_deg: 0 },
    text: 'По нажатию кнопки SB1 проехать прямо около 70 см и остановиться так, чтобы робот целиком стоял в синем квадрате ФИНИШ 1.',
    lesson: {
      level: 1, goal: 'моторы через DRV8870, ожидание кнопки, езда по времени или по энкодерам',
      hints: [
        'Мотор вперёд: analogWrite(IN1, скорость); analogWrite(IN2, 0). Стоп: оба входа 0 (выбег) или оба 255 (торможение).',
        'Подождите нажатия SB1: while (digitalRead(BTN_1) == LOW) {} — кнопка «Старт» в панели нажимает SB1 за вас.',
        'Точнее всего — по энкодерам: один оборот колеса Ø62,8 мм — это 197 мм пути, 2 × 11 × 57,1 ≈ 1256 отсчётов по обоим фронтам канала A.',
      ],
      sketch: sk(2, 'zagotovki'), solution: sk(2, 'resheniya'),
    },
    score: [
      { points: 2, check: 'robot_in_zone', args: { zone: 'FINISH1' }, text: 'робот целиком в квадрате ФИНИШ 1' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
  {
    n: 3, title: 'Туда и обратно', time_limit_s: 45, start: { zone: 'START1', yaw_deg: 90 },
    text: 'Робот смотрит вверх, на чёрную черту. Целиком переехать за черту, развернуться на 180° и вернуться в стартовый квадрат.',
    lesson: {
      level: 2, goal: 'разворот на месте, счёт энкодеров, последовательность действий',
      hints: [
        'Разворот на месте: левое колесо назад, правое вперёд с одинаковой скоростью. Колея 173,8 мм — на 180° каждое колесо проходит π · 173,8 / 2 ≈ 273 мм.',
        'Делите программу на функции: forward(мм), turn(градусы) — и вызывайте их по очереди.',
        'Если робот проскакивает — снижайте скорость перед остановкой или тормозите (оба входа 255).',
      ],
      sketch: sk(3, 'zagotovki'), solution: sk(3, 'resheniya'),
    },
    score: [
      { points: 1, check: 'robot_beyond_line', args: { mark: 1 }, text: 'робот целиком переехал черту' },
      { points: 1, check: 'robot_turned', args: { deg: 180 }, text: 'робот развернулся на 180°' },
      { points: 1, check: 'robot_in_zone', args: { zone: 'START1' }, text: 'робот вернулся в стартовый квадрат' },
    ],
  },
  {
    n: 4, title: 'По линии', time_limit_s: 60, start: { zone: 'START2', yaw_deg: 0 },
    text: 'Проехать по чёрной линии до её конца и остановиться в синем квадрате ФИНИШ 2.',
    lesson: {
      level: 2, goal: 'два датчика линии, П-регулятор, остановка в конце линии',
      hints: [
        'analogRead(LINE_L) и analogRead(LINE_R): на белом около 90, на чёрном около 940.',
        'П-регулятор: u = K · (левый − правый); левый мотор BASE − u, правый BASE + u. Начните с BASE 150 и K 0,18.',
        'Линия кончилась — оба датчика видят белое. Подождите 50–100 мс подряд, чтобы не остановиться на случайной ошибке, и выключите моторы.',
      ],
      sketch: sk(4, 'zagotovki'), solution: sk(4, 'resheniya'),
    },
    score: [
      { points: 2, check: 'robot_in_zone', args: { zone: 'FINISH2' }, text: 'робот целиком в квадрате ФИНИШ 2' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
  {
    n: 5, title: 'Стоп у стенки', time_limit_s: 45, start: { zone: 'START1', yaw_deg: 0 },
    text: 'Ехать к стенке у правого края поля и остановиться в жёлтой полосе перед ней, не врезавшись. Расстояние меряйте дальномером Sharp на переду робота.',
    lesson: {
      level: 3, goal: 'дальномер Sharp GP2Y0A21, порог по напряжению, плавная остановка',
      hints: [
        'analogRead(IR_SHARP): чем ближе препятствие, тем больше число. На 30 см — около 260, на 15 см — около 490, на 10 см — около 710.',
        'Новое значение Sharp — раз в 38 мс: не читайте его чаще и сглаживайте среднее по нескольким замерам.',
        'Если дальномер стоит сбоку — переставьте его на переднюю стенку в редакторе робота (кнопка ✎ у надписи «Робот»).',
      ],
      sketch: sk(5, 'zagotovki'), solution: sk(5, 'resheniya'),
    },
    score: [
      { points: 2, check: 'robot_in_zone', args: { zone: 'WALLSTOP' }, text: 'робот целиком в полосе перед стенкой' },
      { points: 1, check: 'robot_stopped', args: {}, text: 'робот остановился' },
    ],
  },
  {
    n: 6, title: 'Вытолкни кубик', time_limit_s: 45, start: { zone: 'START3', yaw_deg: 0 },
    text: 'В ринге лежит кубик. Вытолкнуть его целиком за чёрную границу, а самому не покинуть ринг полностью.',
    lesson: {
      level: 3, goal: 'толкание предмета, ограничение пути по энкодерам',
      hints: [
        'Кубик стоит прямо перед роботом — достаточно ехать прямо и вовремя остановиться.',
        'Посчитайте путь: от центра ринга до границы 330 мм; кубику нужно уйти за неё целиком, а роботу — нет.',
        'Хват можно повернуть так, чтобы он не мешал: s.attach(SERVO_PIN, 500, 2500); s.write(угол).',
      ],
      sketch: sk(6, 'zagotovki'), solution: sk(6, 'resheniya'),
    },
    score: [
      { points: 2, check: 'object_outside_zone', args: { zone: 'RINGOUT', object: 'CUBE' }, text: 'кубик целиком за границей ринга' },
      { points: 1, check: 'robot_crosses_zone', args: { zone: 'RING' }, text: 'робот не покинул ринг целиком' },
    ],
  },
];

const field = {
  units: 'mm', origin: 'левый верхний угол баннера, ось X вправо, ось Y вниз', size_mm: [W, H],
  texture: 'field.png', texture_px_per_mm: 1, line_width_mm: LINE,
  id: 'uchebnoe-pole', title: 'Учебное поле', short_title: 'Учебное поле',
  description: 'Шесть занятий с роботом «БУБА» от простого к сложному: экран, езда по энкодерам, разворот, линия, дальномер, толкание. У каждого занятия — подсказки, заготовка скетча и проверка судьёй.',
  source: 'tools/fields/uchebnoe-pole.js',
  zones: [
    rect('START1', 'старт 1', START1), rect('FINISH1', 'финиш 1', FINISH1), rect('WALLSTOP', 'стоп у стенки', WALLSTOP),
    rect('START2', 'старт 2', START2), rect('FINISH2', 'финиш 2', FINISH2), rect('START3', 'старт 3', START3),
    { id: 'RING', label: 'ринг', kind: 'circle', center: RING.c, r: RING.r },
    { id: 'RINGOUT', label: 'граница ринга', kind: 'circle', center: RING.c, r: RING.r + LINE },
  ],
  scale: { id: 'SCALE', kind: 'scale_lines', x_range: MARK1_X, marks: [{ value: 1, y: MARK1_Y }] },
  objects: [
    { id: 'WALL', shape: 'box', center: [WALL.x, (WALL.y0 + WALL.y1) / 2], size_mm: [WALL.t, WALL.y1 - WALL.y0, WALL.h], angle_deg: 0, fixed: true, color: '#8a8f99' },
    { id: CUBE.id, shape: 'box', center: CUBE.at, size_mm: [CUBE.size, CUBE.size, CUBE.size], angle_deg: 0, fixed: false, mass_g: 60, friction: 0.4, color: '#e0a030' },
  ],
  start: { zone: 'START1', yaw_deg: 0 },
  tour: { judge: 'criteria', lessons: true },
  tasks,
  generator: 'node tools/fields/uchebnoe-pole.js',
};
fs.writeFileSync(path.join(DIR, 'field.json'), JSON.stringify(field, null, 2) + '\n');
console.log(`fields/uchebnoe-pole: баннер ${W} × ${H}, занятий ${tasks.length}`);
