#include "http_ws_server.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "cJSON.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "lwip/sockets.h"
#include "app_config.h"
#include "core/led_power_limiter.h"
#include "core/ws_protocol.h"
#include "led_driver.h"
#include "ota_manager.h"
#include "wifi_manager.h"

static const char *TAG = "http_ws";

static httpd_handle_t s_server = NULL;
static uint8_t s_ws_rx_buf[1024];
static uint8_t s_ws_rgb_buf[LED_MAX_COUNT * 3];
static ws_sparse_pixel_t s_ws_sparse_buf[256];
static ws_note_state_t s_ws_note_buf[64];

static const char SETUP_HTML[] =
    "<!doctype html><html lang='fr'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>LuceKeys — Configuration Wi-Fi</title>"
    "<style>body{font-family:system-ui,sans-serif;background:#0b0e14;color:#e2e8f0;margin:0;padding:24px}"
    ".card{max-width:460px;margin:auto;background:#131b29;border:1px solid #263248;border-radius:16px;padding:20px}"
    "h1{margin:0 0 8px;font-size:20px;color:#38bdf8}label{display:block;margin:12px 0 4px;font-size:13px}"
    "input,select,button{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #334155;"
    "background:#0b111c;color:#f8fafc;font-size:15px}button{margin-top:16px;background:#06b6d4;color:#082f49;"
    "font-weight:700;border:0;cursor:pointer}.msg{margin-top:12px;font-size:13px;color:#34d399}</style></head>"
    "<body><div class='card'><h1>LuceKeys (ESP32-S3)</h1>"
    "<p style='font-size:13px;color:#94a3b8'>Connectez le boitier a votre Wi-Fi domestique.</p>"
    "<label>Reseau Wi-Fi (SSID)</label><input id='ssid' placeholder='Nom du Wi-Fi'>"
    "<label>Mot de passe Wi-Fi</label><input id='pass' type='password' placeholder='Cle Wi-Fi'>"
    "<label>Nom mDNS (.local)</label><input id='host' value='piano-startone.local'>"
    "<button onclick='save()'>Enregistrer & Redemarrer</button>"
    "<div id='msg' class='msg'></div></div><script>"
    "async function save(){const r=await fetch('/api/wifi',{method:'POST',headers:{'Content-Type':'application/json'},"
    "body:JSON.stringify({ssid:ssid.value,password:pass.value,mdnsHost:host.value})});"
    "const j=await r.json();msg.textContent=j.ok?'Sauvegarde OK ! Redemarrage...':(j.error||'Erreur');}"
    "</script></body></html>";

static void set_cors_lna_headers(httpd_req_t *req) {
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Headers", "Content-Type, X-Filename");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Private-Network", "true");
}

static esp_err_t send_json_response(httpd_req_t *req, cJSON *json) {
    set_cors_lna_headers(req);
    httpd_resp_set_type(req, "application/json");
    char *str = cJSON_PrintUnformatted(json);
    cJSON_Delete(json);
    if (str == NULL) {
        httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "JSON OOM");
        return ESP_FAIL;
    }
    esp_err_t err = httpd_resp_sendstr(req, str);
    free(str);
    return err;
}

static cJSON *read_json_body(httpd_req_t *req, size_t max_bytes) {
    if (req->content_len <= 0 || (size_t)req->content_len > max_bytes) {
        return NULL;
    }
    char *buf = malloc((size_t)req->content_len + 1u);
    if (buf == NULL) {
        return NULL;
    }
    size_t received = 0;
    while (received < (size_t)req->content_len) {
        int r = httpd_req_recv(req, buf + received, (size_t)req->content_len - received);
        if (r <= 0) {
            if (r == HTTPD_SOCK_ERR_TIMEOUT) continue;
            free(buf);
            return NULL;
        }
        received += (size_t)r;
    }
    buf[received] = '\0';
    cJSON *parsed = cJSON_Parse(buf);
    free(buf);
    return parsed;
}

static esp_err_t socket_open_cb(httpd_handle_t hd, int sockfd) {
    (void)hd;
    int nodelay = 1;
    setsockopt(sockfd, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));
    return ESP_OK;
}

