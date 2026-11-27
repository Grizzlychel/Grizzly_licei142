// Скетч проверки симулятора: Blink на GP25 и Serial.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}
int n = 0;
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
  Serial.print("tick ");
  Serial.println(n++);
}
