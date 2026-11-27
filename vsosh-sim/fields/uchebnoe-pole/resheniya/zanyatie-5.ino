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