static esp_err_t options_handler(httpd_req_t *req) {
    set_cors_lna_headers(req);
    httpd_resp_set_status(req, "204 No Content");
    return httpd_resp_send(req, NULL, 0);
}

static esp_err_t root_handler(httpd_req_t *req) {
    set_cors_lna_headers(req);
    httpd_resp_set_type(req, "text/html; charset=utf-8");
    return httpd_resp_sendstr(req, SETUP_HTML);
}

static esp_err_t status_get_handler(httpd_req_t *req) {
    piano_app_config_t cfg;
    app_config_get_snapshot(&cfg);

    char ip[16] = {0};
    wifi_manager_get_ip_str(ip, sizeof(ip));

    float est_ma = 0.0f;
    bool watchdog_active = false;
    led_driver_get_telemetry(&est_ma, &watchdog_active);

    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "firmwareVersion", PIANO_FIRMWARE_VERSION);
    cJSON_AddStringToObject(root, "boardModel", PIANO_BOARD_MODEL);
    cJSON_AddStringToObject(root, "ip", ip);
    cJSON_AddStringToObject(root, "mdnsHost", cfg.mdns_host);
    cJSON_AddNumberToObject(root, "rssi", wifi_manager_get_rssi());
    cJSON_AddNumberToObject(root, "uptimeMs", (double)(esp_timer_get_time() / 1000LL));
    cJSON_AddNumberToObject(root, "freeHeapBytes", (double)esp_get_free_heap_size());
    cJSON_AddNumberToObject(root, "freePsramBytes", (double)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    cJSON_AddStringToObject(root, "activePartition", ota_manager_get_running_partition_label());
    cJSON_AddBoolToObject(root, "otaRollbackPending", ota_manager_is_rollback_pending());
    cJSON_AddStringToObject(root, "mode", "bridge");
    cJSON_AddNumberToObject(root, "wsClients", 0);
    cJSON_AddNumberToObject(root, "estimatedCurrentMa", est_ma);
    cJSON_AddNumberToObject(root, "maxCurrentMa", cfg.max_current_ma);
    cJSON_AddNumberToObject(root, "maxBrightnessPct", cfg.max_brightness_pct);
    cJSON_AddBoolToObject(root, "watchdogActive", watchdog_active);
    cJSON_AddNumberToObject(root, "dataPin", cfg.data_pin);

    return send_json_response(req, root);
}

static esp_err_t profile_get_handler(httpd_req_t *req) {
    piano_app_config_t cfg;
    app_config_get_snapshot(&cfg);
    return send_json_response(req, app_config_profile_to_json(&cfg));
}

static esp_err_t profile_post_handler(httpd_req_t *req) {
    cJSON *body = read_json_body(req, 4096);
    if (body == NULL) {
        set_cors_lna_headers(req);
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "JSON invalide");
        return ESP_FAIL;
    }

    piano_app_config_t prev_cfg;
    app_config_get_snapshot(&prev_cfg);
    piano_app_config_t next_cfg = prev_cfg;

    app_config_update_profile_from_json(&next_cfg, body);
    cJSON_Delete(body);

    esp_err_t err = app_config_save_profile(&next_cfg);
    if (err != ESP_OK) {
        set_cors_lna_headers(req);
        httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Erreur NVS");
        return ESP_FAIL;
    }

    if (strcmp(prev_cfg.mdns_host, next_cfg.mdns_host) != 0) {
        wifi_manager_update_mdns(&next_cfg);
    }

    return send_json_response(req, app_config_profile_to_json(&next_cfg));
}

static esp_err_t calibrate_preview_handler(httpd_req_t *req) {
    cJSON *body = read_json_body(req, 512);
    if (body == NULL) {
        set_cors_lna_headers(req);
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "JSON invalide");
        return ESP_FAIL;
    }

    const cJSON *idx_j = cJSON_GetObjectItemCaseSensitive(body, "ledIndex");
    const cJSON *r_j = cJSON_GetObjectItemCaseSensitive(body, "r");
    const cJSON *g_j = cJSON_GetObjectItemCaseSensitive(body, "g");
    const cJSON *b_j = cJSON_GetObjectItemCaseSensitive(body, "b");
    const cJSON *clr_j = cJSON_GetObjectItemCaseSensitive(body, "clear");

    uint16_t led_idx = cJSON_IsNumber(idx_j) ? (uint16_t)idx_j->valueint : 0;
    uint8_t r = cJSON_IsNumber(r_j) ? (uint8_t)r_j->valueint : 34;
    uint8_t g = cJSON_IsNumber(g_j) ? (uint8_t)g_j->valueint : 211;
    uint8_t b = cJSON_IsNumber(b_j) ? (uint8_t)b_j->valueint : 238;
    bool clear = cJSON_IsBool(clr_j) && cJSON_IsTrue(clr_j);

    cJSON_Delete(body);

    led_driver_set_calibration_preview(led_idx, r, g, b, clear);

    cJSON *resp = cJSON_CreateObject();
    cJSON_AddBoolToObject(resp, "ok", true);
    return send_json_response(req, resp);
}

