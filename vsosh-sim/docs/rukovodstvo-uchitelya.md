# Grizzly: занятия и разбор задач — руководство учителя

Файл собран из решений в папках `fields/*/resheniya/` (скрипт `tools/docs/rukovodstvo.js`): код здесь — тот же, что
проверяют автоматические тесты на эмуляторе RP2040. Робот — «БУБА» (плата 5.2.1G), распиновка — `robot_pins.h`.

## 1. Подготовка компьютера (один раз)

1. Распаковать архив проекта, запустить `sborka.bat` — соберётся программа в папке `app-win`.
2. Запустить `app-win\vsosh-sim.exe`. В заголовке окна — «Grizzly», в строке состояния справа вверху — «Готов».
3. Кнопка ⚙ (слева вверху): путь к Arduino IDE 2.x должен быть найден. Без неё скетч не соберётся.
4. Кнопка «Библиотеки»: установить **Adafruit SSD1306** и **Adafruit GFX** (нужны для экрана: занятия 1 и 7, задача 6 дня 1).
5. Проверить, что всё работает: запустить `test.bat`. В конце — «ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ» (кроме проверки целостности, пока
   не выполнен `sborka.bat`). Окно ждёт нажатия клавиши, весь вывод сохраняется в `test-log.txt`.

## 2. Общий порядок проверки любого задания вручную

1. **Полигон** — список над полем: «Учебное поле» (занятия 1–6), «Учебное поле 2» (занятия 7–10), «Поле 1» (разбор задач дня 1).
2. **Панель «Задания»** внизу поля: выбрать номер в списке. Под условием — подсказки, кнопка «Заготовка скетча» и порядок действий.
3. **Ученик** — впишите имя: каждая оценённая попытка попадёт в журнал (кнопка «Журнал»).
4. **Код.** Для проверки решения: «Открыть» → файл из `resheniya`. Для ученика: «Заготовка скетча» — это каркас, в нём робот
   ничего не делает, пока не дописаны строки `TODO` в `setup()`. Заготовка без доработки получит «не выполнено» — так и задумано.
5. **«▶ Загрузить»** — сборка (10–60 с в первый раз) и запуск на эмуляторе. После сборки кнопка питания в телеметрии
   становится «Питание: ВКЛ», внизу открывается вкладка «Монитор». Ошибки сборки — во вкладке «Компиляция».
6. **«Жеребьёвка»** (или «На старт» у занятий без жребия) — робот встаёт в стартовую зону, грузы — на места по жребию.
7. **«Старт»** — нажимает кнопку SB1 робота: программа ждёт её в `waitStart()` и начинает работу.
8. Дождаться, пока робот остановится (скорость в телеметрии — 0,00 м/с). Ускорить — кнопка «×4» над полем.
9. **«Финиш и оценка»** — судья заполняет таблицу. Над ней: **«выполнено: N из N»** (зелёным) или **«не выполнено: …»** (красным).
   Строки «нет» в таблице — что именно не засчитано.
10. «Протокол…» — сохранить протокол попытки. «Журнал» — итоги учеников и скетч каждой попытки.

**Если что-то не так:** робот не поехал — откройте вкладку «Компиляция» (ошибки сборки) и «Монитор» (вывод Serial);
груз «улетел» — нажмите «Жеребьёвка» ещё раз (расстановка заново); робот стоит не там — «На старт».

## 3. Что изменилось в задачах олимпиады

На «Поле 1» убраны задачи **4** («Положить груз сверху») и **9** («Собрать стопку в поле №1»), а на «Поле 2» — пункт
«открытия сложены стопкой» (3 балла): навеска «БУБЫ» (Г-хваты, П-рамка на сервоприводах) зажимает, толкает и разворачивает
груз, но не поднимает его над полем — в симуляторе хват на любом угле груз не приподнимает. Остальные номера задач — как в PDF.

## 4. Занятия 1–6 («Учебное поле»)

### Занятие 1. Привет, экран

**Условие.** Выведите на экран робота в первой строке слово HELLO крупным или обычным шрифтом. Робот стоит в стартовом квадрате.

**Цель:** дисплей SSD1306 по I²C, библиотека Adafruit SSD1306. **Сложность:** ★. **Время на попытку:** 30 с.

**Подсказки ученику** (в программе открываются по одной):

