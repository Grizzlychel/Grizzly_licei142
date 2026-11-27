'use strict';
/**
 * «Разбор дня 1»: занятия на настоящем «Поле 1» ЗЭ ВсОШ 2026 (fields/zakl-2026-day1/) — задачи 1, 2, 5, 6
 * целиком, с тем же встроенным судьёй, что на туре. Скрипт дописывает в field.json задачам поле lesson
 * (уровень, цель, подсказки, заготовка, решение) и курс робота на старте, и пишет скетчи в zagotovki/ и resheniya/.
 * Остальные задачи дня 1 и сама разметка поля не меняются. Повторный запуск даёт тот же результат.
 * Запуск: node tools/fields/razbor-day1.js
 */
const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..', '..', 'fields', 'zakl-2026-day1');
const FILE = path.join(DIR, 'field.json');

// ---------- общие куски скетча: те же, что в занятиях «Учебного поля» ----------
const HEAD = (n, title, what) => `// Разбор дня 1, задача ${n}. ${title}
// ${what}
// Поле 1 (ЗЭ ВсОШ 2026), робот «БУБА». Порядок: «Загрузить» → «Жеребьёвка» → «Старт» → «Финиш и оценка».
`;
const OLED_INC = `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
`;
const ROBOT = `#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)
const float TURN_90 = 3.14159 * 173.8 / 4;                      // путь колеса при повороте на месте на 90°, мм

volatile long encL = 0, encR = 0;
void isrL() { encL += (digitalRead(ENC_L_A) == digitalRead(ENC_L_B)) ? 1 : -1; }
void isrR() { encR += (digitalRead(ENC_R_A) == digitalRead(ENC_R_B)) ? 1 : -1; }
long countsL() { noInterrupts(); long v = encL; interrupts(); return v; }

// Один мотор: v от −255 (назад) до 255 (вперёд)
void motor(int in1, int in2, int v) {
  v = constrain(v, -255, 255);
  if (v >= 0) { analogWrite(in1, v); analogWrite(in2, 0); }
  else        { analogWrite(in1, 0); analogWrite(in2, -v); }
}
void drive(int l, int r) { motor(MOTOR_L_IN1, MOTOR_L_IN2, l); motor(MOTOR_R_IN1, MOTOR_R_IN2, r); }
void brake() {      // оба входа 1 — торможение
  analogWrite(MOTOR_L_IN1, 255); analogWrite(MOTOR_L_IN2, 255);
  analogWrite(MOTOR_R_IN1, 255); analogWrite(MOTOR_R_IN2, 255);
}
void stopMotors() { drive(0, 0); }  // оба входа 0 — выбег

void setupRobot() {
  Serial.begin(115200);
  pinMode(BTN_1, INPUT);
  pinMode(ENC_L_A, INPUT); pinMode(ENC_L_B, INPUT); pinMode(ENC_R_A, INPUT); pinMode(ENC_R_B, INPUT);
  attachInterrupt(digitalPinToInterrupt(ENC_L_A), isrL, CHANGE);
  attachInterrupt(digitalPinToInterrupt(ENC_R_A), isrR, CHANGE);
  stopMotors();
}

// Ждать нажатия SB1 (кнопка «Старт» в панели заданий нажимает её сама). Нажата — HIGH.
void waitStart() {
  while (digitalRead(BTN_1) == LOW) delay(1);
  delay(200);
}

// Проехать mm миллиметров: sl, sr — направления колёс (1 — вперёд, −1 — назад).
// Путь считается по левому энкодеру; за 60 мм до конца — медленнее, в конце — торможение.
void move(float mm, int speed, int sl, int sr) {
  long c0 = countsL();
  long target = (long)(mm * COUNTS_PER_MM);
  drive(sl * speed, sr * speed);
  while (true) {
    long left = target - labs(countsL() - c0);
    if (left <= 0) break;
    if (left < 60 * COUNTS_PER_MM) { int s = max(90, (int)(speed * 0.6)); drive(sl * s, sr * s); }
    delay(1);
  }
  brake(); delay(300); stopMotors();
}
void forward(float mm, int speed)  { move(mm, speed, 1, 1); }
void backward(float mm, int speed) { move(mm, speed, -1, -1); }
void turnLeft(float deg)  { move(TURN_90 * deg / 90, 120, -1, 1); }
void turnRight(float deg) { move(TURN_90 * deg / 90, 120, 1, -1); }
`;
const US = `
// HC-SR04 на левом боку: расстояние в мм, 0 — эха нет
long usMm() {
  digitalWrite(US_TRIG, LOW); delayMicroseconds(2);
  digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  unsigned long t = pulseIn(US_ECHO, HIGH, 30000UL);
  return (long)(t * 343UL / 2000UL);
}
`;
const OLED = `
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
void setupOled() {
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.clearDisplay(); oled.display();
}
`;

