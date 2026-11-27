// Скетч проверки симулятора: упор проволоки: write(90), затем write(60).
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
#include <Servo.h>
Servo s;
void setup() { s.attach(SERVO_PIN, 500, 2500); s.write(90); delay(500); s.write(60); }
void loop() {}
