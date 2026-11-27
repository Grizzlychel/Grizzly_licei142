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