1. Подключите библиотеки: #include <Adafruit_GFX.h> и #include <Adafruit_SSD1306.h>. Экран 128 × 64, адрес OLED_ADDR (0x3C).
2. В setup(): oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR); затем clearDisplay(), setTextColor(SSD1306_WHITE), setCursor(0, 0), print("HELLO") и обязательно display().
3. Судья читает только латиницу и цифры стандартного шрифта. Русские буквы этот шрифт не выводит.

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-1.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-1.ino`.
**Библиотеки:** Adafruit SSD1306 и Adafruit GFX (кнопка «Библиотеки»).

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «1. Привет, экран» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот стоит на месте; на модели экрана и в телеметрии — крупное слово HELLO.

**Судья проверяет:** в первой строке экрана — HELLO — 2 б.; робот остался в стартовом квадрате — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-1.ino`, 28 строк):

```cpp
// Занятие 1. Привет, экран
// Решение: HELLO в первой строке экрана.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  if (!oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("Дисплей не отвечает");
    while (true) delay(1000);
  }
  oled.clearDisplay();
  oled.setTextSize(2);                 // крупно: судья читает размеры 1…4
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);                // строка 1
  oled.print("HELLO");
  oled.display();                      // без display() на экране ничего не появится
}

void loop() {}
```

### Занятие 2. Вперёд до финиша

**Условие.** По нажатию кнопки SB1 проехать прямо около 70 см и остановиться так, чтобы робот целиком стоял в синем квадрате ФИНИШ 1.

**Цель:** моторы через DRV8870, ожидание кнопки, езда по времени или по энкодерам. **Сложность:** ★. **Время на попытку:** 30 с.

**Подсказки ученику** (в программе открываются по одной):

1. Мотор вперёд: analogWrite(IN1, скорость); analogWrite(IN2, 0). Стоп: оба входа 0 (выбег) или оба 255 (торможение).
2. Подождите нажатия SB1: while (digitalRead(BTN_1) == LOW) {} — кнопка «Старт» в панели нажимает SB1 за вас.
3. Точнее всего — по энкодерам: один оборот колеса Ø62,8 мм — это 197 мм пути, 2 × 11 × 57,1 ≈ 1256 отсчётов по обоим фронтам канала A.

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-2.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-2.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «2. Вперёд до финиша» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет прямо около 70 см и останавливается целиком в синем квадрате ФИНИШ 1.

**Судья проверяет:** робот целиком в квадрате ФИНИШ 1 — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-2.ino`, 64 строк):

```cpp
// Занятие 2. Вперёд до финиша
// Решение: 725 мм по энкодеру и торможение.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

void setup() {
  setupRobot();
  waitStart();
  move(725, 160, 1, 1);        // от середины старта до середины финиша — 725 мм
}

void loop() {}
```

### Занятие 3. Туда и обратно

**Условие.** Робот смотрит вверх, на чёрную черту. Целиком переехать за черту, развернуться на 180° и вернуться в стартовый квадрат.

**Цель:** разворот на месте, счёт энкодеров, последовательность действий. **Сложность:** ★★. **Время на попытку:** 45 с.

**Подсказки ученику** (в программе открываются по одной):

1. Разворот на месте: левое колесо назад, правое вперёд с одинаковой скоростью. Колея 173,8 мм — на 180° каждое колесо проходит π · 173,8 / 2 ≈ 273 мм.
2. Делите программу на функции: forward(мм), turn(градусы) — и вызывайте их по очереди.
3. Если робот проскакивает — снижайте скорость перед остановкой или тормозите (оба входа 255).

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-3.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-3.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «3. Туда и обратно» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот переезжает черту, разворачивается на месте на 180° и возвращается в стартовый квадрат.

**Судья проверяет:** робот целиком переехал черту — 1 б.; робот развернулся на 180° — 1 б.; робот вернулся в стартовый квадрат — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-3.ino`, 69 строк):

```cpp
// Занятие 3. Туда и обратно
// Решение: вперёд за черту, разворот на 180° на месте, обратно.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

const float TRACK_MM = 173.8;               // колея
const float TURN_180_MM = 3.14159 * TRACK_MM / 2;   // путь колеса при развороте на 180° (≈ 273 мм)

void setup() {
  setupRobot();
  waitStart();
  move(720, 160, 1, 1);        // целиком за черту
  move(TURN_180_MM, 120, -1, 1);   // разворот влево на месте
  move(720, 160, 1, 1);        // обратно в стартовый квадрат
}

void loop() {}
```

