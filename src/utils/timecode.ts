/**
 * Authentic Final Cut Pro SMPTE Timecode utilities (HH:MM:SS:FF)
 */
export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const frameBase = Math.max(1, Math.round(fps));
  const totalFrames = Math.round(safe * fps);
  const frames = totalFrames % frameBase;
  const totalSeconds = Math.floor(totalFrames / frameBase);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mins = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatShortDuration(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const frameBase = Math.max(1, Math.round(fps));
  const totalFrames = Math.round(safe * fps);
  const frames = totalFrames % frameBase;
  const totalSeconds = Math.floor(totalFrames / frameBase);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (mins > 0) {
    return `${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  }
  return `${secs}s ${pad(frames)}f`;
}

export function parseTimecode(tc: string, fps = 30): number | null {
  const cleaned = tc.trim().replace(/[^0-9:;]/g, '');
  const parts = cleaned.split(/[:;]/).map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return null;

  if (parts.length === 4) {
    const [h, m, s, f] = parts;
    return h * 3600 + m * 60 + s + f / fps;
  }
  if (parts.length === 3) {
    const [m, s, f] = parts;
    return m * 60 + s + f / fps;
  }
  if (parts.length === 2) {
    const [s, f] = parts;
    return s + f / fps;
  }
  if (parts.length === 1) {
    return parts[0] / fps;
  }
  return null;
}

export function snapToFrame(seconds: number, fps = 30): number {
  return Math.max(0, Math.round(seconds * fps) / fps);
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}
