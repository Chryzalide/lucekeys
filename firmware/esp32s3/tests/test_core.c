#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#include "gpio_safety.h"
#include "led_mapping.h"
#include "led_power_limiter.h"
#include "ws_protocol.h"

static void test_gpio_safety(void) {
    assert(piano_gpio_is_safe_led_pin(4) == true);
    assert(piano_gpio_is_safe_led_pin(5) == true);
    assert(piano_gpio_is_safe_led_pin(18) == true);

    /* Broches strictement interdites (Invariant H1) */
    const int forbidden[] = {
        0, 3, 19, 20, 26, 27, 28, 29, 30, 31, 32,
        35, 36, 37, 38, 43, 44, 45, 46, 48, -1, 99
    };
    for (size_t i = 0; i < sizeof(forbidden) / sizeof(forbidden[0]); i++) {
        assert(piano_gpio_is_safe_led_pin(forbidden[i]) == false);
        bool overridden = false;
        int sanitized = piano_gpio_sanitize_led_pin(forbidden[i], &overridden);
        assert(overridden == true);
        assert(sanitized == LUCEKEYS_PIN_DEFAULT);
    }

    bool overridden = true;
    assert(piano_gpio_sanitize_led_pin(5, &overridden) == 5);
    assert(overridden == false);
    printf("[PASS] test_gpio_safety\n");
}

static void test_led_power_limiter_stress(void) {
    uint8_t raw[LED_MAX_COUNT * 3];
    uint8_t out[LED_MAX_COUNT * 3];

    /* Test stress pire cas : 176 LEDs en blanc pur #FFFFFF à luminosite demandee 100 % */
    memset(raw, 255, 176u * 3u);
    led_power_stats_t stats;
    led_power_limiter_apply(raw, out, 176, 100, 850, &stats);

    assert(stats.applied_brightness_pct == LED_HARD_MAX_BRIGHTNESS_PCT); /* Plafonne a 50 % */
    assert(stats.budget_ma == 850);
    assert(stats.estimated_current_ma <= 850.5f);

    /* Meme avec budget demande excessif (2500 mA), plafond dur 1000 mA applique */
    led_power_limiter_apply(raw, out, 176, 80, 2500, &stats);
    assert(stats.applied_brightness_pct == 50);
    assert(stats.budget_ma == LED_HARD_MAX_CURRENT_MA);
    assert(stats.estimated_current_ma <= 1000.5f);

    /* Test allumage raisonnable a 35 % sur 2 LEDs */
    memset(raw, 0, sizeof(raw));
    raw[0] = 34; raw[1] = 211; raw[2] = 238;
    led_power_limiter_apply(raw, out, 122, 35, 850, &stats);
    assert(stats.applied_brightness_pct == 35);
    assert(out[0] == (uint8_t)floorf(34.0f * 0.35f));
    assert(out[1] == (uint8_t)floorf(211.0f * 0.35f));
    assert(out[2] == (uint8_t)floorf(238.0f * 0.35f));
    printf("[PASS] test_led_power_limiter_stress (176 LEDs blanc -> %.1f mA)\n", stats.estimated_current_ma);
}

