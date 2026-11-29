#include "wifi_manager.h"
#include <stdio.h>
#include <string.h>
#include "esp_event.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "lwip/ip4_addr.h"
#include "mdns.h"
#include "sdkconfig.h"
#include "led_driver.h"

static const char *TAG = "wifi_mgr";

#define WIFI_READY_BIT BIT0

static EventGroupHandle_t s_wifi_events = NULL;
static esp_netif_t *s_sta_netif = NULL;
static esp_netif_t *s_ap_netif = NULL;
static bool s_sta_connected = false;
static bool s_ap_active = false;
static char s_ip_str[16] = "0.0.0.0";
static int s_retry_count = 0;

static void strip_dot_local(const char *host, char *out, size_t out_sz) {
    snprintf(out, out_sz, "%s", host);
    size_t len = strlen(out);
    if (len > 6 && strcmp(out + len - 6, ".local") == 0) {
        out[len - 6] = '\0';
    }
    if (out[0] == '\0') {
        snprintf(out, out_sz, "%s", CONFIG_LUCEKEYS_DEFAULT_HOSTNAME);
    }
}

void wifi_manager_update_mdns(const piano_app_config_t *cfg) {
    char hostname[64];
    strip_dot_local(cfg->mdns_host, hostname, sizeof(hostname));

    mdns_free();
    if (mdns_init() != ESP_OK) {
        ESP_LOGW(TAG, "Echec init mDNS");
        return;
    }
    mdns_hostname_set(hostname);
    mdns_instance_name_set("LuceKeys ESP32-S3");

    char leds_str[8];
    snprintf(leds_str, sizeof(leds_str), "%u", cfg->calibration.led_count);
    mdns_txt_item_t txt[] = {
        { "ver", PIANO_FIRMWARE_VERSION },
        { "model", cfg->model },
        { "leds", leds_str },
    };
    mdns_service_add("LuceKeys-Web", "_http", "_tcp", 80, NULL, 0);
    mdns_service_add("LuceKeys-WS", "_lucekeys", "_tcp", 80, txt, 3);
    ESP_LOGI(TAG, "mDNS actif : http://%s.local", hostname);
}

static void start_softap(void) {
    if (s_ap_active) {
        return;
    }
    uint8_t mac[6] = {0};
    esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);

    wifi_config_t ap_cfg = { 0 };
    snprintf((char *)ap_cfg.ap.ssid, sizeof(ap_cfg.ap.ssid),
             "%s-%02X%02X", CONFIG_LUCEKEYS_AP_SSID_PREFIX, mac[4], mac[5]);
    ap_cfg.ap.ssid_len = (uint8_t)strlen((char *)ap_cfg.ap.ssid);
    ap_cfg.ap.channel = 6;
    ap_cfg.ap.max_connection = 4;
    ap_cfg.ap.authmode = WIFI_AUTH_OPEN;

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &ap_cfg));
    s_ap_active = true;
    snprintf(s_ip_str, sizeof(s_ip_str), "192.168.4.1");
    led_driver_set_status_color(LED_STATUS_AP_PORTAL);
    xEventGroupSetBits(s_wifi_events, WIFI_READY_BIT);
    ESP_LOGW(TAG, "Portail Wi-Fi AP actif : SSID='%s' IP=192.168.4.1", (char *)ap_cfg.ap.ssid);
}

static void wifi_event_handler(void *arg, esp_event_base_t base, int32_t id, void *data) {
    (void)arg;
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        piano_app_config_t cfg;
        app_config_get_snapshot(&cfg);
        if (cfg.wifi_ssid[0] != '\0') {
            led_driver_set_status_color(LED_STATUS_WIFI_CONNECTING);
            esp_wifi_connect();
        }
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        s_sta_connected = false;
        s_retry_count++;
        if (s_retry_count <= 5) {
            led_driver_set_status_color(LED_STATUS_WIFI_CONNECTING);
            esp_wifi_connect();
        } else {
            start_softap();
        }
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        ip_event_got_ip_t *event = (ip_event_got_ip_t *)data;
        snprintf(s_ip_str, sizeof(s_ip_str), IPSTR, IP2STR(&event->ip_info.ip));
        s_sta_connected = true;
        s_retry_count = 0;
        led_driver_set_status_color(LED_STATUS_READY_STA);
        xEventGroupSetBits(s_wifi_events, WIFI_READY_BIT);
        ESP_LOGI(TAG, "Connecte au Wi-Fi STA, IP=%s", s_ip_str);
    }
}

