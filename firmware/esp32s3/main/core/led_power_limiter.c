#include "led_power_limiter.h"
#include <math.h>

#define WS2812B_IDLE_MA_PER_LED 0.7f
#define WS2812B_MA_PER_RGB_UNIT (50.0f / (3.0f * 255.0f))

void led_power_limiter_apply(
    const uint8_t *raw_rgb,
    uint8_t *out_rgb,
    uint16_t led_count,
    uint8_t requested_brightness_pct,
    uint16_t requested_budget_ma,
    led_power_stats_t *out_stats
) {
    if (raw_rgb == NULL || out_rgb == NULL) {
        return;
    }

    uint16_t safe_count = led_count > LED_MAX_COUNT ? LED_MAX_COUNT : led_count;
    uint8_t safe_brightness = requested_brightness_pct > LED_HARD_MAX_BRIGHTNESS_PCT
                                  ? LED_HARD_MAX_BRIGHTNESS_PCT
                                  : requested_brightness_pct;

    uint16_t safe_budget = requested_budget_ma;
    if (safe_budget < 100) {
        safe_budget = 100;
    } else if (safe_budget > LED_HARD_MAX_CURRENT_MA) {
        safe_budget = LED_HARD_MAX_CURRENT_MA;
    }

    float brightness_scale = (float)safe_brightness / 100.0f;
    size_t byte_len = (size_t)safe_count * 3u;

    uint32_t raw_rgb_sum = 0;
    for (size_t i = 0; i < byte_len; i++) {
        raw_rgb_sum += raw_rgb[i];
    }

    float idle_ma = (float)safe_count * WS2812B_IDLE_MA_PER_LED;
    float active_after_brightness_ma =
        (float)raw_rgb_sum * brightness_scale * WS2812B_MA_PER_RGB_UNIT;

    float current_scale = 1.0f;
    if (idle_ma + active_after_brightness_ma > (float)safe_budget &&
        active_after_brightness_ma > 0.0f) {
        float available_active_ma = (float)safe_budget - idle_ma;
        if (available_active_ma < 0.0f) {
            available_active_ma = 0.0f;
        }
        current_scale = available_active_ma / active_after_brightness_ma;
    }

    float total_scale = brightness_scale * current_scale;
    uint32_t scaled_rgb_sum = 0;

    for (size_t i = 0; i < byte_len; i++) {
        float val = floorf((float)raw_rgb[i] * total_scale);
        if (val < 0.0f) {
            val = 0.0f;
        } else if (val > 255.0f) {
            val = 255.0f;
        }
        uint8_t scaled = (uint8_t)val;
        out_rgb[i] = scaled;
        scaled_rgb_sum += scaled;
    }

    if (out_stats != NULL) {
        float est = idle_ma + (float)scaled_rgb_sum * WS2812B_MA_PER_RGB_UNIT;
        out_stats->estimated_current_ma = roundf(est * 10.0f) / 10.0f;
        out_stats->scale_factor = total_scale;
        out_stats->applied_brightness_pct = safe_brightness;
        out_stats->budget_ma = safe_budget;
    }
}
