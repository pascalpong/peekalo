'use client';

import { useEffect, useRef } from 'react';
import { HeroVideo } from './hero-video';
import styles from '../app/marketing.module.css';

/** Scroll changes the public film's framing, while HeroVideo owns playback. */
export function ScrollFilm() {
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = root.current;
    if (!section) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    function render() {
      frame = 0;
      if (!section) return;
      const bounds = section.getBoundingClientRect();
      const progress = motion.matches ? 0 : Math.max(0, Math.min(1, (window.innerHeight - bounds.top) / bounds.height));
      section.style.setProperty('--film-progress', progress.toFixed(4));
    }
    function schedule() { if (!frame && !document.hidden) frame = requestAnimationFrame(render); }

    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', schedule);
    motion.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
      motion.removeEventListener('change', schedule);
    };
  }, []);

  return <section ref={root} className={styles.scrollFilm} id="in-the-moment" aria-labelledby="film-title">
    <div className={styles.filmViewport}>
      <HeroVideo src="/marketing/a-little-mystery.mp4" poster="/marketing/a-little-mystery-poster.webp" />
      <div className={styles.filmShade} aria-hidden="true" />
      <div className={styles.filmCopy}>
        <p className={styles.eyebrow}>A little mystery, in motion</p>
        <h2 id="film-title">Stay in<br />the moment.</h2>
        <p>A fleeting glimpse.<br />A reason to get closer.</p>
      </div>
      <p className={styles.filmFootnote}>Public generated brand film. Sound off.</p>
      <div className={styles.filmScrollTrack} aria-hidden="true" />
    </div>
  </section>;
}
