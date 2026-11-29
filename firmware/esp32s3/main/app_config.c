#include "app_config.h"
#include <stdio.h>
#include <string.h>
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "sdkconfig.h"
#include "core/gpio_safety.h"
#include "core/led_power_limiter.h"

static const char *TAG = "app_config";
static const char *NVS_NS = "piano_cfg";

static piano_app_config_t s_cfg;
static SemaphoreHandle_t s_cfg_mutex = NULL;

static void sanitize_config(piano_app_config_t *cfg) {
    bool pin_overridden = false;
    cfg->data_pin = piano_gpio_sanitize_led_pin(cfg->data_pin, &pin_overridden);
    if (pin_overridden) {
        ESP_LOGW(TAG, "Broche LED non sure remplacee par GPIO %d (Invariant H1)", cfg->data_pin);
    }

    if (cfg->max_brightness_pct < 5) {
        cfg->max_brightness_pct = 5;
    } else if (cfg->max_brightness_pct > LED_HARD_MAX_BRIGHTNESS_PCT) {
        ESP_LOGW(TAG, "Luminosite %u%% plafonnee a %u%% (Invariant H2)",
                 cfg->max_brightness_pct, LED_HARD_MAX_BRIGHTNESS_PCT);
        cfg->max_brightness_pct = LED_HARD_MAX_BRIGHTNESS_PCT;
    }

    if (cfg->max_current_ma < LED_MIN_CURRENT_MA) {
        cfg->max_current_ma = LED_MIN_CURRENT_MA;
    } else if (cfg->max_current_ma > LED_HARD_MAX_CURRENT_MA) {
        ESP_LOGW(TAG, "Budget courant %u mA plafonne a %u mA (Invariant H2)",
                 cfg->max_current_ma, LED_HARD_MAX_CURRENT_MA);
        cfg->max_current_ma = LED_HARD_MAX_CURRENT_MA;
    }

    if (cfg->calibration.led_count < 1) {
        cfg->calibration.led_count = 1;
    } else if (cfg->calibration.led_count > LED_MAX_COUNT) {
        cfg->calibration.led_count = LED_MAX_COUNT;
    }

    if (cfg->calibration.led_start >= cfg->calibration.led_count) {
        cfg->calibration.led_start = 0;
    }
    if (cfg->calibration.led_end >= cfg->calibration.led_count) {
        cfg->calibration.led_end = (uint16_t)(cfg->calibration.led_count - 1);
    }
    if (cfg->calibration.leds_per_key != 1 && cfg->calibration.leds_per_key != 2) {
        cfg->calibration.leds_per_key = 2;
    }
    if (cfg->calibration.midi_max < cfg->calibration.midi_min) {
        cfg->calibration.midi_min = 36;
        cfg->calibration.midi_max = 96;
    }
    if (cfg->key_count != 61 && cfg->key_count != 88) {
        cfg->key_count = (cfg->calibration.midi_min <= 21 && cfg->calibration.midi_max >= 108) ? 88 : 61;
    }
}

void app_config_init_defaults(piano_app_config_t *cfg) {
    memset(cfg, 0, sizeof(*cfg));
    snprintf(cfg->profile_id, sizeof(cfg->profile_id), "startone-mk300");
    snprintf(cfg->profile_name, sizeof(cfg->profile_name), "Startone MK-300 (61 touches)");
    snprintf(cfg->model, sizeof(cfg->model), "Startone MK-300");
    snprintf(cfg->mdns_host, sizeof(cfg->mdns_host), "%s.local", CONFIG_LUCEKEYS_DEFAULT_HOSTNAME);
    snprintf(cfg->default_ui_mode, sizeof(cfg->default_ui_mode), "studio");
    cfg->key_count = 61;
    cfg->data_pin = CONFIG_LUCEKEYS_DEFAULT_DATA_PIN;
    cfg->status_led_gpio = CONFIG_LUCEKEYS_STATUS_GPIO;
    cfg->max_brightness_pct = LED_DEFAULT_BRIGHTNESS_PCT;
    cfg->max_current_ma = LED_DEFAULT_CURRENT_MA;

    cfg->calibration.midi_min = 36;
    cfg->calibration.midi_max = 96;
    cfg->calibration.led_count = 122;
    cfg->calibration.led_start = 0;
    cfg->calibration.led_end = 121;
    cfg->calibration.reversed = false;
    cfg->calibration.leds_per_key = 2;

    sanitize_config(cfg);
}

