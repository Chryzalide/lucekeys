import { sharedAudioEngine } from '../audio/pianoAudio.js';
import { useAppStore } from '../store/useAppStore.js';
import { sharedAcousticMicTransport } from './acousticMicTransport.js';

/**
 * Démarre ou arrête le mode Micro Piano Acoustique (Mode 3) en gérant
 * automatiquement la coupure du synthé local (anti-auto-écoute ADR 0003 §2.3.2).
 */
export async function toggleAcousticMicSession(): Promise<void> {
  const state = useAppStore.getState();

  if (state.micState === 'active' || state.micState === 'starting') {
    sharedAcousticMicTransport.stop();
    if (state.micAutoMutedAudio) {
      state.setAudioSettings({ audioMuted: false });
    }
    state.setMicRuntimeState({ micAutoMutedAudio: false, micError: null });
    state.announce('Micro piano coupé');
    return;
  }

  const wasUnmuted = !state.audioMuted;
  if (wasUnmuted) {
    state.setAudioSettings({ audioMuted: true });
  }
  state.setMicRuntimeState({
    micAutoMutedAudio: wasUnmuted,
    micError: null,
  });
  sharedAudioEngine.stopAll();
  sharedAcousticMicTransport.selectInput(state.micSelectedDeviceId);

  try {
    await sharedAcousticMicTransport.start({
      referenceA4Hz: state.micReferenceA4Hz,
      sensitivity: state.micSensitivity,
    });
    useAppStore
      .getState()
      .announce('Micro piano acoustique activé — son de la tablette coupé');
  } catch {
    if (wasUnmuted) {
      useAppStore.getState().setAudioSettings({ audioMuted: false });
    }
    useAppStore.getState().setMicRuntimeState({ micAutoMutedAudio: false });
  }
}
