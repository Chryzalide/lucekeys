#include "gpio_safety.h"
#include <stddef.h>

bool piano_gpio_is_safe_led_pin(int pin) {
    /* Liste blanche stricte Invariant H1 */
    return (pin == LUCEKEYS_PIN_DEFAULT) ||
           (pin == LUCEKEYS_PIN_ALT1) ||
           (pin == LUCEKEYS_PIN_ALT2);
}

int piano_gpio_sanitize_led_pin(int pin, bool *was_overridden) {
    if (piano_gpio_is_safe_led_pin(pin)) {
        if (was_overridden != NULL) {
            *was_overridden = false;
        }
        return pin;
    }
    if (was_overridden != NULL) {
        *was_overridden = true;
    }
    return LUCEKEYS_PIN_DEFAULT;
}
