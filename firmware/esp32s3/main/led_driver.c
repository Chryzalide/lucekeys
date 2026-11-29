#include "led_driver.h"
#include <string.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "led_strip.h"
#include "core/gpio_safety.h"
#include "core/led_mapping.h"
#include "core/led_power_limiter.h"

static const char *TAG = "led_driver";

#define LED_WATCHDOG_TIMEOUT_MS         3000LL
#define LED_CALIBRATION_TIMEOUT_MS      30000LL
#define LED_BOOT_SWEEP_DURATION_MS      1200LL

static led_strip_handle_t s_strip = NULL;
static led_strip_handle_t s_status_led = NULL;
static portMUX_TYPE s_led_lock = portMUX_INITIALIZER_UNLOCKED;

static uint8_t s_raw_rgb[LED_MAX_COUNT * 3];
static uint8_t s_safe_rgb[LED_MAX_COUNT * 3];
static int64_t s_last_frame_ms = 0;
static int64_t s_boot_start_ms = 0;
static bool s_boot_anim_done = false;
static bool s_calibration_active = false;
static int64_t s_calibration_until_ms = 0;
static bool s_watchdog_active = false;
static float s_last_est_ma = 0.0f;

static int64_t now_ms(void) {
    return esp_timer_get_time() / 1000LL;
}

void led_driver_set_status_color(led_board_status_t status) {
    if (s_status_led == NULL) {
        return;
    }
    uint8_t r = 0, g = 0, b = 0;
    switch (status) {
        case LED_STATUS_BOOT:
            r = 8; g = 18; b = 24;
            break;
        case LED_STATUS_AP_PORTAL:
            r = 26; g = 14; b = 0; /* Ambre */
            break;
        case LED_STATUS_WIFI_CONNECTING:
            r = 0; g = 10; b = 28; /* Bleu */
            break;
        case LED_STATUS_READY_STA:
            r = 0; g = 22; b = 8;  /* Vert discret */
            break;
        case LED_STATUS_OTA_BUSY:
            r = 22; g = 0; b = 24; /* Violet */
            break;
        case LED_STATUS_ERROR:
            r = 28; g = 0; b = 0;  /* Rouge */
            break;
    }
    led_strip_set_pixel(s_status_led, 0, r, g, b);
    led_strip_refresh(s_status_led);
}

