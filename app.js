(() => {
  "use strict";

  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d");
  const hint = document.getElementById("hint");

  const { cols, rows, chars, vals } = window.ASCII_DATA;

  // Precompute flat cell list once: {r, c, ch, val} — skip blank cells entirely.
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = chars[r][c];
      if (ch === " ") continue;
      cells.push({ r, c, ch, v: vals[r][c] / 255 });
    }
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // palette — dim phosphor resting state, bright spring-green under light
  const DIM = [58, 70, 63];
  const MID = [120, 150, 134];
  const HOT = [141, 255, 196];

  function lerp(a, b, t) { return a + (b - a) * t; }
  function mix(c1, c2, t) {
    return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
  }
  function rgb(c) { return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; }

  let dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2.5));
  let layout = null;

  function computeLayout() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const refSize = 48;
    ctx.font = `${refSize}px ui-monospace, Menlo, Consolas, monospace`;
    const refCharW = ctx.measureText("M").width;
    const refCellH = refSize * 1.0;
    const blockW0 = cols * refCharW;
    const blockH0 = rows * refCellH;
    const margin = 0.9;
    const scale = Math.min((W * margin) / blockW0, (H * margin) / blockH0);
    const fontSize = refSize * scale;
    ctx.font = `${fontSize}px ui-monospace, Menlo, Consolas, monospace`;
    const cellW = ctx.measureText("M").width;
    const cellH = fontSize * 1.0;
    const blockW = cols * cellW;
    const blockH = rows * cellH;
    layout = {
      fontSize,
      hotFontSize: fontSize * 1.3,
      cellW,
      cellH,
      offsetX: (W - blockW) / 2,
      offsetY: (H - blockH) / 2,
      radius: Math.max(80, Math.min(W, H) * 0.16),
    };
  }

  function resize() {
    dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2.5));
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    computeLayout();
    requestRender();
  }

  // pointer state
  const pointer = { x: -9999, y: -9999, active: false };
  let activity = 0; // smoothed 0..1, how "on" the interaction glow is
  const ripples = []; // {x, y, t0}

  function toLocal(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  function onMove(clientX, clientY) {
    const p = toLocal(clientX, clientY);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.active = true;
    wake();
    dismissHint();
  }

  function onLeave() {
    pointer.active = false;
  }

  function addRipple(clientX, clientY) {
    const p = toLocal(clientX, clientY);
    ripples.push({ x: p.x, y: p.y, t0: performance.now() });
    wake();
    dismissHint();
  }

  let hintDismissed = false;
  function dismissHint() {
    if (hintDismissed) return;
    hintDismissed = true;
    hint.classList.add("is-hidden");
  }

  window.addEventListener("mousemove", (e) => onMove(e.clientX, e.clientY), { passive: true });
  window.addEventListener("mouseleave", onLeave, { passive: true });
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
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", resize);
  }

  // --- render loop, with idle pause to save battery ---
  let running = false;
  function wake() {
    if (!running) {
      running = true;
      requestAnimationFrame(tick);
    }
  }
  function requestRender() { wake(); }

  function tick(now) {
    draw(now);

    const activeRipples = ripples.length > 0;
    const needsAmbient = !reduceMotion;
    const needsFade = pointer.active || activity > 0.01;

    if (activeRipples || needsAmbient || needsFade) {
      requestAnimationFrame(tick);
    } else {
      running = false;
    }
  }

  function draw(now) {
    if (!layout) computeLayout();
    const W = window.innerWidth, H = window.innerHeight;
    ctx.clearRect(0, 0, W, H);

    // smooth activity toward target
    const target = pointer.active ? 1 : 0;
    activity = lerp(activity, target, 0.12);

    // ambient glow behind the pointer, cheap single gradient fill
    if (activity > 0.02) {
      const g = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, layout.radius * 1.6);
      g.addColorStop(0, `rgba(141,255,196,${0.10 * activity})`);
      g.addColorStop(1, "rgba(141,255,196,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // purge expired ripples
    const RIPPLE_LIFE = 1100;
    for (let i = ripples.length - 1; i >= 0; i--) {
      if (now - ripples[i].t0 > RIPPLE_LIFE) ripples.splice(i, 1);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const hot = [];
    ctx.font = `${layout.fontSize}px ui-monospace, Menlo, Consolas, monospace`;

    const ambientOn = !reduceMotion;
    const t = now * 0.0012;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const x = layout.offsetX + cell.c * layout.cellW + layout.cellW / 2;
      const y = layout.offsetY + cell.r * layout.cellH + layout.cellH / 2;

      let hl = 0;

      if (activity > 0.01) {
        const dx = x - pointer.x, dy = y - pointer.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const p = Math.max(0, 1 - dist / layout.radius);
        hl += p * p * activity;
      }

      for (let k = 0; k < ripples.length; k++) {
        const rp = ripples[k];
        const age = now - rp.t0;
        const rad = (age / RIPPLE_LIFE) * Math.max(W, H) * 0.55;
        const dx = x - rp.x, dy = y - rp.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const thickness = 70;
        const ringDist = Math.abs(dist - rad);
        if (ringDist < thickness) {
          const fade = 1 - age / RIPPLE_LIFE;
          hl += (1 - ringDist / thickness) * fade * 0.9;
        }
      }

      let base = cell.v;
      if (ambientOn) {
        base += 0.05 * Math.sin(t + cell.r * 0.35 + cell.c * 0.18);
      }
      base = Math.max(0, Math.min(1, base));

      hl = Math.min(1, hl);

      const resting = mix(DIM, MID, base);
      const color = hl > 0.001 ? mix(resting, HOT, Math.min(1, hl * 1.2)) : resting;

      ctx.fillStyle = rgb(color);
      ctx.fillText(cell.ch, x, y);

      if (hl > 0.35) hot.push({ x, y, ch: cell.ch, color });
    }

    if (hot.length) {
      ctx.font = `${layout.hotFontSize}px ui-monospace, Menlo, Consolas, monospace`;
      for (let i = 0; i < hot.length; i++) {
        const h = hot[i];
        ctx.fillStyle = rgb(h.color);
        ctx.fillText(h.ch, h.x, h.y);
      }
    }
  }

  resize();
  wake();
})();
