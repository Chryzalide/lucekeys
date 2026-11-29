#include "led_mapping.h"
#include <math.h>
#include <stddef.h>

static const float OCTAVE_KEY_CENTER_OFFSET[12] = {
    0.5f,  /* 0: C  */
    0.95f, /* 1: C# */
    1.5f,  /* 2: D  */
    2.05f, /* 3: D# */
    2.5f,  /* 4: E  */
    3.5f,  /* 5: F  */
    3.92f, /* 6: F# */
    4.5f,  /* 7: G  */
    5.0f,  /* 8: G# */
    5.5f,  /* 9: A  */
    6.08f, /* 10: A# */
    6.5f   /* 11: B  */
};

float piano_get_physical_key_unit_x(uint8_t midi) {
    int octave = (int)(midi / 12);
    int pc = (int)(midi % 12);
    return (float)octave * 7.0f + OCTAVE_KEY_CENTER_OFFSET[pc];
}

float piano_get_normalized_key_position(uint8_t midi, uint8_t midi_min, uint8_t midi_max) {
    float min_x = piano_get_physical_key_unit_x(midi_min);
    float max_x = piano_get_physical_key_unit_x(midi_max);
    float span = max_x - min_x;
    if (span <= 0.0f) {
        return 0.0f;
    }
    float x = piano_get_physical_key_unit_x(midi);
    float norm = (x - min_x) / span;
    if (norm < 0.0f) {
        return 0.0f;
    }
    if (norm > 1.0f) {
        return 1.0f;
    }
    return norm;
}

static uint16_t clamp_led_index(int index, uint16_t led_count) {
    if (index <= 0 || led_count == 0) {
        return 0;
    }
    if (index >= (int)led_count) {
        return (uint16_t)(led_count - 1);
    }
    return (uint16_t)index;
}

uint8_t lucekeys_map_note(
    const piano_calibration_t *cal,
    uint8_t midi,
    uint16_t out_indices[2]
) {
    if (cal == NULL || out_indices == NULL || cal->led_count == 0 || cal->midi_max < cal->midi_min) {
        return 0;
    }
    if (midi < cal->midi_min || midi > cal->midi_max) {
        return 0;
    }

    uint16_t effective_start = cal->led_start;
    uint16_t effective_end = cal->led_end;
    if (cal->reversed && cal->led_start < cal->led_end) {
        effective_start = cal->led_end;
        effective_end = cal->led_start;
    }

    float t = piano_get_normalized_key_position(midi, cal->midi_min, cal->midi_max);
    float fine_offset = (midi < 128) ? (float)cal->note_offsets[midi] : 0.0f;
    float exact_led =
        (float)effective_start + t * (float)((int)effective_end - (int)effective_start) + fine_offset;

    if (cal->leds_per_key == 1 || cal->led_count == 1) {
        out_indices[0] = clamp_led_index((int)lroundf(exact_led), cal->led_count);
        return 1;
    }

    int base = (int)lroundf(exact_led - 0.5f);
    if (base < 0) {
        base = 0;
    }
    int max_base = (cal->led_count >= 2) ? (int)(cal->led_count - 2) : 0;
    if (base > max_base) {
        base = max_base;
    }

    out_indices[0] = (uint16_t)base;
    out_indices[1] = clamp_led_index(base + 1, cal->led_count);
    return 2;
}
