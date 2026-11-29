#include <stdio.h>
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "app_config.h"
#include "http_ws_server.h"
#include "led_driver.h"
#include "ota_manager.h"
#include "wifi_manager.h"

static const char *TAG = "piano_main";

void app_main(void) {
    ESP_LOGI(TAG, "Demarrage LuceKeys v%s (%s)", PIANO_FIRMWARE_VERSION, PIANO_BOARD_MODEL);

    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);

    piano_app_config_t cfg;
    ESP_ERROR_CHECK(app_config_load(&cfg));

    /* 1. Driver LED RMT+DMA sur Core 1 avec LedPowerLimiter (Invariant H1/H2) */
    ESP_ERROR_CHECK(led_driver_init(&cfg));

    /* 2. Reseau Wi-Fi STA / Portail captif AP + mDNS sur Core 0 */
    ESP_ERROR_CHECK(wifi_manager_init(&cfg));

    /* 3. Serveur HTTP REST + WebSocket binaire TCP_NODELAY sur Core 0 */
    ESP_ERROR_CHECK(http_ws_server_start());

    /* 4. Validation OTA anti-brick uniquement apres init LED + reseau + HTTP sains (Invariant H3) */
    bool net_ready = wifi_manager_wait_ready(12000);
    if (net_ready || wifi_manager_is_ap_active()) {
        ota_manager_confirm_if_healthy();
    }

    char ip[16] = {0};
    wifi_manager_get_ip_str(ip, sizeof(ip));
    ESP_LOGI(TAG, "Pret | Partition=%s | IP=%s | mDNS=%s | PSRAM libre=%u octets | PIN=GPIO%d",
             ota_manager_get_running_partition_label(),
             ip,
             cfg.mdns_host,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
             cfg.data_pin);
}
