#ifndef LUCEKEYS_DRIVER_H
#define LUCEKEYS_DRIVER_H

#include <stdbool.h>
#include <stdint.h>
#include "esp_err.h"
#include "app_config.h"
#include "core/ws_protocol.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    LED_STATUS_BOOT = 0,
    LED_STATUS_AP_PORTAL,
    LED_STATUS_WIFI_CONNECTING,
    LED_STATUS_READY_STA,
    LED_STATUS_OTA_BUSY,
    LED_STATUS_ERROR,
} led_board_status_t;

esp_err_t led_driver_init(const piano_app_config_t *cfg);
void led_driver_set_status_color(led_board_status_t status);

void led_driver_apply_full_rgb(const uint8_t *rgb, uint16_t led_count);
void led_driver_apply_sparse_rgb(const ws_sparse_pixel_t *pixels, size_t count);
void led_driver_apply_note_states(const ws_note_state_t *states, size_t count);
void led_driver_set_calibration_preview(uint16_t led_index, uint8_t r, uint8_t g, uint8_t b, bool clear);
void led_driver_clear_strip(void);
void led_driver_notify_heartbeat(void);

void led_driver_get_telemetry(float *out_est_ma, bool *out_watchdog_active);

#ifdef __cplusplus
}
#endif

#endif /* LUCEKEYS_DRIVER_H */