static void test_led_mapping(void) {
    piano_calibration_t startone;
    memset(&startone, 0, sizeof(startone));
    startone.midi_min = 36;
    startone.midi_max = 96;
    startone.led_count = 122;
    startone.led_start = 0;
    startone.led_end = 121;
    startone.reversed = false;
    startone.leds_per_key = 2;

    uint16_t idx[2] = {0, 0};
    assert(lucekeys_map_note(&startone, 36, idx) == 2);
    assert(idx[0] == 0 && idx[1] == 1);

    assert(lucekeys_map_note(&startone, 96, idx) == 2);
    assert(idx[0] == 120 && idx[1] == 121);

    /* Hors plage -> 0 LEDs */
    assert(lucekeys_map_note(&startone, 21, idx) == 0);

    /* Mode inverse */
    piano_calibration_t yamaha_rev;
    memset(&yamaha_rev, 0, sizeof(yamaha_rev));
    yamaha_rev.midi_min = 21;
    yamaha_rev.midi_max = 108;
    yamaha_rev.led_count = 176;
    yamaha_rev.led_start = 0;
    yamaha_rev.led_end = 175;
    yamaha_rev.reversed = true;
    yamaha_rev.leds_per_key = 1;

    assert(lucekeys_map_note(&yamaha_rev, 21, idx) == 1);
    assert(idx[0] == 175);
    assert(lucekeys_map_note(&yamaha_rev, 108, idx) == 1);
    assert(idx[0] == 0);
    printf("[PASS] test_led_mapping\n");
}

static void test_ws_protocol(void) {
    /* 0x01 FRAME_RGB_FULL */
    uint8_t pkt_full[4 + 6] = {
        WS_OPCODE_FRAME_RGB_FULL, 42, 6, 0,
        10, 20, 30, 40, 50, 60
    };
    uint8_t rgb_out[LED_MAX_COUNT * 3];
    uint16_t led_cnt = 0;
    assert(ws_decode_full_rgb(pkt_full, sizeof(pkt_full), rgb_out, LED_MAX_COUNT, &led_cnt) == true);
    assert(led_cnt == 2);
    assert(rgb_out[0] == 10 && rgb_out[5] == 60);

    /* 0x02 FRAME_RGB_SPARSE */
    uint8_t pkt_sparse[4 + 9] = {
        WS_OPCODE_FRAME_RGB_SPARSE, 7, 9, 0,
        2,
        12, 255, 0, 128,
        13, 10, 20, 30
    };
    ws_sparse_pixel_t sparse_out[8];
    size_t sp_cnt = 0;
    assert(ws_decode_sparse_rgb(pkt_sparse, sizeof(pkt_sparse), sparse_out, 8, &sp_cnt) == true);
    assert(sp_cnt == 2);
    assert(sparse_out[0].index == 12 && sparse_out[0].r == 255 && sparse_out[1].index == 13);

    /* 0x03 NOTE_STATE_EVENT */
    uint8_t pkt_note[4 + 6] = {
        WS_OPCODE_NOTE_STATE_EVENT, 3, 6, 0,
        60, 1, 34, 211, 238, 0
    };
    ws_note_state_t note_out[4];
    size_t note_cnt = 0;
    assert(ws_decode_note_states(pkt_note, sizeof(pkt_note), note_out, 4, &note_cnt) == true);
    assert(note_cnt == 1);
    assert(note_out[0].midi == 60 && note_out[0].g == 211 && note_out[0].is_black_key == false);

    /* 0x06 HEARTBEAT_SYNC encode + decode */
    uint8_t hb_pkt[12];
    size_t hb_len = ws_encode_heartbeat(hb_pkt, sizeof(hb_pkt), 9, 123456u, 7890u);
    assert(hb_len == 12);
    ws_heartbeat_t hb;
    assert(ws_decode_heartbeat(hb_pkt, hb_len, &hb) == true);
    assert(hb.client_ts_ms == 123456u && hb.server_ts_ms == 7890u);

    /* Rejet paquets tronques / malformes */
    assert(ws_decode_full_rgb(pkt_full, 3, rgb_out, LED_MAX_COUNT, &led_cnt) == false);
    assert(ws_decode_sparse_rgb(pkt_sparse, 6, sparse_out, 8, &sp_cnt) == false);
    assert(ws_decode_heartbeat(hb_pkt, 10, &hb) == false);
    printf("[PASS] test_ws_protocol\n");
}

int main(void) {
    test_gpio_safety();
    test_led_power_limiter_stress();
    test_led_mapping();
    test_ws_protocol();
    printf("Tous les tests firmware core C11 ont reussi.\n");
    return 0;
}
