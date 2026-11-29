#include "ota_manager.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "led_driver.h"

static const char *TAG = "ota_mgr";

#define OTA_RX_BUF_SIZE 4096

bool ota_manager_is_rollback_pending(void) {
    const esp_partition_t *running = esp_ota_get_running_partition();
    esp_ota_img_states_t state = ESP_OTA_IMG_UNDEFINED;
    if (running && esp_ota_get_state_partition(running, &state) == ESP_OK) {
        return state == ESP_OTA_IMG_PENDING_VERIFY;
    }
    return false;
}

const char *ota_manager_get_running_partition_label(void) {
    const esp_partition_t *running = esp_ota_get_running_partition();
    return running ? running->label : "unknown";
}

esp_err_t ota_manager_confirm_if_healthy(void) {
    if (ota_manager_is_rollback_pending()) {
        esp_err_t err = esp_ota_mark_app_valid_cancel_rollback();
        if (err == ESP_OK) {
            ESP_LOGI(TAG, "Firmware OTA valide et confirme sur partition '%s'",
                     ota_manager_get_running_partition_label());
        } else {
            ESP_LOGE(TAG, "Echec validation OTA: %s", esp_err_to_name(err));
        }
        return err;
    }
    return ESP_OK;
}

static void reboot_timer_cb(void *arg) {
    (void)arg;
    esp_restart();
}

static void schedule_reboot_ms(uint32_t delay_ms) {
    const esp_timer_create_args_t timer_args = {
        .callback = &reboot_timer_cb,
        .name = "ota_reboot",
    };
    esp_timer_handle_t timer = NULL;
    if (esp_timer_create(&timer_args, &timer) == ESP_OK) {
        esp_timer_start_once(timer, (uint64_t)delay_ms * 1000ULL);
    }
}

static void send_json_error(httpd_req_t *req, const char *status, const char *msg) {
    httpd_resp_set_status(req, status);
    httpd_resp_set_type(req, "application/json");
    char buf[192];
    snprintf(buf, sizeof(buf), "{\"ok\":false,\"error\":\"%s\"}", msg);
    httpd_resp_sendstr(req, buf);
}

static const char *find_subseq(const char *haystack, size_t hlen, const char *needle, size_t nlen) {
    if (nlen == 0 || hlen < nlen) return NULL;
    for (size_t i = 0; i <= hlen - nlen; i++) {
        if (memcmp(haystack + i, needle, nlen) == 0) {
            return haystack + i;
        }
    }
    return NULL;
}

