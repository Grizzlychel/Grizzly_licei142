// Скетч проверки симулятора: кнопка SB1 (GP12) и Serial.
// Его компилирует и запускает тест (app/test); собранная прошивка кэшируется в app/test/fixtures.
#define BTN_START 12
void setup() { pinMode(BTN_START, INPUT); Serial.begin(115200); }
int last = -1;
void loop() { int v = digitalRead(BTN_START); if (v != last) { Serial.print("BTN "); Serial.println(v); last = v; } delay(5); }