// ---------- задачи ----------
const TASKS = {
  1: {
    yaw: 90,
    lesson: {
      level: 2,
      goal: 'толкание груза на заданную черту шкалы, расчёт пути по размерам поля',
      hints: [
        'Робот стоит в середине жёлтой зоны (Y = 1275 мм), груз — вплотную перед ним: центр груза на 189 мм ближе к шкале (105 мм — половина «БУБЫ», 83 мм — половина груза, 1 мм зазор).',
        'Черта с подписью v стоит на Y = 1100 − 10·v мм: черта 50 — на Y = 600. Центр груза надо подвинуть с 1086 до 600 — это около 486 мм.',
        'Толкайте медленно (ШИМ 130–150), чтобы груз не уехал по инерции, а после остановки отъедьте назад на 100 мм: робот не должен касаться груза.',
      ],
      what: 'дотолкать груз до черты 50 и отъехать от него.',
      sol: `void setup() {
  setupRobot();
  waitStart();
  forward(486, 140);     // центр груза: 1275 − 189 = 1086 → 600 (черта 50)
  backward(100, 140);    // отъехать: робот не касается груза
}

void loop() {}
`,
      tpl: `void setup() {
  setupRobot();
  waitStart();
  // TODO: толкнуть груз вперёд так, чтобы он встал на черту 50 (сколько миллиметров?).
  // TODO: отъехать назад, чтобы робот не касался груза.
}

void loop() {}
`,
    },
  },
  2: {
    yaw: 90,
    lesson: {
      level: 2,
      goal: 'путь по шкале, разворот на 180° на месте, возврат в зону',
      hints: [
        '«Целиком за черту 70» — весь робот, вместе с задней кромкой: черта 70 на Y = 400, задняя кромка «БУБЫ» на 105 мм позади центра. Центр должен оказаться выше Y ≈ 280.',
        'От центра жёлтой зоны (Y = 1275) до Y = 225 — 1050 мм. Разворот на 180° на месте — путь колеса π·173,8/2 ≈ 273 мм, колёса в разные стороны.',
        'Обратно — те же 1050 мм: робот вернётся в середину жёлтой зоны.',
      ],
      what: 'целиком за черту 70, разворот на 180°, обратно в жёлтую зону.',
      sol: `void setup() {
  setupRobot();
  waitStart();
  forward(1050, 170);    // центр 1275 → 225: задняя кромка (225 + 105) за чертой 70 (Y = 400)
  turnLeft(180);
  forward(1050, 170);    // обратно в середину жёлтой зоны
}

void loop() {}
`,
      tpl: `void setup() {
  setupRobot();
  waitStart();
  // TODO: заехать целиком за черту 70 (не забудьте про заднюю часть робота).
  // TODO: развернуться на 180° на месте: turnLeft(180) или turnRight(180).
  // TODO: вернуться в жёлтую зону.
}

void loop() {}
`,
    },
  },
  5: {
    yaw: 90,
    lesson: {
      level: 2,
      goal: 'маршрут из прямых и поворотов на 90° по размерам поля',
      hints: [
        'Прямая через зелёные поля №1 и №8 идёт на Y = 1050 мм. «Целиком пересечь» — задняя кромка робота выше неё: центр выше Y ≈ 935.',
        'Синяя зона — X = 600, красная — X = 1200, обе на Y = 1275. Маршрут: вверх 400 мм, направо 90°, вправо 600 мм, направо 90°, вниз 400 мм.',
        'Поворот на месте на 90° — путь колеса π·173,8/4 ≈ 137 мм: turnRight(90).',
      ],
      what: 'из синей зоны за прямую полей №1–№8 и в красную зону.',
      sol: `void setup() {
  setupRobot();
  waitStart();
  forward(400, 170);     // центр 1275 → 875: робот целиком за прямой Y = 1050
  turnRight(90);
  forward(600, 170);     // X 600 → 1200: над красной зоной
  turnRight(90);
  forward(400, 170);     // вниз, в красную зону
}

void loop() {}
`,
      tpl: `void setup() {
  setupRobot();
  waitStart();
  // TODO: вверх — так, чтобы робот целиком пересёк прямую полей №1–№8 (Y = 1050).
  // TODO: направо и вправо до красной зоны (X = 1200), затем вниз в неё.
}

void loop() {}
`,
    },
  },
  6: {
    yaw: 90, zone: 'START_BLUE',
    lesson: {
      level: 4,
      goal: 'поиск груза дальномером на ходу, положение по энкодеру, ответ на экране',
      hints: [
        'Старт — из любой точки; удобно из синей зоны (X = 600, Y = 1275), носом к шкале. Левый HC-SR04 смотрит на поля 1–4; на обратном пути, после разворота, — на поля 5–8.',
        'Едем вверх и запоминаем путь, на котором дальномер видит груз ближе 1000 мм: первое и последнее такое место. Середина между ними — напротив груза. Y груза = 1275 − середина пути.',
        'Центры полей по Y: 1 и 8 — 1050, 2 и 7 — 840, 3 и 6 — 630, 4 и 5 — 420. Нет груза слева — разворот на 180° и тот же поиск вниз (Y = 175 + середина). Номер — в первой строке экрана.',
      ],
      what: 'найти груз дальномером и показать номер зелёного поля.',
      sol: `const long FAR = 1000;   // груз в зелёном поле виден ближе 1000 мм, дальше — ничего нет
const int UP_Y[] = { 1050, 840, 630, 420 };   // центры полей 1, 2, 3, 4 (слева, снизу вверх)

// Проехать mm вперёд и найти, где дальномер видит груз: середина участка «вижу груз», мм пути; −1 — не нашли
long scan(float mm, int speed) {
  long c0 = countsL(), target = (long)(mm * COUNTS_PER_MM);
  long first = -1, last = -1;
  drive(speed, speed);
  while (true) {
    long done = labs(countsL() - c0);
    if (done >= target) break;
    long d = usMm();
    if (d > 0 && d < FAR) { long at = (long)(done / COUNTS_PER_MM); if (first < 0) first = at; last = at; }
    delay(5);
  }
  brake(); delay(300); stopMotors();
  return first < 0 ? -1 : (first + last) / 2;
}

// Номер поля, центр которого ближе всего к y; fields — номера полей в порядке UP_Y
int nearest(long y, const int nums[]) {
  int best = 0;
  for (int i = 1; i < 4; i++) if (labs(y - UP_Y[i]) < labs(y - UP_Y[best])) best = i;
  return nums[best];
}

void show(int n) {
  oled.setTextSize(2); oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0); oled.print(n);   // строка 1 — номер поля
  oled.display();
  Serial.print("Поле: "); Serial.println(n);
}

void setup() {
  setupRobot();
  setupOled();
  pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT);
  waitStart();
  const int LEFT[] = { 1, 2, 3, 4 }, RIGHT[] = { 8, 7, 6, 5 };
  long mid = scan(1100, 150);            // вверх: Y 1275 → 175, слева поля 1–4
  if (mid >= 0) { show(nearest(1275 - mid, LEFT)); return; }
  turnLeft(180);
  mid = scan(1100, 150);                 // вниз: Y 175 → 1275, слева (теперь — справа поля) 5–8
  if (mid >= 0) show(nearest(175 + mid, RIGHT));
}

void loop() {}
`,
      tpl: `void setup() {
  setupRobot();
  setupOled();
  pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT);
  waitStart();
  // TODO: ехать вверх и на ходу читать usMm(): запомнить путь по энкодеру, где груз виден ближе 1000 мм.
  // TODO: по середине этого участка найти Y груза и номер поля (центры: 1050, 840, 630, 420).
  // TODO: не нашли слева — развернуться и искать на обратном пути (поля 5–8).
  // TODO: вывести номер: oled.setCursor(0, 0); oled.print(n); oled.display();
}

void loop() {}
`,
    },
  },
};

