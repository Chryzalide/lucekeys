#ifndef PIANO_GPIO_SAFETY_H
#define PIANO_GPIO_SAFETY_H

#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#define LUCEKEYS_PIN_DEFAULT 4
#define LUCEKEYS_PIN_ALT1    5
#define LUCEKEYS_PIN_ALT2    18

/**
 * Invariant H1 : retourne true UNIQUEMENT pour les broches autorisées (4, 5, 18).
 * Rejette explicitement :
 *  - GPIO 35, 36, 37 (bus Octal PSRAM OPI 8 Mo)
 *  - GPIO 26..32     (bus Flash SPI interne)
 *  - GPIO 19, 20     (USB OTG natif D-/D+)
 *  - GPIO 43, 44     (UART0 TX/RX)
 *  - GPIO 0, 3, 45, 46 (strapping pins de boot)
 *  - GPIO 38, 48     (LED RGB embarquée)
 */
bool piano_gpio_is_safe_led_pin(int pin);

/**
 * Retourne `pin` s'il est sûr, sinon `LUCEKEYS_PIN_DEFAULT` (GPIO 4).
 */
int piano_gpio_sanitize_led_pin(int pin, bool *was_overridden);

#ifdef __cplusplus
}
#endif

#endif /* PIANO_GPIO_SAFETY_H */
