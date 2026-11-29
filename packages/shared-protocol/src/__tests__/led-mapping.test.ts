import { describe, expect, it } from 'vitest';
import {
  PRESET_STARTONE_MK300,
  PRESET_YAMAHA_ARIUS,
  parseHardwareProfile,
} from '../hardware-profile.js';
import { applySafetyPowerLimit, buildNoteToLedLookup } from '../led-mapping.js';

describe('mapping LED géométrique et sécurité courant 5V', () => {
  it('couvre exactement les 61 touches du Startone MK-300 sur 122 LEDs', () => {
    const lookup = buildNoteToLedLookup(PRESET_STARTONE_MK300);
    expect(lookup.size).toBe(61);
    expect(lookup.get(36)).toEqual([0, 1]);
    expect(lookup.get(96)).toEqual([120, 121]);

    for (const [, leds] of lookup) {
      expect(leds.length).toBe(2);
      for (const idx of leds) {
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(122);
      }
    }
  });

  it('couvre exactement les 88 touches du Yamaha Arius sur 176 LEDs', () => {
    const lookup = buildNoteToLedLookup(PRESET_YAMAHA_ARIUS);
    expect(lookup.size).toBe(88);
    expect(lookup.get(21)).toEqual([0, 1]);
    expect(lookup.get(108)).toEqual([174, 175]);
  });

  it('gère le sens inversé sans dépasser les bornes', () => {
    const reversedProfile = {
      ...PRESET_STARTONE_MK300,
      calibration: {
        ...PRESET_STARTONE_MK300.calibration,
        reversed: true,
      },
    };
    const lookup = buildNoteToLedLookup(reversedProfile);
    expect(lookup.get(36)).toEqual([120, 121]);
    expect(lookup.get(96)).toEqual([0, 1]);
  });

  it('plafonne toujours 176 LEDs en blanc pur sous le budget 850 mA (Invariant H2)', () => {
    const ledCount = 176;
    const raw = new Uint8Array(ledCount * 3).fill(255);
    const out = new Uint8Array(ledCount * 3);

    // Même si on tente de passer 100 % / 5000 mA, l'invariant H2 borne à 50 % et 1000 mA max
    const res850 = applySafetyPowerLimit(raw, out, ledCount, 35, 850);
    expect(res850.estimatedCurrentMa).toBeLessThanOrEqual(850);
    expect(res850.appliedBrightnessPct).toBe(35);

    const resHardCap = applySafetyPowerLimit(raw, out, ledCount, 100, 5000);
    expect(resHardCap.appliedBrightnessPct).toBe(50);
    expect(resHardCap.budgetMa).toBe(1000);
    expect(resHardCap.estimatedCurrentMa).toBeLessThanOrEqual(1000);
  });

  it('rejette les broches GPIO interdites dans HardwareProfileSchema (Invariant H1)', () => {
    expect(() =>
      parseHardwareProfile({
        ...PRESET_STARTONE_MK300,
        dataPin: 35, // OPI PSRAM interdit !
      }),
    ).toThrow();
  });
});