static esp_err_t wifi_scan_handler(httpd_req_t *req) {
    cJSON *resp = cJSON_CreateObject();
    cJSON_AddItemToObject(resp, "networks", wifi_manager_scan_json());
    return send_json_response(req, resp);
}

static void wifi_reboot_cb(void *arg) {
    (void)arg;
    esp_restart();
}

static esp_err_t wifi_post_handler(httpd_req_t *req) {
    cJSON *body = read_json_body(req, 512);
    if (body == NULL) {
        set_cors_lna_headers(req);
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "JSON invalide");
        return ESP_FAIL;
    }
    const cJSON *ssid_j = cJSON_GetObjectItemCaseSensitive(body, "ssid");
    const cJSON *pass_j = cJSON_GetObjectItemCaseSensitive(body, "password");
    const cJSON *host_j = cJSON_GetObjectItemCaseSensitive(body, "mdnsHost");

    if (!cJSON_IsString(ssid_j) || ssid_j->valuestring[0] == '\0') {
        cJSON_Delete(body);
        cJSON *err = cJSON_CreateObject();
        cJSON_AddBoolToObject(err, "ok", false);
        cJSON_AddStringToObject(err, "error", "SSID requis");
        return send_json_response(req, err);
    }

    const char *pass = cJSON_IsString(pass_j) ? pass_j->valuestring : "";
    const char *host = cJSON_IsString(host_j) ? host_j->valuestring : "";
    app_config_save_wifi(ssid_j->valuestring, pass, host);
    cJSON_Delete(body);

    cJSON *resp = cJSON_CreateObject();
    cJSON_AddBoolToObject(resp, "ok", true);
    esp_err_t ret = send_json_response(req, resp);

    const esp_timer_create_args_t targs = { .callback = &wifi_reboot_cb, .name = "wifi_rst" };
    esp_timer_handle_t t = NULL;
    if (esp_timer_create(&targs, &t) == ESP_OK) {
        esp_timer_start_once(t, 600ULL * 1000ULL);
    }
    return ret;
}

static esp_err_t ota_post_handler(httpd_req_t *req) {
    set_cors_lna_headers(req);
    return ota_manager_handle_http_upload(req);
}

