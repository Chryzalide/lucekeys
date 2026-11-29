#ifndef PIANO_WS_PROTOCOL_H
#define PIANO_WS_PROTOCOL_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define WS_HEADER_SIZE 4u

#define WS_OPCODE_FRAME_RGB_FULL   0x01u
#define WS_OPCODE_FRAME_RGB_SPARSE 0x02u
#define WS_OPCODE_NOTE_STATE_EVENT 0x03u
#define WS_OPCODE_MIDI_UPSTREAM    0x04u
#define WS_OPCODE_MIDI_DOWNSTREAM  0x05u
#define WS_OPCODE_HEARTBEAT_SYNC   0x06u

typedef struct {
    uint8_t opcode;
    uint8_t seq;
    uint16_t payload_length;
} ws_frame_header_t;

typedef struct {
    uint16_t index;
    uint8_t r;
    uint8_t g;
    uint8_t b;
} ws_sparse_pixel_t;

typedef struct {
    uint8_t midi;
    uint8_t role;
    uint8_t r;
    uint8_t g;
    uint8_t b;
    bool is_black_key;
} ws_note_state_t;

typedef struct {
    uint32_t client_ts_ms;
    uint32_t server_ts_ms;
} ws_heartbeat_t;

bool ws_decode_header(const uint8_t *packet, size_t packet_len, ws_frame_header_t *out_header);

bool ws_decode_full_rgb(
    const uint8_t *packet,
    size_t packet_len,
    uint8_t *out_rgb,
    uint16_t max_leds,
    uint16_t *out_led_count
);

bool ws_decode_sparse_rgb(
    const uint8_t *packet,
    size_t packet_len,
    ws_sparse_pixel_t *out_pixels,
    size_t max_pixels,
    size_t *out_count
);

bool ws_decode_note_states(
    const uint8_t *packet,
    size_t packet_len,
    ws_note_state_t *out_states,
    size_t max_states,
    size_t *out_count
);

bool ws_decode_heartbeat(
    const uint8_t *packet,
    size_t packet_len,
    ws_heartbeat_t *out_hb
);

size_t ws_encode_heartbeat(
    uint8_t *out_packet,
    size_t out_capacity,
    uint8_t seq,
    uint32_t client_ts_ms,
    uint32_t server_ts_ms
);

#ifdef __cplusplus
}
#endif

#endif /* PIANO_WS_PROTOCOL_H */
