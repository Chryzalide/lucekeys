#ifndef LUCEKEYS_POWER_LIMITER_H
#define LUCEKEYS_POWER_LIMITER_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define LED_MAX_COUNT               300
#define LED_HARD_MAX_BRIGHTNESS_PCT 50
#define LED_DEFAULT_BRIGHTNESS_PCT  35
#define LED_HARD_MAX_CURRENT_MA     1000
#define LED_DEFAULT_CURRENT_MA      850
#define LED_MIN_CURRENT_MA          200

typedef struct {
    float estimated_current_ma;
    float scale_factor;
    uint8_t applied_brightness_pct;
    uint16_t budget_ma;
} led_power_stats_t;

/**
 * Invariant H2 : applique un plafonnement dur de luminosité (<= 50 %) et un
 * limiteur dynamique de courant (<= 1000 mA, défaut 850 mA) avant chaque show().
 * Formule identique à `applySafetyPowerLimit` dans `@lucekeys/shared-protocol`.
 * Zéro allocation dynamique.
 */
void led_power_limiter_apply(
    const uint8_t *raw_rgb,
    uint8_t *out_rgb,
    uint16_t led_count,
    uint8_t requested_brightness_pct,
    uint16_t requested_budget_ma,
    led_power_stats_t *out_stats
);

#ifdef __cplusplus
}
#endif

#endif /* LUCEKEYS_POWER_LIMITER_H */
