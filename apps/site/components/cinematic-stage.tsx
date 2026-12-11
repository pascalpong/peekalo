'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BrandMark } from '@peekalo/web-ui/brand';
import styles from '../app/marketing.module.css';

/** Public decorative panes. Motion never controls reveal state or viewing time. */
export function CinematicStage({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const stage = root.current;
    if (!stage) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;
    let inView = false;

    function render() {
      frame = 0;
      if (!stage) return;
      const enabled = inView && !preference.matches && !paused && !document.hidden;
      stage.dataset.motion = enabled ? 'on' : 'off';
      const progress = enabled ? Math.max(0, Math.min(1, -stage.getBoundingClientRect().top / window.innerHeight)) : 0;
      stage.style.setProperty('--scene-progress', progress.toFixed(3));
      stage.style.setProperty('--pointer-x', enabled ? pointerX.toFixed(3) : '0');
      stage.style.setProperty('--pointer-y', enabled ? pointerY.toFixed(3) : '0');
    }

    function schedule() { if (!frame) frame = requestAnimationFrame(render); }
    function motionChanged() { setReduced(preference.matches); schedule(); }
    function move(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return;
      const bounds = stage!.getBoundingClientRect();
      pointerX = (event.clientX - bounds.left) / bounds.width - 0.5;
      pointerY = (event.clientY - bounds.top) / bounds.height - 0.5;
      schedule();
    }
    function leave() { pointerX = 0; pointerY = 0; schedule(); }

    motionChanged();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', schedule);
    preference.addEventListener('change', motionChanged);
    stage.addEventListener('pointermove', move, { passive: true });
    stage.addEventListener('pointerleave', leave);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.05;
      schedule();
    }, { threshold: [0, 0.05] });
    observer.observe(stage);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
      preference.removeEventListener('change', motionChanged);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerleave', leave);
    };
  }, [paused]);

  return <div ref={root} className={styles.stage} data-motion="off" id="try-a-peek">
    <div className={styles.stageHalo} aria-hidden="true" />
    <div className={styles.paneStack}>
      <div className={[styles.backPane, styles.paneLeft].join(' ')} aria-hidden="true"><span>Just a little moment.</span><BrandMark /><span>Yours to share.</span></div>
      <div className={[styles.backPane, styles.paneRight].join(' ')} aria-hidden="true"><span>For someone close.</span><BrandMark /><span>A little glimpse.</span></div>
      <div className={styles.frontPane}>{children}</div>
    </div>
    <button className={styles.motionControl} type="button" disabled={reduced} aria-pressed={paused} onClick={() => setPaused(value => !value)}>
      <span aria-hidden="true">{paused || reduced ? '▷' : 'Ⅱ'}</span>{reduced ? 'Reduced motion' : paused ? 'Play card animation' : 'Pause card animation'}
    </button>
  </div>;
}