### Занятие 4. По линии

**Условие.** Проехать по чёрной линии до её конца и остановиться в синем квадрате ФИНИШ 2.

**Цель:** два датчика линии, П-регулятор, остановка в конце линии. **Сложность:** ★★. **Время на попытку:** 60 с.

**Подсказки ученику** (в программе открываются по одной):

1. analogRead(LINE_L) и analogRead(LINE_R): на белом около 90, на чёрном около 940.
2. П-регулятор: u = K · (левый − правый); левый мотор BASE − u, правый BASE + u. Начните с BASE 150 и K 0,18.
3. Линия кончилась — оба датчика видят белое. Подождите 50–100 мс подряд, чтобы не остановиться на случайной ошибке, и выключите моторы.

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-4.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-4.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «4. По линии» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет по чёрной линии, на конце линии останавливается в квадрате ФИНИШ 2.

**Судья проверяет:** робот целиком в квадрате ФИНИШ 2 — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-4.ino`, 62 строк):

```cpp
// Занятие 4. По линии
// Решение: П-регулятор по двум датчикам, остановка, когда оба видят белое 60 мс.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

const int BASE = 150;          // базовый ШИМ
const float K = 0.18;          // коэффициент поворота
const int WHITE = 300;         // ниже — белое (на белом около 90, на чёрном около 940)

void setup() {
  setupRobot();
  waitStart();
  int whiteMs = 0;
  while (true) {
    int l = analogRead(LINE_L), r = analogRead(LINE_R);
    if (l < WHITE && r < WHITE) whiteMs += 2; else whiteMs = 0;
    if (whiteMs >= 60) break;                 // линия кончилась
    int u = (int)(K * (l - r));               // линия левее — поворачиваем влево
    drive(BASE - u, BASE + u);
    delay(2);
  }
  brake(); delay(300); stopMotors();
}

void loop() {}
```

### Занятие 5. Стоп у стенки

**Условие.** Ехать к стенке у правого края поля и остановиться в жёлтой полосе перед ней, не врезавшись. Расстояние меряйте дальномером Sharp на переду робота.

**Цель:** дальномер Sharp GP2Y0A21, порог по напряжению, плавная остановка. **Сложность:** ★★★. **Время на попытку:** 45 с.

**Подсказки ученику** (в программе открываются по одной):

1. analogRead(IR_SHARP): чем ближе препятствие, тем больше число. На 30 см — около 260, на 15 см — около 490, на 10 см — около 710.
2. Новое значение Sharp — раз в 38 мс: не читайте его чаще и сглаживайте среднее по нескольким замерам.
3. Если дальномер стоит сбоку — переставьте его на переднюю стенку в редакторе робота (кнопка ✎ у надписи «Робот»).

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-5.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-5.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «5. Стоп у стенки» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет к стенке и останавливается в жёлтой полосе перед ней, не касаясь стенки; в мониторе порта — показания Sharp.

**Судья проверяет:** робот целиком в полосе перед стенкой — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-5.ino`, 61 строк):

```cpp
// Занятие 5. Стоп у стенки
// Решение: Sharp на переду робота, сглаживание, замедление и торможение по порогу.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

const int SLOW = 330;          // около 25 см — медленнее
const int STOP = 600;          // около 12 см — стоп

void setup() {
  setupRobot();
  waitStart();
  drive(150, 150);
  float avg = analogRead(IR_SHARP);
  while (true) {
    delay(40);                                // новое значение Sharp — раз в 38 мс
    avg = avg * 0.5 + analogRead(IR_SHARP) * 0.5;
    if (avg > SLOW) drive(100, 100);
    if (avg > STOP) break;
  }
  brake(); delay(300); stopMotors();
  Serial.print("Sharp: "); Serial.println((int)avg);
}

void loop() {}
```

### Занятие 6. Вытолкни кубик

**Условие.** В ринге лежит кубик. Вытолкнуть его целиком за чёрную границу, а самому не покинуть ринг полностью.

