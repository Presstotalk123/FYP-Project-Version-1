"use client";

import { useEffect, useRef, useState } from "react";

/** True while the element is at least `threshold` visible. */
export function useInView<T extends Element>(threshold = 0.4) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, inView] as const;
}

/**
 * Milliseconds into a loop of `length`, ticking every `step` ms while `running`.
 * Holds its place while paused, so a tour resumes where it left off. `speed`
 * scales how far each tick moves the clock.
 */
export function useLoopClock(running: boolean, length: number, step = 100, speed = 1) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setT((v) => (v + step * speed) % length), step);
    return () => clearInterval(id);
  }, [running, length, step, speed]);
  return t;
}
