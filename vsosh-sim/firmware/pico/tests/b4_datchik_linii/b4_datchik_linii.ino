// Скетч проверки симулятора: датчик линии: analogRead.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
void setup() { Serial.begin(115200); }
void loop() { delay(100); Serial.print("L "); Serial.println(analogRead(LINE_L)); }
