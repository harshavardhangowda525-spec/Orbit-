'use client';

import { useEffect, useRef, useState } from 'react';
import './premium.css';

/**
 * The highlight behind a row of tabs. When the choice moves, its front edge runs
 * ahead to the next tab and the back edge catches up a beat later, so it
 * stretches and then snaps. Sits inside `.lq-seg`.
 */
export function SegPill({ index, count }: { index: number; count: number }) {
  const last = useRef(index);
  const [dir, setDir] = useState<'' | 'fwd' | 'back'>('');
  useEffect(() => {
    if (index === last.current) return;
    setDir(index > last.current ? 'fwd' : 'back');
    last.current = index;
  }, [index]);
  const way = index > last.current ? 'fwd' : index < last.current ? 'back' : dir;
  const w = `(100% - 6px) / ${count}`;
  return <span className={`lq-seg-pill seg-stretch ${way}`} aria-hidden data-testid="seg-pill" style={{ left: `calc(3px + ${w} * ${index})`, right: `calc(3px + ${w} * ${count - 1 - index})` }} />;
}
