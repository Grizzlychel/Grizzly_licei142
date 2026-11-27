// Скетч проверки симулятора: толкание груза: ШИМ 150 на IN1, 1,5 с.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
void setup() { delay(100);
  analogWrite(MOTOR_L_IN1, 150); analogWrite(MOTOR_L_IN2, 0); analogWrite(MOTOR_R_IN1, 150); analogWrite(MOTOR_R_IN2, 0);
  delay(1500); analogWrite(MOTOR_L_IN1, 0); analogWrite(MOTOR_R_IN1, 0); }
void loop() {}