function build() {
  const field = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  for (const sub of ['zagotovki', 'resheniya']) fs.mkdirSync(path.join(DIR, sub), { recursive: true });
  for (const t of field.tasks) {
    const spec = TASKS[t.n];
    if (!spec) { delete t.lesson; continue; }
    const L = spec.lesson, oled = t.n === 6;
    const name = `zadacha-${t.n}.ino`;
    const lib = (oled ? OLED_INC : '') + ROBOT + (oled ? US + OLED : '') + '\n';
    fs.writeFileSync(path.join(DIR, 'resheniya', name), HEAD(t.n, t.title, 'Решение: ' + L.what) + lib + L.sol);
    fs.writeFileSync(path.join(DIR, 'zagotovki', name), HEAD(t.n, t.title, 'Заготовка: ' + L.what) + lib + L.tpl);
    t.lesson = { level: L.level, goal: L.goal, hints: L.hints, sketch: `zagotovki/${name}`, solution: `resheniya/${name}` };
    t.start = { ...(spec.zone ? { zone: spec.zone } : {}), yaw_deg: spec.yaw };
  }
  fs.writeFileSync(FILE, JSON.stringify(field, null, 1) + '\n');
  return field;
}

if (require.main === module) {
  const f = build();
  console.log('Разбор дня 1:', f.tasks.filter((t) => t.lesson).map((t) => `задача ${t.n}`).join(', '));
}
module.exports = { build, TASKS };
