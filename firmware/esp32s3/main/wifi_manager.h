#ifndef PIANO_WIFI_MANAGER_H
#define PIANO_WIFI_MANAGER_H

#include <stdbool.h>
#include <stdint.h>
#include "cJSON.h"
#include "esp_err.h"
#include "app_config.h"

#ifdef __cplusplus
extern "C" {
#endif

esp_err_t wifi_manager_init(const piano_app_config_t *cfg);
bool wifi_manager_wait_ready(uint32_t timeout_ms);
bool wifi_manager_is_sta_connected(void);
bool wifi_manager_is_ap_active(void);
void wifi_manager_get_ip_str(char *out_ip, size_t max_len);
int wifi_manager_get_rssi(void);
cJSON *wifi_manager_scan_json(void);
void wifi_manager_update_mdns(const piano_app_config_t *cfg);

#ifdef __cplusplus
}
#endif

#endif /* PIANO_WIFI_MANAGER_H */