**Цель:** толкание предмета, ограничение пути по энкодерам. **Сложность:** ★★★. **Время на попытку:** 45 с.

**Подсказки ученику** (в программе открываются по одной):

1. Кубик стоит прямо перед роботом — достаточно ехать прямо и вовремя остановиться.
2. Посчитайте путь: от центра ринга до границы 330 мм; кубику нужно уйти за неё целиком, а роботу — нет.
3. Хват можно повернуть так, чтобы он не мешал: s.attach(SERVO_PIN, 500, 2500); s.write(угол).

**Заготовка:** `fields/uchebnoe-pole/zagotovki/zanyatie-6.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole/resheniya/zanyatie-6.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле» → в панели «Задания» выбрать «6. Вытолкни кубик» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот выталкивает кубик за чёрную границу ринга и останавливается, оставаясь частью в ринге.

**Судья проверяет:** кубик целиком за границей ринга — 2 б.; робот не покинул ринг целиком — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-6.ino`, 64 строк):

```cpp
// Занятие 6. Вытолкни кубик
// Решение: 320 мм вперёд — кубик уходит за границу, робот остаётся в ринге.
// Учебное поле, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

void setup() {
  setupRobot();
  waitStart();
  move(320, 150, 1, 1);
}

void loop() {}
```

## 5. Занятия 7–10 («Учебное поле 2»)

### Занятие 7. Сосчитай черты

**Условие.** Проехать прямо до синего квадрата ФИНИШ 7 и по дороге сосчитать чёрные черты под роботом. Остановиться в финише и вывести число черт в первой строке экрана.

**Цель:** счёт событий датчиком линии, гистерезис, ответ на экране. **Сложность:** ★★★. **Время на попытку:** 40 с.

**Подсказки ученику** (в программе открываются по одной):

1. Черта — это переход «белое → чёрное» под датчиком: считайте, когда analogRead(LINE_L) стал больше 600, а до этого был меньше 300.
2. Два порога (гистерезис) нужны, чтобы край черты не посчитался дважды: пока не вернулись на белое, новую черту не считать.
3. Ответ — после остановки: oled.setCursor(0, 0); oled.print(count); oled.display(). Путь до середины финиша — 1625 мм.

**Заготовка:** `fields/uchebnoe-pole-2/zagotovki/zanyatie-7.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole-2/resheniya/zanyatie-7.ino`.
**Библиотеки:** Adafruit SSD1306 и Adafruit GFX (кнопка «Библиотеки»).

**Как проверить вручную:** Полигон «Учебное поле 2» → в панели «Задания» выбрать «7. Сосчитай черты» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет до квадрата ФИНИШ 7; на экране — цифра 5, в мониторе порта — «Черт: 5».

**Судья проверяет:** на экране — число черт (5) — 2 б.; робот целиком в квадрате ФИНИШ 7 — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-7.ino`, 86 строк):

```cpp
// Занятие 7. Сосчитай черты
// Решение: 1625 мм по энкодеру, на ходу счёт черт левым датчиком линии с гистерезисом, ответ на экран.
// Учебное поле 2, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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


Adafruit_SSD1306 oled(128, 64, &Wire, -1);
void setupOled() {
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.clearDisplay(); oled.display();
}

const int ON_LINE = 600, OFF_LINE = 300;   // гистерезис: черта началась выше 600, кончилась ниже 300
int stripes = 0;
bool onBlack = false;

void countStripes() {
  int v = analogRead(LINE_L);
  if (!onBlack && v > ON_LINE) { onBlack = true; stripes++; }
  else if (onBlack && v < OFF_LINE) onBlack = false;
}

void setup() {
  setupRobot();
  setupOled();
  waitStart();
  // та же езда, что move(), но с подсчётом черт на каждом шаге
  long c0 = countsL(), target = (long)(1625 * COUNTS_PER_MM);
  drive(160, 160);
  while (true) {
    countStripes();
    long left = target - labs(countsL() - c0);
    if (left <= 0) break;
    if (left < 60 * COUNTS_PER_MM) drive(96, 96);
    delay(1);
  }
  brake(); delay(300); stopMotors();
  oled.setTextSize(2); oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0); oled.print(stripes);   // строка 1 — ответ
  oled.display();
  Serial.print("Черт: "); Serial.println(stripes);
}

