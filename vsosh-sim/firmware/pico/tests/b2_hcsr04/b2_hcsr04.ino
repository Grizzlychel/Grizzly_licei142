// Скетч проверки симулятора: HC-SR04: pulseIn по эху.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#include "robot_pins.h"
void setup() { Serial.begin(115200); pinMode(US_TRIG, OUTPUT); pinMode(US_ECHO, INPUT); }
void loop() {
  delay(70);
  digitalWrite(US_TRIG, LOW); delayMicroseconds(2); digitalWrite(US_TRIG, HIGH); delayMicroseconds(10); digitalWrite(US_TRIG, LOW);
  unsigned long t = pulseIn(US_ECHO, HIGH, 60000UL);
  Serial.print("US "); Serial.println(t);
}
