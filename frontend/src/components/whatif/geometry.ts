export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const centre = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Where the ray from the box centre toward ``toward`` leaves the box. */
export function boxExit(b: Box, toward: Point): Point {
  const c = centre(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const t = Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** A point ``dist`` along the segment a→b, then ``side`` to its left. */
export function along(a: Point, b: Point, dist: number, side = 0): Point {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  return { x: a.x + ux * dist - uy * side, y: a.y + uy * dist + ux * side };
}

/** A smooth cubic between two points whose tangents follow the dominant axis. */
export function curve(a: Point, b: Point): string {
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  if (horizontal) {
    const dx = Math.max(30, Math.abs(b.x - a.x) * 0.5) * (Math.sign(b.x - a.x) || 1);
    return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
  }
  const dy = Math.max(30, Math.abs(b.y - a.y) * 0.5) * (Math.sign(b.y - a.y) || 1);
  return `M ${a.x} ${a.y} C ${a.x} ${a.y + dy}, ${b.x} ${b.y - dy}, ${b.x} ${b.y}`;
}

/** The midpoint of each side of a DOM rect, relative to an origin rect. */
export function sides(r: DOMRect, origin: DOMRect) {
  const x = r.left - origin.left;
  const y = r.top - origin.top;
  return {
    left: { x, y: y + r.height / 2 },
    right: { x: x + r.width, y: y + r.height / 2 },
    top: { x: x + r.width / 2, y },
    bottom: { x: x + r.width / 2, y: y + r.height },
  };
}

/** The pair of facing sides between two rects: left/right when they sit side
 *  by side, top/bottom when stacked (the phone layout). */
export function facing(a: DOMRect, b: DOMRect, origin: DOMRect): [Point, Point] {
  const sa = sides(a, origin);
  const sb = sides(b, origin);
  const stacked = a.bottom <= b.top || b.bottom <= a.top;
  const sideBySide = a.right <= b.left || b.right <= a.left;
  if (sideBySide || !stacked) {
    return a.left <= b.left ? [sa.right, sb.left] : [sa.left, sb.right];
  }
  return a.top <= b.top ? [sa.bottom, sb.top] : [sa.top, sb.bottom];
}
