"use client";

/**
 * Animated product tour built from real screenshots — the same "camera" moves
 * as the FYP presentation: a camera layer pans and zooms over a screenshot,
 * covers hide what has not happened yet (text being typed, a reply that has
 * not arrived), a spotlight rings the feature being described, and a cursor
 * moves and clicks. Every tour ends back on the full screenshot, then loops.
 *
 * Prefer a spotlight to a zoom. Zoom only screenshots captured at 2× and
 * only onto views whose edges line up with a panel's, or the frame shows
 * half a card and upscaled, soft text.
 *
 * All positions are written in the screenshot's own pixel space (`space`), so
 * the scripts in showcases.ts read like "the Run button is at 704, 182". The
 * frame is fluid; everything is converted to fractions of it at runtime.
 *
 * Frames are driven by one requestAnimationFrame loop that writes styles
 * straight to the DOM — React only re-renders when the active step changes.
 * The loop runs only while the tour is on screen, and not at all for people
 * who prefer reduced motion: they get the finished screenshot instead.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import styles from "./Showcase.module.css";

export type CamKey = { at: number; x: number; y: number; zoom: number };
export type CursorKey = { at: number; x: number; y: number };
export type Click = { at: number; x: number; y: number };
export type Cover = {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  /** Fades out at this time: the thing underneath "happens". */
  hideAt?: number;
  /** Wipes away left to right between these times, a character at a time: typing. */
  typeFrom?: number;
  typeTo?: number;
  /** Characters typed, for the stepped wipe. */
  chars?: number;
  radius?: number;
};
/** A purple ring around a feature, with the rest of the screen dimmed. */
export type Highlight = {
  x: number;
  y: number;
  w: number;
  h: number;
  from: number;
  to: number;
  radius?: number;
  /** Dim the rest of the screenshot (default true). Off for rings shown one after another in quick succession. */
  dim?: boolean;
};
export type Scene = {
  src: string;
  alt: string;
  /** Natural image size, for its aspect ratio. */
  width: number;
  height: number;
  /** Coordinate space the script positions are written in (defaults to width × height). */
  space?: { w: number; h: number };
  /** Letterbox colour when the image is narrower or wider than the frame. */
  bg?: string;
  duration: number;
  /** Label for the fake browser bar. */
  path: string;
  cam: CamKey[];
  cursor?: { show: number; hide: number; path: CursorKey[] };
  clicks?: Click[];
  covers?: Cover[];
  highlights?: Highlight[];
};
export type Step = { scene?: number; at: number; title: string; body?: string };

type Props = {
  scenes: Scene[];
  steps: Step[];
  /** Frame width / height. Defaults to the first scene's image. */
  aspect?: number;
  /** "side": steps in a column beside the frame. "below": a row under it. "caption": one floating caption (hero). */
  layout?: "side" | "below" | "caption";
  /** Steps column on the right instead of the left (side layout only). */
  flip?: boolean;
  /** Cap the tour's width, centred: keeps a tall screenshot from outgrowing the screen. */
  maxWidth?: number;
  label: string;
  /** Hold the tour still, e.g. a hero slide that isn't showing. */
  paused?: boolean;
  /** Playback speed; 2 plays the tour twice as fast. */
  speed?: number;
};

const FADE = 320; // cover fade-out
const RESET = 450; // single-scene loop: covers fade back in over the last RESET ms
const RIPPLE = 650;
const RING = 340; // highlight fade in / out

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

/** Interpolate keyed values at time t, easing each segment. */
function sample<K extends { at: number }>(keys: K[], t: number, pick: (k: K) => number[]): number[] {
  if (t <= keys[0].at) return pick(keys[0]);
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.at) {
      const p = b.at === a.at ? 1 : ease((t - a.at) / (b.at - a.at));
      const va = pick(a);
      const vb = pick(b);
      return va.map((v, j) => v + (vb[j] - v) * p);
    }
  }
  return pick(keys[keys.length - 1]);
}

