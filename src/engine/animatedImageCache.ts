export interface DecodedAnimatedFrame {
  bitmap: ImageBitmap;
  startSec: number;
  endSec: number;
}

export interface AnimatedImageTrack {
  frames: DecodedAnimatedFrame[];
  totalDuration: number;
  width: number;
  height: number;
}

const animatedCache = new Map<string, AnimatedImageTrack>();

export function getAnimatedTrack(assetId: string): AnimatedImageTrack | undefined {
  return animatedCache.get(assetId);
}

/**
 * Decodes animated GIF / WebP files via Chrome's native ImageDecoder API
 * so GIFs animate smoothly in the Viewer, during timeline skimming, and in MP4 exports!
 */
export async function tryDecodeAnimatedImage(
  assetId: string,
  file: File
): Promise<AnimatedImageTrack | null> {
  const mime = file.type || (/\.gif$/i.test(file.name) ? 'image/gif' : /\.webp$/i.test(file.name) ? 'image/webp' : '');
  if (mime !== 'image/gif' && mime !== 'image/webp') return null;

  const ImageDecoderCtor = (globalThis as unknown as {
    ImageDecoder?: new (init: { data: ArrayBuffer; type: string }) => {
      tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
      decode: (opts: { frameIndex: number }) => Promise<{ image: VideoFrame }>;
      close: () => void;
    };
  }).ImageDecoder;

  if (!ImageDecoderCtor) return null;

  try {
    const data = await file.arrayBuffer();
    const decoder = new ImageDecoderCtor({ data, type: mime });
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount || 1;
    if (count <= 1) {
      decoder.close();
      return null;
    }

    const maxFrames = Math.min(count, 240);
    const frames: DecodedAnimatedFrame[] = [];
    let cursor = 0;
    let width = 0;
    let height = 0;

    for (let i = 0; i < maxFrames; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const durSec = Math.max(0.02, (image.duration || 80_000) / 1_000_000);
      width = image.displayWidth || width;
      height = image.displayHeight || height;
      const bitmap = await createImageBitmap(image);
      image.close();
      frames.push({ bitmap, startSec: cursor, endSec: cursor + durSec });
      cursor += durSec;
    }

    decoder.close();
    const track: AnimatedImageTrack = {
      frames,
      totalDuration: Math.max(0.2, cursor),
      width: width || 640,
      height: height || 360,
    };
    animatedCache.set(assetId, track);
    return track;
  } catch {
    return null;
  }
}

export function getAnimatedFrameAt(
  track: AnimatedImageTrack,
  time: number
): ImageBitmap | null {
  if (track.frames.length === 0) return null;
  const wrapped = ((time % track.totalDuration) + track.totalDuration) % track.totalDuration;
  for (const f of track.frames) {
    if (wrapped >= f.startSec && wrapped < f.endSec) return f.bitmap;
  }
  return track.frames[track.frames.length - 1].bitmap;
}
