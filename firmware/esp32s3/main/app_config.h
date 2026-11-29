#ifndef PIANO_APP_CONFIG_H
#define PIANO_APP_CONFIG_H

#include <stdbool.h>
#include <stdint.h>
#include "cJSON.h"
#include "esp_err.h"
#include "core/led_mapping.h"

#ifdef __cplusplus
extern "C" {
#endif

#define PIANO_FIRMWARE_VERSION "0.2.0"
#define PIANO_BOARD_MODEL      "ESP32-S3-DevKitC-1 N16R8"

typedef struct {
    char wifi_ssid[33];
    char wifi_pass[65];
    char profile_id[32];
    char profile_name[64];
    char model[64];
    char mdns_host[64]; /* ex: "piano-startone.local" */
    char default_ui_mode[16];
    uint8_t key_count;
    int data_pin;
    int status_led_gpio;
    uint8_t max_brightness_pct;
    uint16_t max_current_ma;
    piano_calibration_t calibration;
} piano_app_config_t;

void app_config_init_defaults(piano_app_config_t *cfg);
esp_err_t app_config_load(piano_app_config_t *cfg);
esp_err_t app_config_save_profile(const piano_app_config_t *cfg);
esp_err_t app_config_save_wifi(const char *ssid, const char *pass, const char *mdns_host);

void app_config_get_snapshot(piano_app_config_t *out_cfg);
void app_config_set_snapshot(const piano_app_config_t *cfg);

cJSON *app_config_profile_to_json(const piano_app_config_t *cfg);
bool app_config_update_profile_from_json(piano_app_config_t *cfg, const cJSON *json);

#ifdef __cplusplus
}
#endif

#endif /* PIANO_APP_CONFIG_H */
