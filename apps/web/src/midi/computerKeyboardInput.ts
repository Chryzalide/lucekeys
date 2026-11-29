/**
 * Mapping clavier d'ordinateur (compatible disposition physique AZERTY et QWERTY via event.code)
 * pour tester l'app et jouer 2 octaves dès la Phase 1 sans piano matériel branché.
 */
const CODE_TO_MIDI: Record<string, number> = {
  // Octave basse (C3 -> B3) sur rangée inférieure
  KeyZ: 48, // W en AZERTY / Z en QWERTY -> C3
  KeyS: 49,
  KeyX: 50,
  KeyD: 51,
  KeyC: 52,
  KeyV: 53,
  KeyG: 54,
  KeyB: 55,
  KeyH: 56,
  KeyN: 57,
  KeyJ: 58,
  KeyM: 59,

  // Octave centrale (C4 -> E5) sur rangée Q/A
  KeyQ: 60, // A en AZERTY / Q en QWERTY -> C4
  Digit2: 61,
  KeyW: 62, // Z en AZERTY / W en QWERTY -> D4
  Digit3: 63,
  KeyE: 64,
  KeyR: 65,
  Digit5: 66,
  KeyT: 67,
  Digit6: 68,
  KeyY: 69,
  Digit7: 70,
  KeyU: 71,
  KeyI: 72,
  Digit9: 73,
  KeyO: 74,
  Digit0: 75,
  KeyP: 76,
};

export function attachComputerKeyboardPiano(
  onNoteOn: (midi: number, velocity: number) => void,
  onNoteOff: (midi: number) => void,
): () => void {
  const heldCodes = new Set<string>();

  const isBlockedContext = (): boolean => {
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement
    ) {
      return true;
    }
    return Boolean(document.querySelector('dialog[open]'));
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isBlockedContext()) return;
    const midi = CODE_TO_MIDI[e.code];
    if (midi === undefined) return;
    e.preventDefault();
    heldCodes.add(e.code);
    onNoteOn(midi, 94);
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    const midi = CODE_TO_MIDI[e.code];
    if (midi === undefined) return;
    if (heldCodes.delete(e.code)) {
      onNoteOff(midi);
    }
  };

  const handleBlur = () => {
    for (const code of heldCodes) {
      const midi = CODE_TO_MIDI[code];
      if (midi !== undefined) onNoteOff(midi);
    }
    heldCodes.clear();
  };

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleBlur);

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', handleBlur);
  };
}
