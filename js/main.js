/**
 * Entry point: loads assets, binds Keyboard + Toddler-safe Multi-Touch + Gamepad + Hold-to-Confirm parent buttons.
 */

import { Assets } from './assets.js';
import { SoundEngine } from './audio.js';
import { Game, CANVAS_W, CANVAS_H } from './game.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const touchControls = document.getElementById('touch-controls');
const btnLeft = document.getElementById('btn-left');
const btnRight = document.getElementById('btn-right');
const btnDown = document.getElementById('btn-down');
const btnJump = document.getElementById('btn-jump');
const iconJumpUp = document.getElementById('icon-jump-up');
const iconJumpDouble = document.getElementById('icon-jump-double');
const jumpEnterWrap = document.getElementById('jump-enter-wrap');
const jumpLabel = document.getElementById('jump-label');
const dpadZone = document.getElementById('dpad-zone');

const btnReset = document.getElementById('btn-reset');
const btnRest = document.getElementById('btn-rest');
const restLabel = document.getElementById('rest-label');
const btnZukan = document.getElementById('btn-zukan');
const btnMap = document.getElementById('btn-map');
const btnSound = document.getElementById('btn-sound');
const iconSoundOn = document.getElementById('icon-sound-on');
const iconSoundOff = document.getElementById('icon-sound-off');

function drawLoading(progress) {
  ctx.fillStyle = '#7ec6ff';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#fffaee';
  ctx.strokeStyle = '#3a281c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(CANVAS_W / 2 - 220, CANVAS_H / 2 - 34, 440, 68, 34);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffcc42';
  const barW = Math.max(24, Math.round(416 * progress));
  ctx.beginPath();
  ctx.roundRect(CANVAS_W / 2 - 208, CANVAS_H / 2 - 22, barW, 44, 22);
  ctx.fill();

  ctx.fillStyle = '#3a281c';
  ctx.font = '800 32px "Hiragino Maru Gothic ProN", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('じゅんびちゅう…', CANVAS_W / 2, CANVAS_H / 2 - 68);
}

/**
 * Reusable hold-to-confirm ring helper (prevents accidental 3yo taps on Reset & Stage Map exit).
 */
function bindHoldButton(btn, getHoldMs, onConfirm) {
  const bar = btn.querySelector('.hold-ring-bar');
  const CIRC = 151;
  let rafId = null;
  let startTs = 0;
  let active = false;

  const cancel = () => {
    active = false;
    btn.classList.remove('holding');
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (bar) bar.style.strokeDashoffset = String(CIRC);
  };

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const holdMs = getHoldMs();
    if (holdMs <= 0) {
      onConfirm();
      return;
    }
    btn.setPointerCapture(e.pointerId);
    active = true;
    startTs = performance.now();
    btn.classList.add('holding');

    const tick = (now) => {
      if (!active) return;
      const frac = Math.min(1, (now - startTs) / holdMs);
      if (bar) bar.style.strokeDashoffset = String(CIRC * (1 - frac));
      if (frac >= 1) {
        cancel();
        onConfirm();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  });

  btn.addEventListener('pointerup', cancel);
  btn.addEventListener('pointercancel', cancel);
}

