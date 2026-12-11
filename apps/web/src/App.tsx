import { useEffect, useState } from 'react';
import { sharedAudioEngine } from './audio/pianoAudio.js';
import { LibraryDialog } from './components/LibraryDialog.js';
import { LiveAnnouncer } from './components/LiveAnnouncer.js';
import { PianoStageCanvas } from './components/PianoStageCanvas.js';
import { SettingsDialog, type SettingsTab } from './components/SettingsDialog.js';
import { SmartFitBanner } from './components/SmartFitBanner.js';
import { TopBar } from './components/TopBar.js';
import { TransportControls } from './components/TransportControls.js';
import { sharedPlaybackController } from './engine/playbackController.js';
import { normalizeEsp32Host } from './hardware/esp32Client.js';
import { sharedEsp32LedSink } from './hardware/esp32LedSink.js';
import { sharedAcousticMicTransport } from './midi/acousticMicTransport.js';
import { attachComputerKeyboardPiano } from './midi/computerKeyboardInput.js';
import { sharedWebMidiTransport } from './midi/webMidiTransport.js';
import { selectActiveProfile, useAppStore } from './store/useAppStore.js';

export function App() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('midi');

  const bootstrap = useAppStore((s) => s.bootstrap);
  const initialized = useAppStore((s) => s.initialized);
  const esp32AutoConnect = useAppStore((s) => s.esp32AutoConnect);
  const activeProfile = useAppStore(selectActiveProfile);
  const setMidiStatus = useAppStore((s) => s.setMidiStatus);
  const setSoundFontStatus = useAppStore((s) => s.setSoundFontStatus);
  const setEsp32State = useAppStore((s) => s.setEsp32State);
  const setMicRuntimeState = useAppStore((s) => s.setMicRuntimeState);
  const setAudioSettings = useAppStore((s) => s.setAudioSettings);

  useEffect(() => {
    void bootstrap();

    const unregisterEsp32Sink = sharedPlaybackController.registerSink(sharedEsp32LedSink);
    const unsubEsp32 = sharedEsp32LedSink.onStateChange((snap) => {
      setEsp32State({
        esp32ConnectionState: snap.connectionState,
        esp32RttMs: snap.rttMs,
        esp32Error: snap.error,
      });
    });

    const unsubAudio = sharedAudioEngine.onStatusChange((st) => {
      setSoundFontStatus(st);
    });

    // Mode 3 : Micro Piano Acoustique (ADR 0003)
    const unsubMicEvents = sharedAcousticMicTransport.onMidiEvent((ev) => {
      if (ev.type === 'noteOn') {
        sharedPlaybackController.handleNoteOn(ev.note, ev.velocity, false);
      } else if (ev.type === 'noteOff') {
        sharedPlaybackController.handleNoteOff(ev.note, false);
      }
    });

    const unsubMicState = sharedAcousticMicTransport.onStateChange((snap) => {
      const store = useAppStore.getState();
      if (snap.state === 'idle' && store.micAutoMutedAudio) {
        setAudioSettings({ audioMuted: false });
        setMicRuntimeState({
          micState: snap.state,
          micError: snap.error,
          micAutoMutedAudio: false,
        });
      } else {
        setMicRuntimeState({
          micState: snap.state,
          micError: snap.error,
        });
      }
    });

    // Connexion clavier PC (Mode 0 sans piano)
    const detachKeys = attachComputerKeyboardPiano(
      (midi, velocity) => sharedPlaybackController.handleNoteOn(midi, velocity, true),
      (midi) => sharedPlaybackController.handleNoteOff(midi, true),
    );

    // Connexion WebMIDI (Chrome Desktop & Android)
    const unsubMidiEvents = sharedWebMidiTransport.onMidiEvent((ev) => {
      if (ev.type === 'noteOn') {
        // Ne rejoue pas en audio Web si l'utilisateur joue déjà sur son piano physique (sauf besoin futur)
        sharedPlaybackController.handleNoteOn(ev.note, ev.velocity, false);
      } else if (ev.type === 'noteOff') {
        sharedPlaybackController.handleNoteOff(ev.note, false);
      } else if (ev.type === 'cc' && ev.controller !== undefined && ev.value !== undefined) {
        sharedPlaybackController.handleControlChange(ev.controller, ev.value);
      }
    });

    const syncMidiDevices = () => {
      const inputs = sharedWebMidiTransport.listInputs();
      const outputs = sharedWebMidiTransport.listOutputs();
      setMidiStatus({
        midiConnected: inputs.length > 0,
        midiInputs: inputs,
        midiOutputs: outputs,
      });
    };
    const unsubMidiDevices = sharedWebMidiTransport.onDevicesChanged(syncMidiDevices);

    if (sharedWebMidiTransport.isSupported()) {
      sharedWebMidiTransport
        .init()
        .then(syncMidiDevices)
        .catch((err) => {
          setMidiStatus({
            midiError: err instanceof Error ? err.message : null,
          });
        });
    }

    return () => {
      unregisterEsp32Sink();
      unsubEsp32();
      unsubAudio();
      unsubMicEvents();
      unsubMicState();
      sharedAcousticMicTransport.stop();
      detachKeys();
      unsubMidiEvents();
      unsubMidiDevices();
    };
  }, [bootstrap, setAudioSettings, setEsp32State, setMicRuntimeState, setMidiStatus, setSoundFontStatus]);

  useEffect(() => {
    if (!initialized || !esp32AutoConnect) return;
    const host =
      normalizeEsp32Host(activeProfile.fallbackIp ?? '') ||
      normalizeEsp32Host(activeProfile.mdnsHost);
    if (host && sharedEsp32LedSink.getSnapshot().connectionState === 'disconnected') {
      sharedEsp32LedSink.connect(host, true);
    }
  }, [initialized, esp32AutoConnect, activeProfile.id, activeProfile.fallbackIp, activeProfile.mdnsHost]);

  const openSettingsTab = (tab: SettingsTab) => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <TopBar
        onOpenLibrary={() => setLibraryOpen(true)}
        onOpenSettings={() => openSettingsTab('midi')}
        onOpenMicSettings={() => openSettingsTab('mic')}
        onOpenEsp32Settings={() => openSettingsTab('esp32')}
      />

      <SmartFitBanner onOpenSettings={() => openSettingsTab('smartfit')} />

      <main className="flex min-h-0 flex-1 flex-col">
        <PianoStageCanvas />
        <TransportControls />
      </main>

      <LibraryDialog open={libraryOpen} onClose={() => setLibraryOpen(false)} />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialTab={settingsInitialTab}
      />
      <LiveAnnouncer />
    </div>
  );
}

export default App;