static void nvs_read_str_opt(nvs_handle_t h, const char *key, char *dst, size_t dst_sz) {
    size_t len = dst_sz;
    if (nvs_get_str(h, key, dst, &len) != ESP_OK) {
        /* Conserve la valeur par défaut déjà en place */
    }
}

esp_err_t app_config_load(piano_app_config_t *cfg) {
    if (s_cfg_mutex == NULL) {
        s_cfg_mutex = xSemaphoreCreateMutex();
    }
    app_config_init_defaults(cfg);

    nvs_handle_t h;
    esp_err_t err = nvs_open(NVS_NS, NVS_READONLY, &h);
    if (err == ESP_ERR_NVS_NOT_FOUND) {
        ESP_LOGI(TAG, "NVS vide, utilisation des valeurs par defaut");
        app_config_set_snapshot(cfg);
        return ESP_OK;
    }
    if (err != ESP_OK) {
        app_config_set_snapshot(cfg);
        return err;
    }

    nvs_read_str_opt(h, "wifi_ssid", cfg->wifi_ssid, sizeof(cfg->wifi_ssid));
    nvs_read_str_opt(h, "wifi_pass", cfg->wifi_pass, sizeof(cfg->wifi_pass));
    nvs_read_str_opt(h, "prof_id", cfg->profile_id, sizeof(cfg->profile_id));
    nvs_read_str_opt(h, "prof_name", cfg->profile_name, sizeof(cfg->profile_name));
    nvs_read_str_opt(h, "model", cfg->model, sizeof(cfg->model));
    nvs_read_str_opt(h, "mdns_host", cfg->mdns_host, sizeof(cfg->mdns_host));
    nvs_read_str_opt(h, "ui_mode", cfg->default_ui_mode, sizeof(cfg->default_ui_mode));

    int32_t i32 = 0;
    uint16_t u16 = 0;
    uint8_t u8 = 0;

    if (nvs_get_i32(h, "data_pin", &i32) == ESP_OK) cfg->data_pin = (int)i32;
    if (nvs_get_u8(h, "key_cnt", &u8) == ESP_OK) cfg->key_count = u8;
    if (nvs_get_u8(h, "bright", &u8) == ESP_OK) cfg->max_brightness_pct = u8;
    if (nvs_get_u16(h, "max_ma", &u16) == ESP_OK) cfg->max_current_ma = u16;
    if (nvs_get_u8(h, "midi_min", &u8) == ESP_OK) cfg->calibration.midi_min = u8;
    if (nvs_get_u8(h, "midi_max", &u8) == ESP_OK) cfg->calibration.midi_max = u8;
    if (nvs_get_u16(h, "led_cnt", &u16) == ESP_OK) cfg->calibration.led_count = u16;
    if (nvs_get_u16(h, "led_st", &u16) == ESP_OK) cfg->calibration.led_start = u16;
    if (nvs_get_u16(h, "led_en", &u16) == ESP_OK) cfg->calibration.led_end = u16;
    if (nvs_get_u8(h, "rev", &u8) == ESP_OK) cfg->calibration.reversed = (u8 != 0);
    if (nvs_get_u8(h, "lpk", &u8) == ESP_OK) cfg->calibration.leds_per_key = u8;

    size_t off_len = sizeof(cfg->calibration.note_offsets);
    nvs_get_blob(h, "offsets", cfg->calibration.note_offsets, &off_len);

    nvs_close(h);

    sanitize_config(cfg);
    app_config_set_snapshot(cfg);
    return ESP_OK;
}

