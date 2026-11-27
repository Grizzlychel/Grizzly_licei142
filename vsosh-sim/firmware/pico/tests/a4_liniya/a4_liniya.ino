// Скетч проверки симулятора: езда по линии П-регулятором.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
volatile long encL = 0, encR = 0;
void isrL() { encL += (digitalRead(ENC_L_A) == digitalRead(ENC_L_B)) ? 1 : -1; }
void isrR() { encR += (digitalRead(ENC_R_A) == digitalRead(ENC_R_B)) ? 1 : -1; }
void motor(int in1, int in2, int v) {
  v = constrain(v, -255, 255);
  if (v >= 0) { analogWrite(in1, v); analogWrite(in2, 0); } else { analogWrite(in1, 0); analogWrite(in2, -v); }
}
void motors(int l, int r) { motor(MOTOR_L_IN1, MOTOR_L_IN2, l); motor(MOTOR_R_IN1, MOTOR_R_IN2, r); }
void setupRobot() {
  pinMode(ENC_L_A, INPUT); pinMode(ENC_L_B, INPUT); pinMode(ENC_R_A, INPUT); pinMode(ENC_R_B, INPUT);
  attachInterrupt(digitalPinToInterrupt(ENC_L_A), isrL, CHANGE);
  attachInterrupt(digitalPinToInterrupt(ENC_R_A), isrR, CHANGE);
  Serial.begin(115200);
}
const int BASE = 150; const float K = 0.18;
void setup() { setupRobot(); delay(200); }
void loop() {
  int l = analogRead(LINE_L), r = analogRead(LINE_R);   // чёрное — больше
  int u = (int)(K * (l - r));                            // линия левее — поворачиваем влево
  motors(BASE - u, BASE + u);
  delay(2);
}