/** Where a scene's image sits inside the frame, as fractions of the frame. */
function placement(scene: Scene, frameAspect: number) {
  const imgAspect = scene.width / scene.height;
  if (imgAspect >= frameAspect) {
    const h = frameAspect / imgAspect;
    return { ox: 0, oy: (1 - h) / 2, iw: 1, ih: h };
  }
  const w = imgAspect / frameAspect;
  return { ox: (1 - w) / 2, oy: 0, iw: w, ih: 1 };
}

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function Showcase({ scenes, steps, aspect, layout = "side", flip = false, maxWidth, label, paused = false, speed = 1 }: Props) {
  const frameAspect = aspect ?? scenes[0].width / scenes[0].height;
  const reduced = usePrefersReducedMotion();

  const starts = useMemo(() => {
    let acc = 0;
    return scenes.map((s) => {
      const start = acc;
      acc += s.duration;
      return start;
    });
  }, [scenes]);
  const total = starts[starts.length - 1] + scenes[scenes.length - 1].duration;
  const stepStarts = useMemo(
    () => steps.map((s) => starts[s.scene ?? 0] + s.at),
    [steps, starts],
  );

  const frameRef = useRef<HTMLDivElement>(null);
  const camRefs = useRef<(HTMLDivElement | null)[]>([]);
  const coverRefs = useRef<(HTMLDivElement | null)[][]>([]);
  const ringRefs = useRef<(HTMLDivElement | null)[][]>([]);
  const cursorRef = useRef<HTMLImageElement>(null);
  const rippleRef = useRef<HTMLSpanElement>(null);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const clock = useRef(0); // ms into the loop
  const [visible, setVisible] = useState(false);
  const [activeScene, setActiveScene] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const sceneRef = useRef(0);
  const stepRef = useRef(0);

  /** Paint one moment of the tour straight to the DOM. */
  const paint = useCallback(
    (g: number) => {
      let si = scenes.length - 1;
      while (si > 0 && g < starts[si]) si--;
      const scene = scenes[si];
      const t = g - starts[si];
      const sp = scene.space ?? { w: scene.width, h: scene.height };
      const pl = placement(scene, frameAspect);
      const fx = (x: number) => pl.ox + (x / sp.w) * pl.iw;
      const fy = (y: number) => pl.oy + (y / sp.h) * pl.ih;

      if (si !== sceneRef.current) {
        sceneRef.current = si;
        setActiveScene(si);
      }
      let st = 0;
      for (let i = 0; i < stepStarts.length; i++) if (g >= stepStarts[i]) st = i;
      if (st !== stepRef.current) {
        stepRef.current = st;
        setActiveStep(st);
      }
      const stepEnd = st + 1 < stepStarts.length ? stepStarts[st + 1] : total;
      barRefs.current.forEach((bar, i) => {
        if (!bar) return;
        const p = i < st ? 1 : i > st ? 0 : (g - stepStarts[st]) / (stepEnd - stepStarts[st]);
        bar.style.transform = `scaleX(${clamp(p, 0, 1)})`;
      });

      // Camera: centre the focus point, then clamp so no edge of the frame shows.
      const [cx, cy, z] = sample(scene.cam, t, (k) => [k.x, k.y, k.zoom]);
      const tx = clamp(0.5 - z * fx(cx), 1 - z, 0);
      const ty = clamp(0.5 - z * fy(cy), 1 - z, 0);
      const cam = camRefs.current[si];
      if (cam) cam.style.transform = `translate(${tx * 100}%, ${ty * 100}%) scale(${z})`;

      const resetting = scenes.length === 1 && t > scene.duration - RESET;
      const resetP = resetting ? (t - (scene.duration - RESET)) / RESET : 0;
      (scene.covers ?? []).forEach((c, ci) => {
        const el = coverRefs.current[si]?.[ci];
        if (!el) return;
        let left = c.x;
        let opacity = 1;
        if (c.typeFrom != null && c.typeTo != null) {
          let p = clamp((t - c.typeFrom) / (c.typeTo - c.typeFrom), 0, 1);
          if (c.chars) p = Math.floor(p * c.chars) / c.chars;
          left = c.x + c.w * p;
        }
        if (c.hideAt != null) opacity = 1 - clamp((t - c.hideAt) / FADE, 0, 1);
        if (resetting) {
          left = c.x;
          opacity = resetP;
        }
        el.style.left = `${fx(left) * 100}%`;
        el.style.width = `${Math.max(0, fx(c.x + c.w) - fx(left)) * 100}%`;
        el.style.opacity = String(opacity);
      });

      (scene.highlights ?? []).forEach((h, hi) => {
        const el = ringRefs.current[si]?.[hi];
        if (!el) return;
        const fadeIn = clamp((t - h.from) / RING, 0, 1);
        const fadeOut = clamp((h.to - t) / RING, 0, 1);
        const o = Math.min(fadeIn, fadeOut);
        el.style.opacity = String(o);
        el.style.transform = `scale(${1.04 - 0.04 * ease(fadeIn)})`;
      });

      // Cursor and click ripple live outside the camera, so they stay cursor-sized.
      const cur = cursorRef.current;
      if (cur) {
        const cs = scene.cursor;
        if (cs && cs.path.length) {
          const [px, py] = sample(cs.path, t, (k) => [k.x, k.y]);
          const o = clamp(Math.min((t - cs.show) / 180, (cs.hide - t) / 180), 0, 1);
          cur.style.left = `${(tx + z * fx(px)) * 100}%`;
          cur.style.top = `${(ty + z * fy(py)) * 100}%`;
          cur.style.opacity = String(o);
        } else {
          cur.style.opacity = "0";
        }
      }
      const rip = rippleRef.current;
      if (rip) {
        const click = (scene.clicks ?? []).find((c) => t >= c.at && t < c.at + RIPPLE);
        if (click) {
          const p = (t - click.at) / RIPPLE;
          rip.style.left = `${(tx + z * fx(click.x)) * 100}%`;
          rip.style.top = `${(ty + z * fy(click.y)) * 100}%`;
          rip.style.opacity = String(1 - p);
          rip.style.transform = `translate(-50%, -50%) scale(${0.4 + p * 1.6})`;
        } else {
          rip.style.opacity = "0";
        }
      }
      // Cursor nudges down while a click lands.
      if (cur) {
        const pressing = (scene.clicks ?? []).some((c) => t >= c.at && t < c.at + 140);
        cur.style.transform = pressing ? "scale(0.88)" : "scale(1)";
      }
    },
    [scenes, starts, stepStarts, total, frameAspect],
  );

  // Only play while on screen.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      threshold: 0.55,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced) {
      // The finished screen: camera at rest, every cover gone, no cursor.
      scenes.forEach((s, si) => {
        const cam = camRefs.current[si];
        if (cam) cam.style.transform = "none";
        coverRefs.current[si]?.forEach((c) => c && (c.style.opacity = "0"));
        ringRefs.current[si]?.forEach((r) => r && (r.style.opacity = "0"));
      });
      if (cursorRef.current) cursorRef.current.style.opacity = "0";
      barRefs.current.forEach((b) => b && (b.style.transform = "scaleX(0)"));
      return;
    }
    paint(clock.current);
    if (!visible || paused) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Cap the step so a backgrounded tab does not jump the tour forward.
      clock.current = (clock.current + Math.min(now - last, 64) * speed) % total;
      last = now;
      paint(clock.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, paused, reduced, paint, total, scenes, speed]);

  const seek = (i: number) => {
    if (reduced) {
      setActiveStep(i);
      setActiveScene(steps[i].scene ?? 0);
      return;
    }
    clock.current = stepStarts[i];
    paint(clock.current);
  };

  const scene = scenes[activeScene];
  const step = steps[activeStep];

  const frame = (
    <div className={styles.window}>
      <div className={styles.chrome} aria-hidden="true">
        <span className={styles.dots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.address}>
          <span className={styles.lock} />
          akela{scene.path}
        </span>
        <span className={styles.chromeEnd} />
      </div>
      <div
        ref={frameRef}
        className={styles.frame}
        style={{ aspectRatio: String(frameAspect) }}
        role="img"
        aria-label={`${label}: ${scene.alt}`}
      >
        {scenes.map((s, si) => {
          const sp = s.space ?? { w: s.width, h: s.height };
          const pl = placement(s, frameAspect);
          return (
            <div
              key={s.src}
              className={styles.scene}
              style={{ opacity: si === activeScene ? 1 : 0, background: s.bg ?? "#fff" }}
              aria-hidden="true"
            >
              <div
                ref={(el) => {
                  camRefs.current[si] = el;
                }}
                className={styles.cam}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={s.src}
                  alt=""
                  draggable={false}
                  loading={si === 0 ? "eager" : "lazy"}
                  style={{
                    left: `${pl.ox * 100}%`,
                    top: `${pl.oy * 100}%`,
                    width: `${pl.iw * 100}%`,
                    height: `${pl.ih * 100}%`,
                  }}
                />
                {(s.covers ?? []).map((c, ci) => (
                  <div
                    key={ci}
                    ref={(el) => {
                      (coverRefs.current[si] ??= [])[ci] = el;
                    }}
                    className={styles.cover}
                    style={{
                      left: `${(pl.ox + (c.x / sp.w) * pl.iw) * 100}%`,
                      top: `${(pl.oy + (c.y / sp.h) * pl.ih) * 100}%`,
                      width: `${(c.w / sp.w) * pl.iw * 100}%`,
                      height: `${(c.h / sp.h) * pl.ih * 100}%`,
                      background: c.color,
                      borderRadius: c.radius,
                    }}
                  />
                ))}
                {(s.highlights ?? []).map((h, hi) => (
                  <div
                    key={`h${hi}`}
                    ref={(el) => {
                      (ringRefs.current[si] ??= [])[hi] = el;
                    }}
                    className={`${styles.ring} ${h.dim === false ? "" : styles.ringDim}`}
                    style={{
                      left: `${(pl.ox + (h.x / sp.w) * pl.iw) * 100}%`,
                      top: `${(pl.oy + (h.y / sp.h) * pl.ih) * 100}%`,
                      width: `${(h.w / sp.w) * pl.iw * 100}%`,
                      height: `${(h.h / sp.h) * pl.ih * 100}%`,
                      borderRadius: h.radius ?? 10,
                    }}
                  />
                ))}
              </div>
            </div>
          );
        })}
        <span ref={rippleRef} className={styles.ripple} aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={cursorRef} src="/home/cursor.png" alt="" className={styles.cursor} aria-hidden="true" />
      </div>
      {layout === "caption" && (
        <div className={styles.caption} key={activeStep} aria-live="polite">
          <span className={styles.captionNum}>{activeStep + 1}</span>
          {step.title}
        </div>
      )}
    </div>
  );

  if (layout === "caption") return <div className={styles.hero}>{frame}</div>;

  return (
    <div
      className={`${styles.tour} ${layout === "below" ? styles.below : styles.side} ${flip ? styles.flip : ""}`}
      style={{ "--n": steps.length, maxWidth, marginInline: maxWidth ? "auto" : undefined } as CSSProperties}
    >
      <ol className={styles.steps}>
        {steps.map((s, i) => (
          <li key={i}>
            <button
              type="button"
              className={`${styles.step} ${i === activeStep ? styles.stepActive : ""}`}
              onClick={() => seek(i)}
              aria-current={i === activeStep ? "step" : undefined}
            >
              <span className={styles.stepNum}>{String(i + 1).padStart(2, "0")}</span>
              <span className={styles.stepText}>
                <span className={styles.stepTitle}>{s.title}</span>
                {s.body && <span className={styles.stepBody}>{s.body}</span>}
              </span>
              <span className={styles.stepTrack} aria-hidden="true">
                <span
                  ref={(el) => {
                    barRefs.current[i] = el;
                  }}
                  className={styles.stepBar}
                />
              </span>
            </button>
          </li>
        ))}
      </ol>
      {frame}
    </div>
  );
}

/** One screenshot in the same browser window as a tour, with nothing animated. */
export function Screenshot({ src, alt, width, height, path }: { src: string; alt: string; width: number; height: number; path: string }) {
  return (
    <div className={styles.window}>
      <div className={styles.chrome} aria-hidden="true">
        <span className={styles.dots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.address}>
          <span className={styles.lock} />
          akela{path}
        </span>
        <span className={styles.chromeEnd} />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} width={width} height={height} className={styles.still} loading="lazy" />
    </div>
  );
}
