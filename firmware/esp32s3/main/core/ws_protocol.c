#include "ws_protocol.h"
#include <string.h>

static uint16_t read_u16_le(const uint8_t *p) {
    return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0] |
           ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) |
           ((uint32_t)p[3] << 24);
}

static void write_u16_le(uint8_t *p, uint16_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
}

static void write_u32_le(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v & 0xFFu);
    p[1] = (uint8_t)((v >> 8) & 0xFFu);
    p[2] = (uint8_t)((v >> 16) & 0xFFu);
    p[3] = (uint8_t)((v >> 24) & 0xFFu);
}

bool ws_decode_header(const uint8_t *packet, size_t packet_len, ws_frame_header_t *out_header) {
    if (packet == NULL || out_header == NULL || packet_len < WS_HEADER_SIZE) {
        return false;
    }
    out_header->opcode = packet[0];
    out_header->seq = packet[1];
    out_header->payload_length = read_u16_le(packet + 2);
    if ((size_t)out_header->payload_length + WS_HEADER_SIZE > packet_len) {
        return false;
    }
    return true;
}

bool ws_decode_full_rgb(
    const uint8_t *packet,
    size_t packet_len,
    uint8_t *out_rgb,
    uint16_t max_leds,
    uint16_t *out_led_count
) {
    ws_frame_header_t hdr;
    if (!ws_decode_header(packet, packet_len, &hdr) || out_rgb == NULL || out_led_count == NULL) {
        return false;
    }
    if (hdr.opcode != WS_OPCODE_FRAME_RGB_FULL || (hdr.payload_length % 3u) != 0u) {
        return false;
    }
    uint16_t led_count = (uint16_t)(hdr.payload_length / 3u);
    uint16_t copy_leds = led_count > max_leds ? max_leds : led_count;
    if (copy_leds > 0) {
        memcpy(out_rgb, packet + WS_HEADER_SIZE, (size_t)copy_leds * 3u);
    }
    *out_led_count = copy_leds;
    return true;
}

bool ws_decode_sparse_rgb(
    const uint8_t *packet,
    size_t packet_len,
    ws_sparse_pixel_t *out_pixels,
    size_t max_pixels,
    size_t *out_count
) {
    ws_frame_header_t hdr;
    if (!ws_decode_header(packet, packet_len, &hdr) || out_pixels == NULL || out_count == NULL) {
        return false;
    }
    if (hdr.opcode != WS_OPCODE_FRAME_RGB_SPARSE || hdr.payload_length < 1u) {
        return false;
    }
    const uint8_t *payload = packet + WS_HEADER_SIZE;
    uint8_t count = payload[0];
    if ((size_t)hdr.payload_length < 1u + (size_t)count * 4u) {
        return false;
    }
    size_t to_copy = (size_t)count > max_pixels ? max_pixels : (size_t)count;
    for (size_t i = 0; i < to_copy; i++) {
        const uint8_t *entry = payload + 1u + i * 4u;
        out_pixels[i].index = entry[0];
        out_pixels[i].r = entry[1];
        out_pixels[i].g = entry[2];
        out_pixels[i].b = entry[3];
    }
    *out_count = to_copy;
    return true;
}

bool ws_decode_note_states(
    const uint8_t *packet,
    size_t packet_len,
    ws_note_state_t *out_states,
    size_t max_states,
    size_t *out_count
) {
    ws_frame_header_t hdr;
    if (!ws_decode_header(packet, packet_len, &hdr) || out_states == NULL || out_count == NULL) {
        return false;
    }
    if (hdr.opcode != WS_OPCODE_NOTE_STATE_EVENT || (hdr.payload_length % 6u) != 0u) {
        return false;
    }
    size_t count = (size_t)(hdr.payload_length / 6u);
    size_t to_copy = count > max_states ? max_states : count;
    const uint8_t *payload = packet + WS_HEADER_SIZE;
    for (size_t i = 0; i < to_copy; i++) {
        const uint8_t *entry = payload + i * 6u;
        out_states[i].midi = entry[0] & 0x7Fu;
        out_states[i].role = entry[1];
        out_states[i].r = entry[2];
        out_states[i].g = entry[3];
        out_states[i].b = entry[4];
        out_states[i].is_black_key = entry[5] != 0u;
    }
    *out_count = to_copy;
    return true;
}

bool ws_decode_heartbeat(
    const uint8_t *packet,
    size_t packet_len,
    ws_heartbeat_t *out_hb
) {
    ws_frame_header_t hdr;
    if (!ws_decode_header(packet, packet_len, &hdr) || out_hb == NULL) {
        return false;
    }
    if (hdr.opcode != WS_OPCODE_HEARTBEAT_SYNC || hdr.payload_length < 8u) {
        return false;
    }
    out_hb->client_ts_ms = read_u32_le(packet + WS_HEADER_SIZE);
    out_hb->server_ts_ms = read_u32_le(packet + WS_HEADER_SIZE + 4);
    return true;
}

size_t ws_encode_heartbeat(
    uint8_t *out_packet,
    size_t out_capacity,
    uint8_t seq,
    uint32_t client_ts_ms,
    uint32_t server_ts_ms
) {
    if (out_packet == NULL || out_capacity < WS_HEADER_SIZE + 8u) {
        return 0u;
    }
    out_packet[0] = WS_OPCODE_HEARTBEAT_SYNC;
    out_packet[1] = seq;
    write_u16_le(out_packet + 2, 8u);
    write_u32_le(out_packet + 4, client_ts_ms);
    write_u32_le(out_packet + 8, server_ts_ms);
    return WS_HEADER_SIZE + 8u;
}
