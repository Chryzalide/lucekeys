import { useEffect, useRef } from 'react';
import { midiToEnglishName, midiToFrenchName } from '@lucekeys/music-core';
import {
  COLOR_PALETTES,
  type HardwareProfile,
  type ILedSink,
} from '@lucekeys/shared-protocol';
import { sharedPlaybackController } from '../engine/playbackController.js';
import {
  computeAdaptedSongView,
  selectActiveProfile,
  selectActiveSong,
  useAppStore,
} from '../store/useAppStore.js';

interface KeyGeometry {
  midi: number;
  x: number;
  width: number;
  isBlack: boolean;
}

const WHITE_KEY_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
const BLACK_LEFT_FRACTION: Record<number, number> = {
  1: 0.62,  // C#
  3: 0.72,  // D#
  6: 0.6,   // F#
  8: 0.68,  // G#
  10: 0.74, // A#
};

function computeKeyboardLayout(
  midiMin: number,
  midiMax: number,
  width: number,
): { keys: KeyGeometry[]; byMidi: Map<number, KeyGeometry>; whiteKeyWidth: number } {
  let whiteCount = 0;
  for (let m = midiMin; m <= midiMax; m++) {
    if (WHITE_KEY_PITCH_CLASSES.has(((m % 12) + 12) % 12)) {
      whiteCount++;
    }
  }
  const whiteKeyWidth = width / Math.max(1, whiteCount);
  const blackKeyWidth = whiteKeyWidth * 0.62;

  const keys: KeyGeometry[] = [];
  const byMidi = new Map<number, KeyGeometry>();

  let whiteIdx = 0;
  for (let m = midiMin; m <= midiMax; m++) {
    const pc = ((m % 12) + 12) % 12;
    if (WHITE_KEY_PITCH_CLASSES.has(pc)) {
      const geom: KeyGeometry = {
        midi: m,
        x: whiteIdx * whiteKeyWidth,
        width: whiteKeyWidth,
        isBlack: false,
      };
      keys.push(geom);
      byMidi.set(m, geom);
      whiteIdx++;
    }
  }

  for (let m = midiMin; m <= midiMax; m++) {
    const pc = ((m % 12) + 12) % 12;
    if (!WHITE_KEY_PITCH_CLASSES.has(pc)) {
      const prevWhite = byMidi.get(m - 1);
      const frac = BLACK_LEFT_FRACTION[pc] ?? 0.66;
      const baseLeft = prevWhite ? prevWhite.x : 0;
      const x = baseLeft + whiteKeyWidth * frac - blackKeyWidth / 2;
      const geom: KeyGeometry = {
        midi: m,
        x: Math.max(0, Math.min(width - blackKeyWidth, x)),
        width: blackKeyWidth,
        isBlack: true,
      };
      keys.push(geom);
      byMidi.set(m, geom);
    }
  }

  return { keys, byMidi, whiteKeyWidth };
}

function rgbCss(r: number, g: number, b: number, alpha = 1): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Scène Canvas 60 FPS unifiée :
 * 1) Cascade de notes Synthesia (haut)
 * 2) Simulateur physique du ruban WS2812B 122 / 176 LEDs (centre, collé derrière les touches)
 * 3) Clavier virtuel interactif 61 / 88 touches (bas)
 */
