/**
 * Core game engine for まるが丘の のりものガレージ！
 * Polished from zero-instruction 3-year-old usability testing:
 *  - Every Golden Treasure Chest is guarded by an intuitive zero-text visual gimmick
 *    (Golden-Key Kurikoro, 3 Glowing Star Switches, 3 Linked Star Blocks, or Upgraded Sky Island)
 *  - Clear affordable vs locked Garage cards with target-vehicle silhouettes + Walk mode toggle
 *  - Visual double-jump indicator (⏫), easy wing glide (vy > 20), rock-solid vehicle ram hitbox
 *  - Tappable Zukan badge (with NEW pulse) + musical toy-like encyclopedia cards + interactive Map
 */

import { TILE, GROUND, buildStage1, buildStage2, GARAGE_PARTS, ZUKAN_CARDS } from './stages.js';

export const CANVAS_W = 1280;
export const CANVAS_H = 720;

const SAVE_KEY = 'marugaoka_save_v2';
const INK = '#3a281c';
const CREAM = 'rgba(255, 250, 238, 0.95)';

const BASE_RUN_SPEED = 365;
const VEHICLE_RUN_SPEED = 435;
const ACCEL_GROUND = 2650;
const ACCEL_AIR = 1850;
const FRICTION_GROUND = 2400;
const GRAVITY = 2120;
const MAX_FALL = 1120;
const JUMP_VEL = -990;
const DOUBLE_JUMP_VEL = -950;
const SPRING_JUMP_VEL = -1240;
const SPRING_SOFT_VEL = -1060;
const BELL_JUMP_VEL = -1180;
const BELL_FORWARD_VEL = 500;
const STOMP_BOUNCE_VEL = -660;
const COYOTE_TIME = 0.15;
const JUMP_BUFFER_TIME = 0.15;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export class Game {
  constructor(canvas, assets, sound, uiHooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets;
    this.sound = sound;
    this.ui = uiHooks;

    this.time = 0;
    this.scene = 'title';
    this.zukanReturnScene = 'map';
    this.save = this.loadSave();

    this.transition = null;
    this.particles = [];
    this.popups = [];
    this.hudCoinPulse = 0;

    this.input = {
      left: false,
      right: false,
      down: false,
      jumpHeld: false,
      jumpJustPressed: false,
      downJustPressed: false,
    };

    this.titlePokoX = 120;
    this.mapState = null;
    this.stage = null;
    this.garageState = null;
    this.zukanState = null;
    this.hitStop = 0;
    this.resting = null;

    this.syncUiChrome();
  }

  loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          coins: Number(parsed.coins) || 0,
          cleared: Array.isArray(parsed.cleared) ? parsed.cleared : [],
          ownedParts: Array.isArray(parsed.ownedParts) ? parsed.ownedParts : [],
          equippedVehicle: parsed.equippedVehicle || 'foot',
          zukan: Array.isArray(parsed.zukan) ? parsed.zukan : [],
          unseenZukan: Boolean(parsed.unseenZukan),
          gateOpened: Boolean(parsed.gateOpened),
          wonderSeeds: Array.isArray(parsed.wonderSeeds) ? parsed.wonderSeeds : [],
          topGoals: Array.isArray(parsed.topGoals) ? parsed.topGoals : [],
          restMinutes: [0, 10, 15].includes(parsed.restMinutes) ? parsed.restMinutes : 0,
          restStartedAt: Number(parsed.restStartedAt) || null,
        };
      }
    } catch {}
    return {
      coins: 0,
      cleared: [],
      ownedParts: [],
      equippedVehicle: 'foot',
      zukan: [],
      unseenZukan: false,
      gateOpened: false,
      wonderSeeds: [],
      topGoals: [],
      restMinutes: 0,
      restStartedAt: null,
    };
  }

  persistSave() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {}
  }

  resetSave() {
    this.save = {
      coins: 0,
      cleared: [],
      ownedParts: [],
      equippedVehicle: 'foot',
      zukan: [],
      unseenZukan: false,
      gateOpened: false,
      wonderSeeds: [],
      topGoals: [],
      restMinutes: 0,
      restStartedAt: null,
    };
    this.resting = null;
    this.persistSave();
    this.spawnBurst(CANVAS_W / 2, CANVAS_H / 2, '#ffcc42', 18);
    this.sound.playPickup();
  }

  hasPart(partId) {
    return this.save.ownedParts.includes(partId);
  }

  activeVehicle() {
    const wf = this._wonderForm();
    if (wf) return wf;
    if (this.scene === 'stage' && this.stage?.ride) return this.stage.ride;
    return this.save.equippedVehicle || 'foot';
  }

  _footHalfWidth() {
    if (this._wonderForm()) return 68;
    return this.activeVehicle() !== 'foot' ? 48 : 21;
  }

  vehicleIs(id) {
    return this.activeVehicle() === id;
  }

  // Wonder turns the player into one giant vehicle. The ride art already
  // includes Poko, so the walking body is not drawn on top of it.
  _wonderForm() {
    if (this.scene !== 'stage' || !this.stage?.wonder?.active) return null;
    return this.stage.data.wonderKind === 'turbo_slide' ? 'shinkansen' : 'police';
  }

  cycleRest() {
    const order = [0, 10, 15];
    const i = Math.max(0, order.indexOf(this.save.restMinutes));
    this.save.restMinutes = order[(i + 1) % order.length];
    this.save.restStartedAt = null;
    this.persistSave();
    if (this.save.restMinutes === 10) this.sound.speak('じゅっぷん', true);
    else if (this.save.restMinutes === 15) this.sound.speak('じゅうごふん', true);
    else this.sound.speak('タイマーなし', true);
  }

  _checkRest() {
    if (this.resting || !this.save.restMinutes || !this.save.restStartedAt) return;
    if (this.scene === 'title') return;
    if (Date.now() - this.save.restStartedAt >= this.save.restMinutes * 60 * 1000) {
      this.resting = { t: 0 };
      this.save.restStartedAt = null;
      this.persistSave();
      this.sound.stopBgm();
      this.sound.speak('たのしかったね、またあそぼうね', true);
      this.syncUiChrome();
    }
  }

  startTransition(onMid) {
    if (this.transition) return;
    this.transition = { phase: 'out', t: 0, dur: 0.28, onMid };
  }

  syncUiChrome() {
    const resting = Boolean(this.resting);
    const showControls = !resting && (this.scene === 'stage' || this.scene === 'map');
    const showMapBtn = !resting && (this.scene === 'stage' || this.scene === 'garage' || this.scene === 'zukan');
    const showZukanBtn = !resting && (this.scene === 'map' || this.scene === 'garage');
    const showResetBtn = !resting && this.scene === 'title';
    this.ui.setControlsVisible(showControls);
    this.ui.setMapBtnVisible(showMapBtn, this.scene === 'stage');
    this.ui.setZukanBtnVisible(showZukanBtn);
    this.ui.setResetBtnVisible(showResetBtn);
    this.ui.setRestBtnVisible?.(showResetBtn, this.save.restMinutes);
    this.ui.setDownHint(false);
    this.ui.setEnterMode(false);
    this.ui.setDoubleJumpReady(false);
  }

  // ---------------- Scene Initializers ----------------

  enterMap(fromScene = null) {
    this.scene = 'map';
    this.particles = [];
    this.popups = [];
    if (this.save.restMinutes && !this.save.restStartedAt && !this.resting) {
      this.save.restStartedAt = Date.now();
      this.persistSave();
    }
    const cleared1 = this.save.cleared.includes(1);
    const shouldAnimateGate = cleared1 && !this.save.gateOpened;

    let startX = 148;
    if (fromScene === 1) startX = 318;
    else if (fromScene === 2) startX = 960;
    else if (fromScene === 'garage') startX = 590;
    else if (cleared1) startX = 430;

    // Showcase spots placed cleanly across the meadow with zero overlap behind Garage/spawn/signs
    const showcaseLayout = [
      { x: 100, y: 548 },
      { x: 392, y: 548 },
      { x: 878, y: 548 },
      { x: 964, y: 548 },
      { x: 1172, y: 548 },
      { x: 472, y: 548 },
    ];

    this.mapState = {
      pokoX: startX,
      facing: 1,
      walking: false,
      hopTimer: 0,
      autoTarget: null,
      gateClosed: !cleared1 || shouldAnimateGate,
      gateAnim: shouldAnimateGate ? { t: 0, active: true } : null,
      spots: [
        { id: 'stage1', x: 245, label: '1', type: 'stage', stageId: 1, locked: false },
        { id: 'garage', x: 675, label: 'ガレージ', type: 'garage', locked: !cleared1 },
        { id: 'stage2', x: 1065, label: '2', type: 'stage', stageId: 2, locked: !cleared1 },
      ],
      showcaseLayout,
      showcaseHop: {},
      nearSpot: null,
    };

    this.sound.startBgm('field');
    this.syncUiChrome();
  }

  enterGarage() {
    this.scene = 'garage';
    this.particles = [];
    this.popups = [];
    this.garageState = {
      paying: null,
      transformAnim: 0,
      honkBounce: 0,
      banner: null,
      message: null,
      nameRead: null,
    };
    this.sound.startBgm('shop');
    this.sound.speak('のりものガレージ');
    this.syncUiChrome();
  }

  enterZukan(returnScene = 'map') {
    this.zukanReturnScene = returnScene;
    this.scene = 'zukan';
    this.save.unseenZukan = false;
    this.persistSave();
    this.particles = [];
    this.popups = [];
    this.zukanState = {
      activeCardId: null,
      activeTimer: 0,
      lockedHint: null, // { stage, timer }
    };
    this.sound.startBgm('shop');
    this.sound.speak('のりものずかん');
    this.syncUiChrome();
  }

  enterStage(stageId) {
    const data = stageId === 2 ? buildStage2() : buildStage1();
    this.scene = 'stage';
    this.particles = [];
    this.popups = [];

    const spawnPxX = data.spawn.x * TILE + TILE * 0.5;
    const spawnPxY = (data.spawn.y + 1) * TILE;

    this.stage = {
      data,
      camX: 0,
      camY: 0.5,
      camAnchor: 8,
      ride: null,
      waterT: 0,
      sirenT: 0,
      dashT: 0,
      introTimer: 2.2,
      cardPopup: null, // { card, t, dur, pauseLeft }
      flyingOrbs: [],  // { kind:'key'|'star', sx, sy, tx, ty, t, dur, chestId, onArrive }
      poko: {
        x: spawnPxX,
        y: spawnPxY,
        vx: 0,
        vy: 0,
        w: 48,
        h: 102,
        facing: 1,
        onGround: false,
        coyote: 0,
        jumpBuf: 0,
        airJumpsLeft: 0,
        ridingMp: null,
        gliding: false,
        squashX: 1,
        squashY: 1,
        invuln: 0,
        sliding: false,
        slideGrace: 0,
        bellLaunch: false,
        hasItem: false,
        safeX: spawnPxX,
        safeY: spawnPxY,
        bubble: null,
        warp: null,
      },
      coins: data.coins.map(([gx, gy], idx) => ({
        id: idx,
        x: gx * TILE + TILE * 0.5,
        y: gy * TILE + TILE * 0.5,
        collected: false,
        bobPhase: idx * 0.45,
        magnetized: false,
      })),
      chests: data.chests.map((c) => {
        const locked = c.lockType === 'key_enemy' || c.lockType === 'switches' || c.lockType === 'blocks';
        const totalSteps =
          c.lockType === 'switches' ? c.switches.length :
          c.lockType === 'blocks' ? c.blockCoords.length :
          c.lockType === 'key_enemy' ? 1 : 0;
        return {
          ...c,
          xPx: c.x * TILE + TILE * 0.5,
          yPx: (c.y + 1) * TILE,
          locked,
          opened: false,
          progress: 0,
          totalSteps,
          shakeTimer: 0,
          hintTimer: 0,
          unlockBurst: 0,
          switches: (c.switches || []).map((sw, idx) => ({
            idx,
            x: sw.x,
            y: sw.y,
            xPx: sw.x * TILE + TILE * 0.5,
            yPx: sw.y * TILE + TILE * 0.5,
            hit: false,
          })),
        };
      }),
      enemies: data.enemies.map((e, idx) => {
        const kind = e.kind || 'walk';
        const spd = kind === 'fast' ? 145 : 88;
        return {
          id: idx,
          kind,
          x: e.x * TILE + TILE * 0.5,
          y: (e.y + 1) * TILE,
          groundY: (e.y + 1) * TILE,
          vx: -spd,
          patrolMin: e.patrolMin * TILE,
          patrolMax: e.patrolMax * TILE,
          dropsCoin: Boolean(e.dropsCoin),
          carriesKeyFor: e.carriesKeyFor || null,
          keyDropped: false,
          alive: true,
          squishTimer: 0,
          blownAway: false,
          vy: 0,
          hopTimer: 0.45 + (idx % 3) * 0.35,
        };
      }),
      movingPlatforms: (data.movingPlatforms || []).map((mp, idx) => ({
        id: idx,
        baseX: mp.x * TILE,
        baseY: mp.y * TILE,
        xPx: mp.x * TILE,
        yPx: mp.y * TILE,
        dx: 0,
        dy: 0,
        wPx: mp.w * TILE,
        hPx: 28,
        rangeXPx: (mp.rangeX || 0) * TILE,
        rangeYPx: (mp.rangeY || 0) * TILE,
        speed: mp.speed || 1.5,
        phase: mp.phase || 0,
        wonderOnly: Boolean(mp.wonderOnly),
      })),
      crumbleBlocks: (data.crumbleBlocks || []).map((cb, idx) => ({
        id: idx,
        xPx: cb.x * TILE,
        yPx: cb.y * TILE,
        wPx: TILE,
        hPx: 34,
        state: 'idle', // 'idle' | 'shaking' | 'fallen'
        timer: 0,
        fallY: 0,
      })),
      springs: (data.springs || []).map((sp, idx) => ({
        id: idx,
        xPx: sp.x * TILE + TILE * 0.5,
        yPx: (sp.y + 1) * TILE,
        bounce: 0,
      })),
      wonderFlower: data.wonderFlower ? {
        xPx: data.wonderFlower.x * TILE + TILE * 0.5,
        yPx: (data.wonderFlower.y + 1) * TILE,
        taken: false,
      } : null,
      wonderSeed: data.wonderSeed ? {
        xPx: data.wonderSeed.x * TILE + TILE * 0.5,
        yPx: (data.wonderSeed.y + 1) * TILE,
        taken: false,
      } : null,
      wonder: { active: false, t: 0, flash: 0, endFlash: 0 },
      gotWonderSeed: false,
      fireworks: [],
      bumpBlocks: data.bumpBlocks.map((b) => ({ ...b, bounce: 0, hitForChest: false })),
      bells: data.bells.map((b) => ({
        ...b,
        xPx: b.x * TILE + TILE * 0.5,
        yPx: (b.y + 1) * TILE,
        ringTimer: 0,
      })),
      pickup: {
        ...data.pickup,
        xPx: data.pickup.x * TILE + TILE * 0.5,
        yPx: (data.pickup.y + 1) * TILE,
        taken: false,
      },
      checkpoint: {
        xPx: data.checkpoint.x * TILE + TILE * 0.5,
        yPx: (data.checkpoint.y + 1) * TILE,
        reached: false,
      },
      slideActive: false,
      slideWaveT: 0,
      goalSequence: null,
      onPipe: null,
      bgSegments: this._precomputeStageGeometry(data),
    };

    this.sound.startBgm('field');
    this.sound.speak(data.deliveryWord);
    this.syncUiChrome();
  }

  _precomputeStageGeometry(data) {
    const grid = data.grid;
    const rows = data.height;
    const cols = data.width;

    const groundSpans = [];
    let x = 0;
    while (x < cols) {
      if (grid[GROUND][x] === '#') {
        let x1 = x;
        while (x1 < cols && grid[GROUND][x1] === '#') x1++;
        groundSpans.push({ x0: x, x1 });
        x = x1;
      } else {
        x++;
      }
    }

    const colTop = new Map();
    for (let gx = 0; gx < cols; gx++) {
      let topY = null;
      for (let gy = 0; gy < GROUND; gy++) {
        if (grid[gy][gx] === '#') { topY = gy; break; }
      }
      if (topY !== null) {
        let continuous = true;
        for (let yy = topY; yy < GROUND; yy++) {
          if (grid[yy][gx] !== '#') continuous = false;
        }
        if (continuous) colTop.set(gx, topY);
      }
    }

    const terraces = [];
    const stairs = [];
    const sortedCols = [...colTop.keys()].sort((a, b) => a - b);
    let i = 0;
    while (i < sortedCols.length) {
      const gx0 = sortedCols[i];
      const ty = colTop.get(gx0);
      let j = i + 1;
      while (j < sortedCols.length && sortedCols[j] === sortedCols[j - 1] + 1 && colTop.get(sortedCols[j]) === ty) j++;
      const span = j - i;
      if (span >= 2) terraces.push({ x0: gx0, x1: gx0 + span, topY: ty });
      else stairs.push({ x: gx0, topY: ty });
      i = j;
    }

    const floaters = [];
    for (let gy = 0; gy < GROUND; gy++) {
      let gx = 0;
      while (gx < cols) {
        if (grid[gy][gx] === '#' && (gy + 1 < rows && grid[gy + 1][gx] !== '#')) {
          let gx1 = gx;
          while (gx1 < cols && grid[gy][gx1] === '#' && (gy + 1 < rows && grid[gy + 1][gx1] !== '#')) gx1++;
          floaters.push({ x0: gx, x1: gx1, y: gy });
          gx = gx1;
        } else {
          gx++;
        }
      }
    }

    const floatingWalls = [];
    for (let gy = 0; gy < GROUND; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        if (grid[gy][gx] === '#' && !colTop.has(gx) && gy + 1 < rows && grid[gy + 1][gx] === '#') {
          floatingWalls.push({ x: gx, y: gy });
        }
      }
    }

    const pipes = [];
    const seen = new Set();
    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const key = `${gx},${gy}`;
        if (grid[gy][gx] === 'P' && !seen.has(key)) {
          let x1 = gx;
          while (x1 < cols && grid[gy][x1] === 'P') x1++;
          let y1 = gy;
          while (y1 < rows && Array.from({ length: x1 - gx }, (_, k) => grid[y1][gx + k] === 'P').every(Boolean)) y1++;
          for (let yy = gy; yy < y1; yy++) {
            for (let xx = gx; xx < x1; xx++) seen.add(`${xx},${yy}`);
          }
          pipes.push({ x: gx, y: gy, w: x1 - gx, h: y1 - gy });
        }
      }
    }

    return { groundSpans, terraces, stairs, floaters, floatingWalls, pipes };
  }

  // ---------------- Pointer / Tap Handling ----------------

  handleCanvasTap(cx, cy) {
    this.sound.unlock();
    if (this.transition) return;

    if (this.resting) {
      if (this.resting.t > 0.8) {
        this.resting = null;
        this.sound.playPickup();
        this.startTransition(() => {
          this.scene = 'title';
          this.syncUiChrome();
        });
      }
      return;
    }

    if (this.scene === 'title') {
      if (cx > 360 && cx < 920 && cy > 250 && cy < 660) {
        this.sound.playPickup();
        this.startTransition(() => this.enterMap());
      }
      return;
    }

    if (this.scene === 'map' && this.mapState) {
      if (this.mapState.gateAnim && this.mapState.gateAnim.active) return;

      // Top-left Zukan Chest Badge (x=212..354, y=18..86) -> opens Zukan directly!
      if (cx >= 208 && cx <= 362 && cy >= 14 && cy <= 92) {
        this.sound.playPickup();
        this.startTransition(() => this.enterZukan('map'));
        return;
      }

      // Main spots (Course 1, Garage, Course 2)
      for (const spot of this.mapState.spots) {
        if (Math.abs(cx - spot.x) < 110 && cy > 230 && cy < 620) {
          if (spot.locked) {
            this.sound.playNope();
            this.sound.speak('いちめんからだよ');
            this.spawnPopup(spot.x, 380, '1 からあそぼう！', '#3a281c');
            return;
          }
          this.mapState.autoTarget = spot;
          return;
        }
      }

      // Interactive mini showcase vehicles on the meadow!
      for (let idx = 0; idx < this.save.zukan.length; idx++) {
        const cid = this.save.zukan[idx];
        const pos = this.mapState.showcaseLayout[idx % this.mapState.showcaseLayout.length];
        if (Math.abs(cx - pos.x) < 52 && Math.abs(cy - (pos.y - 26)) < 48) {
          const card = ZUKAN_CARDS.find((z) => z.id === cid);
          if (card) {
            this.mapState.showcaseHop[cid] = 1.0;
            this.sound.playVehicleSound(card.soundKind);
            setTimeout(() => this.sound.speak(card.speech, true), 300);
            this.spawnBurst(pos.x, pos.y - 30, card.color, 10, 180);
          }
          return;
        }
      }
      return;
    }

    if (this.scene === 'garage' && this.garageState) {
      if (this.garageState.paying) return;
      // Left exit door
      if (cx < 225 && cy > 90 && cy < 670) {
        this.sound.playPipe();
        this.startTransition(() => this.enterMap('garage'));
        return;
      }
      // "Walk (Poko)" switch button under parked vehicle (when riding a vehicle)
      if (this.save.equippedVehicle !== 'foot' && cx >= 250 && cx <= 440 && cy >= 642 && cy <= 708) {
        this.save.equippedVehicle = 'foot';
        this.persistSave();
        this.garageState.honkBounce = 1.0;
        this.sound.playJump(false);
        this.sound.speak('ポコ');
        this.spawnBurst(345, 510, '#6fd966', 14, 210);
        return;
      }
      // Tap parked vehicle -> fun honk / siren + hop!
      if (cx >= 225 && cx <= 480 && cy >= 360 && cy <= 635) {
        this._honkParkedVehicle();
        return;
      }
      // 4 centered upgrade part cards (x = 605, 775, 945, 1115)
      for (const part of GARAGE_PARTS) {
        if (Math.abs(cx - part.x) < 78 && cy >= 285 && cy <= 640) {
          this._interactGaragePart(part);
          return;
        }
      }
      return;
    }

    if (this.scene === 'zukan' && this.zukanState) {
      if (cx < 210 && cy < 110) {
        this.sound.playPickup();
        this.startTransition(() => {
          if (this.zukanReturnScene === 'garage') this.enterGarage();
          else this.enterMap();
        });
        return;
      }
      const cols = 3;
      const cardW = 340;
      const cardH = 240;
      const gapX = 34;
      const gapY = 20;
      const startX = (CANVAS_W - (cols * cardW + (cols - 1) * gapX)) / 2;
      const startY = 110;
      for (let i = 0; i < ZUKAN_CARDS.length; i++) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const x0 = startX + c * (cardW + gapX);
        const y0 = startY + r * (cardH + gapY);
        if (cx >= x0 && cx <= x0 + cardW && cy >= y0 && cy <= y0 + cardH) {
          const card = ZUKAN_CARDS[i];
          const unlocked = this.save.zukan.includes(card.id);
          if (unlocked) {
            this.zukanState.activeCardId = card.id;
            this.zukanState.activeTimer = 1.9;
            this.zukanState.lockedHint = null;
            this.sound.playVehicleSound(card.soundKind);
            setTimeout(() => this.sound.speak(card.speech, true), 620);
            this.spawnBurst(x0 + cardW / 2, y0 + cardH / 2, card.color, 14, 220);
          } else {
            this.sound.playNope();
            this.sound.speak(`コース ${card.stage}の たからばこに あるよ`);
            this.zukanState.lockedHint = { stage: card.stage, timer: 2.2 };
          }
          return;
        }
      }
      return;
    }

    if (this.scene === 'stage' && this.stage) {
      if (this.stage.goalSequence && this.stage.goalSequence.readyToExit) {
        if (cx >= 655 && cx <= 925 && cy >= 272 && cy <= 358) {
          this._finishGoalAndExit();
        }
        return;
      }
      if (this.stage.onPipe) this._enterPipe(this.stage.onPipe);
    }
  }

  handleMapButton() {
    this.sound.unlock();
    if (this.transition || this.resting) return;
    if (this.scene === 'stage' || this.scene === 'garage' || this.scene === 'zukan') {
      const from = this.scene === 'garage' ? 'garage' : this.scene === 'stage' ? this.stage?.data.id : null;
      this.sound.playPickup();
      this.startTransition(() => this.enterMap(from));
    }
  }

  handleZukanButton() {
    this.sound.unlock();
    if (this.transition || this.resting) return;
    if (this.scene === 'map' || this.scene === 'garage') {
      this.sound.playPickup();
      const ret = this.scene;
      this.startTransition(() => this.enterZukan(ret));
    }
  }

  _honkParkedVehicle() {
    const g = this.garageState;
    if (!g) return;
    g.honkBounce = 1.0;
    const eq = this.save.equippedVehicle;
    const part = GARAGE_PARTS.find((p) => p.vehicleId === eq);
    if (part) {
      this.sound.playVehicleSound(part.soundKind);
      g.nameRead = { mora: part.mora, name: part.name, t: 0, delay: 0.34 };
      setTimeout(() => this.sound.speak(part.name, true), 340);
      this.spawnBurst(345, 510, '#ffcc42', 14, 240);
    } else {
      this.sound.playJump(false);
      this.sound.speak('ポコ');
      this.spawnBurst(345, 510, '#6fd966', 10, 180);
    }
  }

  _interactGaragePart(part) {
    const g = this.garageState;
    if (!g || g.paying) return;

    if (this.hasPart(part.id)) {
      this.save.equippedVehicle = part.vehicleId;
      this.persistSave();
      g.honkBounce = 1.0;
      g.nameRead = { mora: part.mora, name: part.name, t: 0, delay: 0.32 };
      this.sound.playVehicleSound(part.soundKind);
      setTimeout(() => this.sound.speak(part.name, true), 320);
      this.spawnBurst(345, 510, '#ffcc42', 18, 250);
      return;
    }

    if (this.save.coins >= part.price) {
      g.message = null;
      g.paying = {
        part,
        coinsLeft: part.price,
        paidSoFar: 0,
        landedCoins: 0,
        timer: 0.05,
        flyingCoins: [],
      };
    } else {
      const need = part.price - this.save.coins;
      this.sound.playNope();
      this.sound.speak(`あと ${need}まい`);
      g.message = {
        text: `あと ${need}まい！`,
        coinsNeeded: need,
        timer: 2.2,
        x: clamp(part.x, 640, 1080),
        y: 255,
      };
    }
  }

  // ---------------- Particles & Popups ----------------

  spawnBurst(x, y, color, count = 12, speed = 260) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        size: 5 + Math.random() * 7,
        color,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        star: i % 2 === 0,
      });
    }
  }

  spawnVehicleTrail(x, y, dir = 1) {
    const eq = this.activeVehicle();
    if (eq === 'shinkansen') {
      const colors = ['#ffe047', '#5eb8ff', '#ff82c4'];
      this.particles.push({
        x: x - dir * 40,
        y: y - 24 + (Math.random() - 0.5) * 18,
        vx: -dir * (120 + Math.random() * 80),
        vy: (Math.random() - 0.5) * 35,
        size: 6 + Math.random() * 5,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.38,
        maxLife: 0.38,
        star: true,
        noGravity: true,
      });
    } else if (eq === 'police') {
      const col = Math.floor(this.time * 12) % 2 === 0 ? '#3b82f6' : '#ff4d4f';
      this.particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 102,
        vx: -dir * 30,
        vy: -40,
        size: 5,
        color: col,
        life: 0.25,
        maxLife: 0.25,
        star: true,
        noGravity: true,
      });
    } else {
      this.spawnDust(x, y, dir);
    }
  }

  spawnDust(x, y, dir = 1) {
    this.particles.push({
      x: x - dir * 18 + (Math.random() - 0.5) * 8,
      y: y - 4,
      vx: -dir * (35 + Math.random() * 55),
      vy: -25 - Math.random() * 35,
      size: 6 + Math.random() * 6,
      color: 'rgba(255, 250, 238, 0.88)',
      life: 0.32,
      maxLife: 0.32,
      star: false,
      noGravity: true,
    });
  }

  spawnPopup(x, y, text, color = '#ff8c3a') {
    this.popups.push({ x, y, text, color, life: 1.05, maxLife: 1.05 });
  }

  // ---------------- Main Update Loop ----------------

  update(rawDt) {
    const dt = Math.min(rawDt, 0.05);
    this.time += dt;
    if (this.hudCoinPulse > 0) this.hudCoinPulse = Math.max(0, this.hudCoinPulse - dt * 4);

    if (this.transition) {
      this.transition.t += dt;
      if (this.transition.phase === 'out' && this.transition.t >= this.transition.dur) {
        const cb = this.transition.onMid;
        this.transition = { phase: 'in', t: 0, dur: 0.28, onMid: null };
        if (cb) cb();
      } else if (this.transition.phase === 'in' && this.transition.t >= this.transition.dur) {
        this.transition = null;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (!p.noGravity) p.vy += 650 * dt;
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y -= 40 * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._checkRest();
    if (this.resting) {
      this.resting.t += dt;
      if (this.resting.t > 1.2 && this.input.jumpJustPressed && !this.transition) {
        this.resting = null;
        this.startTransition(() => {
          this.scene = 'title';
          this.syncUiChrome();
        });
      }
      this.input.jumpJustPressed = false;
      this.input.downJustPressed = false;
      return;
    }

    if (this.hitStop > 0) {
      this.hitStop -= dt;
      if (this.input.jumpJustPressed && this.stage?.poko) {
        this.stage.poko.jumpBuf = JUMP_BUFFER_TIME;
      }
      this.input.jumpJustPressed = false;
      this.input.downJustPressed = false;
      return;
    }

    if (this.scene === 'title') this._updateTitle(dt);
    else if (this.scene === 'map') this._updateMap(dt);
    else if (this.scene === 'stage') this._updateStage(dt);
    else if (this.scene === 'garage') this._updateGarage(dt);
    else if (this.scene === 'zukan') this._updateZukan(dt);

    this.input.jumpJustPressed = false;
    this.input.downJustPressed = false;
  }

  _updateTitle(dt) {
    this.titlePokoX += (this.save.equippedVehicle === 'foot' ? 165 : 225) * dt;
    if (this.titlePokoX > CANVAS_W + 140) this.titlePokoX = -140;
    if (Math.random() < dt * 8) this.spawnVehicleTrail(this.titlePokoX, 588, 1);
    if (this.input.jumpJustPressed && !this.transition) {
      this.sound.unlock();
      this.sound.playPickup();
      this.startTransition(() => this.enterMap());
    }
  }

  _updateMap(dt) {
    const m = this.mapState;
    if (!m) return;

    if (m.hopTimer > 0) m.hopTimer = Math.max(0, m.hopTimer - dt * 3.4);
    for (const k of Object.keys(m.showcaseHop)) {
      if (m.showcaseHop[k] > 0) m.showcaseHop[k] = Math.max(0, m.showcaseHop[k] - dt * 3.6);
    }

    if (m.gateAnim && m.gateAnim.active) {
      m.gateAnim.t += dt;
      if (m.gateAnim.t > 0.6 && m.gateClosed) {
        m.gateClosed = false;
        this.save.gateOpened = true;
        this.persistSave();
        this.sound.playBell();
        this.spawnBurst(420, 515, '#ffcc42', 26, 360);
        this.spawnPopup(420, 430, 'ガレージひらいたよ！', '#ff8c3a');
      }
      if (m.gateAnim.t > 1.35) m.gateAnim.active = false;
      return;
    }

    const maxWalkX = m.gateClosed ? 345 : 1140;
    let move = 0;
    if (this.input.left) { move -= 1; m.autoTarget = null; }
    if (this.input.right) { move += 1; m.autoTarget = null; }

    if (m.autoTarget) {
      const diff = m.autoTarget.x - m.pokoX;
      if (Math.abs(diff) < 16) {
        const target = m.autoTarget;
        m.autoTarget = null;
        this._activateMapSpot(target);
        return;
      }
      move = Math.sign(diff);
    }

    if (move !== 0) {
      const spd = this.save.equippedVehicle === 'foot' ? 320 : 390;
      m.pokoX = clamp(m.pokoX + move * spd * dt, 95, maxWalkX);
      m.facing = move;
      m.walking = true;
      if (Math.random() < dt * 10) this.spawnVehicleTrail(m.pokoX, 560, move);
    } else {
      m.walking = false;
    }

    m.nearSpot = null;
    for (const spot of m.spots) {
      if (!spot.locked && Math.abs(m.pokoX - spot.x) < 82) {
        m.nearSpot = spot;
        break;
      }
    }
    this.ui.setEnterMode(Boolean(m.nearSpot), m.nearSpot?.type === 'garage' ? 'はいる' : 'あそぶ');

    if (this.input.jumpJustPressed && !this.transition) {
      if (m.nearSpot) {
        this._activateMapSpot(m.nearSpot);
      } else {
        // Fun responsive hop + vehicle honk even when pressing △ away from a sign!
        m.hopTimer = 1.0;
        const eq = this.save.equippedVehicle;
        const part = GARAGE_PARTS.find((p) => p.vehicleId === eq);
        if (part) this.sound.playVehicleSound(part.soundKind);
        else this.sound.playJump(false);
        this.spawnBurst(m.pokoX, 520, '#ffcc42', 8, 170);
      }
    }
  }

  _activateMapSpot(spot) {
    if (this.transition) return;
    if (spot.type === 'garage') {
      this.sound.playPickup();
      this.startTransition(() => this.enterGarage());
    } else if (spot.type === 'stage') {
      this.sound.playPickup();
      this.startTransition(() => this.enterStage(spot.stageId));
    }
  }

  _updateGarage(dt) {
    const g = this.garageState;
    if (!g) return;

    if (g.honkBounce > 0) g.honkBounce = Math.max(0, g.honkBounce - dt * 3.5);
    if (g.transformAnim > 0) g.transformAnim = Math.max(0, g.transformAnim - dt * 1.4);
    if (g.nameRead) {
      g.nameRead.t += dt;
      const doneAt = g.nameRead.delay + g.nameRead.mora.length * 0.22 + 0.45;
      if (g.nameRead.t > doneAt) g.nameRead = null;
    }
    if (g.banner) {
      g.banner.age = (g.banner.age || 0) + dt;
      g.banner.timer -= dt;
      if (g.banner.timer <= 0) g.banner = null;
    }
    if (g.message) {
      g.message.timer -= dt;
      if (g.message.timer <= 0) g.message = null;
    }

    if (g.paying) {
      const pay = g.paying;
      pay.timer -= dt;
      if (pay.coinsLeft > 0 && pay.timer <= 0) {
        pay.coinsLeft--;
        pay.paidSoFar++;
        pay.timer = 0.45;
        this.save.coins = Math.max(0, this.save.coins - 1);
        this.hudCoinPulse = 1;
        this.sound.playCoin();
        this.sound.speakCount(pay.paidSoFar);
        pay.flyingCoins.push({ sx: 110, sy: 52, tx: pay.part.x, ty: 425, t: 0, dur: 0.32 });
      }
      for (let i = pay.flyingCoins.length - 1; i >= 0; i--) {
        const fc = pay.flyingCoins[i];
        fc.t += dt;
        if (fc.t >= fc.dur) {
          pay.landedCoins++;
          this.spawnBurst(fc.tx, fc.ty, '#ffcc42', 8, 170);
          pay.flyingCoins.splice(i, 1);
        }
      }
      if (pay.coinsLeft === 0 && pay.flyingCoins.length === 0) {
        if (!this.save.ownedParts.includes(pay.part.id)) {
          this.save.ownedParts.push(pay.part.id);
        }
        this.save.equippedVehicle = pay.part.vehicleId;
        this.persistSave();
        g.transformAnim = 1.0;
        g.honkBounce = 1.0;
        g.banner = {
          partId: pay.part.id,
          title: `${pay.part.name} がったい！`,
          sub: pay.part.abilityShort,
          timer: 3.1,
          age: 0,
        };
        this.sound.playUpgradeTransform();
        setTimeout(() => {
          this.sound.playVehicleSound(pay.part.soundKind);
          setTimeout(() => this.sound.speak(`${pay.part.name}！ ${pay.part.abilityVoice}`, true), 360);
        }, 420);
        this.spawnBurst(345, 515, '#ffcc42', 32, 380);
        this.spawnBurst(345, 515, '#5eb8ff', 18, 280);
        g.paying = null;
      }
    }
  }

  _updateZukan(dt) {
    const z = this.zukanState;
    if (!z) return;
    if (z.activeTimer > 0) {
      z.activeTimer = Math.max(0, z.activeTimer - dt);
      if (z.activeTimer <= 0) z.activeCardId = null;
    }
    if (z.lockedHint) {
      z.lockedHint.timer -= dt;
      if (z.lockedHint.timer <= 0) z.lockedHint = null;
    }
  }

  // ---------------- Stage Physics & Gimmick Chests ----------------

  _isSolid(gx, gy) {
    const d = this.stage.data;
    if (gx < 0 || gx >= d.width) return true;
    if (gy < 0 || gy >= d.height) return false;
    const ch = d.grid[gy][gx];
    return ch === '#' || ch === 'P' || ch === 'K';
  }

  _getSlideSurfaceY(pxX) {
    const st = this.stage;
    if (!st.slideActive || !st.data.slides.length) return null;
    for (const s of st.data.slides) {
      const x0 = s.x0 * TILE;
      const x1 = s.x1 * TILE;
      if (pxX >= x0 && pxX <= x1) {
        const t = (pxX - x0) / (x1 - x0);
        return lerp(s.y0 * TILE, s.y1 * TILE, t);
      }
    }
    return null;
  }

  _spawnUnlockOrb(kind, sx, sy, chest) {
    this.stage.flyingOrbs.push({
      kind,
      sx,
      sy,
      tx: chest.xPx,
      ty: chest.yPx - 44,
      t: 0,
      dur: kind === 'key' ? 0.65 : 0.48,
      chestId: chest.id,
    });
  }

  _advanceChestProgress(chest) {
    if (!chest || !chest.locked) return;
    chest.progress = Math.min(chest.totalSteps, chest.progress + 1);
    chest.shakeTimer = 0.25;
    if (chest.progress >= chest.totalSteps) {
      chest.locked = false;
      chest.unlockBurst = 1.0;
      this.sound.playUnlockChest();
      this.spawnBurst(chest.xPx, chest.yPx - 42, '#ffe047', 26, 320);
      this.spawnPopup(chest.xPx, chest.yPx - 95, 'カチャッ！ひらいた！', '#ff8c3a');
    } else {
      this.spawnBurst(chest.xPx, chest.yPx - 42, '#ffcc42', 10, 180);
    }
  }

  _updateStage(dt) {
    const st = this.stage;
    const p = st.poko;

    if (st.introTimer > 0) st.introTimer = Math.max(0, st.introTimer - dt);
    if (st.slideActive) st.slideWaveT += dt;
    if (p.slideGrace > 0) p.slideGrace = Math.max(0, p.slideGrace - dt);

    // Update flying key / star orbs connecting gimmick causes to treasure chests!
    for (let i = st.flyingOrbs.length - 1; i >= 0; i--) {
      const orb = st.flyingOrbs[i];
      orb.t += dt;
      if (orb.t >= orb.dur) {
        const chest = st.chests.find((c) => c.id === orb.chestId);
        this._advanceChestProgress(chest);
        st.flyingOrbs.splice(i, 1);
      }
    }

    for (const ch of st.chests) {
      if (ch.shakeTimer > 0) ch.shakeTimer = Math.max(0, ch.shakeTimer - dt);
      if (ch.hintTimer > 0) ch.hintTimer = Math.max(0, ch.hintTimer - dt);
      if (ch.unlockBurst > 0) ch.unlockBurst = Math.max(0, ch.unlockBurst - dt * 2.2);
    }

    // Treasure card popup with short 0.65s joyful freeze so toddler doesn't walk into a pit while admiring!
    if (st.cardPopup) {
      st.cardPopup.t += dt;
      if (st.cardPopup.t >= st.cardPopup.dur) st.cardPopup = null;
      else if (st.cardPopup.t < 0.65) {
        this._updateStageCamera(dt);
        return;
      }
    }

    // Wonder flash & aurora clock
    if (st.wonder.active) {
      st.wonder.t += dt;
      this._updateWonderParade(dt);
    }
    if (st.wonder.flash > 0) st.wonder.flash = Math.max(0, st.wonder.flash - dt * 1.6);
    if (st.wonder.endFlash > 0) st.wonder.endFlash = Math.max(0, st.wonder.endFlash - dt * 1.8);

    // Update sky fireworks (used during Goal celebration!)
    for (let i = st.fireworks.length - 1; i >= 0; i--) {
      const fw = st.fireworks[i];
      fw.t += dt;
      if (fw.t >= fw.dur) st.fireworks.splice(i, 1);
    }

    // Update Moving Platforms (horizontal & vertical elevators)
    for (const mp of st.movingPlatforms) {
      if (mp.wonderOnly && !st.wonder.active) {
        mp.dx = 0; mp.dy = 0;
        continue;
      }
      const prevX = mp.xPx;
      const prevY = mp.yPx;
      const s = Math.sin(this.time * mp.speed + mp.phase);
      mp.xPx = mp.baseX + s * mp.rangeXPx;
      mp.yPx = mp.baseY + s * mp.rangeYPx;
      mp.dx = mp.xPx - prevX;
      mp.dy = mp.yPx - prevY;
    }

    // Update Crumble Blocks (shake -> drop -> respawn!)
    for (const cb of st.crumbleBlocks) {
      if (cb.state === 'shaking') {
        cb.timer -= dt;
        if (cb.timer <= 0) {
          cb.state = 'fallen';
          cb.timer = 2.8;
          cb.fallY = 0;
          this.spawnBurst(cb.xPx + cb.wPx / 2, cb.yPx + 16, '#d9a46c', 8, 160);
        }
      } else if (cb.state === 'fallen') {
        cb.fallY += 720 * dt;
        cb.timer -= dt;
        if (cb.timer <= 0) {
          cb.state = 'idle';
          cb.fallY = 0;
          this.spawnBurst(cb.xPx + cb.wPx / 2, cb.yPx + 16, '#ffe066', 6, 120);
        }
      }
    }

    for (const sp of st.springs) {
      if (sp.bounce > 0) sp.bounce = Math.max(0, sp.bounce - dt * 4.5);
    }

    // Goal Pole + Fireworks + Stamp Result Celebration!
    if (st.goalSequence) {
      const gs = st.goalSequence;
      gs.t += dt;
      const poleX = st.data.goal.poleX * TILE;
      const poleBotY = GROUND * TILE;
      const houseX = st.data.goal.houseX * TILE;

      if (gs.phase === 'slide') {
        const u = clamp(gs.t / 0.85, 0, 1);
        p.x = poleX - 24;
        p.y = lerp(gs.grabY, poleBotY, u);
        p.facing = 1;
        gs.flagY = lerp(st.data.goal.poleTopY * TILE + 26, poleBotY - 56, u);
        if (Math.random() < dt * 24) {
          this.spawnBurst(poleX, p.y - 40, '#ffe047', 1, 120);
        }
        if (u >= 1) {
          gs.phase = 'march';
          gs.phaseT = 0;
          gs.flagFlipped = true;
          p.vy = -520;
          p.onGround = false;
          this.sound.playPickup();
          this.spawnBurst(poleX, poleBotY - 40, '#4fb848', 22, 300);
          this._launchFirework(poleX - 180, 170, '#ff6b6b');
          this._launchFirework(houseX + 40, 140, '#ffcc42');
        }
      } else if (gs.phase === 'march') {
        gs.phaseT += dt;
        p.x = Math.min(houseX - 40, p.x + 250 * dt);
        p.vy += GRAVITY * dt;
        p.y = Math.min(poleBotY, p.y + p.vy * dt);
        if (p.y >= poleBotY) {
          p.y = poleBotY;
          p.vy = 0;
          p.onGround = true;
          if (p.x >= houseX - 44 && Math.floor(gs.phaseT * 4) % 2 === 0 && gs.phaseT < 1.2) {
            p.vy = -420;
            p.onGround = false;
          }
        }
        if (gs.fireworksLeft > 0) {
          gs.fwTimer -= dt;
          if (gs.fwTimer <= 0) {
            gs.fireworksLeft--;
            gs.fwTimer = 0.42;
            const colors = ['#ff5e5b', '#ffcc42', '#4fb848', '#38bdf8', '#f472b6'];
            const col = colors[gs.fireworksLeft % colors.length];
            this._launchFirework(
              st.camX * TILE + 220 + Math.random() * 840,
              110 + Math.random() * 170,
              col
            );
          }
        }
        if (gs.phaseT >= 1.25) {
          gs.phase = 'result';
          gs.resultT = 0;
          this.ui.setEnterMode(true, 'つぎへ');
        }
      } else if (gs.phase === 'result') {
        gs.resultT += dt;
        // Victory hop while result card celebrates
        p.vy += GRAVITY * dt;
        p.y = Math.min(poleBotY, p.y + p.vy * dt);
        if (p.y >= poleBotY) {
          p.y = poleBotY;
          p.vy = -340;
        }
        // Count up bonus coins joyfully!
        if (gs.bonusLeft > 0) {
          gs.bonusTimer -= dt;
          if (gs.bonusTimer <= 0) {
            gs.bonusLeft--;
            gs.bonusAwarded++;
            gs.bonusTimer = 0.45;
            this.save.coins += 1;
            this.hudCoinPulse = 1;
            this.persistSave();
            this.sound.playCoin();
            this.sound.speakCount(gs.bonusAwarded);
          }
        }
        // Periodic background fireworks!
        if (Math.random() < dt * 1.4) {
          const colors = ['#ff5e5b', '#ffcc42', '#4fb848', '#38bdf8', '#f472b6'];
          this._launchFirework(
            st.camX * TILE + 180 + Math.random() * 920,
            95 + Math.random() * 180,
            colors[Math.floor(Math.random() * colors.length)]
          );
        }
        if (gs.resultT > 0.65 && gs.bonusLeft === 0) {
          gs.readyToExit = true;
        }
        if (gs.readyToExit && this.input.jumpJustPressed && !this.transition) {
          this._finishGoalAndExit();
        }
      }

      // Smoothly frame both Goal Pole and Flower House during celebration!
      const goalCamX = clamp(st.data.goal.poleX - 5.2, 0, st.data.width - 16);
      st.camX = lerp(st.camX, goalCamX, Math.min(1, dt * 4.5));
      st.camY = lerp(st.camY, 0.35, Math.min(1, dt * 4.0));
      return;
    }

    // Paired Pipe Warp (Slide DOWN into entry pipe -> Slide UP out of real destination pipe!)
    if (p.warp) {
      p.warp.t += dt;
      if (p.warp.phase === 'in') {
        const u = clamp(p.warp.t / 0.36, 0, 1);
        p.x = lerp(p.x, p.warp.srcX, Math.min(1, dt * 16));
        p.y = lerp(p.warp.srcTopY, p.warp.srcTopY + 108, u);
        if (u >= 1) {
          // Teleport INSIDE the paired destination pipe & begin rising out!
          p.x = p.warp.destX;
          p.y = p.warp.destTopY + 108;
          p.vx = 0; p.vy = 0;
          // Snap camera immediately toward the destination pipe so emergence is framed cleanly!
          st.camX = clamp(p.x / TILE - 6.0, 0, st.data.width - 16);
          st.camY = p.warp.destTopY < 5.5 * TILE ? -0.8 : 0.5;
          st.camAnchor = p.warp.destTopY / TILE;
          p.warp = {
            phase: 'out',
            t: 0,
            pipeRimY: p.warp.destTopY,
            destX: p.warp.destX,
            destTopY: p.warp.destTopY,
          };
          this.sound.playPipe();
        }
      } else {
        const u = clamp(p.warp.t / 0.38, 0, 1);
        p.x = p.warp.destX;
        p.y = lerp(p.warp.destTopY + 108, p.warp.destTopY, u);
        if (u >= 1) {
          p.y = p.warp.destTopY;
          p.safeX = p.x;
          p.safeY = p.y;
          p.onGround = true;
          p.warp = null;
          this.sound.playPickup();
          this.spawnBurst(p.x, p.y - 30, '#6fd966', 16, 220);
        }
      }
      return;
    }

    // Bubble respawn
    if (p.bubble) {
      p.bubble.t += dt;
      const u = clamp(p.bubble.t / p.bubble.dur, 0, 1);
      const ease = 1 - Math.pow(1 - u, 3);
      p.x = lerp(p.bubble.sx, p.bubble.tx, ease);
      p.y = lerp(p.bubble.sy, p.bubble.ty - 36, ease) - Math.sin(u * Math.PI) * 90;
      if (u >= 1) {
        p.x = p.bubble.tx; p.y = p.bubble.ty;
        p.vx = 0; p.vy = 0;
        p.invuln = 1.4;
        p.bubble = null;
        this.sound.playPickup();
        this.spawnBurst(p.x, p.y - 50, '#ffffff', 16, 200);
      }
      this._updateStageCamera(dt);
      return;
    }

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);

    p.squashX = lerp(p.squashX, 1, Math.min(1, dt * 14));
    p.squashY = lerp(p.squashY, 1, Math.min(1, dt * 14));

    if (this.input.jumpJustPressed) p.jumpBuf = JUMP_BUFFER_TIME;
    else p.jumpBuf = Math.max(0, p.jumpBuf - dt);

    if (p.onGround) {
      p.coyote = COYOTE_TIME;
      p.airJumpsLeft = this.vehicleIs('fire') ? 1 : 0;
      p.gliding = false;
    } else {
      p.coyote = Math.max(0, p.coyote - dt);
    }

    // Visual double-jump indicator (⏫) on the Jump button whenever mid-air double jump is ready!
    this.ui.setDoubleJumpReady(!p.onGround && p.coyote <= 0 && p.airJumpsLeft > 0);

    const ride = this.activeVehicle();
    const wonderForm = this._wonderForm();
    const fastRide = ride === 'car' || ride === 'shinkansen' || ride === 'excavator' || ride === 'dump';
    const topRunSpeed =
      wonderForm === 'shinkansen' ? VEHICLE_RUN_SPEED * 1.24 :
      wonderForm === 'police' ? VEHICLE_RUN_SPEED * 1.05 :
      fastRide ? VEHICLE_RUN_SPEED : BASE_RUN_SPEED;

    const slideY = this._getSlideSurfaceY(p.x);
    if (slideY !== null && p.y >= slideY - 28 && p.vy >= -40) {
      p.sliding = true;
      p.slideGrace = 1.65;
      p.facing = 1;
      p.vx = Math.max(p.vx, wonderForm === 'shinkansen' ? 640 : 550);
      p.y = slideY;
      p.vy = 120;
      p.onGround = true;
      if (Math.random() < dt * 24) this.spawnBurst(p.x - 16, p.y - 8, '#ffe066', 1, 130);
      if (Math.random() < dt * 5) this.sound.playSlideTick();
    } else {
      if (p.sliding) p.sliding = false;

      let dir = 0;
      if (this.input.left) dir -= 1;
      if (this.input.right) dir += 1;

      if (dir !== 0) {
        p.facing = dir;
        const accel = p.onGround ? ACCEL_GROUND : ACCEL_AIR;
        const maxSpd = p.onGround ? topRunSpeed : Math.max(topRunSpeed, Math.abs(p.vx));
        p.vx += dir * accel * dt;
        p.vx = clamp(p.vx, -maxSpd, maxSpd);
        if (p.onGround && Math.random() < dt * 11) this.spawnVehicleTrail(p.x, p.y, dir);
      } else if (p.onGround) {
        const decel = FRICTION_GROUND * dt;
        if (Math.abs(p.vx) <= decel) p.vx = 0;
        else p.vx -= Math.sign(p.vx) * decel;
      } else {
        p.vx *= Math.pow(0.92, dt * 60);
      }
    }

    // Ground Jump OR Upgraded Spring Double-Jump!
    if (p.jumpBuf > 0 && p.coyote > 0) {
      const wasSliding = p.sliding;
      p.vy = wasSliding ? JUMP_VEL * 1.04 : JUMP_VEL;
      p.onGround = false;
      p.sliding = false;
      if (wasSliding) p.slideGrace = 1.2;
      p.coyote = 0;
      p.jumpBuf = 0;
      p.squashX = 0.84;
      p.squashY = 1.18;
      this.sound.playJump(false);
      this.spawnDust(p.x, p.y, p.facing);
    } else if (this.input.jumpJustPressed && !p.onGround && p.coyote <= 0 && p.airJumpsLeft > 0) {
      p.airJumpsLeft--;
      p.vy = DOUBLE_JUMP_VEL;
      p.bellLaunch = false;
      p.squashX = 0.8;
      p.squashY = 1.24;
      this.sound.playSpringJump();
      this.spawnBurst(p.x, p.y - 8, '#ffe047', 12, 220);
      this.spawnPopup(p.x, p.y - 80, 'ビヨーン！', '#ff8c3a');
    }

    // Shinkansen glide only while that train is the one you are riding.
    if (this.vehicleIs('shinkansen') && !p.onGround && this.input.jumpHeld && p.vy > 20) {
      if (!p.gliding) {
        p.gliding = true;
        this.sound.playRocketBoost();
      }
      p.vy = Math.min(p.vy, 130);
      if (Math.random() < dt * 28) this.spawnVehicleTrail(p.x, p.y, p.facing);
    } else {
      p.gliding = false;
    }

    if (!this.input.jumpHeld && !p.bellLaunch && p.vy < -320) {
      p.vy += GRAVITY * 1.05 * dt;
    }

    const steps = 3;
    const subDt = dt / steps;
    const wasOnGround = p.onGround;
    for (let s = 0; s < steps; s++) this._stepPokoPhysics(subDt);
    if (p.onGround) p.bellLaunch = false;
    if (!wasOnGround && p.onGround) {
      p.squashX = 1.16;
      p.squashY = 0.86;
      this.spawnDust(p.x, p.y, 1);
      this.spawnDust(p.x, p.y, -1);
    }

    // Safe respawn recording
    if (p.onGround && !p.sliding) {
      const gxL = Math.floor((p.x - 48) / TILE);
      const gxC = Math.floor(p.x / TILE);
      const gxR = Math.floor((p.x + 48) / TILE);
      const gyFoot = Math.floor((p.y + 4) / TILE);
      const solidUnder = this._isSolid(gxL, gyFoot) && this._isSolid(gxC, gyFoot) && this._isSolid(gxR, gyFoot);
      const nearEnemy = st.enemies.some((e) => e.alive && Math.abs(e.x - p.x) < 150 && Math.abs(e.y - p.y) < 100);
      if (solidUnder && !nearEnemy) {
        p.safeX = p.x;
        p.safeY = p.y;
      }
    }

    // Pipe check (only enterable pipes!)
    st.onPipe = null;
    if (p.onGround) {
      for (const pipe of st.data.pipes) {
        if (pipe.enterable === false) continue;
        const px0 = pipe.x * TILE;
        const px1 = (pipe.x + pipe.w) * TILE;
        const pyTop = pipe.y * TILE;
        if (p.x > px0 + 10 && p.x < px1 - 10 && Math.abs(p.y - pyTop) < 10) {
          st.onPipe = pipe;
          break;
        }
      }
    }
    this.ui.setDownHint(Boolean(st.onPipe));
    if (st.onPipe && (this.input.downJustPressed || this.input.down)) {
      this._enterPipe(st.onPipe);
      return;
    }
    this._useVehicleSkill(p, dt);

    if (p.y > (st.data.height + 1.2) * TILE) {
      this._triggerBubbleReturn();
      return;
    }

    for (const blk of st.bumpBlocks) {
      if (blk.bounce > 0) blk.bounce = Math.max(0, blk.bounce - dt * 5);
    }

    this._updateStageEntities(dt);
    this._updateStageCamera(dt);
  }

  _launchFirework(wx, wy, color) {
    if (!this.stage) return;
    this.stage.fireworks.push({ x: wx, y: wy, color, t: 0, dur: 0.95 });
    this.sound.playFirework();
    this.spawnBurst(wx, wy, color, 20, 320);
    this.spawnBurst(wx, wy, '#ffffff', 10, 210);
  }

  _finishGoalAndExit() {
    if (!this.stage || this.transition) return;
    const sid = this.stage.data.id;
    const gs = this.stage.goalSequence;
    if (gs && gs.bonusLeft > 0) {
      this.save.coins += gs.bonusLeft;
      gs.bonusLeft = 0;
    }
    if (!this.save.cleared.includes(sid)) {
      this.save.cleared.push(sid);
    }
    if (gs?.isTop && !this.save.topGoals.includes(sid)) {
      this.save.topGoals.push(sid);
    }
    this.persistSave();
    this.ui.setEnterMode(false);
    this.sound.playPickup();
    this.startTransition(() => this.enterMap(sid));
  }

  _useVehicleSkill(p, dt) {
    const st = this.stage;
    if (st.waterT > 0) st.waterT = Math.max(0, st.waterT - dt);
    if (st.sirenT > 0) st.sirenT = Math.max(0, st.sirenT - dt);
    if (st.dashT > 0) st.dashT = Math.max(0, st.dashT - dt);
    const ride = this.activeVehicle();
    if ((ride === 'police' || ride === 'ambulance') && this.input.jumpJustPressed) {
      st.sirenT = 0.45;
      this.sound.playVehicleSound(ride === 'ambulance' ? 'ambulance' : 'police');
    }
    if (ride === 'fire' && this.input.downJustPressed && p.onGround) {
      st.waterT = 0.4;
      this.sound.playVehicleSound('fire');
      const dir = p.facing || 1;
      for (const e of st.enemies) {
        if (!e.alive || e.blownAway) continue;
        const ahead = (e.x - p.x) * dir;
        if (ahead > 0 && ahead < 220 && Math.abs(e.y - p.y) < 90) {
          e.alive = false;
          e.blownAway = true;
          e.vx = dir * 640;
          e.vy = -420;
          this.spawnBurst(e.x, e.y - 30, '#7ecbff', 12, 240);
        }
      }
      this.spawnBurst(p.x + dir * 70, p.y - 40, '#7ecbff', 16, 260);
    }
    if (ride === 'shinkansen' && this.input.downJustPressed && p.onGround) {
      st.dashT = 0.35;
      p.vx = (p.facing || 1) * VEHICLE_RUN_SPEED * 1.45;
      this.sound.playRocketBoost();
      this.spawnVehicleTrail(p.x, p.y, p.facing || 1);
    }
  }

  _updateWonderParade(dt) {
    const st = this.stage;
    if (!st?.wonder.active) return;
    const p = st.poko;
    const reachX = st.data.wonderKind === 'turbo_slide' ? 160 : 140;
    for (const e of st.enemies) {
      if (!e.alive || e.blownAway || e.paraded) continue;
      if (Math.abs(e.x - p.x) < reachX && e.y > p.y - 190 && e.y < p.y + 70) {
        e.paraded = true;
        e.alive = false;
        e.blownAway = true;
        e.vx = (p.facing || 1) * 720;
        e.vy = -760;
        this.spawnBurst(e.x, e.y - 40, '#ffe047', 18, 300);
      }
    }
  }

  _enterPipe(pipe) {
    const st = this.stage;
    const p = st.poko;
    st.waterT = 0;
    st.sirenT = 0;
    st.dashT = 0;
    this.sound.playPipe();
    p.warp = {
      phase: 'in',
      t: 0,
      pipeRimY: pipe.y * TILE,
      srcX: (pipe.x + pipe.w * 0.5) * TILE,
      srcTopY: pipe.y * TILE,
      destX: (pipe.destPipeX + 1.0) * TILE,
      destTopY: pipe.destPipeY * TILE,
    };
    this.ui.setDownHint(false);
  }

  _triggerBubbleReturn() {
    const st = this.stage;
    const p = st.poko;
    this.sound.playBubble();
    const tx = st.checkpoint.reached ? Math.max(p.safeX, st.checkpoint.xPx) : p.safeX;
    const ty = st.checkpoint.reached && p.safeX < st.checkpoint.xPx ? st.checkpoint.yPx : p.safeY;
    p.bubble = {
      sx: p.x,
      sy: Math.min(p.y, (st.data.height + 0.3) * TILE),
      tx,
      ty,
      t: 0,
      dur: 0.92,
    };
  }

  _stepPokoPhysics(dt) {
    const st = this.stage;
    const p = st.poko;
    const hw = p.w * 0.5;
    const footHw = this._footHalfWidth();

    const slideY = this._getSlideSurfaceY(p.x);
    if (p.sliding && slideY !== null) {
      p.x += p.vx * dt;
      const ny = this._getSlideSurfaceY(p.x);
      if (ny !== null) {
        p.y = ny;
        p.onGround = true;
        return;
      }
      p.sliding = false;
    }

    if (p.ridingMp && p.vy >= 0) {
      const mp = p.ridingMp;
      const over = p.x + footHw > mp.xPx && p.x - footHw < mp.xPx + mp.wPx;
      if (over && (!mp.wonderOnly || st.wonder.active)) {
        p.x += (p.vx * dt) + mp.dx / 3;
        p.y = mp.yPx;
        p.vy = 0;
        p.onGround = true;
        return;
      }
      p.ridingMp = null;
    }

    p.x += p.vx * dt;
    const topRow = Math.floor((p.y - p.h + 6) / TILE);
    const botRow = Math.floor((p.y - 6) / TILE);
    if (p.vx > 0) {
      const rightCol = Math.floor((p.x + hw) / TILE);
      for (let r = topRow; r <= botRow; r++) {
        if (this._isSolid(rightCol, r)) {
          p.x = rightCol * TILE - hw - 0.01;
          p.vx = 0;
          break;
        }
      }
    } else if (p.vx < 0) {
      const leftCol = Math.floor((p.x - hw) / TILE);
      for (let r = topRow; r <= botRow; r++) {
        if (this._isSolid(leftCol, r)) {
          p.x = (leftCol + 1) * TILE + hw + 0.01;
          p.vx = 0;
          break;
        }
      }
    }

    const grav = st.wonder.active && st.data.wonderKind === 'star_float' ? GRAVITY * 0.5 : GRAVITY;
    const prevY = p.y;
    p.vy = Math.min(MAX_FALL, p.vy + grav * dt);
    p.y += p.vy * dt;
    p.onGround = false;

    if (p.vy >= 0) {
      const footLeftCol = Math.floor((p.x - footHw) / TILE);
      const footRightCol = Math.floor((p.x + footHw) / TILE);
      const footRow = Math.floor(p.y / TILE);
      for (let c = footLeftCol; c <= footRightCol; c++) {
        if (this._isSolid(c, footRow)) {
          p.y = footRow * TILE;
          p.vy = 0;
          p.onGround = true;
          break;
        }
      }

      // One-way Moving Platforms (tire-width support!)
      if (!p.onGround) {
        for (const mp of st.movingPlatforms) {
          if (mp.wonderOnly && !st.wonder.active) continue;
          if (p.x + footHw > mp.xPx && p.x - footHw < mp.xPx + mp.wPx) {
            if (prevY <= mp.yPx + 18 && p.y >= mp.yPx - 8) {
              p.y = mp.yPx;
              p.x += mp.dx / 3;
              p.vy = 0;
              p.onGround = true;
              p.ridingMp = mp;
              break;
            }
          }
        }
      }

      // One-way Crumble Blocks (tire-width support!)
      if (!p.onGround) {
        for (const cb of st.crumbleBlocks) {
          if (cb.state === 'fallen') continue;
          if (p.x + footHw > cb.xPx && p.x - footHw < cb.xPx + cb.wPx) {
            if (prevY <= cb.yPx + 14 && p.y >= cb.yPx - 2) {
              p.y = cb.yPx;
              p.vy = 0;
              p.onGround = true;
              if (cb.state === 'idle') {
                cb.state = 'shaking';
                cb.timer = 0.78;
                this.sound.playCrumbleShake();
              }
              break;
            }
          }
        }
      }
    } else {
      const headLeftCol = Math.floor((p.x - hw + 3) / TILE);
      const headRightCol = Math.floor((p.x + hw - 3) / TILE);
      const headRow = Math.floor((p.y - p.h) / TILE);
      for (let c = headLeftCol; c <= headRightCol; c++) {
        if (this._isSolid(c, headRow)) {
          p.y = (headRow + 1) * TILE + p.h + 0.01;
          p.vy = 40;
          this._hitBlock(c, headRow);
          break;
        }
      }
    }
  }

  _hitBlock(gx, gy) {
    const st = this.stage;
    const blk = st.bumpBlocks.find((b) => b.x === gx && b.y === gy);
    if (!blk) return;
    blk.bounce = 1;
    const bx = gx * TILE + TILE * 0.5;
    const by = gy * TILE;

    // Linked 3-Block Treasure Chest Gimmick!
    if (blk.linkedChestId && !blk.hitForChest) {
      blk.hitForChest = true;
      const chest = st.chests.find((c) => c.id === blk.linkedChestId);
      if (chest && chest.locked) {
        const hitCount = st.bumpBlocks.filter((b) => b.linkedChestId === blk.linkedChestId && b.hitForChest).length;
        this.sound.playSwitchStep(hitCount);
        this.sound.speakCount(hitCount);
        this._spawnUnlockOrb('star', bx, by, chest);
        this.spawnBurst(bx, by, '#ffe047', 12, 220);
      }
    }

    if (blk.coinsLeft > 0) {
      blk.coinsLeft--;
      this.save.coins += 1;
      this.hudCoinPulse = 1;
      this.persistSave();
      this.sound.playCoin();
      this.spawnBurst(bx, by, '#ffcc42', 10, 210);
      this.spawnPopup(bx, by - 12, '+1', '#ff8c3a');
    } else if (!blk.linkedChestId) {
      this.sound.playBump();
    }
  }

  _updateStageEntities(dt) {
    const st = this.stage;
    const p = st.poko;
    const pCx = p.x;
    const pCy = p.y - p.h * 0.5;
    const pTileX = p.x / TILE;
    const ride = this.activeVehicle();
    const isVehicle = ride !== 'foot';
    const hasMagnet = ride === 'police';
    const hasRamAttack = st.wonder.active || ride === 'car' || ride === 'excavator' || ride === 'dump' || ride === 'ambulance';
    const hitHalfW = isVehicle ? 82 : 54;

    // Coins
    const magnetRange = st.wonder.active ? 340 : 255;
    for (const c of st.coins) {
      if (c.collected) continue;
      const dist = Math.hypot(pCx - c.x, pCy - c.y);
      if (hasMagnet && dist < magnetRange) {
        c.magnetized = true;
        const pull = (st.wonder.active ? 860 : 700) * dt;
        c.x += ((pCx - c.x) / Math.max(1, dist)) * pull;
        c.y += ((pCy - c.y) / Math.max(1, dist)) * pull;
      }
      if (Math.hypot(pCx - c.x, pCy - c.y) < (isVehicle ? 74 : 62)) {
        c.collected = true;
        this.save.coins += 1;
        this.hudCoinPulse = 1;
        this.persistSave();
        this.sound.playCoin();
        this.spawnBurst(c.x, c.y, '#ffcc42', 8, 180);
        this.spawnPopup(c.x, c.y - 18, '+1', '#ff9b26');
      }
    }

    // Chest Gimmick Switches (3 Glowing Star Rings -> send flying orbs to unlock chest!)
    for (const ch of st.chests) {
      if (ch.lockType === 'switches' && ch.locked) {
        for (const sw of ch.switches) {
          if (sw.hit) continue;
          if (Math.hypot(pCx - sw.xPx, pCy - sw.yPx) < (isVehicle ? 82 : 68)) {
            sw.hit = true;
            const litCount = ch.switches.filter((s) => s.hit).length;
            this.sound.playSwitchStep(litCount);
            this.sound.speakCount(litCount);
            this._spawnUnlockOrb('star', sw.xPx, sw.yPx, ch);
            this.spawnBurst(sw.xPx, sw.yPx, '#ff5e5b', 14, 240);
            this.spawnPopup(sw.xPx, sw.yPx - 44, `${litCount}！`, '#ff5e5b');
          }
        }
      }
    }

    // Golden Treasure Chests (Locked vs Unlocked!)
    for (const ch of st.chests) {
      if (ch.opened) continue;
      if (Math.hypot(pCx - ch.xPx, pCy - (ch.yPx - 36)) < (isVehicle ? 86 : 74)) {
        if (ch.locked) {
          // Non-verbal locked feedback: metallic clank + shaking chest + visual hint bubble!
          if (ch.hintTimer <= 0.2) {
            ch.shakeTimer = 0.35;
            ch.hintTimer = 1.6;
            this.sound.playLockedClank();
          }
          continue;
        }
        ch.opened = true;
        const card = ZUKAN_CARDS.find((z) => z.id === ch.id);
        if (card) {
          if (!this.save.zukan.includes(card.id)) {
            this.save.zukan.push(card.id);
            this.save.unseenZukan = true;
          }
          this.save.coins += 2;
          this.hudCoinPulse = 1;
          this.persistSave();
          st.cardPopup = { card, t: 0, dur: 2.55 };
          st.ride = card.id;
          this.sound.playCardGet();
          setTimeout(() => {
            this.sound.playVehicleSound(card.soundKind);
            setTimeout(() => this.sound.speak(card.speech, true), 640);
          }, 260);
          this.spawnBurst(ch.xPx, ch.yPx - 40, '#ffcc42', 28, 340);
          this.spawnBurst(ch.xPx, ch.yPx - 40, card.color, 16, 260);
          this.spawnPopup(ch.xPx, ch.yPx - 92, '+2', '#ff8c3a');
        }
      }
    }

    // Delivery item pickup
    if (!st.pickup.taken) {
      if (Math.hypot(pCx - st.pickup.xPx, pCy - (st.pickup.yPx - 36)) < (isVehicle ? 80 : 68)) {
        st.pickup.taken = true;
        p.hasItem = true;
        this.sound.playPickup();
        this.sound.speak(st.data.deliveryWord);
        this.spawnBurst(st.pickup.xPx, st.pickup.yPx - 36, '#ff6b6b', 18, 260);
        this.spawnPopup(st.pickup.xPx, st.pickup.yPx - 68, `${st.data.deliveryWord}！`, '#d63430');
      }
    }

    // Maru-Bells
    for (const bell of st.bells) {
      if (bell.ringTimer > 0) bell.ringTimer = Math.max(0, bell.ringTimer - dt);

      if (bell.kind === 'slide' && !st.slideActive) {
        if (pTileX >= bell.triggerMinX && pTileX <= bell.triggerMaxX && p.y <= 5 * TILE) {
          bell.ringTimer = 0.7;
          st.slideActive = true;
          st.slideWaveT = 0;
          this.sound.playBell();
          if (!st.wonder.active) this.sound.startBgm('slide');
          this.sound.speak('すべりざか');
          this.spawnBurst(bell.xPx, bell.yPx - 56, '#ffe066', 24, 320);
          this.spawnPopup(bell.xPx, bell.yPx - 110, 'キラキラすべりざか！', '#ff8c3a');
          p.vy = Math.min(p.vy, -460);
          p.vx = Math.max(p.vx, 430);
          p.onGround = false;
          p.slideGrace = 1.65;
        }
        continue;
      }

      if (bell.kind === 'bounce' && Math.hypot(pCx - bell.xPx, pCy - (bell.yPx - 48)) < (isVehicle ? 82 : 68) && bell.ringTimer <= 0) {
        bell.ringTimer = 0.55;
        this.sound.playBell();
        this.spawnBurst(bell.xPx, bell.yPx - 56, '#ffe066', 20, 300);
        const launchDir = this.input.left && !this.input.right ? -1 : 1;
        p.facing = launchDir;
        p.vy = BELL_JUMP_VEL;
        p.vx = launchDir * BELL_FORWARD_VEL;
        p.bellLaunch = true;
        p.onGround = false;
        p.squashX = 0.78;
        p.squashY = 1.26;
        this.sound.playJump(true);
        this.spawnPopup(bell.xPx, bell.yPx - 100, 'ジャーンプ！', '#ff8c3a');
      }
    }

    // Bouncy Mushrooms (springs!)
    for (const sp of st.springs) {
      if (Math.abs(p.x - sp.xPx) < (isVehicle ? 64 : 52) && p.y >= sp.yPx - 64 && p.y <= sp.yPx + 14 && p.vy >= -80) {
        sp.bounce = 1.0;
        p.vy = this.input.jumpHeld ? SPRING_JUMP_VEL : SPRING_SOFT_VEL;
        p.bellLaunch = true;
        p.onGround = false;
        p.airJumpsLeft = this.vehicleIs('fire') ? 1 : 0;
        p.squashX = 0.76;
        p.squashY = 1.28;
        this.sound.playBounceMushroom();
        this.spawnBurst(sp.xPx, sp.yPx - 36, '#ff5e5b', 14, 240);
        this.spawnPopup(sp.xPx, sp.yPx - 78, 'ポヨーン！', '#ff5e5b');
      }
    }

    // Wonder Flower! Triggers Mario Wonder transformation!
    if (st.wonderFlower && !st.wonderFlower.taken) {
      if (Math.hypot(pCx - st.wonderFlower.xPx, pCy - (st.wonderFlower.yPx - 44)) < (isVehicle ? 82 : 70)) {
        st.wonderFlower.taken = true;
        st.wonder.active = true;
        st.wonder.t = 0;
        st.wonder.flash = 1.0;
        this.hitStop = 0.24;
        this.sound.playWonderStart();
        this.sound.startBgm('wonder');
        this.sound.speak('ワンダー！');
        this.spawnBurst(st.wonderFlower.xPx, st.wonderFlower.yPx - 44, '#38bdf8', 28, 360);
        this.spawnBurst(st.wonderFlower.xPx, st.wonderFlower.yPx - 44, '#ffe047', 22, 300);
        this.spawnPopup(st.wonderFlower.xPx, st.wonderFlower.yPx - 108, st.data.wonderTitle || 'ワンダー！', '#38bdf8');
      }
    }

    // Wonder Seed! Ends Wonder with triumphant reward + saves Wonder Seed stamp!
    if (st.wonderSeed && !st.wonderSeed.taken) {
      if (Math.hypot(pCx - st.wonderSeed.xPx, pCy - (st.wonderSeed.yPx - 44)) < (isVehicle ? 82 : 70)) {
        st.wonderSeed.taken = true;
        st.gotWonderSeed = true;
        st.wonder.active = false;
        st.wonder.endFlash = 1.0;
        this.save.coins += 3;
        if (!this.save.wonderSeeds.includes(st.data.id)) {
          this.save.wonderSeeds.push(st.data.id);
        }
        this.hudCoinPulse = 1;
        this.persistSave();
        this.hitStop = 0.16;
        this.sound.playWonderSeed();
        this.sound.startBgm('field');
        this.sound.speak('ワンダーシード！');
        this.spawnBurst(st.wonderSeed.xPx, st.wonderSeed.yPx - 44, '#ff7ac6', 32, 380);
        this.spawnBurst(st.wonderSeed.xPx, st.wonderSeed.yPx - 44, '#ffe047', 22, 320);
        this.spawnPopup(st.wonderSeed.xPx, st.wonderSeed.yPx - 96, 'ワンダーシード！ +3', '#ec4899');
      }
    }

    // Checkpoint
    if (!st.checkpoint.reached && p.x > st.checkpoint.xPx - 24) {
      st.checkpoint.reached = true;
      p.safeX = st.checkpoint.xPx;
      p.safeY = st.checkpoint.yPx;
      this.sound.playCheckpoint();
      if (st.slideActive && !st.wonder.active) this.sound.startBgm('field');
      this.spawnBurst(st.checkpoint.xPx, st.checkpoint.yPx - 80, '#ffcc42', 18, 260);
      this.spawnPopup(st.checkpoint.xPx, st.checkpoint.yPx - 115, 'チェック！', '#4fb848');
    }

    // Enemies (Standard, Winged Hopping, Fast Red-Cap, & Key-carrying Kurikoro!)
    const releaseKeyIfCarried = (enemy) => {
      if (enemy.carriesKeyFor && !enemy.keyDropped) {
        enemy.keyDropped = true;
        const chest = st.chests.find((c) => c.id === enemy.carriesKeyFor);
        if (chest && chest.locked) {
          this.sound.playSwitchStep(3);
          this._spawnUnlockOrb('key', enemy.x, enemy.y - 76, chest);
        }
      }
    };

    for (const e of st.enemies) {
      if (e.blownAway) {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vy += 1200 * dt;
        continue;
      }
      if (!e.alive) {
        if (e.squishTimer > 0) e.squishTimer -= dt;
        continue;
      }

      e.x += e.vx * dt;
      if (e.x < e.patrolMin) { e.x = e.patrolMin; e.vx = Math.abs(e.vx); }
      else if (e.x > e.patrolMax) { e.x = e.patrolMax; e.vx = -Math.abs(e.vx); }

      // Winged Hopping Kurikoro rhythm jumps!
      if (e.kind === 'hop') {
        if (e.y >= e.groundY - 1) {
          e.y = e.groundY;
          e.vy = 0;
          e.hopTimer -= dt * (st.wonder.active ? 1.25 : 1.0);
          if (e.hopTimer <= 0) {
            e.vy = -520;
            e.y = e.groundY - 4;
            e.hopTimer = 1.15;
          }
        } else {
          e.vy += 1380 * dt;
          e.y = Math.min(e.groundY, e.y + e.vy * dt);
        }
      }

      const dx = Math.abs(p.x - e.x);
      const eTop = e.y - 70;
      if (dx < hitHalfW && p.y > eTop && p.y - p.h < e.y - 6) {
        if (p.sliding || p.slideGrace > 0 || hasRamAttack) {
          e.alive = false;
          e.blownAway = true;
          e.vx = (p.facing || 1) * 520;
          e.vy = -540;
          this.hitStop = 0.03;
          releaseKeyIfCarried(e);
          if (e.dropsCoin) {
            this.save.coins += 1;
            this.hudCoinPulse = 1;
            this.persistSave();
            this.spawnPopup(e.x, e.y - 60, '+1', '#ff8c3a');
          } else {
            this.spawnPopup(e.x, e.y - 60, 'ポーン！', '#ff8c3a');
          }
          this.sound.playStomp();
          this.spawnBurst(e.x, e.y - 34, '#ffcc42', 16, 290);
        } else if (p.vy > -70 && p.y < e.y - 20) {
          e.alive = false;
          e.squishTimer = 1.0;
          p.vy = this.input.jumpHeld ? STOMP_BOUNCE_VEL * 1.2 : STOMP_BOUNCE_VEL;
          p.onGround = false;
          p.squashX = 1.22;
          p.squashY = 0.8;
          this.hitStop = 0.045;
          releaseKeyIfCarried(e);
          if (e.dropsCoin) {
            this.save.coins += 1;
            this.hudCoinPulse = 1;
            this.persistSave();
            this.spawnPopup(e.x, e.y - 54, '+1', '#ff8c3a');
          } else {
            this.spawnPopup(e.x, e.y - 54, 'ポンッ！', '#ff8c3a');
          }
          this.sound.playStomp();
          this.spawnBurst(e.x, e.y - 24, '#ffcc42', 14, 240);
        } else if (p.invuln <= 0) {
          this._triggerBubbleReturn();
          return;
        }
      }
    }

    // Golden Goal Pole Grab! (Height-based Mario Wonder Celebration!)
    const poleX = st.data.goal.poleX * TILE;
    const poleTopY = st.data.goal.poleTopY * TILE;
    const poleBotY = GROUND * TILE;
    if (p.x >= poleX - 38 && p.x <= poleX + 54 && p.y >= poleTopY - 48 && p.y <= poleBotY + 24) {
      const delivered = p.hasItem;
      const grabY = clamp(p.y, poleTopY + 24, poleBotY);
      const ratio = clamp((poleBotY - grabY) / Math.max(1, poleBotY - poleTopY), 0, 1);
      const isTop = ratio >= 0.7;
      const baseBonus = isTop ? 5 : ratio >= 0.35 ? 3 : 2;
      const totalBonus = baseBonus + (delivered ? 2 : 0);
      const ratingLabel = isTop ? 'てっぺん！！ワンダフル！' : ratio >= 0.35 ? 'ナイスジャンプ！' : 'ゴール！！';
      const openedChests = st.chests.filter((c) => c.opened || this.save.zukan.includes(c.id)).length;

      p.vx = 0; p.vy = 0;
      st.waterT = 0;
      st.sirenT = 0;
      st.dashT = 0;
      st.wonder.active = false;
      st.goalSequence = {
        phase: 'slide',
        t: 0,
        phaseT: 0,
        resultT: 0,
        grabY,
        flagY: poleTopY + 26,
        flagFlipped: false,
        isTop,
        ratingLabel,
        delivered,
        gotSeed: st.gotWonderSeed || this.save.wonderSeeds.includes(st.data.id),
        openedChests,
        totalChests: st.chests.length,
        bonusTotal: totalBonus,
        bonusLeft: totalBonus,
        bonusAwarded: 0,
        bonusTimer: 0.25,
        fireworksLeft: isTop ? 5 : 3,
        fwTimer: 0.2,
        readyToExit: false,
      };
      this.sound.stopBgm();
      this.sound.playGoalPoleSlide();
      setTimeout(() => {
        if (isTop) this.sound.playGoalTopFanfare();
        else this.sound.playGoalFanfare();
        this.sound.speak(isTop ? 'てっぺん！ ワンダフル！' : delivered ? `${st.data.deliveryWord}ありがとう！ クリア！` : 'コースクリア！', true);
      }, 650);
      this.spawnBurst(poleX, grabY - 30, isTop ? '#ffe047' : '#ff8c3a', 34, 380);
      this.spawnPopup(poleX, grabY - 88, ratingLabel, isTop ? '#ff8c3a' : '#4fb848');
    }
  }

  _updateStageCamera(dt) {
    const st = this.stage;
    const p = st.poko;
    const lookAhead = p.facing * 2.2;
    const targetCamX = clamp(p.x / TILE - 6.0 + lookAhead, 0, st.data.width - 16);
    st.camX = lerp(st.camX, targetCamX, Math.min(1, dt * 6.5));
    if (p.onGround) st.camAnchor = p.y / TILE;
    const stand = st.camAnchor;
    const wonderLift = st.wonder.active && stand < 5.5 ? 1.4 : 0;
    const targetCamY = (stand < 4.2 ? -0.8 : stand < 6.4 ? 0.05 : 0.5) - wonderLift;
    st.camY = lerp(st.camY, targetCamY, Math.min(1, dt * 2.4));
  }

  // ---------------- Drawing Helpers ----------------

  _drawGoldenKeyIcon(ctx, cx, cy, size = 24) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffd447';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    // Key head ring
    ctx.beginPath();
    ctx.arc(-size * 0.42, 0, size * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff5cc';
    ctx.beginPath();
    ctx.arc(-size * 0.42, 0, size * 0.16, 0, Math.PI * 2);
    ctx.fill();
    // Key shaft + teeth
    ctx.fillStyle = '#ffd447';
    ctx.beginPath();
    ctx.roundRect(-size * 0.04, -size * 0.15, size * 0.92, size * 0.3, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(size * 0.42, size * 0.12, size * 0.16, size * 0.28, 3);
    ctx.roundRect(size * 0.66, size * 0.12, size * 0.16, size * 0.34, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawPadlockIcon(ctx, cx, cy, size = 20) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -size * 0.32, size * 0.42, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffd447';
    ctx.beginPath();
    ctx.roundRect(-size * 0.62, -size * 0.28, size * 1.24, size * 1.05, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(0, size * 0.18, size * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawStarShape(ctx, cx, cy, r, fill, stroke = INK, lw = 3.5) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const b = a + Math.PI / 5;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(Math.cos(b) * r * 0.46, Math.sin(b) * r * 0.46);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ---------------- Rendering ----------------

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    if (this.scene === 'title') this._renderTitle(ctx);
    else if (this.scene === 'map') this._renderMap(ctx);
    else if (this.scene === 'stage') this._renderStage(ctx);
    else if (this.scene === 'garage') this._renderGarage(ctx);
    else if (this.scene === 'zukan') this._renderZukan(ctx);

    this._renderParticles(ctx);
    this._renderPopups(ctx);
    if (this.resting) this._renderRest(ctx);
    this._renderTransition(ctx);
  }

  _drawParallaxBg(ctx, scrollPx) {
    const bg = this.assets.bg('bg_meadow_seamless');
    const bw = bg.width;
    const offset = ((scrollPx % bw) + bw) % bw;
    for (let x = -offset; x < CANVAS_W; x += bw) {
      ctx.drawImage(bg, Math.round(x), 0);
    }
  }

  _drawGroundShadow(ctx, cx, footY, rx, ry = 9) {
    ctx.save();
    ctx.fillStyle = 'rgba(35, 65, 28, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, footY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _getRiderSprite(state) {
    const eq = this.activeVehicle();
    const sprName = {
      car: 'veh_car',
      police: 'veh_police',
      fire: 'veh_fire',
      shinkansen: 'veh_shinkansen',
      ambulance: 'zukan_ambulance',
      excavator: 'zukan_excavator',
      dump: 'zukan_dump',
    }[eq];
    if (sprName) return this.assets.sprite(sprName);
    if (state === 'slide') return this.assets.sprite('poko_slide');
    if (state === 'jump') return this.assets.sprite('poko_jump');
    if (state === 'run') return this.assets.sprite('poko_run');
    return this.assets.sprite('poko_idle');
  }

  _drawPoko(ctx, x, footY, heightPx, { facing = 1, state = 'idle', squashX = 1, squashY = 1, alpha = 1 } = {}) {
    const eq = this.activeVehicle();
    const isVehicle = eq !== 'foot';
    const animState = !isVehicle && state === 'run' && Math.floor(this.time * 10) % 2 === 1 ? 'idle' : state;
    const spr = this._getRiderSprite(animState);

    const targetH = isVehicle ? heightPx * 0.94 : heightPx;
    const scale = targetH / spr.height;
    const dw = spr.width * scale;
    const dh = targetH;

    const bounceY = state === 'run' ? -Math.abs(Math.sin(this.time * (isVehicle ? 22 : 16))) * (isVehicle ? 4.5 : 8) : 0;
    const tilt = isVehicle ? (state === 'jump' ? -0.1 : state === 'slide' ? 0.16 : 0) : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, footY + bounceY);
    ctx.scale(facing * squashX, squashY);
    if (tilt) ctx.rotate(tilt);
    ctx.drawImage(spr, -dw * 0.5, -dh + 6, dw, dh);

    if (eq === 'police' || eq === 'ambulance' || (this.stage && this.stage.sirenT > 0 && (eq === 'police' || eq === 'ambulance'))) {
      const col = Math.floor(this.time * 10) % 2 === 0 ? 'rgba(66, 153, 255, 0.55)' : 'rgba(255, 77, 79, 0.55)';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, -dh + 18, 22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawReadingWord(ctx, word, cx, cy, elapsed, baseSize = 36, highlightColor = '#ff7a26', mora = null) {
    const units = mora && mora.length ? mora : [...word];
    ctx.save();
    ctx.font = `900 ${baseSize}px "Hiragino Maru Gothic ProN", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const widths = units.map((u) => Math.max(baseSize * 0.92, ctx.measureText(u).width + baseSize * 0.16));
    const totalW = widths.reduce((a, b) => a + b, 0);
    let cursorX = cx - totalW / 2;
    const MORA_SEC = 0.22;
    const started = elapsed >= 0;
    const activeIdx = started ? Math.floor(elapsed / MORA_SEC) : -1;

    units.forEach((ch, idx) => {
      const isLit = idx === activeIdx;
      const isPassed = started && idx < activeIdx;
      const x = cursorX + widths[idx] / 2;
      cursorX += widths[idx];
      const y = cy + (isLit ? -10 : 0);
      ctx.save();
      ctx.translate(x, y);
      if (isLit) ctx.scale(1.2, 1.2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeText(ch, 0, 0);
      ctx.fillStyle = isLit || isPassed ? highlightColor : INK;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  _drawCourseStamps(ctx, stageId, x, y) {
    // Flank the wooden signpost cleanly left/right so stamps never overlap the cleared sign star or guide arrow!
    if (this.save.topGoals.includes(stageId)) {
      this._drawStarShape(ctx, x - 74, y, 16, '#ffe047', INK, 2.5);
    }
    if (this.save.wonderSeeds.includes(stageId)) {
      ctx.save();
      ctx.translate(x + 74, y);
      ctx.fillStyle = '#f472b6';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(13, -2, 0, 15);
      ctx.quadraticCurveTo(-13, -2, 0, -16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      this._drawStarShape(ctx, 0, 0, 6, '#ffe047', INK, 1.5);
      ctx.restore();
    }
  }

  _drawWonderSky(ctx, st) {
    const kind = st.data.wonderKind;
    ctx.save();
    if (kind === 'turbo_slide') {
      const colors = ['#ff5e5b', '#ff9b26', '#ffe047', '#6fd966', '#38bdf8', '#a78bfa'];
      const rg = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H * 0.7);
      colors.forEach((c, i) => rg.addColorStop(i / (colors.length - 1), c));
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.globalAlpha = 0.34;
      for (let i = 0; i < 7; i++) {
        const y = ((i * 78 + this.time * 90) % (CANVAS_H + 40)) - 20;
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(0, y, CANVAS_W, 16);
      }
    } else {
      const wg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
      wg.addColorStop(0, 'rgba(18, 28, 92, 0.62)');
      wg.addColorStop(0.5, 'rgba(48, 36, 140, 0.4)');
      wg.addColorStop(1, 'rgba(34, 184, 207, 0.18)');
      ctx.fillStyle = wg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      for (let i = 0; i < 18; i++) {
        const sx = ((i * 197 + this.time * (28 + (i % 4) * 10)) % (CANVAS_W + 80)) - 40;
        const sy = 40 + ((i * 89) % 340) + Math.sin(this.time * 3 + i) * 14;
        const r = 4 + (i % 3) * 3;
        const col = i % 3 === 0 ? '#ffe047' : i % 3 === 1 ? '#7ef9ff' : '#ff99d6';
        this._drawStarShape(ctx, sx, sy, r, col, 'rgba(255,255,255,0.6)', 1.5);
      }
    }
    ctx.restore();
  }

  _drawWonderBody(ctx, x, footY, facing, squashX = 1, squashY = 1, alpha = 1) {
    const form = this._wonderForm();
    if (!form) return;
    const spr = this.assets.sprite(form === 'shinkansen' ? 'veh_shinkansen' : 'veh_police');
    if (!spr) return;
    const dh = form === 'shinkansen' ? 250 : 230;
    const dw = spr.width * (dh / spr.height);
    const bounceY = -Math.abs(Math.sin(this.time * 8)) * 6;
    ctx.save();
    ctx.translate(x, footY + bounceY);
    ctx.scale((facing || 1) * squashX, squashY);
    if (form === 'shinkansen') {
      const colors = ['#ff5e5b', '#ff9b26', '#ffe047', '#6fd966', '#38bdf8', '#a78bfa', '#f472b6'];
      colors.forEach((c, i) => {
        ctx.globalAlpha = alpha * 0.7;
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(-dw * 0.42 - i * 22, Math.sin(this.time * 12 + i) * 14, 12, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      const col = Math.floor(this.time * 12) % 2 === 0 ? 'rgba(66, 153, 255, 0.5)' : 'rgba(255, 77, 79, 0.5)';
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(0, -dh * 0.62, 78, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(spr, -dw * 0.5, -dh + 6, dw, dh);
    ctx.restore();
  }

  _drawVehicleFx(ctx, px, py, facing, st) {
    if (st.waterT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, st.waterT * 3);
      ctx.strokeStyle = '#7ecbff';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px + facing * 36, py - 78);
      ctx.quadraticCurveTo(px + facing * 90, py - 36, px + facing * 168, py - 16);
      ctx.stroke();
      ctx.fillStyle = 'rgba(126, 203, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(px + facing * 168, py - 16, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (st.dashT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, st.dashT * 3);
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const y = py - 30 - i * 18;
        ctx.beginPath();
        ctx.moveTo(px - facing * (30 + i * 16), y);
        ctx.lineTo(px - facing * (78 + i * 22), y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawGoalCard(ctx, st) {
    const gs = st.goalSequence;
    const u = clamp(gs.resultT / 0.35, 0, 1);
    ctx.save();
    ctx.globalAlpha = u;
    ctx.translate(CANVAS_W / 2, 228);
    ctx.scale(0.94 + 0.06 * u, 0.94 + 0.06 * u);

    ctx.fillStyle = 'rgba(255, 250, 238, 0.97)';
    ctx.strokeStyle = gs.isTop ? '#ff8c3a' : INK;
    ctx.lineWidth = 6;
    roundRect(ctx, -360, -108, 720, 228, 32);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = gs.isTop ? '#ff8c3a' : '#4fb848';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, -210, -136, 420, 56, 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gs.isTop ? '★ てっぺんクリア！ ★' : 'コースクリア！！', 0, -108);

    const badges = [
      { label: 'てっぺん', got: gs.isTop, icon: 'star' },
      { label: 'ワンダー', got: gs.gotSeed, icon: 'seed' },
      { label: 'たから', got: gs.openedChests > 0, icon: 'chest' },
      { label: st.data.deliveryWord, got: gs.delivered, icon: 'item' },
    ];
    badges.forEach((b, idx) => {
      const bx = -270 + idx * 180;
      const by = -8;
      ctx.fillStyle = b.got ? '#fff4cc' : '#ede4d5';
      ctx.strokeStyle = b.got ? '#ff9b26' : '#b8a998';
      ctx.lineWidth = 3.5;
      roundRect(ctx, bx - 74, by - 48, 148, 104, 20);
      ctx.fill();
      ctx.stroke();

      if (b.icon === 'star') {
        this._drawStarShape(ctx, bx, by - 10, 22, b.got ? '#ffe047' : '#d5cab8', INK, 3);
      } else if (b.icon === 'seed') {
        ctx.save();
        ctx.translate(bx, by - 10);
        ctx.fillStyle = b.got ? '#f472b6' : '#d5cab8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -20);
        ctx.quadraticCurveTo(16, -2, 0, 18);
        ctx.quadraticCurveTo(-16, -2, 0, -20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (b.icon === 'chest') {
        const chSpr = this.assets.sprite('treasure_chest');
        const n = Math.max(1, Math.min(gs.totalChests, 4));
        const gap = 34;
        const start = bx - ((n - 1) * gap) / 2;
        for (let i = 0; i < n; i++) {
          ctx.save();
          if (i >= gs.openedChests) ctx.globalAlpha = 0.28;
          ctx.drawImage(chSpr, start + i * gap - 15, by - 28, 30, 24);
          ctx.restore();
        }
      } else {
        const fr = this.assets.sprite(st.data.deliveryItem);
        if (fr) {
          const r = 42 / Math.max(fr.width, fr.height);
          ctx.save();
          if (!b.got) ctx.globalAlpha = 0.35;
          ctx.drawImage(fr, bx - (fr.width * r) / 2, by - 12 - (fr.height * r) / 2, fr.width * r, fr.height * r);
          ctx.restore();
        }
      }
      ctx.fillStyle = b.got ? INK : '#8b7b6a';
      ctx.font = '800 18px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText(b.label, bx, by + 40);
    });

    ctx.fillStyle = '#fff8dc';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    roundRect(ctx, -250, 64, 250, 46, 18);
    ctx.fill();
    ctx.stroke();
    const cSpr = this.assets.sprite('coin');
    ctx.drawImage(cSpr, -236, 70, 34, 34);
    ctx.fillStyle = '#d96b14';
    ctx.font = '900 24px "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", sans-serif';
    ctx.fillText(`+${gs.bonusAwarded}`, -150, 88);

    const btnPulse = gs.readyToExit ? 1 + Math.sin(this.time * 6) * 0.04 : 0.96;
    ctx.save();
    ctx.translate(150, 87);
    ctx.scale(btnPulse, btnPulse);
    ctx.fillStyle = gs.readyToExit ? '#4fb848' : '#a8c9a5';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, -110, -24, 220, 48, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 24px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.fillText('つぎへ ▶', 0, 1);
    ctx.restore();
    ctx.restore();
  }

  _drawThanksBubble(ctx, st) {
    const delivered = Boolean(st.goalSequence?.delivered);
    const text = delivered ? 'ありがとう！' : 'やったー！';
    const x = 980;
    const y = 600;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, x - 160, y - 40, 320, 80, 26);
    ctx.fill();
    ctx.stroke();
    const nbr = this.assets.sprite('neighbor_wave');
    const nh = 60;
    ctx.drawImage(nbr, x - 148, y - 30, nbr.width * (nh / nbr.height), nh);
    if (delivered) {
      const fr = this.assets.sprite(st.data.deliveryItem);
      if (fr) {
        const r = 40 / Math.max(fr.width, fr.height);
        ctx.drawImage(fr, x - 78, y - (fr.height * r) / 2, fr.width * r, fr.height * r);
      }
    }
    ctx.fillStyle = INK;
    ctx.font = '800 28px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 55, y);
    ctx.restore();
  }

  _renderRest(ctx) {
    const t = this.resting?.t || 0;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    g.addColorStop(0, '#ff8a5b');
    g.addColorStop(0.42, '#ffb36b');
    g.addColorStop(0.72, '#6b4c9a');
    g.addColorStop(1, '#241a40');
    ctx.globalAlpha = Math.min(0.96, 0.35 + t * 1.2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(980, 168, 64, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d6b45';
    ctx.fillRect(0, 560, CANVAS_W, 160);
    ctx.fillStyle = '#fff6e8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    roundRect(ctx, 860, 410, 170, 150, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e25b45';
    ctx.beginPath();
    ctx.moveTo(840, 418);
    ctx.lineTo(945, 338);
    ctx.lineTo(1050, 418);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const px = Math.min(790, 160 + t * 240);
    this._drawPoko(ctx, px, 560, 130, { facing: 1, state: t < 2.4 ? 'run' : 'idle' });
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    roundRect(ctx, 250, 118, 640, 150, 36);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '900 40px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('たのしかったね', 570, 168);
    ctx.fillText('またあそぼうね', 570, 220);
    if (t > 1.2) {
      ctx.font = '800 26px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('タップで おうちへ', 570, 320);
    }
    ctx.restore();
  }

  _drawHud(ctx, title, coins, itemIcon = null, coinOffsetX = 0) {
    const pulse = 1 + this.hudCoinPulse * 0.16;
    const pillX = 24 + coinOffsetX;
    ctx.save();
    ctx.translate(pillX + 85, 52);
    ctx.scale(pulse, pulse);
    ctx.translate(-(pillX + 85), -52);
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    roundRect(ctx, pillX, 20, 174, 64, 24);
    ctx.fill();
    ctx.stroke();

    const coinImg = this.assets.sprite('coin');
    ctx.drawImage(coinImg, pillX + 15, 30, 44, 44);
    ctx.fillStyle = INK;
    ctx.font = '800 38px "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(coins), pillX + 108, 54);
    ctx.restore();

    if (itemIcon) {
      ctx.save();
      ctx.fillStyle = '#fff5cc';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      roundRect(ctx, pillX + 188, 22, 64, 60, 20);
      ctx.fill();
      ctx.stroke();
      const fr = this.assets.sprite(itemIcon);
      const r = 42 / Math.max(fr.width, fr.height);
      ctx.drawImage(fr, pillX + 220 - (fr.width * r) / 2, 52 - (fr.height * r) / 2, fr.width * r, fr.height * r);
      ctx.restore();
    }

    if (title) {
      ctx.save();
      ctx.font = '800 30px "Hiragino Maru Gothic ProN", sans-serif';
      const tw = ctx.measureText(title).width;
      const pw = Math.max(150, tw + 60);
      const x0 = CANVAS_W / 2 - pw / 2;
      ctx.fillStyle = CREAM;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      roundRect(ctx, x0, 20, pw, 62, 24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, CANVAS_W / 2, 52);
      ctx.restore();
    }
  }

  _renderTitle(ctx) {
    this._drawParallaxBg(ctx, this.time * 32);
    const seg = this.assets.getGrassSegment(CANVAS_W + 40, 180, TILE);
    ctx.drawImage(seg, -20, 578);

    const bush = this.assets.sprite('bush');
    ctx.drawImage(bush, 90, 520, 120, 76);
    ctx.drawImage(bush, 960, 520, 120, 76);

    const nbr = this.assets.sprite('neighbor_wave');
    const nh = 115;
    const nw = nbr.width * (nh / nbr.height);
    this._drawGroundShadow(ctx, 1110, 588, 38, 8);
    ctx.drawImage(nbr, 1110 - nw / 2, 592 - nh - Math.abs(Math.sin(this.time * 4)) * 8, nw, nh);

    this._drawGroundShadow(ctx, this.titlePokoX, 588, 52, 10);
    this._drawPoko(ctx, this.titlePokoX, 592, 156, { facing: 1, state: 'run' });

    ctx.save();
    const bob = Math.sin(this.time * 2.5) * 6;
    ctx.translate(CANVAS_W / 2, 190 + bob);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.95)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    roundRect(ctx, -395, -86, 790, 166, 42);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#43a047';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.font = '900 58px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('まるがおかの ぼうけん', 0, -22);
    ctx.fillText('まるがおかの ぼうけん', 0, -22);

    ctx.fillStyle = '#ff7a26';
    ctx.font = '900 30px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.fillText('〜 のりものガレージ＆ずかん 〜', 0, 42);
    ctx.restore();

    const btnScale = 1 + Math.sin(this.time * 4.2) * 0.045;
    ctx.save();
    ctx.translate(CANVAS_W / 2, 425);
    ctx.scale(btnScale, btnScale);
    ctx.fillStyle = 'rgba(58, 40, 28, 0.28)';
    roundRect(ctx, -172, -46, 344, 112, 54);
    ctx.fill();

    const grad = ctx.createLinearGradient(0, -54, 0, 54);
    grad.addColorStop(0, '#ffd447');
    grad.addColorStop(1, '#ff8c3a');
    ctx.fillStyle = grad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    roundRect(ctx, -172, -54, 344, 108, 54);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-104, -22);
    ctx.lineTo(-64, 0);
    ctx.lineTo(-104, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 48px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('あそぶ！', 34, 2);
    ctx.fillText('あそぶ！', 34, 2);
    ctx.restore();

    if (this.save.coins > 0) {
      // Shift ONLY the coin pill right of the top-left reset button; center title stays dead-center!
      this._drawHud(ctx, null, this.save.coins, null, 74);
    }
  }

  _renderMap(ctx) {
    const m = this.mapState;
    if (!m) return;

    this._drawParallaxBg(ctx, 180);

    const groundY = 560;
    const seg = this.assets.getGrassSegment(CANVAS_W + 40, CANVAS_H - groundY + 40, TILE);
    ctx.drawImage(seg, -20, groundY - 14);

    const bush = this.assets.sprite('bush');
    for (const bx of [82, 340, 885, 1195]) {
      ctx.drawImage(bush, bx - 48, groundY - 60, 96, 64);
    }

    // Interactive unlocked Zukan mini vehicles parked neatly along the grassy road!
    this.save.zukan.forEach((cid, idx) => {
      const card = ZUKAN_CARDS.find((z) => z.id === cid);
      const pos = m.showcaseLayout[idx % m.showcaseLayout.length];
      if (!card || !pos) return;
      const spr = this.assets.sprite(card.sprite);
      const vh = 54;
      const vw = spr.width * (vh / spr.height);
      const hop = -Math.sin((m.showcaseHop[cid] || 0) * Math.PI) * 24;
      const bob = Math.sin(this.time * 3 + idx) * 1.5;
      this._drawGroundShadow(ctx, pos.x, pos.y + 4, vw * 0.36, 5);
      ctx.drawImage(spr, pos.x - vw / 2, pos.y - vh + 4 + bob + hop, vw, vh);
    });

    // Course 1 signpost
    const c1Cleared = this.save.cleared.includes(1);
    const c1Spr = this.assets.sprite(c1Cleared ? 'stage_sign_cleared' : 'stage_sign');
    const c1H = c1Cleared ? 156 : 134;
    const c1W = c1Spr.width * (c1H / c1Spr.height);
    ctx.drawImage(c1Spr, 245 - c1W / 2, groundY - c1H + 8, c1W, c1H);
    ctx.fillStyle = INK;
    ctx.font = '900 44px "Arial Rounded MT Bold", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1', 245, groundY - (c1Cleared ? 64 : 78));
    this._drawCourseStamps(ctx, 1, 245, groundY - 122);

    if (m.gateClosed) {
      const gate = this.assets.sprite('map_gate');
      const gh = 122;
      const gw = gate.width * (gh / gate.height);
      const shake = m.gateAnim && m.gateAnim.active ? Math.sin(this.time * 55) * 6 : 0;
      ctx.drawImage(gate, 420 - gw / 2 + shake, groundY - gh + 10, gw, gh);
    }

    // Vehicle Garage cottage
    const garage = this.assets.sprite('garage_house');
    const ghH = 225;
    const ghW = garage.width * (ghH / garage.height);
    ctx.save();
    ctx.globalAlpha = m.gateClosed ? 0.65 : 1.0;
    ctx.drawImage(garage, 675 - ghW / 2, groundY - ghH + 14, ghW, ghH);
    ctx.restore();

    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, 675 - 86, groundY - ghH - 38, 172, 46, 18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 26px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.fillText('ガレージ', 675, groundY - ghH - 15);

    // Course 2 signpost
    const c2Cleared = this.save.cleared.includes(2);
    const c2Spr = this.assets.sprite(c2Cleared ? 'stage_sign_cleared' : 'stage_sign');
    const c2H = c2Cleared ? 156 : 134;
    const c2W = c2Spr.width * (c2H / c2Spr.height);
    ctx.save();
    ctx.globalAlpha = m.gateClosed ? 0.6 : 1.0;
    ctx.drawImage(c2Spr, 1065 - c2W / 2, groundY - c2H + 8, c2W, c2H);
    ctx.fillStyle = INK;
    ctx.font = '900 44px "Arial Rounded MT Bold", sans-serif';
    ctx.fillText('2', 1065, groundY - (c2Cleared ? 64 : 78));
    ctx.restore();
    this._drawCourseStamps(ctx, 2, 1065, groundY - 122);

    // Guide arrow (now also guides to Stage 2 once Stage 1 is cleared & no affordable upgrade!)
    const nextAffordablePart = GARAGE_PARTS.some((p) => !this.hasPart(p.id) && this.save.coins >= p.price);
    const guideSpot =
      m.nearSpot ||
      (!c1Cleared ? m.spots[0] : nextAffordablePart ? m.spots[1] : !c2Cleared ? m.spots[2] : null);
    if (guideSpot) {
      const gx = guideSpot.x;
      const gy = (guideSpot.type === 'garage' ? groundY - ghH - 66 : groundY - 186) + Math.sin(this.time * 6) * 8;
      ctx.save();
      ctx.fillStyle = '#ffcc42';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(gx, gy + 20);
      ctx.lineTo(gx - 18, gy - 8);
      ctx.lineTo(gx + 18, gy - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Poko / Vehicle on Map (with fun hop when pressing △!)
    const hopY = -Math.sin(m.hopTimer * Math.PI) * 44;
    this._drawGroundShadow(ctx, m.pokoX, groundY - 2, this.save.equippedVehicle === 'foot' ? 36 : 56, 9);
    this._drawPoko(ctx, m.pokoX, groundY + hopY, 152, {
      facing: m.facing,
      state: m.hopTimer > 0 ? 'jump' : m.walking ? 'run' : 'idle',
    });

    // Tappable Zukan Chest Button next to coins (pulses with NEW badge when a card was just collected!)
    const zPulse = this.save.unseenZukan ? 1 + Math.sin(this.time * 6) * 0.06 : 1;
    ctx.save();
    ctx.translate(284, 52);
    ctx.scale(zPulse, zPulse);
    ctx.translate(-284, -52);
    // Drop shadow to clearly show it's a tappable button!
    ctx.fillStyle = 'rgba(58, 40, 28, 0.25)';
    roundRect(ctx, 212, 26, 146, 62, 22);
    ctx.fill();
    ctx.fillStyle = this.save.unseenZukan ? '#ffe97d' : '#fff5cc';
    ctx.strokeStyle = this.save.unseenZukan ? '#ff7a26' : INK;
    ctx.lineWidth = 4;
    roundRect(ctx, 212, 20, 146, 62, 22);
    ctx.fill();
    ctx.stroke();
    const chestIcon = this.assets.sprite('treasure_chest');
    ctx.drawImage(chestIcon, 220, 32, 40, 34);
    const pipCount = ZUKAN_CARDS.length;
    const pipGap = 11;
    const pipStart = 268;
    ctx.lineWidth = 2;
    for (let i = 0; i < pipCount; i++) {
      const filled = i < this.save.zukan.length;
      ctx.beginPath();
      ctx.fillStyle = filled ? '#ff9b26' : '#e4d8c4';
      ctx.strokeStyle = INK;
      ctx.arc(pipStart + i * pipGap, 52, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (this.save.unseenZukan) {
      this._drawStarShape(ctx, 346, 18, 11, '#ff4d4f', '#ffffff', 2);
    }
    ctx.restore();

    this._drawHud(ctx, 'マップ', this.save.coins);
  }

  _renderGarage(ctx) {
    const g = this.garageState;
    if (!g) return;

    const bg = this.assets.bg('garage_interior_bg');
    ctx.drawImage(bg, 0, 0, CANVAS_W, CANVAS_H);

    // Exit door badge
    const doorBob = Math.sin(this.time * 4) * 4;
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, 44, 102 + doorBob, 154, 48, 18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 24px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀ そとへ', 121, 126 + doorBob);

    // Parked Hero Vehicle on left-center floor (parkX = 345)
    const parkX = 345;
    const parkY = 610;
    const hopY = -Math.sin(g.honkBounce * Math.PI) * 28;
    const pulseScale = 1 + Math.sin(g.transformAnim * Math.PI) * 0.22;

    if (g.transformAnim > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 232, 110, ${g.transformAnim * 0.65})`;
      ctx.beginPath();
      ctx.arc(parkX, parkY - 95, 130 + (1 - g.transformAnim) * 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this._drawGroundShadow(ctx, parkX, parkY - 4, 78, 13);
    this._drawPoko(ctx, parkX, parkY + hopY, 214, {
      facing: 1,
      state: 'idle',
      squashX: pulseScale,
      squashY: pulseScale,
    });

    const eqPart = GARAGE_PARTS.find((p) => p.vehicleId === this.save.equippedVehicle);
    const curName = eqPart ? eqPart.name : 'ポコ（あるき）';
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, parkX - 110, 344, 220, 44, 18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 23px "Hiragino Maru Gothic ProN", sans-serif';
    if (g.nameRead) {
      this._drawReadingWord(ctx, g.nameRead.name, parkX, 366, g.nameRead.t - g.nameRead.delay, 22, '#ff7a26', g.nameRead.mora);
    } else {
      ctx.fillText(curName, parkX, 366);
    }

    // "Walk (Poko)" switch button below the parked vehicle when riding a vehicle!
    if (this.save.equippedVehicle !== 'foot') {
      ctx.fillStyle = CREAM;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      roundRect(ctx, parkX - 90, 646, 180, 50, 20);
      ctx.fill();
      ctx.stroke();
      const pMini = this.assets.sprite('poko_idle');
      const mh = 40;
      ctx.drawImage(pMini, parkX - 72, 650, pMini.width * (mh / pMini.height), mh);
      ctx.fillStyle = INK;
      ctx.font = '800 20px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText('あるく', parkX + 18, 672);
    }

    // 4 Centered Upgrade Part Cards (x = 605, 775, 945, 1115 — generous 88px right margin!)
    const coinSpr = this.assets.sprite('coin');
    const cardW = 154;
    const cardH = 278;
    const cardTop = 336;

    for (const part of GARAGE_PARTS) {
      const owned = this.hasPart(part.id);
      const equipped = this.save.equippedVehicle === part.vehicleId;
      const affordable = !owned && this.save.coins >= part.price;
      const isPayingThis = g.paying && g.paying.part.id === part.id;
      const cx = part.x;
      const x0 = cx - cardW / 2;
      const floatY = affordable ? Math.sin(this.time * 5 + cx) * 5 : 0;

      ctx.save();
      ctx.translate(0, floatY);

      // Clear visual contrast: Affordable cards glow & bounce; Unaffordable cards look dimmed/locked!
      if (affordable) {
        ctx.fillStyle = 'rgba(255, 224, 90, 0.45)';
        roundRect(ctx, x0 - 6, cardTop - 6, cardW + 12, cardH + 12, 28);
        ctx.fill();
      }
      ctx.fillStyle = equipped ? '#e7f8de' : owned ? '#fff8dc' : affordable ? '#fffef5' : '#e6dfd3';
      ctx.strokeStyle = equipped ? '#3ca646' : affordable || isPayingThis ? '#ff8c3a' : '#8b7b6a';
      ctx.lineWidth = equipped || affordable || isPayingThis ? 6 : 4;
      roundRect(ctx, x0, cardTop, cardW, cardH, 24);
      ctx.fill();
      ctx.stroke();

      // For unowned parts, show a faint silhouette of the target evolved vehicle behind the part!
      if (!owned) {
        const vehSpr = this.assets.sprite(part.vehicleSprite);
        const vsc = Math.min(120 / vehSpr.width, 72 / vehSpr.height);
        ctx.save();
        ctx.filter = 'brightness(0.9) opacity(0.55)';
        ctx.drawImage(vehSpr, cx - (vehSpr.width * vsc) / 2, cardTop + 26, vehSpr.width * vsc, vehSpr.height * vsc);
        ctx.restore();
      }

      // Main illustration
      const spr = this.assets.sprite(owned ? part.vehicleSprite : part.partSprite);
      const maxW = 122;
      const maxH = 96;
      const sc = Math.min(maxW / spr.width, maxH / spr.height);
      const dw = spr.width * sc;
      const dh = spr.height * sc;
      const hover = isPayingThis ? -Math.abs(Math.sin(this.time * 12)) * 8 : 0;
      ctx.save();
      if (!owned && !affordable && !isPayingThis) ctx.globalAlpha = 0.65;
      ctx.drawImage(spr, cx - dw / 2, cardTop + 68 - dh / 2 + hover, dw, dh);
      ctx.restore();

      // Padlock badge on unaffordable cards
      if (!owned && !affordable && !isPayingThis) {
        this._drawPadlockIcon(ctx, x0 + cardW - 24, cardTop + 24, 15);
      }

      // Name & ability
      ctx.fillStyle = !owned && !affordable ? '#6e5e4f' : INK;
      ctx.font = '900 20px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(owned ? part.name : part.partLabel, cx, cardTop + 136);

      ctx.fillStyle = !owned && !affordable ? '#8b7355' : '#c45b1a';
      ctx.font = '800 15px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText(part.abilityShort, cx, cardTop + 160);

      // Bottom action / price area
      if (equipped) {
        ctx.fillStyle = '#3ca646';
        roundRect(ctx, x0 + 12, cardTop + 196, cardW - 24, 58, 16);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 21px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.fillText('★ のってる', cx, cardTop + 225);
      } else if (owned) {
        ctx.fillStyle = '#ffd447';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        roundRect(ctx, x0 + 12, cardTop + 196, cardW - 24, 58, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.font = '900 23px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.fillText('のる！', cx, cardTop + 225);
      } else {
        // Price pill (vibrant gold/orange button when affordable, muted when locked!)
        if (affordable) {
          ctx.fillStyle = '#ff9b26';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3;
          roundRect(ctx, x0 + 10, cardTop + 178, cardW - 20, 84, 16);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = affordable ? '#ffffff' : '#6e5e4f';
        ctx.font = '900 26px "Arial Rounded MT Bold", sans-serif';
        const cols = Math.min(part.price, 8);
        const rows = Math.ceil(part.price / cols);
        ctx.fillText(affordable ? `かう！ ${part.price}` : String(part.price), cx, cardTop + (rows > 1 ? 194 : 204));

        const gap = 2;
        const inner = cardW - 28;
        const cSize = Math.max(11, Math.min(20, Math.floor((inner - (cols - 1) * gap) / cols)));
        const rowW = cols * cSize + (cols - 1) * gap;
        const startX = cx - rowW / 2;
        const coinTop = cardTop + (rows > 1 ? 208 : 224);
        for (let i = 0; i < part.price; i++) {
          const coinX = startX + (i % cols) * (cSize + gap);
          const coinY = coinTop + Math.floor(i / cols) * (cSize + gap);
          ctx.save();
          if (isPayingThis && i < g.paying.landedCoins) {
            ctx.fillStyle = 'rgba(255, 224, 90, 0.85)';
            ctx.beginPath();
            ctx.arc(coinX + cSize / 2, coinY + cSize / 2, cSize * 0.65, 0, Math.PI * 2);
            ctx.fill();
          } else if (isPayingThis || !affordable) {
            ctx.globalAlpha = 0.45;
          }
          ctx.drawImage(coinSpr, coinX, coinY, cSize, cSize);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    if (g.paying) {
      for (const fc of g.paying.flyingCoins) {
        const u = clamp(fc.t / fc.dur, 0, 1);
        const x = lerp(fc.sx, fc.tx, u);
        const y = lerp(fc.sy, fc.ty, u) - Math.sin(u * Math.PI) * 120;
        ctx.drawImage(coinSpr, x - 24, y - 24, 48, 48);
      }
    }

    // Upgrade celebration banner with visual ability hint!
    if (g.banner) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 250, 238, 0.97)';
      ctx.strokeStyle = '#ff8c3a';
      ctx.lineWidth = 6;
      roundRect(ctx, CANVAS_W / 2 - 260, 102, 520, 114, 28);
      ctx.fill();
      ctx.stroke();
      const bannerPart = GARAGE_PARTS.find((p) => p.id === g.banner.partId);
      if (bannerPart?.mora) {
        this._drawReadingWord(ctx, bannerPart.name, CANVAS_W / 2, 142, (g.banner.age || 0) - 0.78, 34, '#ff7a26', bannerPart.mora);
      } else {
        ctx.fillStyle = '#ff7a26';
        ctx.font = '900 34px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.fillText(g.banner.title, CANVAS_W / 2, 142);
      }
      const hintIcons = {
        tires: '💨 ぶつかりアタック！',
        magnet: '🧲 コインすいよせ！',
        spring: '⏫ もう1かい ジャンプ！',
        wing: '🪽 ながおしで そらをとぶ！',
      };
      ctx.fillStyle = INK;
      ctx.font = '800 24px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText(hintIcons[g.banner.partId] || g.banner.sub, CANVAS_W / 2, 184);
      ctx.restore();
    }

    if (g.message) {
      const msg = g.message;
      const bw = Math.max(216, msg.coinsNeeded * 32 + 56);
      ctx.fillStyle = '#fffaf0';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      roundRect(ctx, msg.x - bw / 2, msg.y - 46, bw, 92, 22);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = '800 24px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText(msg.text, msg.x, msg.y - 19);
      const cs = 26;
      const tot = msg.coinsNeeded * (cs + 4) - 4;
      const sx = msg.x - tot / 2;
      for (let i = 0; i < msg.coinsNeeded; i++) {
        ctx.drawImage(coinSpr, sx + i * (cs + 4), msg.y + 6, cs, cs);
      }
    }

    this._drawHud(ctx, 'のりものガレージ', this.save.coins);
  }

  _renderZukan(ctx) {
    const z = this.zukanState;
    if (!z) return;

    const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    grad.addColorStop(0, '#fff4d6');
    grad.addColorStop(1, '#f7dfb0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    roundRect(ctx, 26, 22, 162, 58, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '800 26px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀ もどる', 107, 51);

    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    roundRect(ctx, CANVAS_W / 2 - 190, 20, 380, 62, 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = '900 30px "Hiragino Maru Gothic ProN", sans-serif';
    ctx.fillText('のりものずかん', CANVAS_W / 2, 52);

    const cols = 3;
    const cardW = 340;
    const cardH = 240;
    const gapX = 34;
    const gapY = 20;
    const startX = (CANVAS_W - (cols * cardW + (cols - 1) * gapX)) / 2;
    const startY = 110;

    ZUKAN_CARDS.forEach((card, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const x0 = startX + c * (cardW + gapX);
      const y0 = startY + r * (cardH + gapY);
      const cx = x0 + cardW / 2;
      const unlocked = this.save.zukan.includes(card.id);
      const isActive = z.activeCardId === card.id;
      const popScale = isActive ? 1 + Math.sin(z.activeTimer * 8) * 0.045 : 1;

      ctx.save();
      ctx.translate(cx, y0 + cardH / 2);
      ctx.scale(popScale, popScale);
      ctx.translate(-cx, -(y0 + cardH / 2));

      // Toy-button drop shadow on unlocked cards so 3yo knows "tap me!"
      if (unlocked) {
        ctx.fillStyle = 'rgba(58, 40, 28, 0.22)';
        roundRect(ctx, x0, y0 + 8, cardW, cardH, 28);
        ctx.fill();
      }

      ctx.fillStyle = unlocked ? '#ffffff' : '#ede0c8';
      ctx.strokeStyle = isActive ? card.color : INK;
      ctx.lineWidth = isActive ? 7 : 5;
      roundRect(ctx, x0, y0, cardW, cardH, 28);
      ctx.fill();
      ctx.stroke();

      const spr = this.assets.sprite(card.sprite);
      const sc = Math.min(230 / spr.width, 134 / spr.height);
      const dw = spr.width * sc;
      const dh = spr.height * sc;

      if (unlocked) {
        ctx.drawImage(spr, cx - dw / 2, y0 + 92 - dh / 2, dw, dh);
        // Cute musical note tap badge in bottom-right corner!
        ctx.fillStyle = isActive ? card.color : '#ffe066';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x0 + cardW - 34, y0 + 34, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isActive ? '#ffffff' : INK;
        ctx.font = '900 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('♪', x0 + cardW - 34, y0 + 35);

        if (isActive) {
          this._drawReadingWord(ctx, card.name, cx, y0 + 196, (1.9 - z.activeTimer) - 0.62, 28, card.color, card.mora);
        } else {
          ctx.fillStyle = INK;
          ctx.font = '900 28px "Hiragino Maru Gothic ProN", sans-serif';
          ctx.fillText(card.name, cx, y0 + 196);
        }
      } else {
        ctx.save();
        ctx.filter = 'brightness(0.18) opacity(0.32)';
        ctx.drawImage(spr, cx - dw / 2, y0 + 92 - dh / 2, dw, dh);
        ctx.restore();
        ctx.fillStyle = '#8b7355';
        ctx.font = '900 42px "Arial Rounded MT Bold", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('？', cx, y0 + 194);
      }
      ctx.restore();
    });

    // Visual non-verbal hint bar when tapping a locked card ([1]/[2] signpost + Treasure Chest!)
    if (z.lockedHint) {
      ctx.fillStyle = CREAM;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      roundRect(ctx, CANVAS_W / 2 - 230, CANVAS_H - 84, 460, 64, 24);
      ctx.fill();
      ctx.stroke();

      const sign = this.assets.sprite('stage_sign');
      ctx.drawImage(sign, CANVAS_W / 2 - 195, CANVAS_H - 78, 46, 50);
      ctx.fillStyle = INK;
      ctx.font = '900 24px "Arial Rounded MT Bold", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(z.lockedHint.stage), CANVAS_W / 2 - 172, CANVAS_H - 59);

      const chest = this.assets.sprite('treasure_chest');
      ctx.drawImage(chest, CANVAS_W / 2 - 134, CANVAS_H - 72, 48, 40);

      ctx.fillStyle = INK;
      ctx.font = '800 25px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.fillText(`コース ${z.lockedHint.stage}の たからばこ！`, CANVAS_W / 2 + 40, CANVAS_H - 52);
    }
  }

  _renderStage(ctx) {
    const st = this.stage;
    if (!st) return;
    const camX = st.camX;
    const camY = st.camY;
    const toX = (gx) => (gx - camX) * TILE;
    const toY = (gy) => (gy - camY) * TILE;

    this._drawParallaxBg(ctx, camX * TILE * 0.32);

    if (st.wonder.active) this._drawWonderSky(ctx, st);
    if (st.wonder.flash > 0 || st.wonder.endFlash > 0) {
      const f = Math.max(st.wonder.flash, st.wonder.endFlash);
      ctx.save();
      ctx.fillStyle = st.wonder.flash > 0 ? `rgba(126, 249, 255, ${f * 0.45})` : `rgba(255, 240, 140, ${f * 0.45})`;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.restore();
    }

    const geom = st.bgSegments;
    for (const span of geom.groundSpans) {
      const px0 = toX(span.x0);
      const px1 = toX(span.x1);
      if (px1 < -TILE || px0 > CANVAS_W + TILE) continue;
      const visX0 = Math.max(span.x0, Math.floor(camX) - 1);
      const visX1 = Math.min(span.x1, Math.ceil(camX) + 18);
      const vpx0 = toX(visX0);
      const segW = (visX1 - visX0) * TILE + 8;
      const py0 = toY(GROUND);
      const segH = Math.max(TILE * 2, CANVAS_H - py0 + 30);
      const seg = this.assets.getGrassSegment(segW, segH, TILE);
      ctx.drawImage(seg, vpx0 - 4, py0 - 12);
    }

    const bush = this.assets.sprite('bush');
    const bushH = TILE;
    const bushW = bush.width * (bushH / bush.height);
    for (const bx of st.data.bushes) {
      const px = toX(bx);
      if (px < -TILE * 2 || px > CANVAS_W + TILE * 2) continue;
      const bushHop = st.wonder.active ? Math.sin(this.time * (st.data.wonderKind === 'turbo_slide' ? 9 : 6) + bx) * (st.data.wonderKind === 'turbo_slide' ? 18 : 12) : 0;
      ctx.drawImage(bush, px - bushW * 0.25, toY(GROUND) - bushH + 10 - bushHop, bushW, bushH);
    }

    for (const t of geom.terraces) {
      const px0 = toX(t.x0);
      const px1 = toX(t.x1);
      if (px1 < -TILE || px0 > CANVAS_W + TILE) continue;
      const seg = this.assets.getGrassSegment((t.x1 - t.x0) * TILE + 8, (GROUND - t.topY) * TILE + 18, TILE);
      ctx.drawImage(seg, px0 - 4, toY(t.topY) - 10);
    }

    const dirtSq = this.assets.sprite('ground_dirt');
    const padSpr = this.assets.sprite('platform_pad');
    for (const s of geom.stairs) {
      const px = toX(s.x);
      if (px < -TILE * 2 || px > CANVAS_W + TILE * 2) continue;
      for (let yy = s.topY; yy < GROUND; yy++) {
        ctx.drawImage(dirtSq, px - 2, toY(yy) - 2, TILE + 4, TILE + 4);
      }
      ctx.drawImage(padSpr, px - 6, toY(s.topY) - 8, TILE + 12, Math.round(TILE * 0.56));
    }

    for (const w of geom.floatingWalls || []) {
      const px = toX(w.x);
      if (px < -TILE || px > CANVAS_W + TILE) continue;
      ctx.drawImage(dirtSq, px - 2, toY(w.y) - 2, TILE + 4, TILE + 4);
    }

    for (const f of geom.floaters) {
      const px0 = toX(f.x0);
      const px1 = toX(f.x1);
      if (px1 < -TILE || px0 > CANVAS_W + TILE) continue;
      const floaterHop = st.wonder.active && st.data.wonderKind === 'star_float' ? Math.sin(this.time * 5 + f.x0) * 10 : 0;
      const seg = this.assets.getGrassSegment((f.x1 - f.x0) * TILE + 8, Math.round(TILE * 0.95), TILE);
      ctx.drawImage(seg, px0 - 4, toY(f.y) - 8 - floaterHop);
    }

    // Moving Platforms (Wooden / Starry Wonder Lifts with subtle guide track!)
    for (const mp of st.movingPlatforms) {
      if (mp.wonderOnly && !st.wonder.active) continue;
      const mx = mp.xPx - camX * TILE;
      const my = mp.yPx - camY * TILE;
      if (mx + mp.wPx < -120 || mx > CANVAS_W + 120) continue;

      // Guide track showing motion range so player reads lift path instantly!
      ctx.save();
      ctx.strokeStyle = mp.wonderOnly ? 'rgba(126, 249, 255, 0.55)' : 'rgba(58, 40, 28, 0.28)';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      const cX0 = mp.baseX - mp.rangeXPx + mp.wPx * 0.5 - camX * TILE;
      const cY0 = mp.baseY - mp.rangeYPx + 14 - camY * TILE;
      const cX1 = mp.baseX + mp.rangeXPx + mp.wPx * 0.5 - camX * TILE;
      const cY1 = mp.baseY + mp.rangeYPx + 14 - camY * TILE;
      ctx.moveTo(cX0, cY0);
      ctx.lineTo(cX1, cY1);
      ctx.stroke();
      ctx.restore();

      // Platform deck
      ctx.save();
      ctx.fillStyle = mp.wonderOnly ? '#38bdf8' : '#ffb84d';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      roundRect(ctx, mx, my, mp.wPx, mp.hPx, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = mp.wonderOnly ? '#e0f2fe' : '#ffe8a3';
      roundRect(ctx, mx + 6, my + 4, mp.wPx - 12, 8, 5);
      ctx.fill();

      // Cute star rivets on ends
      this._drawStarShape(ctx, mx + 18, my + 14, 7, '#ffe047', INK, 2);
      this._drawStarShape(ctx, mx + mp.wPx - 18, my + 14, 7, '#ffe047', INK, 2);
      ctx.restore();
    }

    // Crumble Blocks (Cookie/Donut blocks that shake when stepped on!)
    for (const cb of st.crumbleBlocks) {
      if (cb.state === 'fallen' && cb.fallY > 420) continue;
      const shakeX = cb.state === 'shaking' ? Math.sin(this.time * 75) * 5 : 0;
      const cx = cb.xPx - camX * TILE + shakeX;
      const cy = cb.yPx - camY * TILE + cb.fallY;
      if (cx + cb.wPx < -80 || cx > CANVAS_W + 80) continue;

      ctx.save();
      if (cb.state === 'fallen') ctx.globalAlpha = clamp(1 - cb.fallY / 400, 0, 1);
      ctx.fillStyle = cb.state === 'shaking' ? '#ff9f43' : '#e6b87d';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      roundRect(ctx, cx + 2, cy, cb.wPx - 4, cb.hPx, 10);
      ctx.fill();
      ctx.stroke();

      // Cute biscuit/crack pattern so player recognizes fragile block at a glance!
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath();
      ctx.arc(cx + 22, cy + 16, 6, 0, Math.PI * 2);
      ctx.arc(cx + 58, cy + 16, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8b5a2b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx + 36, cy + 4);
      ctx.lineTo(cx + 42, cy + 16);
      ctx.lineTo(cx + 38, cy + 28);
      ctx.stroke();
      ctx.restore();
    }

    // Bouncy Mushrooms (Red-spotted Mario spring mushrooms!)
    for (const sp of st.springs) {
      const sx = sp.xPx - camX * TILE;
      const sy = sp.yPx - camY * TILE;
      if (sx < -100 || sx > CANVAS_W + 100) continue;
      const sqX = 1 + Math.sin(sp.bounce * Math.PI) * 0.28;
      const sqY = 1 - Math.sin(sp.bounce * Math.PI) * 0.25;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(sqX, sqY);
      // Stem
      ctx.fillStyle = '#fff3d6';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      roundRect(ctx, -16, -34, 32, 34, 10);
      ctx.fill();
      ctx.stroke();
      // Red spotted bouncy cap
      ctx.fillStyle = '#ff4d4f';
      ctx.beginPath();
      ctx.ellipse(0, -38, 42, 24, 0, Math.PI, 0);
      ctx.lineTo(42, -32);
      ctx.quadraticCurveTo(0, -24, -42, -32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // White polka spots
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-18, -44, 7, 0, Math.PI * 2);
      ctx.arc(0, -50, 8, 0, Math.PI * 2);
      ctx.arc(18, -44, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Rainbow Light Slide Ramp
    if (st.slideActive && st.data.slides.length) {
      for (const s of st.data.slides) {
        const sx0 = toX(s.x0);
        const sy0 = toY(s.y0);
        const sx1 = toX(s.x1);
        const sy1 = toY(s.y1);
        if (sx1 < -100 || sx0 > CANVAS_W + 100) continue;

        ctx.save();
        const fillGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
        fillGrad.addColorStop(0, 'rgba(255, 228, 94, 0.55)');
        fillGrad.addColorStop(0.5, 'rgba(126, 249, 255, 0.55)');
        fillGrad.addColorStop(1, 'rgba(255, 153, 214, 0.55)');
        ctx.fillStyle = fillGrad;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx1, sy1);
        ctx.lineTo(sx1, sy1 + 20);
        ctx.lineTo(sx0, sy1 + 20);
        ctx.closePath();
        ctx.fill();

        const railGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
        railGrad.addColorStop(0, '#ffe45e');
        railGrad.addColorStop(0.5, '#7ef9ff');
        railGrad.addColorStop(1, '#ff99d6');
        ctx.strokeStyle = INK;
        ctx.lineWidth = 26;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx1, sy1);
        ctx.stroke();

        ctx.strokeStyle = railGrad;
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx1, sy1);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        for (let k = 0; k < 14; k++) {
          const u = ((k / 14) + this.time * 0.55) % 1;
          ctx.beginPath();
          ctx.arc(lerp(sx0, sx1, u), lerp(sy0, sy1, u), 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Glowing dotted causal wires connecting gimmick switches / blocks to their locked Treasure Chest!
    for (const ch of st.chests) {
      if (ch.opened || !ch.locked) continue;
      const cx = ch.xPx - camX * TILE;
      const cy = ch.yPx - camY * TILE - 38;

      if (ch.lockType === 'switches') {
        for (const sw of ch.switches) {
          const sx = sw.xPx - camX * TILE;
          const sy = sw.yPx - camY * TILE;
          if (Math.max(sx, cx) < -100 || Math.min(sx, cx) > CANVAS_W + 100) continue;
          ctx.save();
          ctx.strokeStyle = sw.hit ? '#ffe047' : 'rgba(255, 112, 102, 0.75)';
          ctx.lineWidth = 5;
          ctx.setLineDash([10, 10]);
          ctx.lineDashOffset = -this.time * 36;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.restore();
        }
      } else if (ch.lockType === 'blocks') {
        for (const bc of ch.blockCoords) {
          const bx = toX(bc.x) + TILE * 0.5;
          const by = toY(bc.y) + TILE * 0.5;
          if (Math.max(bx, cx) < -100 || Math.min(bx, cx) > CANVAS_W + 100) continue;
          const blk = st.bumpBlocks.find((b) => b.x === bc.x && b.y === bc.y);
          ctx.save();
          ctx.strokeStyle = blk?.hitForChest ? '#ffe047' : 'rgba(255, 180, 50, 0.8)';
          ctx.lineWidth = 5;
          ctx.setLineDash([10, 10]);
          ctx.lineDashOffset = -this.time * 36;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Sky-upgrade visual hint signboards (shows Spring or Wing icon + ↑↑ right underneath sky chests!)
    for (const ch of st.chests) {
      if (!ch.hintSign || ch.opened) continue;
      const sx = toX(ch.hintSign.x) + TILE * 0.5;
      const sy = toY(ch.hintSign.y) + TILE;
      if (sx < -140 || sx > CANVAS_W + 140) continue;
      const signSpr = this.assets.sprite('stage_sign');
      const sh = TILE * 1.15;
      const sw = signSpr.width * (sh / signSpr.height);
      ctx.drawImage(signSpr, sx - sw / 2, sy - sh + 6, sw, sh);
      const iconSpr = this.assets.sprite(ch.hintSign.icon);
      const isc = Math.min(52 / iconSpr.width, 38 / iconSpr.height);
      ctx.drawImage(iconSpr, sx - (iconSpr.width * isc) / 2, sy - sh + 16, iconSpr.width * isc, iconSpr.height * isc);
      // Bouncing double up-arrow above signboard
      const ay = sy - sh - 18 + Math.sin(this.time * 6) * 6;
      ctx.fillStyle = '#ffe047';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.font = '900 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('▲', sx, ay);
      ctx.fillText('▲', sx, ay);
    }

    // During Pipe Warp, draw Poko clipped strictly ABOVE the pipe rim BEFORE drawing pipes!
    if (st.poko.warp) {
      const pW = st.poko;
      const pxW = pW.x - camX * TILE;
      const pyW = pW.y - camY * TILE;
      const rimScreenY = pW.warp.pipeRimY - camY * TILE + 6;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, CANVAS_W, Math.max(0, rimScreenY));
      ctx.clip();
      if (this._wonderForm()) this._drawWonderBody(ctx, pxW, pyW, pW.facing);
      else this._drawPoko(ctx, pxW, pyW, TILE * 1.82, { facing: pW.facing, state: 'idle' });
      ctx.restore();
    }

    // Pipes + in-world bouncing down arrow (only on enterable pipes!)
    for (const pipe of geom.pipes) {
      const px = toX(pipe.x);
      if (px + pipe.w * TILE < -TILE || px > CANVAS_W + TILE) continue;
      this.assets.drawPipe(ctx, px - 4, toY(pipe.y) - 4, pipe.w * TILE + 8, pipe.h * TILE + 8);
      if (st.onPipe && st.onPipe.x === pipe.x && st.onPipe.y === pipe.y) {
        const ax = px + pipe.w * TILE * 0.5;
        const ay = Math.max(36, toY(pipe.y) - 165) + Math.sin(this.time * 7) * 8;
        ctx.save();
        ctx.fillStyle = '#4fb848';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(ax, ay + 24);
        ctx.lineTo(ax - 20, ay - 6);
        ctx.lineTo(ax + 20, ay - 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Bump blocks (with star badge on blocks linked to a Treasure Chest!)
    const blkSpr = this.assets.sprite('bump_block');
    for (const blk of st.bumpBlocks) {
      const px = toX(blk.x);
      if (px < -TILE || px > CANVAS_W + TILE) continue;
      const py = toY(blk.y) - Math.sin(blk.bounce * Math.PI) * 18;
      ctx.save();
      if (blk.coinsLeft <= 0 && (!blk.linkedChestId || blk.hitForChest)) {
        ctx.filter = 'brightness(0.84) saturate(0.65)';
      }
      ctx.drawImage(blkSpr, px, py, TILE, TILE);
      ctx.restore();
      if (blk.linkedChestId) {
        this._drawStarShape(ctx, px + TILE * 0.5, py + TILE * 0.5, 22, blk.hitForChest ? '#ffe047' : '#ff6b6b', INK, 3);
      }
    }

    // Checkpoint
    {
      const cx = st.checkpoint.xPx - camX * TILE;
      const cy = st.checkpoint.yPx - camY * TILE;
      if (cx > -150 && cx < CANVAS_W + 150) {
        const fl = this.assets.sprite('checkpoint');
        const fh = TILE * 1.5;
        const fw = fl.width * (fh / fl.height);
        ctx.drawImage(fl, cx - fw * 0.35, cy - fh + 6, fw, fh);
        if (st.checkpoint.reached) {
          ctx.fillStyle = '#ffe066';
          ctx.beginPath();
          ctx.arc(cx + 22, cy - fh + 32, 8 + Math.sin(this.time * 8) * 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Glowing Star Switch Rings (unlit = pulsing coral ring; lit = golden completed star ring!)
    for (const ch of st.chests) {
      if (ch.lockType !== 'switches' || ch.opened) continue;
      for (const sw of ch.switches) {
        const sx = sw.xPx - camX * TILE;
        const sy = sw.yPx - camY * TILE + (sw.hit ? 0 : Math.sin(this.time * 5 + sw.idx) * 5);
        if (sx < -90 || sx > CANVAS_W + 90) continue;
        ctx.save();
        if (sw.hit) {
          ctx.strokeStyle = '#ff9b26';
          ctx.lineWidth = 5;
          ctx.fillStyle = 'rgba(255, 224, 90, 0.72)';
          ctx.beginPath();
          ctx.arc(sx, sy, 25, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          this._drawStarShape(ctx, sx, sy, 16, '#fff8dc', INK, 2.5);
        } else {
          ctx.strokeStyle = '#ff5e5b';
          ctx.lineWidth = 7;
          ctx.fillStyle = 'rgba(255, 224, 90, 0.32)';
          ctx.beginPath();
          ctx.arc(sx, sy, 30 + Math.sin(this.time * 6) * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          this._drawStarShape(ctx, sx, sy, 18, '#ffe047', INK, 3);
        }
        ctx.restore();
      }
    }

    // Golden Treasure Chests (Locked barrier + ○ ○ ○ progress lamps + hint bubble when bumped!)
    const chestSpr = this.assets.sprite('treasure_chest');
    for (const ch of st.chests) {
      if (ch.opened) continue;
      const shake = ch.shakeTimer > 0 ? Math.sin(this.time * 55) * 6 : 0;
      const cx = ch.xPx - camX * TILE + shake;
      const cy = ch.yPx - camY * TILE;
      if (cx < -160 || cx > CANVAS_W + 160) continue;
      const chH = TILE * 1.05;
      const chW = chestSpr.width * (chH / chestSpr.height);

      if (!ch.locked) {
        const glow = 50 + Math.sin(this.time * 5) * 6;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 224, 90, 0.5)';
        ctx.beginPath();
        ctx.arc(cx, cy - chH * 0.48, glow, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      this._drawGroundShadow(ctx, cx, cy - 2, 34, 8);
      ctx.save();
      if (ch.locked) ctx.globalAlpha = 0.85;
      ctx.drawImage(chestSpr, cx - chW / 2, cy - chH + 4, chW, chH);
      ctx.restore();

      if (ch.locked) {
        // Translucent forcefield bubble + golden padlock
        ctx.save();
        ctx.fillStyle = 'rgba(130, 200, 255, 0.28)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy - chH * 0.48, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        this._drawPadlockIcon(ctx, cx, cy - chH * 0.44, 18);

        // Progress lamps (○ ○ ○) above multi-step gimmick chests!
        if (ch.totalSteps > 1) {
          const gap = 28;
          const startX = cx - ((ch.totalSteps - 1) * gap) / 2;
          const ly = cy - chH - 22;
          for (let i = 0; i < ch.totalSteps; i++) {
            const lit = i < ch.progress;
            ctx.fillStyle = lit ? '#ffe047' : 'rgba(255, 250, 238, 0.85)';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(startX + i * gap, ly, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        // Non-verbal hint bubble when player bumps a locked chest!
        if (ch.hintTimer > 0) {
          const hy = cy - chH - 64;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4;
          roundRect(ctx, cx - 44, hy - 28, 88, 56, 18);
          ctx.fill();
          ctx.stroke();
          if (ch.lockType === 'key_enemy') {
            this._drawGoldenKeyIcon(ctx, cx, hy, 22);
          } else if (ch.lockType === 'blocks') {
            ctx.drawImage(blkSpr, cx - 18, hy - 18, 36, 36);
          } else {
            this._drawStarShape(ctx, cx, hy, 18, '#ff5e5b', INK, 3);
          }
        }
      }
    }

    // Wonder Flower (smiling glowing cyan Mario Wonder flower!)
    if (st.wonderFlower && !st.wonderFlower.taken) {
      const wx = st.wonderFlower.xPx - camX * TILE;
      const wy = st.wonderFlower.yPx - camY * TILE - 42 + Math.sin(this.time * 4.5) * 8;
      if (wx > -120 && wx < CANVAS_W + 120) {
        ctx.save();
        ctx.translate(wx, wy);
        // Spinning radiant aura
        ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.beginPath();
        ctx.arc(0, 0, 48 + Math.sin(this.time * 6) * 6, 0, Math.PI * 2);
        ctx.fill();
        // 6 glowing blue petals
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI * 2) / 6 + this.time * 1.4;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = k % 2 === 0 ? '#38bdf8' : '#7dd3fc';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.ellipse(0, -24, 13, 18, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        // Smiling face center
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(-5.5, -2, 2.8, 0, Math.PI * 2);
        ctx.arc(5.5, -2, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 2, 6, 0.15, Math.PI - 0.15);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Wonder Seed (shimmering pink-gold jewel seed!)
    if (st.wonderSeed && !st.wonderSeed.taken) {
      const sx = st.wonderSeed.xPx - camX * TILE;
      const sy = st.wonderSeed.yPx - camY * TILE - 44 + Math.sin(this.time * 5) * 9;
      if (sx > -120 && sx < CANVAS_W + 120) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = 'rgba(244, 114, 182, 0.38)';
        ctx.beginPath();
        ctx.arc(0, 0, 46 + Math.sin(this.time * 7) * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(Math.sin(this.time * 3) * 0.14);
        ctx.fillStyle = '#f472b6';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -34);
        ctx.quadraticCurveTo(28, -4, 0, 32);
        ctx.quadraticCurveTo(-28, -4, 0, -34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        this._drawStarShape(ctx, 0, 2, 13, '#ffe047', INK, 2.5);
        ctx.restore();
      }
    }

    // Goal Landmarks: Classic Mario Golden Goal Pole + Flower House + Neighbor!
    {
      const signX = toX(st.data.goal.signX);
      const signY = toY(st.data.goal.signY) + TILE;
      if (signX > -160 && signX < CANVAS_W + 160) {
        const signName = st.data.deliveryItem === 'strawberry' ? 'strawberry_sign' : 'apple_sign';
        const sign = this.assets.sprite(signName);
        const sh = TILE * 1.3;
        const sw = sign.width * (sh / sign.height);
        this._drawGroundShadow(ctx, signX + TILE * 0.5, signY - 2, 24, 6);
        ctx.drawImage(sign, signX + TILE * 0.5 - sw / 2, signY - sh + 6, sw, sh);
      }

      // Golden Goal Pole!
      const poleX = toX(st.data.goal.poleX);
      const poleTopY = toY(st.data.goal.poleTopY);
      const poleBotY = toY(GROUND);
      if (poleX > -180 && poleX < CANVAS_W + 180) {
        // Base pedestal block
        ctx.save();
        ctx.fillStyle = '#ff9b26';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        roundRect(ctx, poleX - 24, poleBotY - 28, 48, 30, 8);
        ctx.fill();
        ctx.stroke();

        // Shining golden pole shaft
        const shaftGrad = ctx.createLinearGradient(poleX - 8, 0, poleX + 8, 0);
        shaftGrad.addColorStop(0, '#ffd447');
        shaftGrad.addColorStop(0.5, '#fff6cc');
        shaftGrad.addColorStop(1, '#e69d00');
        ctx.fillStyle = shaftGrad;
        roundRect(ctx, poleX - 8, poleTopY, 16, poleBotY - poleTopY - 22, 6);
        ctx.fill();
        ctx.stroke();

        // Waving Goal Flag (slides down & turns into Poko's green star flag!)
        const flagWorldY = st.goalSequence ? st.goalSequence.flagY : st.data.goal.poleTopY * TILE + 26;
        const fy = flagWorldY - camY * TILE;
        const wave = Math.sin(this.time * 7) * 6;
        const flipped = Boolean(st.goalSequence?.flagFlipped);
        ctx.fillStyle = flipped ? '#4fb848' : '#ff4d4f';
        ctx.beginPath();
        ctx.moveTo(poleX + 6, fy);
        ctx.quadraticCurveTo(poleX + 54, fy + 10 + wave, poleX + 96, fy + 24 + wave * 0.6);
        ctx.lineTo(poleX + 6, fy + 50);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        this._drawStarShape(ctx, poleX + 42, fy + 25 + wave * 0.3, 12, '#ffe047', INK, 2.5);

        // Glowing Golden Star Finial at the very TOP of the Goal Pole!
        ctx.fillStyle = 'rgba(255, 224, 90, 0.52)';
        ctx.beginPath();
        ctx.arc(poleX, poleTopY - 8, 34 + Math.sin(this.time * 6) * 5, 0, Math.PI * 2);
        ctx.fill();
        this._drawStarShape(ctx, poleX, poleTopY - 8, 22, '#ffe047', INK, 3.5);
        ctx.restore();
      }

      // Flower House + Cheering Neighbor behind the Goal Pole!
      const houseX = toX(st.data.goal.houseX);
      const houseFootY = toY(st.data.goal.houseY) + TILE;
      if (houseX > -320 && houseX < CANVAS_W + 320) {
        const arch = this.assets.sprite('goal_arch');
        const ah = TILE * 2.55;
        const aw = arch.width * (ah / arch.height);
        ctx.drawImage(arch, houseX - aw / 2, houseFootY - ah + 10, aw, ah);

        this._drawGroundShadow(ctx, houseX, houseFootY - 2, 46, 9);
        const celebrate = Boolean(st.goalSequence);
        const delivered = Boolean(st.goalSequence?.delivered);
        const nbrSpr = this.assets.sprite(celebrate || st.data.deliveryItem === 'strawberry' ? 'neighbor_wave' : 'neighbor_sign');
        const nh = TILE * 1.55;
        const nw = nbrSpr.width * (nh / nbrSpr.height);
        const hop = celebrate ? -Math.abs(Math.sin(this.time * 12)) * 24 : 0;
        ctx.drawImage(nbrSpr, houseX - nw / 2 - (celebrate ? 0 : 12), houseFootY - nh + 4 + hop, nw, nh);

        if (st.goalSequence?.phase === 'result') {
          // The clear card draws its own ありがとう bubble, kept on screen.
        } else {
        const bx = houseX;
        const by = houseFootY - ah - 26 + Math.sin(this.time * 3.2) * 5;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        roundRect(ctx, bx - 98, by - 30, 196, 56, 20);
        ctx.fill();
        ctx.stroke();

        const fr = this.assets.sprite(st.data.deliveryItem);
        const r = 34 / Math.max(fr.width, fr.height);
        ctx.drawImage(fr, bx - 82, by - 2 - (fr.height * r) / 2, fr.width * r, fr.height * r);
        ctx.fillStyle = INK;
        ctx.font = '800 24px "Hiragino Maru Gothic ProN", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const bubbleText = celebrate ? (delivered ? 'ありがとう！' : 'やったー！') : st.data.deliveryWord;
        ctx.fillText(bubbleText, bx + 20, by - 1);
        }
      }
    }

    // Maru-Bells
    const bellSpr = this.assets.sprite('bell');
    for (const bell of st.bells) {
      const bx = bell.xPx - camX * TILE;
      const by = bell.yPx - camY * TILE;
      if (bx < -120 || bx > CANVAS_W + 120) continue;
      this._drawGroundShadow(ctx, bx, by - 2, 22, 6);
      const bh = TILE * 1.28;
      const bw = bellSpr.width * (bh / bellSpr.height);
      const swing = bell.ringTimer > 0 ? Math.sin(this.time * 42) * 0.28 : Math.sin(this.time * 3) * 0.05;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(swing);
      ctx.drawImage(bellSpr, -bw / 2, -bh + 4, bw, bh);
      ctx.restore();
    }

    // Delivery item pickup
    if (!st.pickup.taken) {
      const fx = st.pickup.xPx - camX * TILE;
      const fy = st.pickup.yPx - camY * TILE;
      if (fx > -120 && fx < CANVAS_W + 120) {
        const fr = this.assets.sprite(st.pickup.kind);
        const fh = TILE * 0.96;
        const fw = fr.width * (fh / fr.height);
        const bob = Math.sin(this.time * 4.5) * 6;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 240, 140, 0.45)';
        ctx.beginPath();
        ctx.arc(fx, fy - fh * 0.5 + bob, 44 + Math.sin(this.time * 5) * 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        this._drawGroundShadow(ctx, fx, fy - 2, 24, 6);
        ctx.drawImage(fr, fx - fw / 2, fy - fh + bob, fw, fh);
      }
    }

    // Coins
    const coinSpr = this.assets.sprite('coin');
    for (const c of st.coins) {
      if (c.collected) continue;
      const dance = st.wonder.active ? Math.sin(this.time * (st.data.wonderKind === 'turbo_slide' ? 14 : 7) + c.bobPhase) * 16 : 0;
      const cx = c.x - camX * TILE;
      const cy = c.y - camY * TILE + Math.sin(this.time * 4 + c.bobPhase) * 5 - dance;
      if (cx < -60 || cx > CANVAS_W + 60) continue;
      if (c.magnetized) {
        ctx.save();
        ctx.strokeStyle = 'rgba(94, 184, 255, 0.7)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(st.poko.x - camX * TILE, st.poko.y - camY * TILE - 50);
        ctx.stroke();
        ctx.restore();
      }
      const spinW = 0.72 + Math.abs(Math.cos(this.time * 3.2 + c.bobPhase)) * 0.28;
      const ch = TILE * 0.72;
      const cw = ch * spinW;
      ctx.drawImage(coinSpr, cx - cw / 2, cy - ch / 2, cw, ch);
    }

    // Enemies (with floating Golden Key above key-carrying Kurikoro!)
    const kuriWalk = this.assets.sprite('kurikoro_walk');
    const kuriSquish = this.assets.sprite('kurikoro_squish');
    for (const e of st.enemies) {
      if (!e.alive && e.squishTimer <= 0 && !e.blownAway) continue;
      const dance = st.wonder.active && e.alive ? Math.abs(Math.sin(this.time * (st.data.wonderKind === 'turbo_slide' ? 12 : 7) + e.id)) * (st.data.wonderKind === 'turbo_slide' ? 28 : 18) : 0;
      const ex = e.x - camX * TILE;
      const ey = e.y - camY * TILE - dance;
      if (ex < -140 || ex > CANVAS_W + 140 || ey > CANVAS_H + 160) continue;

      if (e.alive || e.blownAway) {
        const eh = TILE * 1.04;
        const ew = kuriWalk.width * (eh / kuriWalk.height);
        const waddle = Math.sin(this.time * (e.kind === 'fast' ? 17 : 11) + e.id) * 0.09;
        if (!e.blownAway) this._drawGroundShadow(ctx, ex, (e.groundY || e.y) - camY * TILE - 2, 30, 8);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.scale(e.vx > 0 ? -1 : 1, e.blownAway ? -1 : 1);
        ctx.rotate(waddle);

        // Cute flapping white wings on Winged Hopping Kurikoro!
        if (e.kind === 'hop') {
          const flap = Math.sin(this.time * 18 + e.id) * 0.42;
          for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(side * 24, -eh * 0.56);
            ctx.rotate(side * (0.3 + flap));
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(side * 12, 0, 16, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }

        ctx.drawImage(kuriWalk, -ew / 2, -eh + 4, ew, eh);

        // Red speed headband on Fast Kurikoro so kid reads speed instantly!
        if (e.kind === 'fast') {
          ctx.fillStyle = '#ff4d4f';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.5;
          roundRect(ctx, -24, -eh + 20, 48, 10, 4);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        // Big sparkling Golden Key bobbing over key-carrying Kurikoro!
        if (e.alive && e.carriesKeyFor && !e.keyDropped) {
          const ky = ey - eh - 22 + Math.sin(this.time * 6) * 6;
          ctx.save();
          ctx.fillStyle = 'rgba(255, 224, 90, 0.5)';
          ctx.beginPath();
          ctx.arc(ex, ky, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          this._drawGoldenKeyIcon(ctx, ex, ky, 24);
        }
      } else {
        const eh = TILE * 0.62;
        const ew = kuriSquish.width * (eh / kuriSquish.height);
        ctx.save();
        ctx.globalAlpha = clamp(e.squishTimer * 2, 0, 1);
        ctx.drawImage(kuriSquish, ex - ew / 2, ey - eh + 4, ew, eh);
        ctx.restore();
      }
    }

    // Flying Golden Keys & Star Orbs arcing toward chests!
    for (const orb of st.flyingOrbs) {
      const u = clamp(orb.t / orb.dur, 0, 1);
      const wx = lerp(orb.sx, orb.tx, u);
      const wy = lerp(orb.sy, orb.ty, u) - Math.sin(u * Math.PI) * 110;
      const sx = wx - camX * TILE;
      const sy = wy - camY * TILE;
      if (orb.kind === 'key') {
        this._drawGoldenKeyIcon(ctx, sx, sy, 28);
      } else {
        this._drawStarShape(ctx, sx, sy, 20, '#ffe047', INK, 3);
      }
    }

    // Poko / Vehicle (skip here if warping — already drawn clipped behind pipe!)
    const p = st.poko;
    const px = p.x - camX * TILE;
    const py = p.y - camY * TILE;
    const wonderForm = this._wonderForm();
    if (!p.warp) {
      if (p.onGround && !p.bubble) {
        this._drawGroundShadow(ctx, px, py - 2, wonderForm ? 86 : this.save.equippedVehicle === 'foot' ? 34 : 54, wonderForm ? 12 : 9);
      }
      const pState = p.sliding ? 'slide' : !p.onGround ? 'jump' : Math.abs(p.vx) > 20 ? 'run' : 'idle';
      const blinkAlpha = p.invuln > 0 && Math.floor(this.time * 18) % 2 === 0 ? 0.45 : 1;
      if (wonderForm) {
        this._drawWonderBody(ctx, px, py, p.facing, p.squashX, p.squashY, blinkAlpha);
      } else {
        this._drawPoko(ctx, px, py, TILE * 1.82, {
          facing: p.facing,
          state: pState,
          squashX: p.squashX,
          squashY: p.squashY,
          alpha: blinkAlpha,
        });
        this._drawVehicleFx(ctx, px, py, p.facing || 1, st);
      }
    }

    if (p.bubble) {
      const bubbleR = wonderForm ? 148 : 78;
      const bubbleY = wonderForm ? py - 120 : py - 68;
      ctx.save();
      ctx.fillStyle = 'rgba(220, 246, 255, 0.42)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(px, bubbleY, bubbleR + Math.sin(this.time * 12) * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Stage-start visual goal card
    if (st.introTimer > 0 && !st.cardPopup) {
      const alpha = clamp(st.introTimer * 2, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = CREAM;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      roundRect(ctx, CANVAS_W / 2 - 185, 98, 370, 96, 28);
      ctx.fill();
      ctx.stroke();
      const nbr = this.assets.sprite('neighbor_wave');
      const nh = 70;
      ctx.drawImage(nbr, CANVAS_W / 2 - 156, 111, nbr.width * (nh / nbr.height), nh);
      const fr = this.assets.sprite(st.data.deliveryItem);
      const frR = 54 / Math.max(fr.width, fr.height);
      ctx.drawImage(fr, CANVAS_W / 2 - 64, 146 - (fr.height * frR) / 2, fr.width * frR, fr.height * frR);
      ctx.fillStyle = INK;
      ctx.font = '900 32px "Hiragino Maru Gothic ProN", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${st.data.deliveryWord}！`, CANVAS_W / 2 + 78, 146);
      ctx.restore();
    }

    // Treasure Chest Vehicle Card Discovery Overlay (shrinks & flies toward top-right Zukan at end!)
    if (st.cardPopup) {
      const cp = st.cardPopup;
      const enter = clamp(cp.t / 0.2, 0, 1);
      const flyOut = cp.t > cp.dur - 0.35 ? clamp((cp.t - (cp.dur - 0.35)) / 0.35, 0, 1) : 0;
      const cx = lerp(CANVAS_W / 2, CANVAS_W - 110, flyOut * flyOut);
      const cy = lerp(220, 56, flyOut * flyOut);
      const sc = (0.75 + 0.25 * enter) * (1 - flyOut * 0.78);
      ctx.save();
      ctx.globalAlpha = Math.min(enter, 1 - flyOut * 0.6);
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);

      ctx.fillStyle = 'rgba(255, 250, 238, 0.98)';
      ctx.strokeStyle = cp.card.color;
      ctx.lineWidth = 8;
      roundRect(ctx, -220, -112, 440, 224, 34);
      ctx.fill();
      ctx.stroke();

      const spr = this.assets.sprite(cp.card.sprite);
      const r = Math.min(240 / spr.width, 122 / spr.height);
      ctx.drawImage(spr, -(spr.width * r) / 2, -24 - (spr.height * r) / 2, spr.width * r, spr.height * r);

      this._drawReadingWord(ctx, cp.card.name, 0, 70, cp.t - 0.9, 34, cp.card.color, cp.card.mora);
      ctx.restore();
    }

    // Sky Fireworks Rings during Goal Celebration!
    for (const fw of st.fireworks) {
      const fx = fw.x - camX * TILE;
      const fy = fw.y - camY * TILE;
      const u = clamp(fw.t / fw.dur, 0, 1);
      ctx.save();
      ctx.globalAlpha = 1 - u;
      ctx.strokeStyle = fw.color;
      ctx.lineWidth = 5 * (1 - u * 0.6);
      ctx.beginPath();
      ctx.arc(fx, fy, 16 + u * 86, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI * 2) / 10 + u * 0.4;
        const r = 18 + u * 92;
        this._drawStarShape(ctx, fx + Math.cos(a) * r, fy + Math.sin(a) * r, 8 * (1 - u * 0.5), fw.color, '#ffffff', 1.5);
      }
      ctx.restore();
    }

    if (st.goalSequence && st.goalSequence.phase === 'result') {
      this._drawGoalCard(ctx, st);
      this._drawThanksBubble(ctx, st);
    }

    this._drawHud(ctx, st.data.title, this.save.coins, p.hasItem ? st.data.deliveryItem : null);
  }

  _renderParticles(ctx) {
    const offX = this.scene === 'stage' && this.stage ? this.stage.camX * TILE : 0;
    const offY = this.scene === 'stage' && this.stage ? this.stage.camY * TILE : 0;
    for (const p of this.particles) {
      const sx = p.x - offX;
      const sy = p.y - offY;
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      if (p.star) {
        ctx.translate(sx, sy);
        ctx.rotate(this.time * 6);
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
          const b = a + Math.PI / 5;
          ctx.lineTo(Math.cos(a) * p.size, Math.sin(a) * p.size);
          ctx.lineTo(Math.cos(b) * p.size * 0.45, Math.sin(b) * p.size * 0.45);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _renderPopups(ctx) {
    const offX = this.scene === 'stage' && this.stage ? this.stage.camX * TILE : 0;
    const offY = this.scene === 'stage' && this.stage ? this.stage.camY * TILE : 0;
    for (const pop of this.popups) {
      const sx = pop.x - offX;
      const sy = pop.y - offY;
      ctx.save();
      ctx.globalAlpha = clamp(pop.life * 1.4, 0, 1);
      ctx.font = '900 32px "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeText(pop.text, sx, sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sx, sy);
      ctx.restore();
    }
  }

  _renderTransition(ctx) {
    if (!this.transition) return;
    const u = clamp(this.transition.t / this.transition.dur, 0, 1);
    const maxR = Math.hypot(CANVAS_W / 2, CANVAS_H / 2) + 20;
    const radius = this.transition.phase === 'out' ? lerp(maxR, 0, u * u) : lerp(0, maxR, 1 - (1 - u) * (1 - u));

    ctx.save();
    ctx.fillStyle = '#3a281c';
    ctx.beginPath();
    ctx.rect(0, 0, CANVAS_W, CANVAS_H);
    ctx.arc(CANVAS_W / 2, CANVAS_H / 2, Math.max(0, radius), 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.restore();
  }
}