void led_driver_apply_full_rgb(const uint8_t *rgb, uint16_t led_count) {
    if (rgb == NULL) return;
    uint16_t count = led_count > LED_MAX_COUNT ? LED_MAX_COUNT : led_count;
    portENTER_CRITICAL(&s_led_lock);
    memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
    memcpy(s_raw_rgb, rgb, (size_t)count * 3u);
    s_boot_anim_done = true;
    s_calibration_active = false;
    s_watchdog_active = false;
    s_last_frame_ms = now_ms();
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_apply_sparse_rgb(const ws_sparse_pixel_t *pixels, size_t count) {
    if (pixels == NULL) return;
    portENTER_CRITICAL(&s_led_lock);
    for (size_t i = 0; i < count; i++) {
        uint16_t idx = pixels[i].index;
        if (idx < LED_MAX_COUNT) {
            size_t off = (size_t)idx * 3u;
            s_raw_rgb[off] = pixels[i].r;
            s_raw_rgb[off + 1] = pixels[i].g;
            s_raw_rgb[off + 2] = pixels[i].b;
        }
    }
    s_boot_anim_done = true;
    s_calibration_active = false;
    s_watchdog_active = false;
    s_last_frame_ms = now_ms();
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_apply_note_states(const ws_note_state_t *states, size_t count) {
    if (states == NULL) return;
    piano_app_config_t cfg;
    app_config_get_snapshot(&cfg);

    portENTER_CRITICAL(&s_led_lock);
    memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
    for (size_t i = 0; i < count; i++) {
        uint16_t indices[2] = {0, 0};
        uint8_t n_idx = lucekeys_map_note(&cfg.calibration, states[i].midi, indices);
        for (uint8_t k = 0; k < n_idx; k++) {
            uint16_t idx = indices[k];
            if (idx < LED_MAX_COUNT) {
                size_t off = (size_t)idx * 3u;
                if (states[i].r > s_raw_rgb[off]) s_raw_rgb[off] = states[i].r;
                if (states[i].g > s_raw_rgb[off + 1]) s_raw_rgb[off + 1] = states[i].g;
                if (states[i].b > s_raw_rgb[off + 2]) s_raw_rgb[off + 2] = states[i].b;
            }
        }
    }
    s_boot_anim_done = true;
    s_calibration_active = false;
    s_watchdog_active = false;
    s_last_frame_ms = now_ms();
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_set_calibration_preview(uint16_t led_index, uint8_t r, uint8_t g, uint8_t b, bool clear) {
    int64_t t = now_ms();
    portENTER_CRITICAL(&s_led_lock);
    memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
    s_boot_anim_done = true;
    if (clear) {
        s_calibration_active = false;
        s_watchdog_active = false;
    } else if (led_index < LED_MAX_COUNT) {
        size_t off = (size_t)led_index * 3u;
        s_raw_rgb[off] = r;
        s_raw_rgb[off + 1] = g;
        s_raw_rgb[off + 2] = b;
        s_calibration_active = true;
        s_calibration_until_ms = t + LED_CALIBRATION_TIMEOUT_MS;
        s_watchdog_active = false;
        s_last_frame_ms = t;
    }
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_clear_strip(void) {
    portENTER_CRITICAL(&s_led_lock);
    memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
    s_calibration_active = false;
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_notify_heartbeat(void) {
    int64_t t = now_ms();
    portENTER_CRITICAL(&s_led_lock);
    s_last_frame_ms = t;
    s_watchdog_active = false;
    portEXIT_CRITICAL(&s_led_lock);
}

void led_driver_get_telemetry(float *out_est_ma, bool *out_watchdog_active) {
    portENTER_CRITICAL(&s_led_lock);
    if (out_est_ma) *out_est_ma = s_last_est_ma;
    if (out_watchdog_active) *out_watchdog_active = s_watchdog_active;
    portEXIT_CRITICAL(&s_led_lock);
}

static void led_render_task(void *arg) {
    (void)arg;
    uint8_t local_raw[LED_MAX_COUNT * 3];
    piano_app_config_t cfg;

    while (1) {
        app_config_get_snapshot(&cfg);
        uint16_t led_count = cfg.calibration.led_count;
        if (led_count < 1) led_count = 1;
        if (led_count > LED_MAX_COUNT) led_count = LED_MAX_COUNT;

        int64_t t = now_ms();
        uint8_t effective_brightness = cfg.max_brightness_pct;
        bool watchdog = false;

        portENTER_CRITICAL(&s_led_lock);
        if (!s_boot_anim_done) {
            int64_t elapsed = t - s_boot_start_ms;
            if (elapsed >= LED_BOOT_SWEEP_DURATION_MS) {
                memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
                s_boot_anim_done = true;
            } else {
                memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
                uint16_t head = (uint16_t)((elapsed * led_count) / LED_BOOT_SWEEP_DURATION_MS);
                for (int d = 0; d < 4; d++) {
                    int idx = (int)head - d;
                    if (idx >= 0 && idx < led_count) {
                        uint8_t scale = (uint8_t)(4 - d);
                        s_raw_rgb[idx * 3] = 0;
                        s_raw_rgb[idx * 3 + 1] = (uint8_t)(30 * scale);
                        s_raw_rgb[idx * 3 + 2] = (uint8_t)(45 * scale);
                    }
                }
                effective_brightness = 20;
            }
        } else if (s_calibration_active) {
            if (t > s_calibration_until_ms) {
                memset(s_raw_rgb, 0, sizeof(s_raw_rgb));
                s_calibration_active = false;
            }
        } else {
            int64_t idle_ms = t - s_last_frame_ms;
            if (idle_ms > LED_WATCHDOG_TIMEOUT_MS) {
                watchdog = true;
                /* Extinction progressive (fade-out) après 3000 ms sans trame ni heartbeat */
                for (size_t i = 0; i < (size_t)led_count * 3u; i++) {
                    s_raw_rgb[i] = (uint8_t)((s_raw_rgb[i] * 7u) / 8u);
                }
            }
        }
        memcpy(local_raw, s_raw_rgb, (size_t)led_count * 3u);
        s_watchdog_active = watchdog;
        portEXIT_CRITICAL(&s_led_lock);

        /* Couche HAL obligatoire : LedPowerLimiter avant CHAQUE show() (Invariant H2) */
        led_power_stats_t pstats;
        led_power_limiter_apply(
            local_raw,
            s_safe_rgb,
            led_count,
            effective_brightness,
            cfg.max_current_ma,
            &pstats
        );

        portENTER_CRITICAL(&s_led_lock);
        s_last_est_ma = pstats.estimated_current_ma;
        portEXIT_CRITICAL(&s_led_lock);

        if (s_strip != NULL) {
            for (uint16_t i = 0; i < led_count; i++) {
                size_t off = (size_t)i * 3u;
                led_strip_set_pixel(s_strip, i, s_safe_rgb[off], s_safe_rgb[off + 1], s_safe_rgb[off + 2]);
            }
            led_strip_refresh(s_strip);
        }

        vTaskDelay(pdMS_TO_TICKS(8)); /* ~120 Hz sur Core 1 */
    }
}

esp_err_t led_driver_init(const piano_app_config_t *cfg) {
    bool overridden = false;
    int safe_pin = piano_gpio_sanitize_led_pin(cfg->data_pin, &overridden);
    if (overridden) {
        ESP_LOGW(TAG, "Broche data_pin forcee sur GPIO %d (Invariant H1)", safe_pin);
    }

    /* 1) Ruban WS2812B principal EN PREMIER avec RMT + DMA (ESP32-S3 = 1 seul canal RMT TX DMA) */
    led_strip_config_t strip_config = {
        .strip_gpio_num = safe_pin,
        .max_leds = LED_MAX_COUNT,
        .led_model = LED_MODEL_WS2812,
        .color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB,
        .flags = {
            .invert_out = false,
        },
    };
    led_strip_rmt_config_t rmt_config = {
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = 10 * 1000 * 1000,
        .mem_block_symbols = 1024,
        .flags = {
            .with_dma = true,
        },
    };
    esp_err_t err = led_strip_new_rmt_device(&strip_config, &rmt_config, &s_strip);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Echec init ruban WS2812B RMT+DMA sur GPIO %d: %s", safe_pin, esp_err_to_name(err));
        return err;
    }
    led_strip_clear(s_strip);

    /* 2) LED d'etat embarquee EN SECOND sans DMA (GPIO 48 / 38) */
    if (cfg->status_led_gpio == 48 || cfg->status_led_gpio == 38) {
        led_strip_config_t st_cfg = {
            .strip_gpio_num = cfg->status_led_gpio,
            .max_leds = 1,
            .led_model = LED_MODEL_WS2812,
            .color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB,
            .flags = { .invert_out = false },
        };
        led_strip_rmt_config_t st_rmt = {
            .clk_src = RMT_CLK_SRC_DEFAULT,
            .resolution_hz = 10 * 1000 * 1000,
            .mem_block_symbols = 64,
            .flags = { .with_dma = false },
        };
        if (led_strip_new_rmt_device(&st_cfg, &st_rmt, &s_status_led) == ESP_OK) {
            led_driver_set_status_color(LED_STATUS_BOOT);
        } else {
            ESP_LOGW(TAG, "LED etat GPIO %d non disponible (sans impact)", cfg->status_led_gpio);
            s_status_led = NULL;
        }
    }

    s_boot_start_ms = now_ms();
    s_last_frame_ms = s_boot_start_ms;
    s_boot_anim_done = false;

    BaseType_t ok = xTaskCreatePinnedToCore(
        led_render_task,
        "led_render_c1",
        4096,
        NULL,
        5,
        NULL,
        1 /* Core 1 APP_CPU deterministe */
    );
    if (ok != pdPASS) {
        return ESP_ERR_NO_MEM;
    }

    ESP_LOGI(TAG, "Driver LED RMT+DMA actif sur GPIO %d (Core 1, plafond %u%% / %u mA)",
             safe_pin, cfg->max_brightness_pct, cfg->max_current_ma);
    return ESP_OK;
}
