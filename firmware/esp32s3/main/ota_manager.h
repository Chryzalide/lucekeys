#ifndef PIANO_OTA_MANAGER_H
#define PIANO_OTA_MANAGER_H

#include <stdbool.h>
#include "esp_err.h"
#include "esp_http_server.h"

#ifdef __cplusplus
extern "C" {
#endif

bool ota_manager_is_rollback_pending(void);
const char *ota_manager_get_running_partition_label(void);
esp_err_t ota_manager_confirm_if_healthy(void);
esp_err_t ota_manager_handle_http_upload(httpd_req_t *req);

#ifdef __cplusplus
}
#endif

#endif /* PIANO_OTA_MANAGER_H */