void loop() {}
```

### Занятие 8. Кубик в гараж

**Условие.** Впереди лежит кубик. Затолкать его целиком в синий квадрат ГАРАЖ и остановиться.

**Цель:** толкание предмета на точное расстояние. **Сложность:** ★★★. **Время на попытку:** 40 с.

**Подсказки ученику** (в программе открываются по одной):

1. Кубик со стороной 60 мм лежит в 475 мм от середины старта, середина гаража — в 1105 мм.
2. Перед роботом кубик едет вместе с ним: робот должен проехать столько, чтобы кубик встал в середину гаража.
3. Толкайте медленно (ШИМ 120–150) и тормозите: на большой скорости кубик проскальзывает дальше.

**Заготовка:** `fields/uchebnoe-pole-2/zagotovki/zanyatie-8.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole-2/resheniya/zanyatie-8.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле 2» → в панели «Задания» выбрать «8. Кубик в гараж» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот толкает кубик и оставляет его целиком в синем квадрате ГАРАЖ.

**Судья проверяет:** кубик целиком в гараже — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-8.ino`, 66 строк):

```cpp
// Занятие 8. Кубик в гараж
// Решение: 970 мм медленно — кубик перед роботом встаёт в середину гаража.
// Учебное поле 2, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

void setup() {
  setupRobot();
  waitStart();
  // кубик: 475 мм от центра робота, гараж: 1105 мм. Перед шасси 105 мм, полкубика 30 мм:
  // проехать 1105 − 105 − 30 = 970 мм
  move(970, 140, 1, 1);
}

void loop() {}
```

### Занятие 9. Найди кубик

**Условие.** В ряду слева от коридора по жребию стоит один кубик. Ехать вдоль ряда, найти кубик левым дальномером HC-SR04, повернуть к нему и вытолкнуть его за чёрную границу ряда.

**Цель:** жребий, поиск дальномером на ходу, поворот на 90°, толкание. **Сложность:** ★★★★. **Время на попытку:** 60 с.

**Подсказки ученику** (в программе открываются по одной):

1. HC-SR04 на левом боку: импульс TRIG 10 мкс, затем pulseIn(US_ECHO, HIGH, 30000); расстояние в мм = время · 343 / 2000. Без препятствия — 0 или около 5 м.
2. Кубик примерно в 13 см от дальномера, пустое место — дальше 30 см. Как только расстояние меньше 250 мм, тормозите: дальномер стоит почти напротив центра робота.
3. Поворот влево на 90° на месте: путь колеса π · 173,8 / 4 ≈ 137 мм. Потом прямо около 300 мм — кубик уедет за границу ряда.

**Заготовка:** `fields/uchebnoe-pole-2/zagotovki/zanyatie-9.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole-2/resheniya/zanyatie-9.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Учебное поле 2» → в панели «Задания» выбрать «9. Найди кубик» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «Жеребьёвка» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет вдоль ряда, у кубика тормозит, поворачивает влево и выталкивает кубик за границу ряда. Нажмите «Жеребьёвка» несколько раз — кубик встаёт в разные места, решение находит его везде.

**Судья проверяет:** кубик вытолкнут из ряда — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-9.ino`, 81 строк):

```cpp
// Занятие 9. Найди кубик
// Решение: ехать вдоль ряда, пока левый HC-SR04 не увидит кубик ближе 25 см; поворот влево на 90°; вперёд 300 мм.
// Учебное поле 2, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

// HC-SR04 на левом боку: расстояние в мм, 0 — эха нет
long usMm() {
  digitalWrite(US_TRIG, LOW); delayMicroseconds(2);
  digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  unsigned long t = pulseIn(US_ECHO, HIGH, 30000UL);
  return (long)(t * 343UL / 2000UL);
}

void setup() {
  setupRobot();
  pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT);
  waitStart();
  drive(150, 150);
  while (true) {
    long d = usMm();
    if (d > 0 && d < 250) break;          // кубик сбоку
    delay(10);
  }
  brake(); delay(300); stopMotors();
  move(3.14159 * 173.8 / 4, 120, -1, 1);  // влево на 90° на месте
  move(300, 150, 1, 1);                   // вытолкнуть кубик за границу ряда
}