esp_err_t ota_manager_handle_http_upload(httpd_req_t *req) {
    const esp_partition_t *update_part = esp_ota_get_next_update_partition(NULL);
    if (update_part == NULL) {
        send_json_error(req, "500 Internal Server Error", "Aucune partition OTA disponible");
        return ESP_FAIL;
    }

    if (req->content_len <= 0 || (size_t)req->content_len > update_part->size) {
        send_json_error(req, "400 Bad Request", "Taille binaire OTA invalide");
        return ESP_FAIL;
    }

    char content_type[160] = {0};
    httpd_req_get_hdr_value_str(req, "Content-Type", content_type, sizeof(content_type));

    bool is_multipart = (strstr(content_type, "multipart/form-data") != NULL);
    char boundary[96] = {0};
    if (is_multipart) {
        const char *b = strstr(content_type, "boundary=");
        if (b != NULL) {
            b += 9;
            if (*b == '"') b++;
            size_t i = 0;
            while (*b && *b != ';' && *b != '"' && i + 4 < sizeof(boundary)) {
                boundary[i++] = *b++;
            }
            boundary[i] = '\0';
        }
    }

    uint8_t *rx_buf = malloc(OTA_RX_BUF_SIZE + 128);
    if (rx_buf == NULL) {
        send_json_error(req, "500 Internal Server Error", "Memoire insuffisante");
        return ESP_ERR_NO_MEM;
    }

    led_driver_set_status_color(LED_STATUS_OTA_BUSY);
    led_driver_clear_strip();

    esp_ota_handle_t ota_handle = 0;
    bool ota_started = false;
    bool header_parsed = !is_multipart;
    size_t remaining = (size_t)req->content_len;
    size_t total_written = 0;
    size_t carry_len = 0;

    char end_marker[104] = {0};
    size_t end_marker_len = 0;
    if (is_multipart && boundary[0] != '\0') {
        snprintf(end_marker, sizeof(end_marker), "\r\n--%s", boundary);
        end_marker_len = strlen(end_marker);
    }

    while (remaining > 0) {
        size_t to_read = remaining > OTA_RX_BUF_SIZE ? OTA_RX_BUF_SIZE : remaining;
        int r = httpd_req_recv(req, (char *)(rx_buf + carry_len), to_read);
        if (r <= 0) {
            if (r == HTTPD_SOCK_ERR_TIMEOUT) {
                continue;
            }
            if (ota_started) esp_ota_abort(ota_handle);
            free(rx_buf);
            led_driver_set_status_color(LED_STATUS_ERROR);
            send_json_error(req, "400 Bad Request", "Flux OTA interrompu");
            return ESP_FAIL;
        }
        remaining -= (size_t)r;
        size_t avail = carry_len + (size_t)r;
        const uint8_t *payload = rx_buf;
        size_t payload_len = avail;

        if (!header_parsed) {
            const char *hdr_end = find_subseq((const char *)rx_buf, avail, "\r\n\r\n", 4);
            if (hdr_end == NULL) {
                if (avail > 512) {
                    free(rx_buf);
                    led_driver_set_status_color(LED_STATUS_ERROR);
                    send_json_error(req, "400 Bad Request", "En-tete multipart introuvable");
                    return ESP_FAIL;
                }
                carry_len = avail;
                continue;
            }
            size_t skip = (size_t)(hdr_end + 4 - (const char *)rx_buf);
            payload = rx_buf + skip;
            payload_len = avail - skip;
            header_parsed = true;
            carry_len = 0;
        }

        if (is_multipart && end_marker_len > 0 && payload_len > 0) {
            const char *end_pos = find_subseq((const char *)payload, payload_len, end_marker, end_marker_len);
            if (end_pos != NULL) {
                payload_len = (size_t)(end_pos - (const char *)payload);
                remaining = 0; /* Fin du fichier dans multipart */
            } else if (remaining > 0 && payload_len > end_marker_len) {
                /* Garder une petite queue au cas ou le marqueur de fin chevauche 2 paquets */
                size_t keep = end_marker_len;
                size_t write_now = payload_len - keep;
                if (!ota_started) {
                    if (write_now == 0 || payload[0] != 0xE9) {
                        free(rx_buf);
                        led_driver_set_status_color(LED_STATUS_ERROR);
                        send_json_error(req, "400 Bad Request", "Binaire ESP32 invalide (magic 0xE9 absent)");
                        return ESP_FAIL;
                    }
                    if (esp_ota_begin(update_part, OTA_SIZE_UNKNOWN, &ota_handle) != ESP_OK) {
                        free(rx_buf);
                        led_driver_set_status_color(LED_STATUS_ERROR);
                        send_json_error(req, "500 Internal Server Error", "esp_ota_begin a echoue");
                        return ESP_FAIL;
                    }
                    ota_started = true;
                }
                if (esp_ota_write(ota_handle, payload, write_now) != ESP_OK) {
                    esp_ota_abort(ota_handle);
                    free(rx_buf);
                    led_driver_set_status_color(LED_STATUS_ERROR);
                    send_json_error(req, "500 Internal Server Error", "esp_ota_write a echoue");
                    return ESP_FAIL;
                }
                total_written += write_now;
                memmove(rx_buf, payload + write_now, keep);
                carry_len = keep;
                continue;
            }
        }

        if (payload_len > 0) {
            if (!ota_started) {
                if (payload[0] != 0xE9) {
                    free(rx_buf);
                    led_driver_set_status_color(LED_STATUS_ERROR);
                    send_json_error(req, "400 Bad Request", "Binaire ESP32 invalide (magic 0xE9 absent)");
                    return ESP_FAIL;
                }
                if (esp_ota_begin(update_part, OTA_SIZE_UNKNOWN, &ota_handle) != ESP_OK) {
                    free(rx_buf);
                    led_driver_set_status_color(LED_STATUS_ERROR);
                    send_json_error(req, "500 Internal Server Error", "esp_ota_begin a echoue");
                    return ESP_FAIL;
                }
                ota_started = true;
            }
            if (esp_ota_write(ota_handle, payload, payload_len) != ESP_OK) {
                esp_ota_abort(ota_handle);
                free(rx_buf);
                led_driver_set_status_color(LED_STATUS_ERROR);
                send_json_error(req, "500 Internal Server Error", "esp_ota_write a echoue");
                return ESP_FAIL;
            }
            total_written += payload_len;
        }
        carry_len = 0;
    }

    free(rx_buf);

    if (!ota_started || total_written < 1024) {
        if (ota_started) esp_ota_abort(ota_handle);
        led_driver_set_status_color(LED_STATUS_ERROR);
        send_json_error(req, "400 Bad Request", "Image OTA incomplete");
        return ESP_FAIL;
    }

    esp_err_t err = esp_ota_end(ota_handle);
    if (err != ESP_OK) {
        led_driver_set_status_color(LED_STATUS_ERROR);
        send_json_error(req, "400 Bad Request", "Validation image OTA echouee");
        return ESP_FAIL;
    }

    err = esp_ota_set_boot_partition(update_part);
    if (err != ESP_OK) {
        led_driver_set_status_color(LED_STATUS_ERROR);
        send_json_error(req, "500 Internal Server Error", "Activation partition OTA echouee");
        return ESP_FAIL;
    }

    ESP_LOGI(TAG, "OTA reussi (%u octets -> %s), redemarrage...",
             (unsigned)total_written, update_part->label);
    httpd_resp_set_type(req, "application/json");
    httpd_resp_sendstr(req, "{\"ok\":true,\"rebooting\":true}");
    schedule_reboot_ms(500);
    return ESP_OK;
}