export function PianoStageCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activePointersRef = useRef<Map<number, number>>(new Map());
  const layoutRef = useRef<ReturnType<typeof computeKeyboardLayout> | null>(null);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 520,
    dpr: 1,
  });

  // Buffers locaux du simulateur LED reçus via ILedSink
  const simLedBufferRef = useRef<Uint8Array>(new Uint8Array(300 * 3));
  const simLedCountRef = useRef<number>(122);

  useEffect(() => {
    const simulatorSink: ILedSink = {
      kind: 'simulator',
      isConnected: () => true,
      sendFullFrame(rgbBuffer, ledCount) {
        simLedCountRef.current = ledCount;
        simLedBufferRef.current.set(rgbBuffer.subarray(0, ledCount * 3));
      },
      clear() {
        simLedBufferRef.current.fill(0);
      },
    };
    return sharedPlaybackController.registerSink(simulatorSink);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(260, Math.floor(rect.height));

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      sizeRef.current = { width, height, dpr };

      const profile = selectActiveProfile(useAppStore.getState());
      layoutRef.current = computeKeyboardLayout(profile.midiMin, profile.midiMax, width);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    let lastLayoutProfileKey = '';
    let rafId = 0;
    let lastTime = performance.now();

    const renderLoop = (now: number) => {
      const dtMs = Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;

      const step = sharedPlaybackController.tickFrame(dtMs, now);
      const state = useAppStore.getState();
      const profile = selectActiveProfile(state);
      const song = selectActiveSong(state);
      const { width, height, dpr } = sizeRef.current;

      const profLayoutKey = `${profile.id}:${profile.midiMin}:${profile.midiMax}:${width}`;
      if (profLayoutKey !== lastLayoutProfileKey) {
        layoutRef.current = computeKeyboardLayout(profile.midiMin, profile.midiMax, width);
        lastLayoutProfileKey = profLayoutKey;
      }

      const layout = layoutRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx && layout) {
        ctx.save();
        ctx.scale(dpr, dpr);
        drawStage(ctx, width, height, profile, song.id, state, step, layout, simLedBufferRef.current, simLedCountRef.current);
        ctx.restore();
      }

      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const hitTestMidi = (clientX: number, clientY: number): number | null => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    if (!canvas || !layout) return null;

    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const { height } = sizeRef.current;
    const keyboardHeight = Math.max(105, Math.min(165, Math.round(height * 0.29)));
    const keyboardTop = height - keyboardHeight;

    if (y < keyboardTop || y > height) return null;

    const blackHeight = keyboardHeight * 0.62;
    // Priorité aux touches noires si le curseur est dans la partie supérieure du clavier
    if (y <= keyboardTop + blackHeight) {
      for (const k of layout.keys) {
        if (k.isBlack && x >= k.x && x <= k.x + k.width) {
          return k.midi;
        }
      }
    }
    for (const k of layout.keys) {
      if (!k.isBlack && x >= k.x && x <= k.x + k.width) {
        return k.midi;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const midi = hitTestMidi(e.clientX, e.clientY);
    if (midi === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, midi);
    sharedPlaybackController.handleNoteOn(midi, 96, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    const prevMidi = activePointersRef.current.get(e.pointerId)!;
    const nextMidi = hitTestMidi(e.clientX, e.clientY);
    if (nextMidi !== prevMidi) {
      sharedPlaybackController.handleNoteOff(prevMidi, true);
      if (nextMidi !== null) {
        activePointersRef.current.set(e.pointerId, nextMidi);
        sharedPlaybackController.handleNoteOn(nextMidi, 96, true);
      } else {
        activePointersRef.current.delete(e.pointerId);
      }
    }
  };

  const releasePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prevMidi = activePointersRef.current.get(e.pointerId);
    if (prevMidi !== undefined) {
      sharedPlaybackController.handleNoteOff(prevMidi, true);
      activePointersRef.current.delete(e.pointerId);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex-1 overflow-hidden bg-[#080c12]"
    >
      <canvas
        ref={canvasRef}
        aria-label="Visualiseur cascade de notes, simulateur ruban LED et clavier interactif"
        style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={releasePointer}
        onPointerCancel={releasePointer}
        className="block h-full w-full cursor-pointer select-none"
      />
    </div>
  );
}

// Cache minimal pour éviter de recalculer Smart Fit à chaque frame quand rien n'a changé
let cachedAdaptedViewKey = '';
let cachedAdaptedView: ReturnType<typeof computeAdaptedSongView> | null = null;

function drawStage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  profile: HardwareProfile,
  songId: string,
  state: ReturnType<typeof useAppStore.getState>,
  step: ReturnType<typeof sharedPlaybackController.tickFrame>,
  layout: ReturnType<typeof computeKeyboardLayout>,
  ledRgb: Uint8Array,
  ledCount: number,
): void {
  const keyboardHeight = Math.max(105, Math.min(165, Math.round(height * 0.29)));
  const ledStripHeight = 40;
  const cascadeHeight = Math.max(80, height - keyboardHeight - ledStripHeight);
  const ledStripTop = cascadeHeight;
  const keyboardTop = cascadeHeight + ledStripHeight;

  const palette = COLOR_PALETTES[state.paletteId];

  // 1. Fond de la cascade
  ctx.fillStyle = '#080c12';
  ctx.fillRect(0, 0, width, cascadeHeight);

  // Lignes verticales repères sur chaque Do (C)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (const k of layout.keys) {
    if (!k.isBlack && ((k.midi % 12) + 12) % 12 === 0) {
      ctx.beginPath();
      ctx.moveTo(k.x, 0);
      ctx.lineTo(k.x, cascadeHeight);
      ctx.stroke();
    }
  }

  // 2. Rendu des notes tombantes (lookahead 3000 ms)
  const viewKey = `${songId}:${profile.id}:${state.smartFitMode}`;
  const song = selectActiveSong(state);
  if (viewKey !== cachedAdaptedViewKey || !cachedAdaptedView) {
    cachedAdaptedView = computeAdaptedSongView(song, profile, state.smartFitMode);
    cachedAdaptedViewKey = viewKey;
  }
  const adaptedView = cachedAdaptedView;

  const lookaheadMs = 3000;
  const pxPerMs = cascadeHeight / lookaheadMs;
  const nowMs = step.currentTimeMs;

  if (state.practiceMode !== 'free') {
    // Repères de mesures horizontaux
    ctx.font = '600 11px system-ui, sans-serif';
    for (const m of song.timing.measures) {
      const dt = m.startMs - nowMs;
      if (dt < -100 || dt > lookaheadMs) continue;
      const y = cascadeHeight - dt * pxPerMs;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.fillText(`M${m.index}`, 8, Math.max(12, y - 4));
    }

    // Surbrillance zone Boucle A-B si activée
    if (state.loopEnabled && state.loopEndMs > state.loopStartMs) {
      const yStart = cascadeHeight - (state.loopStartMs - nowMs) * pxPerMs;
      const yEnd = cascadeHeight - (state.loopEndMs - nowMs) * pxPerMs;
      const top = Math.max(0, yEnd);
      const bottom = Math.min(cascadeHeight, yStart);
      if (bottom > top) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.06)';
        ctx.fillRect(0, top, width, bottom - top);
      }
    }

    // Notes cascade
    for (const note of adaptedView.notes) {
      if (note.outOfRange) continue;
      const noteEndMs = note.startMs + note.durationMs;
      if (noteEndMs < nowMs - 80 || note.startMs > nowMs + lookaheadMs) continue;

      const geom = layout.byMidi.get(note.midi);
      if (!geom) continue;

      const isTargetHand = state.handFilter === 'both' || note.hand === state.handFilter;
      const yBottom = cascadeHeight - (note.startMs - nowMs) * pxPerMs;
      const barH = Math.max(8, note.durationMs * pxPerMs);
      const yTop = yBottom - barH;

      const clampedTop = Math.max(0, yTop);
      const clampedBottom = Math.min(cascadeHeight, yBottom);
      const drawH = clampedBottom - clampedTop;
      if (drawH <= 0) continue;

      const col =
        note.hand === 'R'
          ? (geom.isBlack ? palette.rightBlack : palette.rightWhite)
          : (geom.isBlack ? palette.leftBlack : palette.leftWhite);

      const alpha = isTargetHand ? (note.absorbed ? 0.45 : 0.92) : 0.25;
      const pad = geom.isBlack ? 1 : 1.5;
      const barX = geom.x + pad;
      const barW = Math.max(4, geom.width - pad * 2);

      ctx.fillStyle = rgbCss(col.r, col.g, col.b, alpha);
      roundRect(ctx, barX, clampedTop, barW, drawH, 4);
      ctx.fill();

      // Bordure contrastée pour touches noires
      if (geom.isBlack && isTargetHand) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Libellé de note ou badge Smart Fit ↕
      if (drawH >= 18 && barW >= 18 && isTargetHand) {
        ctx.fillStyle = '#04101a';
        ctx.font = '700 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        const label =
          state.showNoteLabels === 'fr'
            ? midiToFrenchName(note.midi)
            : state.showNoteLabels === 'en'
              ? midiToEnglishName(note.midi)
              : '';
        const badge = note.adapted ? `↕${label}` : label;
        if (badge) {
          ctx.fillText(badge, barX + barW / 2, clampedBottom - 5);
        }
      }
    }
    ctx.textAlign = 'left';
  } else {
    // Mode Libre (Artist) : fond épuré avec message discret
    ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.font = '500 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      state.micState === 'active'
        ? 'Mode Libre (Micro acoustique V1 — notes simples) — Jouez sur votre piano'
        : `Mode Libre réactif (${state.freeEffect}) — Jouez sur votre piano ou le clavier virtuel`,
      width / 2,
      cascadeHeight / 2,
    );
    ctx.textAlign = 'left';
  }

  // Ligne d'impact lumineuse
  ctx.fillStyle = step.isWaiting ? 'rgba(251, 191, 36, 0.9)' : 'rgba(34, 211, 238, 0.55)';
  ctx.fillRect(0, cascadeHeight - 2, width, 2);

  // 3. Simulateur physique du ruban LED WS2812B (PCB Blanc IP30 + LEDs individuelles)
  ctx.fillStyle = '#151c28';
  ctx.fillRect(0, ledStripTop, width, ledStripHeight);

  // Rail PCB blanc du ruban WS2812B
  const railY = ledStripTop + 11;
  const railH = 18;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, railY, width, railH);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, railY, width, 2);
  ctx.fillRect(0, railY + railH - 2, width, 2);

  // Dessin de chaque LED physique (122 ou 176 LEDs) alignée avec la calibration
  const count = Math.max(1, ledCount);
  const stepX = width / count;
  const ledRadius = Math.max(2.2, Math.min(5.2, stepX * 0.36));

  for (let i = 0; i < count; i++) {
    const r = ledRgb[i * 3] ?? 0;
    const g = ledRgb[i * 3 + 1] ?? 0;
    const b = ledRgb[i * 3 + 2] ?? 0;
    const cx = (i + 0.5) * stepX;
    const cy = ledStripTop + ledStripHeight / 2;

    const lum = r + g + b;
    if (lum > 10) {
      // Remonte visuellement l'éclat sur écran tout en gardant le ratio de teinte exact
      const boost = 2.1;
      const vr = Math.min(255, Math.round(r * boost));
      const vg = Math.min(255, Math.round(g * boost));
      const vb = Math.min(255, Math.round(b * boost));

      // Halo lumineux
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, ledRadius * 2.8);
      glow.addColorStop(0, rgbCss(vr, vg, vb, 0.85));
      glow.addColorStop(1, rgbCss(vr, vg, vb, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, ledRadius * 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Puce LED 5050
      ctx.fillStyle = rgbCss(vr, vg, vb, 1);
      ctx.beginPath();
      ctx.arc(cx, cy, ledRadius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Puce WS2812B éteinte sur PCB blanc
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - ledRadius * 0.7, cy - ledRadius * 0.7, ledRadius * 1.4, ledRadius * 1.4);
    }
  }

  // Étiquette simulateur LED + Jauge courant (Mode Studio)
  if (state.uiMode === 'studio') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    roundRect(ctx, 8, ledStripTop + 3, 255, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.fillText(
      `Simulateur Ruban (${count} LEDs) • ${state.estimatedCurrentMa.toFixed(0)} / ${profile.maxCurrentMa} mA`,
      14,
      ledStripTop + 14,
    );
  }

  // 4. Clavier virtuel interactif (61 ou 88 touches)
  const expectedSet = new Map<number, 'R' | 'L'>();
  for (const n of step.expectedNotes) {
    expectedSet.set(n.midi, n.hand);
  }
  const activeSongSet = new Map<number, 'R' | 'L'>();
  for (const n of step.activeSongNotes) {
    if (state.handFilter === 'both' || n.hand === state.handFilter) {
      activeSongSet.set(n.midi, n.hand);
    }
  }
  const pressedNotes = sharedPlaybackController.engine.getUserPressedNotes();
  const wrongSet = new Set(sharedPlaybackController.engine.getStats().wrongNotesActive);

  // Touches blanches d'abord
  for (const k of layout.keys) {
    if (k.isBlack) continue;

    const handGuide =
      state.practiceMode === 'wait-for-me'
        ? expectedSet.get(k.midi)
        : activeSongSet.get(k.midi);
    const isPressed = pressedNotes.has(k.midi);
    const isWrong = wrongSet.has(k.midi);

    let fill = '#f8fafc';
    if (isWrong) {
      fill = rgbCss(palette.wrong.r, palette.wrong.g, palette.wrong.b, 0.9);
    } else if (isPressed && handGuide) {
      fill = rgbCss(palette.hit.r, palette.hit.g, palette.hit.b, 0.95);
    } else if (isPressed) {
      fill = rgbCss(palette.rightWhite.r, palette.rightWhite.g, palette.rightWhite.b, 0.78);
    } else if (handGuide) {
      const col = handGuide === 'R' ? palette.rightWhite : palette.leftWhite;
      fill = rgbCss(col.r, col.g, col.b, 0.85);
    }

    ctx.fillStyle = fill;
    ctx.fillRect(k.x + 0.5, keyboardTop, k.width - 1, keyboardHeight - 1);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(k.x + 0.5, keyboardTop, k.width - 1, keyboardHeight - 1);

    // Repère Do (C2..C8) sur les touches blanches
    if (((k.midi % 12) + 12) % 12 === 0 && k.width >= 10) {
      ctx.fillStyle = handGuide || isPressed ? '#0f172a' : '#64748b';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const label =
        state.showNoteLabels === 'en'
          ? midiToEnglishName(k.midi)
          : midiToFrenchName(k.midi);
      ctx.fillText(label, k.x + k.width / 2, height - 8);
    }
  }
  ctx.textAlign = 'left';

  // Touches noires par-dessus
  const blackH = keyboardHeight * 0.62;
  for (const k of layout.keys) {
    if (!k.isBlack) continue;

    const handGuide =
      state.practiceMode === 'wait-for-me'
        ? expectedSet.get(k.midi)
        : activeSongSet.get(k.midi);
    const isPressed = pressedNotes.has(k.midi);
    const isWrong = wrongSet.has(k.midi);

    let fill = '#0f172a';
    if (isWrong) {
      fill = rgbCss(palette.wrong.r, palette.wrong.g, palette.wrong.b, 0.95);
    } else if (isPressed && handGuide) {
      fill = rgbCss(palette.hit.r, palette.hit.g, palette.hit.b, 0.95);
    } else if (isPressed) {
      fill = rgbCss(palette.rightBlack.r, palette.rightBlack.g, palette.rightBlack.b, 0.9);
    } else if (handGuide) {
      const col = handGuide === 'R' ? palette.rightBlack : palette.leftBlack;
      fill = rgbCss(col.r, col.g, col.b, 0.95);
    }

    ctx.fillStyle = fill;
    roundRect(ctx, k.x, keyboardTop, k.width, blackH, 3);
    ctx.fill();
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}