void loop() {}
```

### Занятие 10. Сбей кеглю хватом

**Условие.** Подъехать к кегле так, чтобы не задеть её корпусом, и сбить её из кружка поворотом хвата.

**Цель:** сервопривод, библиотека Servo, согласование езды и хвата. **Сложность:** ★★★. **Время на попытку:** 30 с.

**Подсказки ученику** (в программе открываются по одной):

1. Подключите <Servo.h>: Servo s; s.attach(SERVO_PIN, 500, 2500); — тогда write(0…180) даёт полный размах.
2. На старте держите хват в нейтрали: s.write(90). Подъехать на 130 мм по энкодеру и остановиться.
3. Хват стоит на левой балке: на 90° он лежит поперёк робота, на 180° смотрит вперёд. Поворот 90° → 180° проходит перед роботом и сбивает кеглю. MG996R поворачивается на 60° за 0,19 с — подождите полсекунды.

**Заготовка:** `fields/uchebnoe-pole-2/zagotovki/zanyatie-10.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/uchebnoe-pole-2/resheniya/zanyatie-10.ino`.
**Библиотеки:** Servo — входит в ядро платы, ставить не нужно.

**Как проверить вручную:** Полигон «Учебное поле 2» → в панели «Задания» выбрать «10. Сбей кеглю хватом» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «На старт» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот подъезжает к кегле, хват поворачивается вперёд и сбивает кеглю из кружка.

**Судья проверяет:** кегля выбита из кружка — 2 б.; робот остановился — 1 б.. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zanyatie-10.ino`, 71 строк):

```cpp
// Занятие 10. Сбей кеглю хватом
// Решение: хват в нейтрали, 130 мм вперёд, взмах хватом 90° → 180°.
// Учебное поле 2, робот «БУБА». Порядок: «Загрузить» → «На старт» → «Старт» → «Финиш и оценка».
#include <Servo.h>
#include "robot_pins.h"

// ---- Робот «БУБА»: моторы (DRV8870), энкодеры, кнопка SB1 ----
const float COUNTS_PER_MM = 2 * 11 * 57.1 / (3.14159 * 62.8);  // отсчётов энкодера на 1 мм пути (≈ 6,37)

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

Servo s;

void setup() {
  setupRobot();
  s.attach(SERVO_PIN, 500, 2500);   // полный размах 0…180°
  s.write(90);                      // хват поперёк робота
  waitStart();
  move(130, 120, 1, 1);             // кегля перед роботом
  s.write(180);                     // взмах вперёд — кегля вылетает из кружка
  delay(800);
}

void loop() {}
```

## 6. Разбор задач дня 1 ЗЭ ВсОШ 2026 («Поле 1»)

### Задача 1. Груз на черту 50

**Условие.** Старт из жёлтой зоны с грузом. Поставить груз так, чтобы его проекция пересекала черту 50, остановиться в любой точке полигона и не касаться груза.

**Цель:** толкание груза на заданную черту шкалы, расчёт пути по размерам поля. **Сложность:** ★★. **Время на попытку:** 120 с.

**Подсказки ученику** (в программе открываются по одной):

1. Робот стоит в середине жёлтой зоны (Y = 1275 мм), груз — вплотную перед ним: центр груза на 189 мм ближе к шкале (105 мм — половина «БУБЫ», 83 мм — половина груза, 1 мм зазор).
2. Черта с подписью v стоит на Y = 1100 − 10·v мм: черта 50 — на Y = 600. Центр груза надо подвинуть с 1086 до 600 — это около 486 мм.
3. Толкайте медленно (ШИМ 130–150), чтобы груз не уехал по инерции, а после остановки отъедьте назад на 100 мм: робот не должен касаться груза.

**Заготовка:** `fields/zakl-2026-day1/zagotovki/zadacha-1.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/zakl-2026-day1/resheniya/zadacha-1.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Поле 1» → в панели «Задания» выбрать «1. Груз на черту 50» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «Жеребьёвка» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Груз стоит вплотную перед роботом. Робот толкает его до черты 50 шкалы и отъезжает назад на 10 см.

**Судья проверяет:** старт из жёлтой зоны; робот стартовал с грузом; проекция груза пересекает черту 50; ни одна часть робота не касается груза. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zadacha-1.ino`, 70 строк):