static esp_err_t ws_handler(httpd_req_t *req) {
    if (req->method == HTTP_GET) {
        ESP_LOGI(TAG, "Nouvelle connexion WebSocket client");
        led_driver_notify_heartbeat();
        return ESP_OK;
    }

    httpd_ws_frame_t ws_pkt;
    memset(&ws_pkt, 0, sizeof(httpd_ws_frame_t));
    ws_pkt.type = HTTPD_WS_TYPE_BINARY;

    esp_err_t ret = httpd_ws_recv_frame(req, &ws_pkt, 0);
    if (ret != ESP_OK) {
        return ret;
    }
    if (ws_pkt.len == 0) {
        return ESP_OK;
    }
    if (ws_pkt.len > sizeof(s_ws_rx_buf)) {
        ESP_LOGW(TAG, "Trame WS trop grande (%u octets)", (unsigned)ws_pkt.len);
        return ESP_ERR_INVALID_SIZE;
    }

    ws_pkt.payload = s_ws_rx_buf;
    ret = httpd_ws_recv_frame(req, &ws_pkt, ws_pkt.len);
    if (ret != ESP_OK) {
        return ret;
    }

    if (ws_pkt.type != HTTPD_WS_TYPE_BINARY || ws_pkt.len < WS_HEADER_SIZE) {
        return ESP_OK;
    }

    ws_frame_header_t hdr;
    if (!ws_decode_header(s_ws_rx_buf, ws_pkt.len, &hdr)) {
        return ESP_OK;
    }

    switch (hdr.opcode) {
        case WS_OPCODE_FRAME_RGB_FULL: {
            uint16_t count = 0;
            if (ws_decode_full_rgb(s_ws_rx_buf, ws_pkt.len, s_ws_rgb_buf, LED_MAX_COUNT, &count)) {
                led_driver_apply_full_rgb(s_ws_rgb_buf, count);
            }
            break;
        }
        case WS_OPCODE_FRAME_RGB_SPARSE: {
            size_t count = 0;
            if (ws_decode_sparse_rgb(s_ws_rx_buf, ws_pkt.len, s_ws_sparse_buf, 256, &count)) {
                led_driver_apply_sparse_rgb(s_ws_sparse_buf, count);
            }
            break;
        }
        case WS_OPCODE_NOTE_STATE_EVENT: {
            size_t count = 0;
            if (ws_decode_note_states(s_ws_rx_buf, ws_pkt.len, s_ws_note_buf, 64, &count)) {
                led_driver_apply_note_states(s_ws_note_buf, count);
            }
            break;
        }
        case WS_OPCODE_MIDI_DOWNSTREAM: {
            /* Reserve Phase 4 USB-OTG */
            break;
        }
        case WS_OPCODE_HEARTBEAT_SYNC: {
            ws_heartbeat_t hb;
            if (ws_decode_heartbeat(s_ws_rx_buf, ws_pkt.len, &hb)) {
                led_driver_notify_heartbeat();
                uint8_t echo_pkt[16];
                uint32_t srv_ms = (uint32_t)(esp_timer_get_time() / 1000LL);
                size_t echo_len = ws_encode_heartbeat(echo_pkt, sizeof(echo_pkt), hdr.seq, hb.client_ts_ms, srv_ms);
                if (echo_len > 0) {
                    httpd_ws_frame_t resp = {
                        .final = true,
                        .fragmented = false,
                        .type = HTTPD_WS_TYPE_BINARY,
                        .payload = echo_pkt,
                        .len = echo_len,
                    };
                    httpd_ws_send_frame(req, &resp);
                }
            }
            break;
        }
        default:
            break;
    }

    return ESP_OK;
}

esp_err_t http_ws_server_start(void) {
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.core_id = 0; /* Core 0 PRO_CPU reseau */
    config.max_uri_handlers = 16;
    config.stack_size = 8192;
    config.uri_match_fn = httpd_uri_match_wildcard;
    config.open_fn = socket_open_cb;

    esp_err_t err = httpd_start(&s_server, &config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Echec demarrage HTTP/WS: %s", esp_err_to_name(err));
        return err;
    }

    const httpd_uri_t uris[] = {
        { .uri = "/", .method = HTTP_GET, .handler = root_handler },
        { .uri = "/setup", .method = HTTP_GET, .handler = root_handler },
        { .uri = "/api/status", .method = HTTP_GET, .handler = status_get_handler },
        { .uri = "/api/profile", .method = HTTP_GET, .handler = profile_get_handler },
        { .uri = "/api/profile", .method = HTTP_POST, .handler = profile_post_handler },
        { .uri = "/api/calibrate/preview", .method = HTTP_POST, .handler = calibrate_preview_handler },
        { .uri = "/api/wifi/scan", .method = HTTP_GET, .handler = wifi_scan_handler },
        { .uri = "/api/wifi", .method = HTTP_POST, .handler = wifi_post_handler },
        { .uri = "/api/ota", .method = HTTP_POST, .handler = ota_post_handler },
        { .uri = "/ws", .method = HTTP_GET, .handler = ws_handler, .is_websocket = true },
        { .uri = "/*", .method = HTTP_OPTIONS, .handler = options_handler },
    };

    for (size_t i = 0; i < sizeof(uris) / sizeof(uris[0]); i++) {
        httpd_register_uri_handler(s_server, &uris[i]);
    }

    ESP_LOGI(TAG, "Serveur HTTP + WebSocket binaire demarre sur port %d (Core 0, TCP_NODELAY)", config.server_port);
    return ESP_OK;
}
