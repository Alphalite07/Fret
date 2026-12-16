import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { mod12, noteName, shouldUseFlats } from '../engine/theory';
import { formatTabToken } from '../engine/coaching';
import type { StudyNote } from '../engine/studyTypes';
import type { PitchTracePoint } from '../engine/techniqueAudit';

/**
 * Phase 5 — Minimalist White & Yellow Visual Lesson Overlay.
 * Thin 1px white lines (rgba(255,255,255,0.85)) + one bright yellow accent
 * (#facc15) over a dark translucent scrim:
 *  1. Top-left round close-up fretboard lens
 *  2. Floating note name & fret pill
 *  3. Live moving pitch trace canvas (dashed white target + glowing yellow take)
 *  4. Bottom scrolling TAB strip
 * Plus local `.webm` export via canvas.captureStream() + MediaRecorder.
 */

export interface LessonOverlayProps {
  /** Returns the current playhead time in seconds (video/take/etude clock). */
  getTime: () => number;
  durationSec: number;
  notes: StudyNote[];
  pitchTrace?: PitchTracePoint[];
  stringsMidi: number[];
  capo?: number;
  preferFlats?: boolean;
  /** Returns the video element used for the composite (and audio tracks) during export. */
  getVideoEl?: () => HTMLVideoElement | null;
  title?: string;
  onClose?: () => void;
}

interface ActiveInfo {
  note: StudyNote;
  index: number;
  next: StudyNote | null;
}

