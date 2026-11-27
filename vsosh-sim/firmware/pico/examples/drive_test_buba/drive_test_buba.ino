// Проверка езды робота «БУБА» (плата 5.2.1G, Raspberry Pi Pico) в симуляторе и на настоящем роботе.
//
// SB2 — выбрать режим (номер выводится в монитор порта), SB1 — запустить; повторное SB1 — остановить.
//   1 — разгон и торможение: ШИМ 0 → 255 → 0 вперёд, затем назад; скорости колёс — в плоттер
//   2 — прямо 500 мм по энкодерам и стоп
//   3 — квадрат 300 мм: прямо, поворот на месте на 90°, четыре раза
//   4 — езда по линии двумя датчиками (линия между датчиками), 20 с
//
// Драйвер DRV8870 управляется двумя входами: вперёд — ШИМ на IN1 и 0 на IN2, назад — наоборот,
// оба 0 — выбег, оба 255 — торможение. Обе ноги драйвера всегда задаются через analogWrite.
#include "robot_pins.h"

// ---- Параметры робота (профиль «БУБА»: колесо 62,8 мм, колея 173,8 мм, редуктор 57,1, 11 импульсов) ----
const float WHEEL_MM = 62.8;
const float TRACK_MM = 173.8;
const float COUNTS_PER_REV = 2 * 11 * 57.1;          // счёт по обоим фронтам канала A
const float MM_PER_COUNT = 3.14159 * WHEEL_MM / COUNTS_PER_REV;

const int SPEED = 160;          // ШИМ движения по прямой, 0…255
const int TURN_SPEED = 120;     // ШИМ поворота
const int LINE_LEVEL = 512;     // порог датчика линии: выше — чёрное (АЦП 0…1023)

volatile long encL = 0, encR = 0;
void isrL() { encL += (digitalRead(ENC_L_A) == digitalRead(ENC_L_B)) ? 1 : -1; }
void isrR() { encR += (digitalRead(ENC_R_A) == digitalRead(ENC_R_B)) ? 1 : -1; }

// Один мотор: v от −255 до 255
void motor(int in1, int in2, int v) {
  v = constrain(v, -255, 255);
  if (v >= 0) { analogWrite(in1, v); analogWrite(in2, 0); }
  else        { analogWrite(in1, 0); analogWrite(in2, -v); }
}
void drive(int l, int r) { motor(MOTOR_L_IN1, MOTOR_L_IN2, l); motor(MOTOR_R_IN1, MOTOR_R_IN2, r); }
void brake() {
  analogWrite(MOTOR_L_IN1, 255); analogWrite(MOTOR_L_IN2, 255);
  analogWrite(MOTOR_R_IN1, 255); analogWrite(MOTOR_R_IN2, 255);
}

long countsL() { noInterrupts(); long v = encL; interrupts(); return v; }
long countsR() { noInterrupts(); long v = encR; interrupts(); return v; }

// ---- Кнопки: нажата — HIGH. Возвращает true один раз на каждое нажатие ----
bool pressed(int pin, bool &was) {
  bool now = digitalRead(pin) == HIGH;
  bool edge = now && !was;
  was = now;
  if (edge) delay(30);            // дребезг
  return edge;
}
bool was1 = false, was2 = false;
bool stopAsked() { return pressed(BTN_1, was1); }

int mode = 1;
const int MODES = 4;

// Пауза с опросом кнопки остановки; false — нажата SB1
bool waitMs(unsigned long ms) {
  unsigned long t0 = millis();
  while (millis() - t0 < ms) { if (stopAsked()) return false; delay(2); }
  return true;
}

// Пройти путь mm (знак — направление) с выравниванием колёс по энкодерам
bool straight(float mm) {
  long l0 = countsL(), r0 = countsR();
  long target = (long)(fabs(mm) / MM_PER_COUNT);
  int dir = mm >= 0 ? 1 : -1;
  unsigned long tPrint = 0;
  while (true) {
    long dl = labs(countsL() - l0), dr = labs(countsR() - r0);
    if ((dl + dr) / 2 >= target) break;
    int corr = constrain((int)(dl - dr) * 2, -60, 60);   // левое ушло вперёд — притормозить его
    drive(dir * (SPEED - corr), dir * (SPEED + corr));
    if (millis() - tPrint >= 50) {
      tPrint = millis();
      Serial.print("путь_мм:"); Serial.print((dl + dr) / 2 * MM_PER_COUNT, 0);
      Serial.print(" разница_имп:"); Serial.println(dl - dr);
    }
    if (stopAsked()) { brake(); return false; }
    delay(2);
  }
  brake();
  return waitMs(300);
}

