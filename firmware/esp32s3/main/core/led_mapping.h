#ifndef LUCEKEYS_MAPPING_H
#define LUCEKEYS_MAPPING_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    uint8_t midi_min;
    uint8_t midi_max;
    uint16_t led_count;
    uint16_t led_start;
    uint16_t led_end;
    bool reversed;
    uint8_t leds_per_key; /* 1 ou 2 */
    int8_t note_offsets[128];
} piano_calibration_t;

float piano_get_physical_key_unit_x(uint8_t midi);
float piano_get_normalized_key_position(uint8_t midi, uint8_t midi_min, uint8_t midi_max);

/**
 * Calcule 0, 1 ou 2 indices LED physiques correspondant à la note `midi`.
 * Retourne le nombre d'indices écrits dans `out_indices[2]`.
 */
uint8_t lucekeys_map_note(
    const piano_calibration_t *cal,
    uint8_t midi,
    uint16_t out_indices[2]
);

#ifdef __cplusplus
}
#endif

#endif /* LUCEKEYS_MAPPING_H */
