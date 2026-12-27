/**
 * Finds walking routes across a page that keep off its text where possible.
 *
 * Text is rough ground rather than a wall: the cost of a step grows with how
 * much of the walker's body would cover text, so a route runs through margins
 * and gaps, and crosses a paragraph only when going round is much longer.
 */
export interface Point {
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const CELL = 12;
const ROUGH = 9; // extra cost per step when the body is entirely over text
// The walker's body relative to its feet.
const BODY = { left: -22, right: 22, top: -52, bottom: 4 };

/** Every line of text and every picture on the page, relative to `origin`. */
export function readObstacles(origin: Element): Box[] {
  const base = origin.getBoundingClientRect();
  const boxes: Box[] = [];
  const add = (r: DOMRect) => {
    if (r.width < 2 || r.height < 2) return;
    boxes.push({ left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top });
  };
  const range = document.createRange();
  for (const root of document.querySelectorAll('header, main, footer')) {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.nodeValue?.trim()) continue;
      range.selectNodeContents(texts.currentNode);
      for (const r of range.getClientRects()) add(r);
    }
    for (const el of root.querySelectorAll('img, svg, video, iframe, pre, button')) add(el.getBoundingClientRect());
  }
  return boxes;
}

/** A patch of the page as a grid that knows how much text a walker would cover. */
export class Ground {
  private cols: number;
  private rows: number;
  private sums: Float64Array; // summed-area table of text cells

  /** `area` is the patch to map; the walker's feet stay inside `walkable`. */
  constructor(boxes: Box[], private area: Box, private walkable: Box) {
    this.cols = Math.max(1, Math.ceil((area.right - area.left) / CELL));
    this.rows = Math.max(1, Math.ceil((area.bottom - area.top) / CELL));
    const { cols, rows } = this;
    const filled = new Uint8Array(cols * rows);
    for (const b of boxes) {
      const c0 = Math.max(0, Math.round((b.left - area.left) / CELL));
      const c1 = Math.min(cols, Math.round((b.right - area.left) / CELL));
      const r0 = Math.max(0, Math.round((b.top - area.top) / CELL));
      const r1 = Math.min(rows, Math.round((b.bottom - area.top) / CELL));
      for (let r = r0; r < r1; r++) if (c1 > c0) filled.fill(1, r * cols + c0, r * cols + c1);
    }
    this.sums = new Float64Array((cols + 1) * (rows + 1));
    for (let r = 0; r < rows; r++) {
      let line = 0;
      for (let c = 0; c < cols; c++) {
        line += filled[r * cols + c];
        this.sums[(r + 1) * (cols + 1) + c + 1] = this.sums[r * (cols + 1) + c + 1] + line;
      }
    }
  }

  /** The share of the walker's body, 0 to 1, that covers text with its feet at a point. */
  covered(p: Point) {
    const col = (x: number) => Math.min(this.cols, Math.max(0, Math.round((x - this.area.left) / CELL)));
    const row = (y: number) => Math.min(this.rows, Math.max(0, Math.round((y - this.area.top) / CELL)));
    const [c0, c1] = [col(p.x + BODY.left), col(p.x + BODY.right)];
    const [r0, r1] = [row(p.y + BODY.top), row(p.y + BODY.bottom)];
    const size = (c1 - c0) * (r1 - r0);
    if (size <= 0) return 0;
    const at = (c: number, r: number) => this.sums[r * (this.cols + 1) + c];
    return (at(c1, r1) - at(c0, r1) - at(c1, r0) + at(c0, r0)) / size;
  }

  /** The cheapest route between two points, as the corners to walk through. */
  route(from: Point, to: Point): Point[] {
    const { cols, rows, area, walkable } = this;
    const cell = (p: Point) =>
      Math.min(rows - 1, Math.max(0, Math.floor((p.y - area.top) / CELL))) * cols +
      Math.min(cols - 1, Math.max(0, Math.floor((p.x - area.left) / CELL)));
    const point = (i: number): Point => ({
      x: area.left + ((i % cols) + 0.5) * CELL,
      y: area.top + (Math.floor(i / cols) + 0.5) * CELL,
    });
    const start = cell(from);
    const goal = cell(to);
    const [gc, gr] = [goal % cols, Math.floor(goal / cols)];
    const ahead = (i: number) => {
      const dx = Math.abs((i % cols) - gc);
      const dy = Math.abs(Math.floor(i / cols) - gr);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };

    // A* over the grid.
    const cost = new Float64Array(cols * rows).fill(Infinity);
    const came = new Int32Array(cols * rows).fill(-1);
    const done = new Uint8Array(cols * rows);
    const open = new Heap();
    cost[start] = 0;
    open.push(start, ahead(start));
    while (open.size) {
      const i = open.pop();
      if (i === goal) break;
      if (done[i]) continue;
      done[i] = 1;
      const [c, r] = [i % cols, Math.floor(i / cols)];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const [nc, nr] = [c + dc, r + dr];
          if ((!dc && !dr) || nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const n = nr * cols + nc;
          if (done[n]) continue;
          const p = point(n);
          const inside = p.x >= walkable.left && p.x <= walkable.right && p.y >= walkable.top && p.y <= walkable.bottom;
          if (!inside && n !== goal) continue;
          const next = cost[i] + (dc && dr ? Math.SQRT2 : 1) * (1 + ROUGH * this.covered(p));
          if (next >= cost[n]) continue;
          cost[n] = next;
          came[n] = i;
          open.push(n, next + ahead(n));
        }
      }
    }

    const path = [to];
    for (let i = came[goal]; i !== -1 && i !== start; i = came[i]) path.push(point(i));
    path.push(from);
    return this.straighten(path.reverse()).slice(1);
  }

  /** The cost of walking straight between two points, in px. */
  private walk(a: Point, b: Point) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(length / CELL));
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      sum += 1 + ROUGH * this.covered({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return (sum / steps) * length;
  }

  /** Drops the grid's zigzags wherever a straight line costs no more. */
  private straighten(path: Point[]) {
    const corners = path.filter((p, i) => {
      const [a, b] = [path[i - 1], path[i + 1]];
      return !a || !b || Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 0.01;
    });
    const total = [0];
    for (let i = 1; i < corners.length; i++) total.push(total[i - 1] + this.walk(corners[i - 1], corners[i]));
    const out = [corners[0]];
    for (let i = 0; i < corners.length - 1; ) {
      let j = corners.length - 1;
      while (j > i + 1 && this.walk(corners[i], corners[j]) > (total[j] - total[i]) * 1.03 + 4) j--;
      out.push(corners[j]);
      i = j;
    }
    return out;
  }
}

/** A minimal binary heap of numbered items, lowest priority first. */
class Heap {
  private items: number[] = [];
  private ranks: number[] = [];

  get size() {
    return this.items.length;
  }

  push(item: number, rank: number) {
    let i = this.items.length;
    this.items.push(item);
    this.ranks.push(rank);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.ranks[up] <= this.ranks[i]) break;
      this.swap(i, up);
      i = up;
    }
  }

  pop() {
    const top = this.items[0];
    const item = this.items.pop()!;
    const rank = this.ranks.pop()!;
    if (this.items.length) {
      this.items[0] = item;
      this.ranks[0] = rank;
      for (let i = 0; ; ) {
        let low = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < this.items.length && this.ranks[child] < this.ranks[low]) low = child;
        }
        if (low === i) break;
        this.swap(i, low);
        i = low;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.ranks[a], this.ranks[b]] = [this.ranks[b], this.ranks[a]];
  }
}