```cpp
// Разбор дня 1, задача 1. Груз на черту 50
// Решение: дотолкать груз до черты 50 и отъехать от него.
// Поле 1 (ЗЭ ВсОШ 2026), робот «БУБА». Порядок: «Загрузить» → «Жеребьёвка» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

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

void setup() {
  setupRobot();
  waitStart();
  forward(486, 140);     // центр груза: 1275 − 189 = 1086 → 600 (черта 50)
  backward(100, 140);    // отъехать: робот не касается груза
}

void loop() {}
```

### Задача 2. За черту 70 и обратно

**Условие.** Старт из жёлтой зоны. Заехать целиком за черту 70, развернуться на 180° и финишировать в жёлтой зоне.

**Цель:** путь по шкале, разворот на 180° на месте, возврат в зону. **Сложность:** ★★. **Время на попытку:** 120 с.

**Подсказки ученику** (в программе открываются по одной):

1. «Целиком за черту 70» — весь робот, вместе с задней кромкой: черта 70 на Y = 400, задняя кромка «БУБЫ» на 105 мм позади центра. Центр должен оказаться выше Y ≈ 280.
2. От центра жёлтой зоны (Y = 1275) до Y = 225 — 1050 мм. Разворот на 180° на месте — путь колеса π·173,8/2 ≈ 273 мм, колёса в разные стороны.
3. Обратно — те же 1050 мм: робот вернётся в середину жёлтой зоны.

**Заготовка:** `fields/zakl-2026-day1/zagotovki/zadacha-2.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/zakl-2026-day1/resheniya/zadacha-2.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Поле 1» → в панели «Задания» выбрать «2. За черту 70 и обратно» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «Жеребьёвка» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот уезжает вверх целиком за черту 70, разворачивается на месте и возвращается в жёлтую зону.

**Судья проверяет:** старт из жёлтой зоны; проекция робота целиком заходила за черту 70; робот развернулся на 180°; финиш в жёлтой зоне. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zadacha-2.ino`, 71 строк):

```cpp
// Разбор дня 1, задача 2. За черту 70 и обратно
// Решение: целиком за черту 70, разворот на 180°, обратно в жёлтую зону.
// Поле 1 (ЗЭ ВсОШ 2026), робот «БУБА». Порядок: «Загрузить» → «Жеребьёвка» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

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

void setup() {
  setupRobot();
  waitStart();
  forward(1050, 170);    // центр 1275 → 225: задняя кромка (225 + 105) за чертой 70 (Y = 400)
  turnLeft(180);
  forward(1050, 170);    // обратно в середину жёлтой зоны
}

void loop() {}
```

### Задача 5. Из синей зоны в красную

**Условие.** Старт из синей зоны. Целиком пересечь прямую, соединяющую зелёные поля №1 и №8, и финишировать в красной зоне.

**Цель:** маршрут из прямых и поворотов на 90° по размерам поля. **Сложность:** ★★. **Время на попытку:** 120 с.

**Подсказки ученику** (в программе открываются по одной):

1. Прямая через зелёные поля №1 и №8 идёт на Y = 1050 мм. «Целиком пересечь» — задняя кромка робота выше неё: центр выше Y ≈ 935.
2. Синяя зона — X = 600, красная — X = 1200, обе на Y = 1275. Маршрут: вверх 400 мм, направо 90°, вправо 600 мм, направо 90°, вниз 400 мм.
3. Поворот на месте на 90° — путь колеса π·173,8/4 ≈ 137 мм: turnRight(90).

**Заготовка:** `fields/zakl-2026-day1/zagotovki/zadacha-5.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/zakl-2026-day1/resheniya/zadacha-5.ino`.
**Библиотеки:** не нужны.

**Как проверить вручную:** Полигон «Поле 1» → в панели «Задания» выбрать «5. Из синей зоны в красную» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «Жеребьёвка» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Робот едет вверх из синей зоны, поворачивает направо, проезжает над красной зоной, поворачивает направо и въезжает в неё.

**Судья проверяет:** старт из синей зоны; проекция робота целиком заходила за прямую полей №1–№8; финиш в красной зоне. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zadacha-5.ino`, 73 строк):

```cpp
// Разбор дня 1, задача 5. Из синей зоны в красную
// Решение: из синей зоны за прямую полей №1–№8 и в красную зону.
// Поле 1 (ЗЭ ВсОШ 2026), робот «БУБА». Порядок: «Загрузить» → «Жеребьёвка» → «Старт» → «Финиш и оценка».
#include "robot_pins.h"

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

