/**
 * Asset loader & offscreen tile segment builder for まるが丘の のりものガレージ.
 */

const SPRITE_NAMES = [
  'poko_idle', 'poko_run', 'poko_jump', 'poko_slide',
  'veh_car', 'veh_police', 'veh_fire', 'veh_shinkansen',
  'part_tires', 'part_magnet', 'part_spring', 'part_wing',
  'garage_house', 'treasure_chest',
  'zukan_police', 'zukan_fire', 'zukan_ambulance',
  'zukan_shinkansen', 'zukan_excavator', 'zukan_dump',
  'kurikoro_walk', 'kurikoro_squish',
  'neighbor_wave', 'neighbor_sign',
  'ground_grass', 'ground_dirt', 'platform_pad', 'bump_block',
  'pipe', 'coin', 'apple', 'strawberry', 'bell',
  'checkpoint', 'goal_arch', 'bush', 'apple_sign', 'strawberry_sign',
  'map_gate', 'stage_sign', 'stage_sign_cleared',
];

const BG_NAMES = [
  'bg_meadow_seamless',
  'garage_interior_bg',
];

function loadImage(src, retries = 3) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        if (left > 0) {
          setTimeout(() => attempt(left - 1), 150 * (retries - left + 1));
        } else {
          reject(new Error(`Failed to load ${src}`));
        }
      };
      img.src = left < retries ? `${src}?r=${retries - left}` : src;
    };
    attempt(retries);
  });
}

export class Assets {
  constructor() {
    this.sprites = {};
    this.bgs = {};
    this.segCache = new Map();
    this.loaded = false;
  }

  async loadAll(onProgress = () => {}) {
    const queue = [
      ...SPRITE_NAMES.map((name) => ({ kind: 'sprite', name, src: `./assets/sprites/${name}.png` })),
      ...BG_NAMES.map((name) => ({ kind: 'bg', name, src: `./assets/bg/${name}.png` })),
    ];
    const total = queue.length;
    let done = 0;
    let cursor = 0;
    const concurrency = 6;

    const worker = async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++];
        const img = await loadImage(item.src);
        if (item.kind === 'sprite') this.sprites[item.name] = img;
        else this.bgs[item.name] = img;
        done++;
        onProgress(done / total);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    this.loaded = true;
  }

  sprite(name) {
    return this.sprites[name];
  }

  bg(name) {
    return this.bgs[name];
  }

  getGrassSegment(segW, segH, tile = 80) {
    const w = Math.max(16, Math.round(segW));
    const h = Math.max(32, Math.round(segH));
    const key = `${w}x${h}_${tile}`;
    if (this.segCache.has(key)) return this.segCache.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    const gg = this.sprite('ground_grass');
    const gd = this.sprite('ground_dirt');
    const topH = Math.round(tile * 1.45);
    const scale = topH / gg.height;
    const gw = Math.round(gg.width * scale);

    if (h > Math.round(topH * 0.55)) {
      const dirtDraw = tile + 6;
      const srcPad = Math.round(gd.width * 0.08);
      const srcW = gd.width - srcPad * 2;
      const srcH = gd.height - srcPad * 2;
      const stepX = dirtDraw - 8;
      const stepY = dirtDraw - 8;
      let row = 0;
      for (let y = Math.round(topH * 0.58); y < h; y += stepY) {
        const offset = row % 2 === 1 ? Math.round(stepX / 2) : 0;
        for (let x = -offset; x < w; x += stepX) {
          ctx.drawImage(gd, srcPad, srcPad, srcW, srcH, x, y, dirtDraw, dirtDraw);
        }
        row++;
      }
    }

    if (w <= gw) {
      const half = Math.floor(w / 2);
      const srcHalfL = Math.round(half / scale);
      const srcHalfR = Math.round((w - half) / scale);
      ctx.drawImage(gg, 0, 0, srcHalfL, gg.height, 0, 0, half, topH);
      ctx.drawImage(gg, gg.width - srcHalfR, 0, srcHalfR, gg.height, half, 0, w - half, topH);
    } else {
      const capSrc = Math.round(gg.width * 0.28);
      const capDst = Math.round(capSrc * scale);
      const midSrcW = gg.width - capSrc * 2;
      const midDstW = Math.max(8, Math.round(midSrcW * scale));

      ctx.drawImage(gg, 0, 0, capSrc, gg.height, 0, 0, capDst, topH);
      let x = capDst;
      while (x < w - capDst) {
        const rem = (w - capDst) - x;
        if (rem >= midDstW) {
          ctx.drawImage(gg, capSrc, 0, midSrcW, gg.height, x, 0, midDstW, topH);
          x += midDstW - 2;
        } else {
          const partSrc = Math.max(1, Math.round(rem / scale));
          ctx.drawImage(gg, capSrc, 0, partSrc, gg.height, x, 0, rem, topH);
          x += rem;
        }
      }
      ctx.drawImage(gg, gg.width - capSrc, 0, capSrc, gg.height, w - capDst, 0, capDst, topH);
    }

    if (this.segCache.size > 80) this.segCache.clear();
    this.segCache.set(key, canvas);
    return canvas;
  }

  drawPipe(ctx, x, y, w, h) {
    const pipe = this.sprite('pipe');
    const lipSrcH = Math.round(pipe.height * 0.42);
    const bodySrcH = Math.max(4, pipe.height - lipSrcH - 6);
    const lipDstH = Math.round(w * (lipSrcH / pipe.width));
    const bodyDstH = Math.max(4, h - lipDstH + 8);
    ctx.drawImage(pipe, 0, lipSrcH, pipe.width, bodySrcH, x, y + lipDstH - 6, w, bodyDstH);
    ctx.drawImage(pipe, 0, 0, pipe.width, lipSrcH, x, y, w, lipDstH);
  }
}