// Поворот на месте на deg градусов (плюс — налево)
bool turn(float deg) {
  long l0 = countsL(), r0 = countsR();
  long target = (long)(3.14159 * TRACK_MM * fabs(deg) / 360.0 / MM_PER_COUNT);
  int dir = deg >= 0 ? 1 : -1;
  while ((labs(countsL() - l0) + labs(countsR() - r0)) / 2 < target) {
    drive(-dir * TURN_SPEED, dir * TURN_SPEED);
    if (stopAsked()) { brake(); return false; }
    delay(2);
  }
  brake();
  return waitMs(300);
}

// Режим 1: разгон и торможение, скорости колёс в мм/с
bool ramp() {
  for (int dir = 1; dir >= -1; dir -= 2) {
    for (int step = 0; step <= 100; step++) {
      int pwm = step <= 50 ? step * 5 : (100 - step) * 5;
      long l0 = countsL(), r0 = countsR();
      drive(dir * pwm, dir * pwm);
      if (!waitMs(40)) { brake(); return false; }
      Serial.print("ШИМ:"); Serial.print(dir * pwm);
      Serial.print(" левое_мм_с:"); Serial.print((countsL() - l0) * MM_PER_COUNT / 0.04, 0);
      Serial.print(" правое_мм_с:"); Serial.println((countsR() - r0) * MM_PER_COUNT / 0.04, 0);
    }
    brake();
    if (!waitMs(500)) return false;
  }
  return true;
}

// Режим 4: линия между датчиками; датчик, увидевший чёрное, уводит робот в свою сторону
bool followLine(unsigned long ms) {
  unsigned long t0 = millis(), tPrint = 0;
  while (millis() - t0 < ms) {
    int l = analogRead(LINE_L), r = analogRead(LINE_R);
    bool bl = l > LINE_LEVEL, br = r > LINE_LEVEL;
    if (bl && !br)      drive(SPEED / 4, SPEED);       // линия под левым — влево
    else if (br && !bl) drive(SPEED, SPEED / 4);       // линия под правым — вправо
    else                drive(SPEED, SPEED);
    if (millis() - tPrint >= 50) {
      tPrint = millis();
      Serial.print("линия_Л:"); Serial.print(l); Serial.print(" линия_П:"); Serial.println(r);
    }
    if (stopAsked()) { brake(); return false; }
    delay(2);
  }
  brake();
  return true;
}

void showMode() {
  const char *names[] = { "", "разгон и торможение", "прямо 500 мм", "квадрат 300 мм", "езда по линии 20 с" };
  Serial.print("Режим "); Serial.print(mode); Serial.print(": "); Serial.println(names[mode]);
}

void setup() {
  Serial.begin(115200);
  pinMode(BTN_1, INPUT); pinMode(BTN_2, INPUT);
  pinMode(ENC_L_A, INPUT); pinMode(ENC_L_B, INPUT);
  pinMode(ENC_R_A, INPUT); pinMode(ENC_R_B, INPUT);
  attachInterrupt(digitalPinToInterrupt(ENC_L_A), isrL, CHANGE);
  attachInterrupt(digitalPinToInterrupt(ENC_R_A), isrR, CHANGE);
  drive(0, 0);
  Serial.println("Проверка езды «БУБА»: SB2 — выбор режима, SB1 — пуск и остановка");
  showMode();
}

void loop() {
  if (pressed(BTN_2, was2)) { mode = mode % MODES + 1; showMode(); }
  if (!pressed(BTN_1, was1)) { delay(5); return; }

  Serial.print("Пуск, режим "); Serial.println(mode);
  long l0 = countsL(), r0 = countsR();
  bool done = true;
  if (mode == 1) done = ramp();
  if (mode == 2) done = straight(500);
  if (mode == 3) for (int i = 0; i < 4 && done; i++) done = straight(300) && turn(90);
  if (mode == 4) done = followLine(20000);
  drive(0, 0);

  Serial.println(done ? "Готово" : "Остановлено кнопкой SB1");
  Serial.print("Энкодеры: левый "); Serial.print(countsL() - l0);
  Serial.print(", правый "); Serial.println(countsR() - r0);
  showMode();
}