void setup() {
  setupRobot();
  waitStart();
  forward(400, 170);     // центр 1275 → 875: робот целиком за прямой Y = 1050
  turnRight(90);
  forward(600, 170);     // X 600 → 1200: над красной зоной
  turnRight(90);
  forward(400, 170);     // вниз, в красную зону
}

void loop() {}
```

### Задача 6. Найти груз и показать номер поля

**Условие.** Жребий 1–8: груз выставляется в зелёное поле N. Старт из произвольной точки полигона; к финишу вывести номер поля в первой строке дисплея.

**Цель:** поиск груза дальномером на ходу, положение по энкодеру, ответ на экране. **Сложность:** ★★★★. **Время на попытку:** 120 с.

**Подсказки ученику** (в программе открываются по одной):

1. Старт — из любой точки; удобно из синей зоны (X = 600, Y = 1275), носом к шкале. Левый HC-SR04 смотрит на поля 1–4; на обратном пути, после разворота, — на поля 5–8.
2. Едем вверх и запоминаем путь, на котором дальномер видит груз ближе 1000 мм: первое и последнее такое место. Середина между ними — напротив груза. Y груза = 1275 − середина пути.
3. Центры полей по Y: 1 и 8 — 1050, 2 и 7 — 840, 3 и 6 — 630, 4 и 5 — 420. Нет груза слева — разворот на 180° и тот же поиск вниз (Y = 175 + середина). Номер — в первой строке экрана.

**Заготовка:** `fields/zakl-2026-day1/zagotovki/zadacha-6.ino` — кнопка «Заготовка скетча» в панели заданий. **Решение:** `fields/zakl-2026-day1/resheniya/zadacha-6.ino`.
**Библиотеки:** Adafruit SSD1306 и Adafruit GFX (кнопка «Библиотеки»).

**Как проверить вручную:** Полигон «Поле 1» → в панели «Задания» выбрать «6. Найти груз и показать номер поля» → «Открыть» → файл решения
(или вставить код ниже) → «▶ Загрузить» → «Жеребьёвка» → «Старт» → дождаться остановки робота → «Финиш и оценка».

**Что должно получиться:** Груз по жребию стоит в одном из зелёных полей. Робот едет вверх (ищет слева поля 1–4), если не нашёл — разворачивается и ищет на обратном пути поля 5–8; на экране — номер поля, в мониторе порта — «Поле: N». Повторите «Жеребьёвку» 3–4 раза.

**Судья проверяет:** робот остановился; на дисплее номер поля по жребию. Ожидаемый итог — **«выполнено»**, полный балл.

**Код решения** (`resheniya/zadacha-6.ino`, 128 строк):

```cpp
// Разбор дня 1, задача 6. Найти груз и показать номер поля
// Решение: найти груз дальномером и показать номер зелёного поля.
// Поле 1 (ЗЭ ВсОШ 2026), робот «БУБА». Порядок: «Загрузить» → «Жеребьёвка» → «Старт» → «Финиш и оценка».
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "robot_pins.h"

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

// HC-SR04 на левом боку: расстояние в мм, 0 — эха нет
long usMm() {
  digitalWrite(US_TRIG, LOW); delayMicroseconds(2);
  digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  unsigned long t = pulseIn(US_ECHO, HIGH, 30000UL);
  return (long)(t * 343UL / 2000UL);
}

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
void setupOled() {
  Wire.setSDA(I2C_SDA); Wire.setSCL(I2C_SCL);
  Wire.begin();
  oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  oled.clearDisplay(); oled.display();
}

const long FAR = 1000;   // груз в зелёном поле виден ближе 1000 мм, дальше — ничего нет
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
```

## 7. Автоматическая проверка всех решений

`test.bat` прогоняет каждое решение на эмуляторе RP2040 с физикой и тем же судьёй, что в программе: занятия 1–10 и задачи
1, 2, 5, 6 дня 1 (задача 6 — на нескольких жребиях) должны получить полный балл. Строка «FAIL» в `test-log.txt` покажет,
какое решение и почему не прошло.
