(() => {
  "use strict";

  const DATA = window.PORTRAIT_DATA;
  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d", { alpha: false });
  const hint = document.getElementById("hint");

  const R_HAIR = 0, R_FACE = 1, R_GLASSES = 2;

  const COLS = DATA.cols;
  const ROWS = DATA.rows;
  const RAMP = DATA.ramp;
  const raw = DATA.cells;
  const N = raw.length;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- typed-array cell storage (no per-frame allocation) ----
  const col = new Uint16Array(N);
  const row = new Uint16Array(N);
  const charIdx = new Uint8Array(N);
  const baseLum = new Uint8Array(N);
  const region = new Uint8Array(N);
  const hairWeight = new Float32Array(N);
  const strand = new Uint8Array(N);
  const seedA = new Float32Array(N);
  const seedB = new Float32Array(N);
  const spawnT = new Float32Array(N);
  const lockT = new Float32Array(N);

  // cursor spring state per cell (push-away displacement)
  const offX = new Float32Array(N);
  const offY = new Float32Array(N);

  let glassesColMin = Infinity, glassesColMax = -Infinity;

  function hash01(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  for (let i = 0; i < N; i++) {
    const c = raw[i];
    col[i] = c[0]; row[i] = c[1]; charIdx[i] = c[2]; baseLum[i] = c[3];
    region[i] = c[4]; hairWeight[i] = c[5] / 100; strand[i] = c[6];

    if (region[i] === R_GLASSES) {
      if (c[0] < glassesColMin) glassesColMin = c[0];
      if (c[0] > glassesColMax) glassesColMax = c[0];
    }

    seedA[i] = hash01(i * 1.13 + row[i] * 7.3);
    seedB[i] = hash01(i * 2.71 + col[i] * 11.9);

    const rowFrac = row[i] / (ROWS - 1);
    const wobble = (seedA[i] - 0.5) * 0.3;
    const targetT = rowFrac * 1.15 + wobble + 0.1;
    lockT[i] = Math.max(0.08, targetT);
    spawnT[i] = Math.max(0, lockT[i] - (0.5 + seedB[i] * 0.5));
  }
  const glassesSpan = Math.max(1, glassesColMax - glassesColMin);
  const INTRO_END = reduceMotion ? 0 : 1.9;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // ---- monochrome luminance palette ----
  const BUCKETS = 16;
  const PALETTE = new Array(BUCKETS);
  for (let i = 0; i < BUCKETS; i++) {
    const v = Math.round(26 + (i / (BUCKETS - 1)) * 229);
    PALETTE[i] = `rgb(${v},${v},${v})`;
  }

  const bucketChar = Array.from({ length: BUCKETS }, () => new Uint8Array(N));
  const bucketX = Array.from({ length: BUCKETS }, () => new Float32Array(N));
  const bucketY = Array.from({ length: BUCKETS }, () => new Float32Array(N));
  const bucketCnt = new Int32Array(BUCKETS);

  const glowChar = new Uint8Array(N);
  const glowX = new Float32Array(N);
  const glowY = new Float32Array(N);
  const glowA = new Float32Array(N);
  let glowCnt = 0;

  // ---- glow bloom offscreen canvas (quarter-res) ----
  const glowCanvas = document.createElement("canvas");
  const glowCtx = glowCanvas.getContext("2d", { alpha: true });

  let dpr = 1, vw = 0, vh = 0, layout = null;

  function computeLayout() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const refSize = 48;
    ctx.font = `500 ${refSize}px "SF Mono", Menlo, Consolas, monospace`;
    const refCharW = ctx.measureText("M").width;
    const refCellH = refSize * 1.0;
    const blockW0 = COLS * refCharW;
    const blockH0 = ROWS * refCellH;
    const margin = 0.92;
    const scale = Math.min((vw * margin) / blockW0, (vh * margin) / blockH0);
    const fontSize = refSize * scale;
    ctx.font = `500 ${fontSize}px "SF Mono", Menlo, Consolas, monospace`;
    const cellW = ctx.measureText("M").width;
    const cellH = fontSize * 1.0;
    layout = {
      fontSize,
      cellW,
      cellH,
      offsetX: (vw - COLS * cellW) / 2,
      offsetY: (vh - ROWS * cellH) / 2,
      radius: Math.max(90, Math.min(vw, vh) * 0.17),
    };
  }

  function resize() {
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    glowCanvas.width = Math.max(1, Math.round(window.innerWidth * 0.3));
    glowCanvas.height = Math.max(1, Math.round(window.innerHeight * 0.3));
    computeLayout();
  }

  // ---- pointer / touch ----
  const pointer = { x: -9999, y: -9999, active: false };
  let activity = 0;
  const ripples = [];

  function toLocal(cx, cy) {
    const r = canvas.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  }
  function onMove(cx, cy) {
    const p = toLocal(cx, cy);
    pointer.x = p.x; pointer.y = p.y; pointer.active = true;
    dismissHint();
  }
  function addRipple(cx, cy) {
    const p = toLocal(cx, cy);
    ripples.push({ x: p.x, y: p.y, t0: performance.now() });
    dismissHint();
  }
  let hintGone = false;
  function dismissHint() {
    if (hintGone) return;
    hintGone = true;
    if (hint) hint.classList.add("is-hidden");
  }

  window.addEventListener("mousemove", (e) => onMove(e.clientX, e.clientY), { passive: true });
  window.addEventListener("mouseleave", () => { pointer.active = false; }, { passive: true });
  window.addEventListener("mousedown", (e) => addRipple(e.clientX, e.clientY), { passive: true });
  canvas.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    onMove(t.clientX, t.clientY);
    addRipple(t.clientX, t.clientY);
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    const t = e.changedTouches[0];
    onMove(t.clientX, t.clientY);
  }, { passive: true });
  canvas.addEventListener("touchend", () => { pointer.active = false; }, { passive: true });
  window.addEventListener("resize", resize);

  // ---- main render loop ----
  let startTime = null;

  function renderFrame(now) {
    if (startTime === null) startTime = now;
    const elapsed = (now - startTime) / 1000;
    if (!layout) computeLayout();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#070707";
    ctx.fillRect(0, 0, vw, vh);

    const target = pointer.active ? 1 : 0;
    activity += (target - activity) * 0.1;

    const RIPPLE_LIFE = 1200;
    for (let k = ripples.length - 1; k >= 0; k--) {
      if (now - ripples[k].t0 > RIPPLE_LIFE) ripples.splice(k, 1);
    }

    for (let b = 0; b < BUCKETS; b++) bucketCnt[b] = 0;
    glowCnt = 0;

    const t = elapsed;
    const breathe = reduceMotion ? 1 : 1 + 0.035 * Math.sin(t * 0.5);
    const glintPos = ((t * 0.3) % 1.7) - 0.35;

    for (let i = 0; i < N; i++) {
      const reg = region[i];
      let px = layout.offsetX + col[i] * layout.cellW + layout.cellW / 2;
      let py = layout.offsetY + row[i] * layout.cellH + layout.cellH / 2;
      let lum = baseLum[i];
      const ci = charIdx[i];

      // -- materialize intro: fall + fade into place --
      if (!reduceMotion && elapsed < lockT[i]) {
        const p = clamp((elapsed - spawnT[i]) / Math.max(0.05, lockT[i] - spawnT[i]), 0, 1);
        if (p <= 0) continue;
        const ease = p * p * (3 - 2 * p);
        py -= (1 - ease) * (90 + seedA[i] * 160);
        lum = lum * ease;
        if (lum < 10) continue;
      } else if (!reduceMotion) {
        // -- idle living animation --
        if (reg === R_HAIR) {
          // whole strand moves together (phase keyed by strand id only) plus a
          // small per-cell jitter so it reads as flowing hair, not scattered dots
          const phase = strand[i] * 0.45;
          const jitter = (seedB[i] - 0.5) * 0.35;
          px += Math.sin(t * 0.55 + phase + jitter) * hairWeight[i] * layout.cellW * 0.7;
          py += Math.cos(t * 0.4 + phase * 1.3) * hairWeight[i] * layout.cellH * 0.32;
        } else if (reg === R_FACE) {
          lum = clamp(lum * breathe, 0, 255);
        } else if (reg === R_GLASSES) {
          const u = (col[i] - glassesColMin) / glassesSpan;
          const d = Math.abs(u - glintPos);
          if (d < 0.16) lum = clamp(lum + (1 - d / 0.16) * 170, 0, 255);
        }
      }

      // -- cursor push-away physics --
      let tx = 0, ty = 0;
      if (activity > 0.01) {
        const dx = px - pointer.x, dy = py - pointer.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
        const p = Math.max(0, 1 - dist / layout.radius);
        const push = p * p * activity * 16;
        tx = (dx / dist) * push;
        ty = (dy / dist) * push;
        lum = clamp(lum + p * p * activity * 90, 0, 255);
      }
      offX[i] += (tx - offX[i]) * 0.12;
      offY[i] += (ty - offY[i]) * 0.12;
      px += offX[i];
      py += offY[i];

      // -- click ripples --
      let extraGlow = 0;
      for (let k = 0; k < ripples.length; k++) {
        const rp = ripples[k];
        const age = now - rp.t0;
        const rad = (age / RIPPLE_LIFE) * Math.max(vw, vh) * 0.6;
        const dx = px - rp.x, dy = py - rp.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const thick = 65;
        const rd = Math.abs(dist - rad);
        if (rd < thick) {
          const fade = 1 - age / RIPPLE_LIFE;
          const s = (1 - rd / thick) * fade;
          lum = clamp(lum + s * 150, 0, 255);
          extraGlow += s * 0.5;
        }
      }

      if (ci <= 0 || lum < 12) continue;

      const sx = px, sy = py;
      if (sx < -24 || sx > vw + 24 || sy < -24 || sy > vh + 24) continue;

      const bi = clamp(Math.floor(((lum - 10) / 245) * (BUCKETS - 1)), 0, BUCKETS - 1);
      const pos = bucketCnt[bi]++;
      bucketChar[bi][pos] = ci;
      bucketX[bi][pos] = sx;
      bucketY[bi][pos] = sy;

      if (lum > 178 || extraGlow > 0.12) {
        glowChar[glowCnt] = ci;
        glowX[glowCnt] = sx;
        glowY[glowCnt] = sy;
        glowA[glowCnt] = clamp(((lum - 170) / 85) * 0.5 + extraGlow, 0.08, 1);
        glowCnt++;
      }
    }

    // ---- pass 1: crisp characters ----
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `500 ${layout.fontSize}px "SF Mono", Menlo, Consolas, monospace`;
    for (let b = 0; b < BUCKETS; b++) {
      const cnt = bucketCnt[b];
      if (!cnt) continue;
      ctx.fillStyle = PALETTE[b];
      const chars = bucketChar[b], xs = bucketX[b], ys = bucketY[b];
      for (let j = 0; j < cnt; j++) ctx.fillText(RAMP[chars[j]], xs[j], ys[j]);
    }

    // ---- pass 2: soft white bloom on brightest cells ----
    if (glowCnt > 0) {
      const gw = glowCanvas.width, gh = glowCanvas.height;
      const gsx = gw / vw, gsy = gh / vh;
      glowCtx.clearRect(0, 0, gw, gh);
      glowCtx.font = `600 ${Math.max(2.5, layout.fontSize * gsy * 1.2)}px "SF Mono", Menlo, Consolas, monospace`;
      glowCtx.textAlign = "center";
      glowCtx.textBaseline = "middle";
      glowCtx.fillStyle = "rgba(255,255,255,0.9)";
      for (let j = 0; j < glowCnt; j++) {
        if (glowA[j] > 0.2) glowCtx.fillText(RAMP[glowChar[j]], glowX[j] * gsx, glowY[j] * gsy);
      }
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.3;
      if ("filter" in ctx) ctx.filter = "blur(3px)";
      ctx.drawImage(glowCanvas, 0, 0, vw, vh);
      ctx.restore();
    }

    requestAnimationFrame(renderFrame);
  }

  resize();
  requestAnimationFrame(renderFrame);
})();
