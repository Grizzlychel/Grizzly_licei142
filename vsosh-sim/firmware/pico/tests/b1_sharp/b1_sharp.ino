// Скетч проверки симулятора: Sharp: analogRead каждые 100 мс.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
void setup() { Serial.begin(115200); }
void loop() { delay(100); Serial.print("IR "); Serial.println(analogRead(IR_SHARP)); }