async function boot() {
  drawLoading(0.05);
  const assets = new Assets();
  await assets.loadAll((p) => drawLoading(p));

  const sound = new SoundEngine();
  let mapRequiresHold = false;

  const uiHooks = {
    setControlsVisible(v) {
      touchControls.classList.toggle('hidden', !v);
    },
    setMapBtnVisible(v, requireHold = false) {
      btnMap.classList.toggle('hidden', !v);
      mapRequiresHold = requireHold;
    },
    setZukanBtnVisible(v) {
      btnZukan.classList.toggle('hidden', !v);
    },
    setResetBtnVisible(v) {
      btnReset.classList.toggle('hidden', !v);
    },
    setRestBtnVisible(v, minutes = 0) {
      btnRest.classList.toggle('hidden', !v);
      restLabel.textContent = minutes === 10 ? '10ぷん' : minutes === 15 ? '15ぷん' : 'やすみ';
    },
    setDownHint(v) {
      btnDown.classList.toggle('hidden', !v);
    },
    setEnterMode(active, text = 'あそぶ') {
      btnJump.classList.toggle('enter-mode', active);
      if (active) {
        btnJump.classList.remove('double-ready');
        iconJumpUp.classList.add('hidden');
        iconJumpDouble.classList.add('hidden');
        jumpEnterWrap.classList.remove('hidden');
        jumpLabel.textContent = text;
      } else {
        jumpEnterWrap.classList.add('hidden');
        const dbl = btnJump.classList.contains('double-ready');
        iconJumpUp.classList.toggle('hidden', dbl);
        iconJumpDouble.classList.toggle('hidden', !dbl);
      }
    },
    setDoubleJumpReady(ready) {
      if (btnJump.classList.contains('enter-mode')) return;
      btnJump.classList.toggle('double-ready', ready);
      iconJumpUp.classList.toggle('hidden', ready);
      iconJumpDouble.classList.toggle('hidden', !ready);
    },
  };

  const game = new Game(canvas, assets, sound, uiHooks);
  window.__game = game;

  // Bind hold-to-confirm buttons:
  // - Adult Reset on Title: 2.5s hold (zero risk of toddler accidental wipe)
  // - Map exit during Stage: 0.55s hold (prevents accidental mid-stage exit); instant in Shop
  bindHoldButton(btnReset, () => 2500, () => {
    sound.unlock();
    game.resetSave();
    restLabel.textContent = 'やすみ';
  });
  bindHoldButton(btnRest, () => 800, () => {
    sound.unlock();
    game.cycleRest();
    const minutes = game.save.restMinutes;
    restLabel.textContent = minutes === 10 ? '10ぷん' : minutes === 15 ? '15ぷん' : 'やすみ';
  });
  bindHoldButton(btnMap, () => (mapRequiresHold ? 550 : 0), () => {
    game.handleMapButton();
  });
  btnZukan.addEventListener('click', (e) => {
    e.stopPropagation();
    game.handleZukanButton();
  });

  const keys = { left: false, right: false, down: false, jump: false };
  const touch = { left: false, right: false, down: false, jump: false };
  const pad = { left: false, right: false, down: false, jump: false };
  let prevJump = false;
  let prevDown = false;

  function syncInput() {
    const jumpNow = keys.jump || touch.jump || pad.jump;
    const downNow = keys.down || touch.down || pad.down;
    game.input.left = keys.left || touch.left || pad.left;
    game.input.right = keys.right || touch.right || pad.right;
    game.input.down = downNow;
    game.input.jumpHeld = jumpNow;
    if (jumpNow && !prevJump) game.input.jumpJustPressed = true;
    if (downNow && !prevDown) game.input.downJustPressed = true;
    prevJump = jumpNow;
    prevDown = downNow;

    btnLeft.classList.toggle('active', game.input.left);
    btnRight.classList.toggle('active', game.input.right);
    btnDown.classList.toggle('active', game.input.down);
    btnJump.classList.toggle('active', game.input.jumpHeld);
  }

  window.addEventListener('keydown', (e) => {
    sound.unlock();
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = true;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') keys.jump = true;
    if (e.shiftKey && e.code === 'KeyR' && game.scene === 'title') {
      game.resetSave();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyZ') keys.jump = false;
  });

  window.addEventListener('blur', () => {
    keys.left = keys.right = keys.down = keys.jump = false;
    touch.left = touch.right = touch.down = touch.jump = false;
  });

  // Safe multi-touch D-pad with outer release boundary & neutral center deadzone
  const dpadPointers = new Map();

  function recalcDpad() {
    let l = false;
    let r = false;
    let d = false;
    const leftRect = btnLeft.getBoundingClientRect();
    const rightRect = btnRight.getBoundingClientRect();
    const zoneRect = dpadZone.getBoundingClientRect();
    const downVisible = !btnDown.classList.contains('hidden');
    const downRect = downVisible ? btnDown.getBoundingClientRect() : null;
    const midX = (leftRect.right + rightRect.left) / 2;
    const margin = 52;

    for (const pt of dpadPointers.values()) {
      // Release direction if finger drifted far outside the D-pad area
      if (
        pt.x < zoneRect.left - margin ||
        pt.x > zoneRect.right + margin ||
        pt.y < zoneRect.top - margin ||
        pt.y > zoneRect.bottom + margin
      ) {
        continue;
      }
      if (downRect && pt.y <= downRect.bottom + 10 && pt.x >= downRect.left - 16 && pt.x <= downRect.right + 16) {
        d = true;
      } else if (pt.x < midX - 6) {
        l = true;
      } else if (pt.x > midX + 6) {
        r = true;
      }
    }
    touch.left = l;
    touch.right = r;
    touch.down = d;
  }

  dpadZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlock();
    dpadZone.setPointerCapture(e.pointerId);
    dpadPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recalcDpad();
  });

  dpadZone.addEventListener('pointermove', (e) => {
    if (!dpadPointers.has(e.pointerId)) return;
    e.preventDefault();
    dpadPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    recalcDpad();
  });

  const endDpad = (e) => {
    if (dpadPointers.delete(e.pointerId)) recalcDpad();
  };
  dpadZone.addEventListener('pointerup', endDpad);
  dpadZone.addEventListener('pointercancel', endDpad);

  const jumpPointers = new Set();
  btnJump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlock();
    btnJump.setPointerCapture(e.pointerId);
    jumpPointers.add(e.pointerId);
    touch.jump = true;
  });
  const endJump = (e) => {
    jumpPointers.delete(e.pointerId);
    touch.jump = jumpPointers.size > 0;
  };
  btnJump.addEventListener('pointerup', endJump);
  btnJump.addEventListener('pointercancel', endJump);

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlock();
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const cy = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    game.handleCanvasTap(cx, cy);
  });

  btnSound.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.unlock();
    const muted = sound.toggleMute();
    iconSoundOn.classList.toggle('hidden', muted);
    iconSoundOff.classList.toggle('hidden', !muted);
  });

  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let l = false;
    let r = false;
    let d = false;
    let j = false;
    for (const gp of pads) {
      if (!gp) continue;
      if (gp.axes[0] < -0.35 || gp.buttons[14]?.pressed) l = true;
      if (gp.axes[0] > 0.35 || gp.buttons[15]?.pressed) r = true;
      if (gp.axes[1] > 0.45 || gp.buttons[13]?.pressed) d = true;
      if (gp.buttons[0]?.pressed || gp.buttons[1]?.pressed || gp.buttons[2]?.pressed || gp.buttons[12]?.pressed) j = true;
    }
    pad.left = l;
    pad.right = r;
    pad.down = d;
    pad.jump = j;
  }

  let lastTs = performance.now();
  function frame(ts) {
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    pollGamepad();
    syncInput();
    game.update(dt);
    game.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  ctx.fillStyle = '#fffaee';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#c84b31';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`読み込みエラー: ${err.message}`, 60, 100);
});