esp_err_t app_config_save_profile(const piano_app_config_t *in_cfg) {
    piano_app_config_t cfg = *in_cfg;
    sanitize_config(&cfg);

    nvs_handle_t h;
    esp_err_t err = nvs_open(NVS_NS, NVS_READWRITE, &h);
    if (err != ESP_OK) {
        return err;
    }

    nvs_set_str(h, "prof_id", cfg.profile_id);
    nvs_set_str(h, "prof_name", cfg.profile_name);
    nvs_set_str(h, "model", cfg.model);
    nvs_set_str(h, "mdns_host", cfg.mdns_host);
    nvs_set_str(h, "ui_mode", cfg.default_ui_mode);
    nvs_set_i32(h, "data_pin", cfg.data_pin);
    nvs_set_u8(h, "key_cnt", cfg.key_count);
    nvs_set_u8(h, "bright", cfg.max_brightness_pct);
    nvs_set_u16(h, "max_ma", cfg.max_current_ma);
    nvs_set_u8(h, "midi_min", cfg.calibration.midi_min);
    nvs_set_u8(h, "midi_max", cfg.calibration.midi_max);
    nvs_set_u16(h, "led_cnt", cfg.calibration.led_count);
    nvs_set_u16(h, "led_st", cfg.calibration.led_start);
    nvs_set_u16(h, "led_en", cfg.calibration.led_end);
    nvs_set_u8(h, "rev", cfg.calibration.reversed ? 1 : 0);
    nvs_set_u8(h, "lpk", cfg.calibration.leds_per_key);
    nvs_set_blob(h, "offsets", cfg.calibration.note_offsets, sizeof(cfg.calibration.note_offsets));

    err = nvs_commit(h);
    nvs_close(h);

    if (err == ESP_OK) {
        app_config_set_snapshot(&cfg);
    }
    return err;
}

esp_err_t app_config_save_wifi(const char *ssid, const char *pass, const char *mdns_host) {
    nvs_handle_t h;
    esp_err_t err = nvs_open(NVS_NS, NVS_READWRITE, &h);
    if (err != ESP_OK) {
        return err;
    }

    if (ssid != NULL) {
        nvs_set_str(h, "wifi_ssid", ssid);
    }
    if (pass != NULL) {
        nvs_set_str(h, "wifi_pass", pass);
    }
    if (mdns_host != NULL && mdns_host[0] != '\0') {
        nvs_set_str(h, "mdns_host", mdns_host);
    }

    err = nvs_commit(h);
    nvs_close(h);

    if (err == ESP_OK) {
        piano_app_config_t snap;
        app_config_get_snapshot(&snap);
        if (ssid != NULL) snprintf(snap.wifi_ssid, sizeof(snap.wifi_ssid), "%s", ssid);
        if (pass != NULL) snprintf(snap.wifi_pass, sizeof(snap.wifi_pass), "%s", pass);
        if (mdns_host != NULL && mdns_host[0] != '\0') {
            snprintf(snap.mdns_host, sizeof(snap.mdns_host), "%s", mdns_host);
        }
        app_config_set_snapshot(&snap);
    }
    return err;
}

void app_config_get_snapshot(piano_app_config_t *out_cfg) {
    if (out_cfg == NULL) return;
    if (s_cfg_mutex != NULL && xSemaphoreTake(s_cfg_mutex, portMAX_DELAY) == pdTRUE) {
        *out_cfg = s_cfg;
        xSemaphoreGive(s_cfg_mutex);
    } else {
        *out_cfg = s_cfg;
    }
}

void app_config_set_snapshot(const piano_app_config_t *cfg) {
    if (cfg == NULL) return;
    if (s_cfg_mutex != NULL && xSemaphoreTake(s_cfg_mutex, portMAX_DELAY) == pdTRUE) {
        s_cfg = *cfg;
        xSemaphoreGive(s_cfg_mutex);
    } else {
        s_cfg = *cfg;
    }
}

cJSON *app_config_profile_to_json(const piano_app_config_t *cfg) {
    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "id", cfg->profile_id);
    cJSON_AddStringToObject(root, "name", cfg->profile_name);
    cJSON_AddStringToObject(root, "model", cfg->model);
    cJSON_AddNumberToObject(root, "keyCount", cfg->key_count);
    cJSON_AddNumberToObject(root, "midiMin", cfg->calibration.midi_min);
    cJSON_AddNumberToObject(root, "midiMax", cfg->calibration.midi_max);
    cJSON_AddNumberToObject(root, "dataPin", cfg->data_pin);
    cJSON_AddNumberToObject(root, "maxBrightnessPct", cfg->max_brightness_pct);
    cJSON_AddNumberToObject(root, "maxCurrentMa", cfg->max_current_ma);
    cJSON_AddStringToObject(root, "mdnsHost", cfg->mdns_host);
    cJSON_AddStringToObject(root, "defaultUiMode", cfg->default_ui_mode);

    cJSON *cal = cJSON_AddObjectToObject(root, "calibration");
    cJSON_AddNumberToObject(cal, "ledCount", cfg->calibration.led_count);
    cJSON_AddNumberToObject(cal, "ledStart", cfg->calibration.led_start);
    cJSON_AddNumberToObject(cal, "ledEnd", cfg->calibration.led_end);
    cJSON_AddBoolToObject(cal, "reversed", cfg->calibration.reversed);
    cJSON_AddNumberToObject(cal, "ledsPerKey", cfg->calibration.leds_per_key);

    cJSON *offsets = cJSON_AddObjectToObject(cal, "noteOffsets");
    for (int m = 0; m < 128; m++) {
        if (cfg->calibration.note_offsets[m] != 0) {
            char key[8];
            snprintf(key, sizeof(key), "%d", m);
            cJSON_AddNumberToObject(offsets, key, cfg->calibration.note_offsets[m]);
        }
    }
    return root;
}

