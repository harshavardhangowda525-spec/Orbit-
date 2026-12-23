'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { loadImage, tintOf, type MusePhoto } from './data';

export interface PictureHandle { file: () => Promise<Blob> }

/** The card in the design is 350 × 376; the picture that gets posted is the same drawing at 1080 px wide. */
const W = 350;
const H = 376;
const SCALE = 1080 / W;
const PLAIN = { bg: '#d9f0ee', ink: '#06413d', full: false };

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement | null, headline: string, photo: MusePhoto | null) {
  const g = canvas.getContext('2d')!;
  g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  const tint = (img && (photo?.tint ?? tintOf(img))) || PLAIN;
  g.fillStyle = tint.bg;
  g.fillRect(0, 0, W, H + 1);
  if (img) {
    const top = tint.full ? 0 : H - 278;
    const h = H - top + 1;
    const k = Math.max(W / img.naturalWidth, h / img.naturalHeight);
    const sw = W / k;
    const sh = h / k;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.42, sw, sh, 0, top, W, h);
    if (tint.full) {
      // Keeps the white words easy to read whatever is behind them.
      const shade = g.createLinearGradient(0, 0, 0, 150);
      shade.addColorStop(0, 'rgba(0,0,0,.42)');
      shade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = shade;
      g.fillRect(0, 0, W, 150);
    }
  } else {
    g.fillStyle = 'rgba(11,122,117,.16)';
    g.beginPath();
    g.arc(W - 40, H - 20, 170, 0, 7);
    g.fill();
    g.beginPath();
    g.arc(W - 40, H - 20, 96, 0, 7);
    g.fill();
  }
  // The words: 31 px like the design, smaller only when they would not fit above the photo.
  const family = getComputedStyle(canvas).fontFamily || 'system-ui, sans-serif';
  const tall = /[ऀ-ൿ]/.test(headline) ? 1.28 : 1.065;
  const room = img && !tint.full ? 72 : 150;
  let size = img ? 31 : 40;
  let lines: string[] = [];
  for (; size >= 15; size--) {
    g.font = `800 ${size}px ${family}`;
    if ('letterSpacing' in g) (g as any).letterSpacing = tall > 1.1 ? '0px' : `${-0.04 * size}px`;
    lines = headline.split('\n').flatMap((l) => {
      const out: string[] = [];
      let line = '';
      for (const w of l.split(' ')) {
        const next = line ? `${line} ${w}` : w;
        if (line && g.measureText(next).width > W - 40) { out.push(line); line = w; } else line = next;
      }
      return [...out, line];
    });
    if (lines.length * size * tall <= room && lines.every((l) => g.measureText(l).width <= W - 36)) break;
  }
  g.fillStyle = tint.ink;
  g.textBaseline = 'alphabetic';
  lines.forEach((l, n) => g.fillText(l, 20, 20 + size * (tall > 1.1 ? 1.02 : 0.86) + n * size * tall));
}

/**
 * The post's picture, drawn once and used twice: what the owner sees here is
 * the very image that is saved when they approve it.
 */
export const PostPicture = forwardRef<PictureHandle, { photo: MusePhoto | null; headline: string; className?: string }>(function PostPicture({ photo, headline, className }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ready = useRef<Promise<void>>(Promise.resolve());
  const words = useRef(headline);
  words.current = headline;
  const fileId = photo?.fileId;
  useEffect(() => {
    let old = false;
    const c = canvas.current!;
    ready.current = (async () => {
      const family = getComputedStyle(c).fontFamily;
      const [img] = await Promise.all([fileId ? loadImage(fileId) : null, document.fonts?.load(`800 31px ${family}`, headline).catch(() => undefined)]);
      if (old) return;
      draw(c, img, headline, photo);
      c.dataset.drawn = '1';
    })();
    ready.current.catch(() => { if (!old) c.dataset.drawn = 'failed'; });
    return () => { old = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, headline, photo?.tint]);
  useImperativeHandle(ref, () => ({
    file: async () => {
      await ready.current;
      return new Promise<Blob>((ok, no) => canvas.current!.toBlob((b) => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', 0.9));
    },
  }), []);
  return <canvas ref={canvas} width={1080} height={Math.round(H * SCALE)} className={`mu-pic ${className ?? ''}`} role="img" aria-label={[headline.replace(/\n/g, ' '), photo?.label].filter(Boolean).join('. ')} data-testid="post-picture" />;
});
