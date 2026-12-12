// PixelWipe
// ---------
// A block-based scene transition. Blocks appear in a diagonal ordered sweep
// until the screen is covered, the view switches underneath, then the blocks
// clear in the same order. This is deliberately not a blur or a fade.

const COLS = 64;
const ROWS = 36;

function hash(x, y) {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class PixelWipe {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.running = false;
    this.order = [];
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        this.order.push({
          x,
          y,
          t: (x / COLS) * 0.55 + (y / ROWS) * 0.35 + hash(x, y) * 0.22,
        });
      }
    }
  }

  _draw(progress) {
    const { ctx, canvas } = this;
    const w = canvas.width / COLS;
    const h = canvas.height / ROWS;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (progress <= 0) return;
    for (const block of this.order) {
      if (block.t > progress) continue;
      ctx.fillStyle = block.t < 0.45 ? '#07060a' : '#0d0a13';
      ctx.fillRect(
        Math.floor(block.x * w),
        Math.floor(block.y * h),
        Math.ceil(w),
        Math.ceil(h)
      );
    }
  }

  play(midpoint, duration = 620) {
    if (this.running) return Promise.resolve();
    this.running = true;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      try {
        midpoint();
      } finally {
        this.running = false;
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const started = performance.now();
      let switched = false;

      const step = (now) => {
        const k = Math.min(1, (now - started) / duration);
        let progress;
        if (k < 0.5) {
          progress = k / 0.5;
          this._draw(progress);
        } else {
          if (!switched) {
            switched = true;
            try {
              midpoint();
            } catch (error) {
              console.error(error);
            }
          }
          progress = 1 - (k - 0.5) / 0.5;
          this._draw(progress);
        }
        if (k < 1) {
          requestAnimationFrame(step);
        } else {
          this._draw(0);
          this.running = false;
          resolve();
        }
      };

      requestAnimationFrame(step);
    });
  }
}