bool app_config_update_profile_from_json(piano_app_config_t *cfg, const cJSON *json) {
    if (cfg == NULL || !cJSON_IsObject(json)) {
        return false;
    }

    const cJSON *item = NULL;
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "id")) && cJSON_IsString(item)) {
        snprintf(cfg->profile_id, sizeof(cfg->profile_id), "%s", item->valuestring);
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "name")) && cJSON_IsString(item)) {
        snprintf(cfg->profile_name, sizeof(cfg->profile_name), "%s", item->valuestring);
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "model")) && cJSON_IsString(item)) {
        snprintf(cfg->model, sizeof(cfg->model), "%s", item->valuestring);
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "mdnsHost")) && cJSON_IsString(item)) {
        snprintf(cfg->mdns_host, sizeof(cfg->mdns_host), "%s", item->valuestring);
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "defaultUiMode")) && cJSON_IsString(item)) {
        snprintf(cfg->default_ui_mode, sizeof(cfg->default_ui_mode), "%s", item->valuestring);
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "keyCount")) && cJSON_IsNumber(item)) {
        cfg->key_count = (uint8_t)item->valueint;
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "midiMin")) && cJSON_IsNumber(item)) {
        cfg->calibration.midi_min = (uint8_t)item->valueint;
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "midiMax")) && cJSON_IsNumber(item)) {
        cfg->calibration.midi_max = (uint8_t)item->valueint;
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "dataPin")) && cJSON_IsNumber(item)) {
        cfg->data_pin = item->valueint;
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "maxBrightnessPct")) && cJSON_IsNumber(item)) {
        cfg->max_brightness_pct = (uint8_t)item->valueint;
    }
    if ((item = cJSON_GetObjectItemCaseSensitive(json, "maxCurrentMa")) && cJSON_IsNumber(item)) {
        cfg->max_current_ma = (uint16_t)item->valueint;
    }

    const cJSON *cal = cJSON_GetObjectItemCaseSensitive(json, "calibration");
    if (cJSON_IsObject(cal)) {
        if ((item = cJSON_GetObjectItemCaseSensitive(cal, "ledCount")) && cJSON_IsNumber(item)) {
            cfg->calibration.led_count = (uint16_t)item->valueint;
        }
        if ((item = cJSON_GetObjectItemCaseSensitive(cal, "ledStart")) && cJSON_IsNumber(item)) {
            cfg->calibration.led_start = (uint16_t)item->valueint;
        }
        if ((item = cJSON_GetObjectItemCaseSensitive(cal, "ledEnd")) && cJSON_IsNumber(item)) {
            cfg->calibration.led_end = (uint16_t)item->valueint;
        }
        if ((item = cJSON_GetObjectItemCaseSensitive(cal, "reversed")) && cJSON_IsBool(item)) {
            cfg->calibration.reversed = cJSON_IsTrue(item);
        }
        if ((item = cJSON_GetObjectItemCaseSensitive(cal, "ledsPerKey")) && cJSON_IsNumber(item)) {
            cfg->calibration.leds_per_key = (uint8_t)item->valueint;
        }
        const cJSON *offsets = cJSON_GetObjectItemCaseSensitive(cal, "noteOffsets");
        if (cJSON_IsObject(offsets)) {
            memset(cfg->calibration.note_offsets, 0, sizeof(cfg->calibration.note_offsets));
            const cJSON *entry = NULL;
            cJSON_ArrayForEach(entry, offsets) {
                if (entry->string != NULL && cJSON_IsNumber(entry)) {
                    int m = atoi(entry->string);
                    if (m >= 0 && m < 128) {
                        int val = entry->valueint;
                        if (val < -3) val = -3;
                        if (val > 3) val = 3;
                        cfg->calibration.note_offsets[m] = (int8_t)val;
                    }
                }
            }
        }
    }

    sanitize_config(cfg);
    return true;
}
