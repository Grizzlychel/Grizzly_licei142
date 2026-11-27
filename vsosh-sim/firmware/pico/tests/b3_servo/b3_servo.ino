// Скетч проверки симулятора: сервопривод: attach по умолчанию и 500–2500 мкс.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
#include <Servo.h>
Servo s;
void setup() { Serial.begin(115200); s.attach(SERVO_PIN); s.write(0); delay(1000); s.write(180); delay(1000);
  s.detach(); s.attach(SERVO_PIN, 500, 2500); s.write(0); delay(1000); s.write(180); delay(1000); s.write(90); }
void loop() {}