const WHITE = 'rgba(255,255,255,0.85)';
const YELLOW = '#facc15';
const PITCH_WINDOW_SEC = 3.6;
const PITCH_LEAD_SEC = 0.6;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function pickActiveNote(notes: StudyNote[], t: number): ActiveInfo | null {
  if (notes.length === 0) return null;
  let bestIdx = -1;
  let bestDist = 0.22;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const dist = t < n.startSec ? n.startSec - t : t > n.endSec ? t - n.endSec : 0;
    if (dist <= bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return null;
  return { note: notes[bestIdx], index: bestIdx, next: notes[bestIdx + 1] ?? null };
}

function pitchRange(notes: StudyNote[], trace: PitchTracePoint[] | undefined): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const n of notes) {
    const m = n.midi;
    if (Number.isFinite(m)) {
      min = Math.min(min, m);
      max = Math.max(max, m);
    }
  }
  if (trace) {
    for (const p of trace) {
      if (p.midi !== null) {
        min = Math.min(min, p.midi);
        max = Math.max(max, p.midi);
      }
      if (p.targetMidi !== null) {
        min = Math.min(min, p.targetMidi);
        max = Math.max(max, p.targetMidi);
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 62, max: 70 };
  if (max - min < 3) {
    const mid = (min + max) / 2;
    return { min: mid - 1.5, max: mid + 1.5 };
  }
  return { min: min - 1, max: max + 1 };
}

/** Draw the scrolling pitch trace into any 2D context (on-screen + export). */
function drawPitchGraph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  notes: StudyNote[],
  trace: PitchTracePoint[] | undefined,
): void {
  const winStart = t - (PITCH_WINDOW_SEC - PITCH_LEAD_SEC);
  const winEnd = t + PITCH_LEAD_SEC;
  const { min: minMidi, max: maxMidi } = pitchRange(notes, trace);
  const xOf = (sec: number) => x + ((sec - winStart) / PITCH_WINDOW_SEC) * w;
  const yOf = (midi: number) => y + h - ((midi - minMidi) / (maxMidi - minMidi)) * h;

  // Subtle hairline baseline in the middle.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + h - 1);
  ctx.lineTo(x + w, y + h - 1);
  ctx.stroke();

  // Target note line — thin dashed white.
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  for (const n of notes) {
    if (n.endSec < winStart - 0.2 || n.startSec > winEnd + 0.2) continue;
    const a = Math.max(winStart, n.startSec);
    const b = Math.min(winEnd, n.endSec);
    if (b <= a) continue;
    ctx.beginPath();
    ctx.moveTo(xOf(a), yOf(n.midi));
    ctx.lineTo(xOf(b), yOf(n.midi));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Actual played pitch — smooth glowing yellow trace.
  if (trace && trace.length > 0) {
    ctx.strokeStyle = YELLOW;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = YELLOW;
    ctx.shadowBlur = 9;
    ctx.beginPath();
    let penDown = false;
    for (const p of trace) {
      if (p.timeSec < winStart - 0.05) continue;
      if (p.timeSec > winEnd + 0.05) break;
      if (p.midi === null) {
        penDown = false;
        continue;
      }
      const px = xOf(p.timeSec);
      const py = clamp(yOf(p.midi), y, y + h);
      if (!penDown) {
        ctx.moveTo(px, py);
        penDown = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Playhead hairline.
  const playX = xOf(t);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(playX, y);
  ctx.lineTo(playX, y + h);
  ctx.stroke();
  ctx.restore();
}

interface LensGeometry {
  windowStart: number;
  stringCount: number;
  activeStringY: number | null;
  activeFretX: number | null;
  activeFretIsOpen: boolean;
}

function lensGeometry(
  active: StudyNote | null,
  stringCount: number,
  width: number,
  height: number,
  padX: number,
): LensGeometry {
  const count = Math.max(4, Math.min(8, stringCount));
  const top = height * 0.2;
  const bottom = height * 0.8;
  const fretsShown = 4;
  const fret = active ? active.fret : 0;
  const windowStart = clamp((active ? fret - 2 : 0), 0, Math.max(0, 24 - fretsShown));
  let activeStringY: number | null = null;
  let activeFretX: number | null = null;
  if (active) {
    const s = clamp(active.stringIndex, 0, count - 1);
    const rowFromTop = count - 1 - s;
    activeStringY = top + (rowFromTop / (count - 1)) * (bottom - top);
    if (fret > 0) {
      const space = clamp(fret - windowStart - 1, 0, fretsShown - 1);
      const cellW = (width - padX * 2) / fretsShown;
      activeFretX = padX + (space + 0.5) * cellW;
    }
  }
  return { windowStart, stringCount: count, activeStringY, activeFretX, activeFretIsOpen: active !== null && fret === 0 };
}

function drawLensOnCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  active: StudyNote | null,
  stringCount: number,
): void {
  const size = radius * 2;
  const left = cx - radius;
  const topY = cy - radius;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8,9,12,0.78)';
  ctx.fill();
  ctx.clip();

  const padX = size * 0.13;
  const geo = lensGeometry(active, stringCount, size, size, padX);
  const innerTop = topY + size * 0.34;
  const innerBottom = topY + size * 0.72;
  const rowGap = (innerBottom - innerTop) / (geo.stringCount - 1);
  const cellW = (size - padX * 2) / 4;
  const activeRowFromTop = active
    ? geo.stringCount - 1 - clamp(active.stringIndex, 0, geo.stringCount - 1)
    : -1;

  // Strings
  for (let row = 0; row < geo.stringCount; row++) {
    const y = innerTop + row * rowGap;
    const isActiveString = row === activeRowFromTop;
    ctx.strokeStyle = isActiveString ? YELLOW : WHITE;
    ctx.lineWidth = isActiveString ? 2.2 : 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + size, y);
    ctx.stroke();
  }

  // Fret wires (4 fret spaces => 5 wires, the first is the nut edge)
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const x = left + padX + i * cellW;
    ctx.beginPath();
    ctx.moveTo(x, topY + size * 0.22);
    ctx.lineTo(x, topY + size * 0.8);
    ctx.stroke();
  }

  // Fret numbers
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 ${Math.max(8, Math.round(size * 0.075))}px ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const x = left + padX + (i + 0.5) * cellW;
    ctx.fillText(String(geo.windowStart + i + 1), x, topY + size * 0.15);
  }
  if (active && active.fret === 0) {
    ctx.fillStyle = YELLOW;
    ctx.font = `700 ${Math.max(10, Math.round(size * 0.1))}px ui-monospace, monospace`;
    ctx.fillText('0', left + padX * 0.5, innerTop + rowGap * activeRowFromTop);
  }
  // Single yellow active marker
  if (active && geo.activeFretX !== null && geo.activeStringY !== null && active.fret > 0) {
    const mx = left + geo.activeFretX;
    const my = topY + geo.activeStringY;
    ctx.fillStyle = YELLOW;
    ctx.beginPath();
    ctx.arc(mx, my, Math.max(4, size * 0.042), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp 1px white ring
  ctx.save();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = Math.max(1, radius * 0.012);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawTabStripOnCanvas(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  notes: StudyNote[],
  stringCount: number,
): void {
  const stripH = 86;
  const top = H - stripH;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.66)';
  ctx.fillRect(0, top, W, stripH);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.lineTo(W, top);
  ctx.stroke();

  const count = Math.max(4, Math.min(8, stringCount));
  const rowsTop = top + 18;
  const rowsBottom = H - 14;
  const gap = (rowsBottom - rowsTop) / (count - 1);
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 1;
  for (let row = 0; row < count; row++) {
    const y = rowsTop + row * gap;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const winStart = t - 0.4;
  const winEnd = t + 3.2;
  const span = winEnd - winStart;
  const active = pickActiveNote(notes, t);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.endSec < winStart || n.startSec > winEnd) continue;
    const token = formatTabToken(n, notes[i + 1] ?? null);
    const x = 24 + ((n.startSec - winStart) / span) * (W - 48);
    const rowFromTop = count - 1 - clamp(n.stringIndex, 0, count - 1);
    const y = rowsTop + rowFromTop * gap;
    const isActive = active?.note.id === n.id;
    ctx.font = `700 ${isActive ? 19 : 16}px ui-monospace, monospace`;
    if (isActive) {
      const tw = Math.max(22, ctx.measureText(token).width + 12);
      ctx.fillStyle = YELLOW;
      roundedRect(ctx, x - tw / 2, y - 12, tw, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#08090c';
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
    }
    ctx.fillText(token, x, y);
  }
  ctx.restore();
}

export const LessonOverlay: React.FC<LessonOverlayProps> = ({
  getTime,
  durationSec,
  notes,
  pitchTrace,
  stringsMidi,
  capo = 0,
  preferFlats,
  getVideoEl,
  title,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const notesRef = useRef(notes);
  const traceRef = useRef(pitchTrace);
  const stringsRef = useRef({ stringsMidi, capo });
  const [uiTime, setUiTime] = useState(0);
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);
  const timeRef = useRef(0);

  useEffect(() => {
    notesRef.current = notes;
    traceRef.current = pitchTrace;
    stringsRef.current = { stringsMidi, capo };
  });

  const flatMode = preferFlats ?? notes.some((n) => shouldUseFlats(mod12(n.baseMidi), false));

  const drawOnScreenPitch = useCallback((t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rectW = Math.max(1, canvas.clientWidth);
    const rectH = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(rectW * dpr);
    const targetH = Math.round(rectH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rectW, rectH);
    drawPitchGraph(ctx, 0, 0, rectW, rectH, t, notesRef.current, traceRef.current);
  }, []);

  useEffect(() => {
    let raf = 0;
    let lastUi = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const raw = getTime();
      const t = clamp(Number.isFinite(raw) ? raw : 0, 0, Math.max(0.001, durationSec));
      timeRef.current = t;
      drawOnScreenPitch(t);
      const now = performance.now();
      if (now - lastUi > 30) {
        lastUi = now;
        setUiTime(t);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getTime, durationSec, drawOnScreenPitch]);

  const activeInfo = useMemo(() => pickActiveNote(notes, uiTime), [notes, uiTime]);
  const activeNote = activeInfo?.note ?? null;

  const noteLabel = useMemo(() => {
    if (!activeNote) return null;
    const base = noteName(mod12(activeNote.baseMidi), flatMode);
    const target = noteName(mod12(activeNote.midi), flatMode);
    return {
      base,
      target,
      isBend: activeNote.bend > 0 && base !== target,
      fret: activeNote.fret,
    };
  }, [activeNote, flatMode]);

  /* --------------------- Live pitch canvas (60 fps) ---------------------- */
  const lensGeo = useMemo(() => {
    const size = 132;
    const geo = lensGeometry(activeNote, stringsMidi.length, size, size, 17);
    return { ...geo, size };
  }, [activeNote, stringsMidi.length]);

  const tabTokens = useMemo(
    () => notes.map((n, i) => formatTabToken(n, notes[i + 1] ?? null)),
    [notes],
  );

  const visibleTabNotes = useMemo(() => {
    const winStart = uiTime - 0.4;
    const winEnd = uiTime + 3.2;
    return notes
      .map((n, i) => ({ note: n, token: tabTokens[i] }))
      .filter(({ note }) => note.endSec >= winStart && note.startSec <= winEnd);
  }, [notes, tabTokens, uiTime]);

  /* ------------------------- Export composite .webm ---------------------- */
  const exportClip = useCallback(() => {
    if (exportingRef.current) return;
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return;
    const duration = clamp(durationSec || 10, 0.3, 180);
    const W = 1280;
    const H = 720;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let stream: MediaStream;
    try {
      stream = canvas.captureStream(30);
    } catch {
      return;
    }
    const el = getVideoEl?.() ?? null;
    if (el) {
      try {
        const legacy = el as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        };
        const videoStream = legacy.captureStream?.() ?? legacy.mozCaptureStream?.();
        if (videoStream) {
          for (const track of videoStream.getAudioTracks()) stream.addTrack(track);
        }
      } catch {
        // Audio track capture is optional (unsupported or cross-origin video).
      }
    }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    ) ?? 'video/webm';
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        return;
      }
    }
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `fretlab-lesson-overlay-${Date.now()}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 12_000);
      }
      for (const tr of stream.getTracks()) {
        if (tr.kind === 'video') tr.stop();
      }
      exportingRef.current = false;
      setExporting(false);
    };

    const noteList = notesRef.current;
    const trace = traceRef.current;
    const stringCount = stringsRef.current.stringsMidi.length;

    const composite = (t: number) => {
      ctx.fillStyle = '#08090c';
      ctx.fillRect(0, 0, W, H);
      let drewVideo = false;
      if (el && el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0) {
        const scale = Math.min(W / el.videoWidth, H / el.videoHeight);
        const dw = el.videoWidth * scale;
        const dh = el.videoHeight * scale;
        ctx.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh);
        drewVideo = true;
      }
      if (!drewVideo) {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#101218');
        grad.addColorStop(1, '#08090c');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '600 20px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(title ?? 'AUDIO TAKE', W / 2, H / 2);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, 0, W, H);

      const activeNow = pickActiveNote(noteList, t);
      const activeN = activeNow?.note ?? null;
      drawLensOnCanvas(ctx, 118, 118, 88, activeN, stringCount);

      if (activeN) {
        const base = noteName(mod12(activeN.baseMidi), flatMode);
        const target = noteName(mod12(activeN.midi), flatMode);
        const label = activeN.bend > 0 && base !== target ? `${base} → ${target}` : target;
        const fretText = `  ·  Fret ${activeN.fret}`;
        ctx.save();
        ctx.font = '600 22px ui-monospace, monospace';
        const tw = ctx.measureText(label).width;
        ctx.font = '700 22px ui-monospace, monospace';
        const fw = ctx.measureText(fretText).width;
        const boxW = tw + fw + 36;
        ctx.fillStyle = 'rgba(8,9,12,0.72)';
        roundedRect(ctx, 224, 94, boxW, 46, 23);
        ctx.fill();
        ctx.strokeStyle = WHITE;
        ctx.lineWidth = 1;
        roundedRect(ctx, 224, 94, boxW, 46, 23);
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 22px ui-monospace, monospace';
        ctx.fillText(label, 242, 118);
        ctx.fillStyle = YELLOW;
        ctx.font = '700 22px ui-monospace, monospace';
        ctx.fillText(fretText, 242 + tw, 118);
        ctx.restore();
      }

      // Pitch trace panel
      const gx = 132;
      const gy = 470;
      const gw = 1014;
      const gh = 144;
      ctx.save();
      ctx.fillStyle = 'rgba(8,9,12,0.62)';
      roundedRect(ctx, gx - 12, gy - 12, gw + 24, gh + 24, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1;
      roundedRect(ctx, gx - 12, gy - 12, gw + 24, gh + 24, 12);
      ctx.stroke();
      ctx.restore();
      drawPitchGraph(ctx, gx, gy, gw, gh, t, noteList, trace);

      drawTabStripOnCanvas(ctx, W, H, t, noteList, stringCount);

      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 13px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('FRETLAB · LESSON OVERLAY', W - 24, 28);
      ctx.restore();
    };

    let raf = 0;
    let stopped = false;
    setExporting(true);
    exportingRef.current = true;
    try {
      recorder.start(250);
    } catch {
      exportingRef.current = false;
      setExporting(false);
      return;
    }
    const clockStart = performance.now();
    if (el) {
      try {
        el.currentTime = 0;
        void el.play().catch(() => undefined);
      } catch {
        // Ignore seek errors.
      }
    }
    const stopRecorder = () => {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        exportingRef.current = false;
        setExporting(false);
      }
      if (el) el.pause();
    };
    const draw = () => {
      if (stopped) return;
      const t = el ? el.currentTime : (performance.now() - clockStart) / 1000;
      composite(clamp(t, 0, duration));
      const done = el ? t >= duration - 0.03 || el.ended : (performance.now() - clockStart) / 1000 >= duration;
      if (done) {
        stopRecorder();
        return;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    window.setTimeout(stopRecorder, (duration + 2.5) * 1000);
  }, [durationSec, flatMode, title, getVideoEl]);

  const stringRows = Math.max(4, Math.min(8, stringsMidi.length));
  const stringsHighlighted = useMemo(() => {
    const activeRow = activeNote ? stringRows - 1 - clamp(activeNote.stringIndex, 0, stringRows - 1) : -1;
    return Array.from({ length: stringRows }, (_, row) => row === activeRow);
  }, [activeNote, stringRows]);

  return (
    <div className="pointer-events-none absolute inset-0 z-[45] overflow-hidden bg-black/20 select-none">
      {/* Top-left round close-up fretboard lens */}
      <div
        className="absolute left-3 top-3 h-[132px] w-[132px] overflow-hidden rounded-full border backdrop-blur-md"
        style={{ borderColor: WHITE, background: 'rgba(8,9,12,0.62)' }}
      >
        <svg width="132" height="132" viewBox="0 0 132 132" aria-hidden="true">
          {stringsHighlighted.map((hot, row) => {
            const count = lensGeo.stringCount;
            const y = 132 * 0.2 + (132 * 0.6) * (row / Math.max(1, count - 1));
            return (
              <line
                key={`s-${row}`}
                x1="0"
                y1={y}
                x2="132"
                y2={y}
                stroke={hot ? YELLOW : WHITE}
                strokeWidth={hot ? 2.2 : 1}
              />
            );
          })}
          {[0, 1, 2, 3, 4].map((i) => {
            const x = 17.16 + i * 24.42;
            return (
              <line key={`f-${i}`} x1={x} y1="29" x2={x} y2="106" stroke={WHITE} strokeWidth="1" />
            );
          })}
          {[0, 1, 2, 3].map((i) => (
            <text
              key={`n-${i}`}
              x={17.16 + (i + 0.5) * 24.42}
              y="17"
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill={WHITE}
              fontFamily="ui-monospace, monospace"
            >
              {lensGeo.windowStart + i + 1}
            </text>
          ))}
          {activeNote && activeNote.fret === 0 && lensGeo.activeStringY !== null && (
            <text
              x="8"
              y={lensGeo.activeStringY + 4}
              textAnchor="middle"
              fontSize="13"
              fontWeight="700"
              fill={YELLOW}
              fontFamily="ui-monospace, monospace"
            >
              0
            </text>
          )}
          {activeNote && activeNote.fret > 0 && lensGeo.activeFretX !== null && lensGeo.activeStringY !== null && (
            <circle cx={lensGeo.activeFretX} cy={lensGeo.activeStringY} r="5.5" fill={YELLOW} />
          )}
        </svg>
      </div>

      {/* Floating note name & fret pill */}
      {noteLabel && (
        <div
          className="absolute left-[152px] top-6 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold tracking-wide backdrop-blur-md"
          style={{ borderColor: WHITE, background: 'rgba(8,9,12,0.7)' }}
        >
          <span className="text-white">
            {noteLabel.isBend ? `${noteLabel.base} → ${noteLabel.target}` : noteLabel.target}
          </span>
          <span className="mx-1.5 text-white/60">·</span>
          <span style={{ color: YELLOW }}>Fret {noteLabel.fret}</span>
        </div>
      )}

      {/* Top-right export + close controls */}
      <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-2">
        <button
          type="button"
          onClick={exportClip}
          disabled={exporting}
          className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] font-semibold text-white backdrop-blur-md transition hover:bg-white/10 disabled:opacity-60 cursor-pointer"
          style={{ borderColor: WHITE, background: 'rgba(8,9,12,0.65)' }}
          title="Composite the video + lens + pitch line + TAB strip into a local .webm clip"
        >
          <Download className="h-3.5 w-3.5" style={{ color: YELLOW }} />
          {exporting ? 'Recording .webm…' : 'Export Overlay Clip (.webm)'}
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border p-1.5 text-white backdrop-blur-md transition hover:bg-white/10 cursor-pointer"
            style={{ borderColor: WHITE, background: 'rgba(8,9,12,0.65)' }}
            title="Close Lesson HUD"
            aria-label="Close Lesson HUD"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Live moving pitch line */}
      <div
        className="absolute bottom-11 left-0 right-0 h-16 border-t"
        style={{ borderColor: 'rgba(255,255,255,0.18)', background: 'rgba(8,9,12,0.32)' }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" aria-label="Live moving pitch trace" />
      </div>

      {/* Minimalist bottom scrolling TAB strip */}
      <div
        className="absolute bottom-0 left-0 right-0 h-11 border-t backdrop-blur-sm"
        style={{ borderColor: 'rgba(255,255,255,0.4)', background: 'rgba(0,0,0,0.62)' }}
      >
        <div className="absolute inset-x-0 top-2 bottom-1.5">
          {Array.from({ length: stringRows }, (_, row) => (
            <div
              key={`line-${row}`}
              className="absolute left-0 right-0"
              style={{
                top: `${(row / Math.max(1, stringRows - 1)) * 100}%`,
                borderTop: `1px solid ${stringsHighlighted[row] ? YELLOW : 'rgba(255,255,255,0.6)'}`,
              }}
            />
          ))}
          {visibleTabNotes.map(({ note, token }) => {
            const winStart = uiTime - 0.4;
            const xPct = 2 + ((note.startSec - winStart) / 3.6) * 96;
            const rowFromTop = stringRows - 1 - clamp(note.stringIndex, 0, stringRows - 1);
            const yPct = (rowFromTop / Math.max(1, stringRows - 1)) * 100;
            const isActive = activeNote?.id === note.id;
            return (
              <span
                key={`tab-${note.id}`}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded px-1 font-mono text-[10px] font-bold leading-none"
                style={{
                  left: `${xPct}%`,
                  top: `${yPct}%`,
                  background: isActive ? YELLOW : 'rgba(8,9,12,0.55)',
                  color: isActive ? '#08090c' : 'rgba(255,255,255,0.92)',
                  textShadow: isActive ? 'none' : '0 1px 2px rgba(0,0,0,0.8)',
                }}
              >
                {token}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
};