esp_err_t wifi_manager_init(const piano_app_config_t *cfg) {
    s_wifi_events = xEventGroupCreate();
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    s_sta_netif = esp_netif_create_default_wifi_sta();
    s_ap_netif = esp_netif_create_default_wifi_ap();
    (void)s_sta_netif;
    (void)s_ap_netif;

    wifi_init_config_t init_cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init_cfg));

    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        WIFI_EVENT, ESP_EVENT_ANY_ID, &wifi_event_handler, NULL, NULL));
    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        IP_EVENT, IP_EVENT_STA_GOT_IP, &wifi_event_handler, NULL, NULL));

    if (cfg->wifi_ssid[0] != '\0') {
        wifi_config_t sta_cfg = { 0 };
        size_t ssid_len = strnlen(cfg->wifi_ssid, sizeof(sta_cfg.sta.ssid));
        size_t pass_len = strnlen(cfg->wifi_pass, sizeof(sta_cfg.sta.password));
        memcpy(sta_cfg.sta.ssid, cfg->wifi_ssid, ssid_len);
        memcpy(sta_cfg.sta.password, cfg->wifi_pass, pass_len);
        sta_cfg.sta.threshold.authmode = (cfg->wifi_pass[0] != '\0') ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN;

        ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
        ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &sta_cfg));
        ESP_ERROR_CHECK(esp_wifi_start());
        ESP_LOGI(TAG, "Tentative connexion STA vers '%s'...", cfg->wifi_ssid);
    } else {
        ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
        ESP_ERROR_CHECK(esp_wifi_start());
        start_softap();
    }

    /* Desactiver le mode economie d'energie Wi-Fi pour latence WebSocket < 15 ms */
    esp_wifi_set_ps(WIFI_PS_NONE);
    wifi_manager_update_mdns(cfg);
    return ESP_OK;
}

bool wifi_manager_wait_ready(uint32_t timeout_ms) {
    EventBits_t bits = xEventGroupWaitBits(
        s_wifi_events,
        WIFI_READY_BIT,
        pdFALSE,
        pdTRUE,
        pdMS_TO_TICKS(timeout_ms)
    );
    if ((bits & WIFI_READY_BIT) == 0) {
        start_softap();
        return false;
    }
    return true;
}

bool wifi_manager_is_sta_connected(void) {
    return s_sta_connected;
}

bool wifi_manager_is_ap_active(void) {
    return s_ap_active;
}

void wifi_manager_get_ip_str(char *out_ip, size_t max_len) {
    snprintf(out_ip, max_len, "%s", s_ip_str);
}

int wifi_manager_get_rssi(void) {
    wifi_ap_record_t ap;
    if (s_sta_connected && esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
        return ap.rssi;
    }
    return 0;
}

cJSON *wifi_manager_scan_json(void) {
    cJSON *arr = cJSON_CreateArray();
    wifi_scan_config_t scan_cfg = { 0 };
    if (esp_wifi_scan_start(&scan_cfg, true) != ESP_OK) {
        return arr;
    }
    uint16_t count = 16;
    wifi_ap_record_t records[16];
    if (esp_wifi_scan_get_ap_records(&count, records) == ESP_OK) {
        for (uint16_t i = 0; i < count; i++) {
            cJSON *item = cJSON_CreateObject();
            cJSON_AddStringToObject(item, "ssid", (const char *)records[i].ssid);
            cJSON_AddNumberToObject(item, "rssi", records[i].rssi);
            cJSON_AddBoolToObject(item, "open", records[i].authmode == WIFI_AUTH_OPEN);
            cJSON_AddItemToArray(arr, item);
        }
    }
    return arr;
}
