import React, { useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX, ArrowUpRight } from "lucide-react";

// Super Over: a small batting game. The pitch is drawn in a simple perspective
// where z runs from 0 (bowler's crease) to 1 (the batter's stumps).
const W = 360,
  H = 520,
  CX = W / 2;
const HORIZON = 150,
  FAR_Y = 205,
  NEAR_Y = 452;
const DEPTH = 2.1,
  S0 = 1 / (1 + DEPTH);
const HIT_Z = 0.9; // depth at which the ball meets the bat
const RUNUP = 1000,
  RESULT_HOLD = 1150;
const TOTAL_BALLS = 12,
  TOTAL_WICKETS = 3;
const STORE = "nigams-turf-super-over";
const LIME = "#d8ef87";

const scaleAt = (z) => 1 / (1 + DEPTH * (1 - z));
const groundY = (z) =>
  FAR_Y + ((NEAR_Y - FAR_Y) * (scaleAt(z) - S0)) / (1 - S0);
const project = (x, z, h = 0) => {
  const s = scaleAt(z);
  return { sx: CX + x * s, sy: groundY(z) - h * s, s };
};
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const weighted = (pairs) => {
  let r = Math.random();
  for (const [value, chance] of pairs) if ((r -= chance) < 0) return value;
  return pairs[pairs.length - 1][0];
};

// Runs by timing quality and by how far the chosen shot is from the ball's line
// (0 = right shot, 1 = one line away, 2 = opposite side). "c" is caught, "m" a miss.
const OUTCOMES = [
  {
    perfect: [[6, 0.7], [4, 0.3]],
    good: [[4, 0.6], [2, 0.25], [1, 0.15]],
    ok: [[1, 0.5], [2, 0.3], [0, 0.2]],
    poor: [[0, 0.5], [1, 0.2], ["c", 0.3]],
  },
  {
    perfect: [[2, 0.5], [4, 0.2], [1, 0.3]],
    good: [[1, 0.6], [0, 0.2], ["c", 0.2]],
    ok: [[0, 0.6], ["c", 0.25], [1, 0.15]],
    poor: [["m", 1]],
  },
  { perfect: [[1, 1]], good: [["m", 1]], ok: [["m", 1]], poor: [["m", 1]] },
];

const FIELDERS = [
  { x: 52, y: 214 },
  { x: 306, y: 206 },
  { x: 118, y: 176 },
  { x: 246, y: 178 },
  { x: 22, y: 300 },
  { x: 338, y: 292 },
  { x: 150, y: 163 },
  { x: 222, y: 236 },
];

function loadStore() {
  try {
    return { streak: 0, best: 0, muted: false, ...JSON.parse(localStorage.getItem(STORE)) };
  } catch {
    return { streak: 0, best: 0, muted: false };
  }
}
function saveStore(store) {
  try {
    localStorage.setItem(STORE, JSON.stringify(store));
  } catch {
    /* private mode: scores just aren't kept */
  }
}

function createAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  const tone = (freq, dur, type, vol, to) => {
    const t = ctx.currentTime,
      osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  };
  const noise = (dur, vol, freq) => {
    const t = ctx.currentTime,
      n = Math.floor(ctx.sampleRate * dur),
      buffer = ctx.createBuffer(1, n, ctx.sampleRate),
      data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    src.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + dur * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  };
  return {
    resume: () => ctx.state === "suspended" && ctx.resume(),
    hit: (sweet) => {
      tone(sweet ? 260 : 170, 0.09, "triangle", 0.35, 90);
      noise(0.06, 0.25, 1800);
    },
    cheer: (big) => noise(big ? 1.6 : 1, big ? 0.22 : 0.14, 1100),
    out: () => tone(300, 0.5, "sawtooth", 0.12, 70),
    close: () => ctx.close(),
  };
}

function createGame(store) {
  const crowd = [];
  while (crowd.length < 420) {
    const x = Math.random() * W,
      y = 96 + Math.random() * 42,
      edge = (x - CX) / CX;
    if (y < 106 - 10 * (1 - edge * edge)) continue;
    crowd.push({
      i: crowd.length,
      x,
      y,
      color: pick(["#31523f", "#3d6a50", "#27483a", "#5d7f58", "#8aa37a", LIME, "#49705a"]),
    });
  }
  return {
    now: 0,
    frame: 0,
    phase: "menu",
    crowd,
    level: store.streak || 0,
    score: 0,
    wickets: 0,
    balls: 0,
    target: 0,
    log: [],
    ball: null,
    swing: null,
    hit: null,
    pop: null,
    result: null,
    cheerUntil: 0,
    bowled: false,
  };
}

function newBall(g) {
  const level = g.level,
    line = pick([-1, -1, 0, 0, 1, 1]),
    finalX = line * 17 + rand(-3, 3),
    startX = pick([-20, 20]),
    zb = rand(0.5, 0.72),
    turn = level === 0 ? 0 : rand(-1, 1) * Math.min(12, 3 + level * 2);
  let dur = Math.max(680, rand(950, 1300) - level * 30);
  if (Math.random() < 0.15) dur *= 1.25; // the slower ball
  g.ball = {
    line,
    finalX,
    startX,
    zb,
    xb: startX + (finalX - startX) * (zb / HIT_Z) + turn,
    dur,
    bounceH: 13 + (0.72 - zb) * 50,
    t0: 0,
  };
  g.phase = "runup";
  g.phaseAt = g.now;
  g.swing = null;
  g.hit = null;
  g.pop = null;
  g.bowled = false;
}

function ballAt(b, z) {
  if (z < b.zb) {
    const u = z / b.zb;
    return { x: lerp(b.startX, b.xb, u), h: 46 * (1 - Math.pow(u, 1.7)) };
  }
  const u = (z - b.zb) / (HIT_Z - b.zb);
  return {
    x: lerp(b.xb, b.finalX, u),
    h: b.bounceH * (1 - Math.pow(1 - Math.min(u, 1), 2)) + Math.max(0, u - 1) * 4,
  };
}

function makeHit(from, dir, res) {
  const side = dir !== 0;
  let tx, ty, arc, dur = 900, endR = 3;
  if (res === 6) {
    tx = CX + (side ? dir * rand(120, 165) : rand(-45, 45));
    ty = 62;
    arc = 34;
    dur = 1150;
    endR = 2;
  } else if (res === 4) {
    tx = side ? (dir < 0 ? 4 : W - 4) : CX + rand(-55, 55);
    ty = side ? rand(190, 250) : HORIZON + 8;
    arc = 5;
  } else if (res === "c") {
    tx = CX + (side ? dir * rand(80, 125) : rand(-40, 40));
    ty = rand(215, 255);
    arc = 78;
    dur = 1050;
  } else if (res === 0) {
    tx = CX + dir * 42 + rand(-10, 10);
    ty = 372;
    arc = 4;
    dur = 550;
    endR = 4.5;
  } else {
    tx = CX + (side ? dir * rand(70, 115) : rand(-35, 35));
    ty = rand(225, 300);
    arc = 10;
    dur = 800;
  }
  return { from, tx, ty, arc, dur, endR, res, dir };
}

/* ---------- drawing ---------- */

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.fill();
}
function disc(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function oval(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawBackdrop(ctx, g) {
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
  sky.addColorStop(0, "#081a26");
  sky.addColorStop(1, "#17402f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, HORIZON);
  for (const x of [38, 128, 232, 322]) {
    const glow = ctx.createRadialGradient(x, 33, 2, x, 33, 48);
    glow.addColorStop(0, "rgba(255,250,220,.7)");
    glow.addColorStop(1, "rgba(255,250,220,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 48, -15, 96, 96);
    ctx.fillStyle = "#0c2219";
    ctx.fillRect(x - 1.5, 38, 3, 66);
    ctx.fillStyle = "#fffbe0";
    ctx.fillRect(x - 13, 27, 26, 12);
  }
  ctx.fillStyle = "#0e2a1e";
  ctx.beginPath();
  ctx.moveTo(0, 104);
  ctx.quadraticCurveTo(CX, 84, W, 104);
  ctx.lineTo(W, HORIZON);
  ctx.lineTo(0, HORIZON);
  ctx.fill();
  const cheering = g.now < g.cheerUntil,
    wave = Math.floor(g.frame / 6);
  for (const c of g.crowd) {
    const up = cheering && (c.i + wave) % 3 === 0;
    ctx.fillStyle = up ? "#f3f7e4" : c.color;
    ctx.fillRect(c.x, c.y - (up ? 2 : 0), 2, 2);
  }
  ctx.fillStyle = LIME;
  ctx.fillRect(0, HORIZON - 9, W, 9);
  ctx.fillStyle = "#214e34";
  ctx.font = "700 6px Manrope, sans-serif";
  ctx.textAlign = "left";
  for (let x = 14; x < W; x += 88) ctx.fillText("NIGAM'S TURF", x, HORIZON - 2.5);

  let i = 0;
  for (let z = -1.4; z < 1.3; z += 0.3, i++) {
    const y0 = Math.max(HORIZON, groundY(z)),
      y1 = Math.min(H, groundY(z + 0.3));
    if (y1 <= y0) continue;
    ctx.fillStyle = i % 2 ? "#2f8048" : "#2a7541";
    ctx.fillRect(0, y0, W, y1 - y0 + 1);
  }
  ctx.strokeStyle = "rgba(255,255,255,.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, HORIZON + 5);
  ctx.lineTo(W, HORIZON + 5);
  ctx.stroke();

  // pitch
  const a = project(-46, -0.12),
    b = project(46, -0.12),
    c = project(46, 1.2),
    d = project(-46, 1.2);
  ctx.fillStyle = "#cdb780";
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(d.sx, d.sy);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.85)";
  for (const z of [0, 0.07, 0.93, 1]) {
    const l = project(-46, z),
      r = project(46, z);
    ctx.lineWidth = Math.max(1, 2.4 * l.s);
    ctx.beginPath();
    ctx.moveTo(l.sx, l.sy);
    ctx.lineTo(r.sx, r.sy);
    ctx.stroke();
  }
}

function drawFielder(ctx, x, y, s, handsUp) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,.2)";
  oval(ctx, 0, 1, 11, 3.5);
  ctx.fillStyle = "#e9eee0";
  ctx.fillRect(-6, -18, 5, 18);
  ctx.fillRect(1, -18, 5, 18);
  roundRect(ctx, -8, -40, 16, 24, 4);
  ctx.strokeStyle = "#e9eee0";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-7, -36);
  ctx.lineTo(handsUp ? -9 : -11, handsUp ? -54 : -22);
  ctx.moveTo(7, -36);
  ctx.lineTo(handsUp ? 9 : 11, handsUp ? -54 : -22);
  ctx.stroke();
  ctx.fillStyle = "#b9835a";
  disc(ctx, 0, -46, 6);
  ctx.restore();
}

function drawStumps(ctx, z, broken, g) {
  const t = broken ? Math.min(1, (g.now - g.phaseAt) / 260) : 0;
  [-6, 0, 6].forEach((x, i) => {
    const p = project(x, z);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(t * (i - 1) * 0.55 + (broken ? t * 0.12 : 0));
    ctx.fillStyle = "#f6e7b8";
    ctx.fillRect(-1.7 * p.s, -36 * p.s, 3.4 * p.s, 36 * p.s);
    ctx.restore();
  });
  const l = project(-7, z, 36),
    r = project(7, z, 36);
  ctx.fillStyle = "#fff6d6";
  if (!broken) ctx.fillRect(l.sx, l.sy - 1.5 * l.s, r.sx - l.sx, 2.2 * l.s);
  else {
    ctx.fillRect(l.sx - 14 * t, l.sy - 26 * t, 6, 2);
    ctx.fillRect(r.sx + 8 * t, r.sy - 34 * t, 6, 2);
  }
}

function drawBowler(ctx, g) {
  const b = g.ball;
  let z = -0.06,
    p = 1;
  if (g.phase === "runup") {
    p = (g.now - g.phaseAt) / RUNUP;
    z = -0.55 + 0.49 * p;
  }
  const pos = project(b ? b.startX : 20, z),
    running = g.phase === "runup",
    bob = running ? Math.sin(g.now / 55) * 3 : 0,
    stride = running ? Math.sin(g.now / 55) * 6 : 0;
  ctx.save();
  ctx.translate(pos.sx, pos.sy);
  ctx.scale(pos.s, pos.s);
  ctx.fillStyle = "rgba(0,0,0,.22)";
  oval(ctx, 0, 1, 13, 4);
  ctx.translate(0, bob);
  ctx.strokeStyle = "#f4f6ee";
  ctx.lineCap = "round";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-3, -26);
  ctx.lineTo(-4 - stride, 0);
  ctx.moveTo(3, -26);
  ctx.lineTo(4 + stride, 0);
  ctx.stroke();
  ctx.fillStyle = "#f4f6ee";
  roundRect(ctx, -9, -54, 18, 30, 5);
  ctx.fillStyle = "#b9835a";
  disc(ctx, 0, -62, 7.5);
  const arm = running ? -Math.PI / 2 + p * p * Math.PI * 2 : Math.PI * 0.62;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(7, -50);
  ctx.lineTo(7 + Math.cos(arm) * 24, -50 + Math.sin(arm) * 24);
  ctx.stroke();
  if (running) {
    ctx.fillStyle = "#fff";
    disc(ctx, 7 + Math.cos(arm) * 26, -50 + Math.sin(arm) * 26, 5.5);
  }
  ctx.restore();
}

function drawBatter(ctx, g) {
  const bx = CX - 31,
    by = 418,
    sw = g.swing;
  let p = sw ? Math.min(1, (g.now - sw.at) / 170) : 0;
  p = 1 - (1 - p) * (1 - p);
  ctx.fillStyle = "rgba(0,0,0,.24)";
  oval(ctx, bx + 2, by + 2, 23, 6);
  ctx.fillStyle = "#f4f6ee";
  roundRect(ctx, bx - 11, by - 36, 9, 36, 3);
  roundRect(ctx, bx + 2, by - 36, 9, 36, 3);
  ctx.fillStyle = "#173e2b";
  ctx.fillRect(bx - 12, by - 3, 11, 4);
  ctx.fillRect(bx + 1, by - 3, 11, 4);
  ctx.fillStyle = LIME;
  roundRect(ctx, bx - 13, by - 70, 26, 37, 7);
  ctx.fillStyle = "#214e34";
  ctx.font = "800 13px Manrope, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("7", bx, by - 46);
  ctx.fillStyle = "#173e2b";
  disc(ctx, bx, by - 80, 10.5);
  ctx.fillStyle = LIME;
  ctx.fillRect(bx - 10.5, by - 82, 21, 2.5);

  const px = bx + 13,
    py = by - 52;
  let angle = -0.28,
    len = 46;
  if (sw) {
    if (sw.dir === 0) {
      len = 46 * Math.cos(p * Math.PI);
      angle = -0.28 * (1 - p);
    } else angle = -0.28 + (sw.dir < 0 ? 2.2 : -1.9) * p;
  }
  ctx.strokeStyle = LIME;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(bx + 9, by - 64);
  ctx.lineTo(px, py);
  ctx.stroke();
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  const sign = len >= 0 ? 1 : -1;
  ctx.fillStyle = "#3b2a1a";
  ctx.fillRect(-2, 0, 4, 10 * sign);
  ctx.fillStyle = "#ecd39b";
  ctx.fillRect(-4.5, 10 * sign, 9, sign * Math.max(0, Math.abs(len) - 10));
  ctx.restore();
  ctx.fillStyle = "#f4f6ee";
  disc(ctx, px, py, 4.5);
}

function drawBall(ctx, x, y, r, shadowY) {
  if (shadowY != null) {
    ctx.fillStyle = "rgba(0,0,0,.28)";
    oval(ctx, x, shadowY, r * 1.2, r * 0.45);
  }
  ctx.fillStyle = "#fff";
  disc(ctx, x, y, r);
  ctx.strokeStyle = "rgba(20,40,30,.55)";
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function draw(ctx, g) {
  drawBackdrop(ctx, g);
  const b = g.ball,
    playing = g.phase !== "menu";
  for (const f of FIELDERS)
    drawFielder(ctx, f.x, f.y, 0.3 + ((f.y - HORIZON) / 300) * 0.55, false);
  if (g.hit?.res === "c") {
    const hp = Math.min(1, (g.now - g.phaseAt) / g.hit.dur);
    if (g.phase === "hit" || g.phase === "result")
      drawFielder(ctx, g.hit.tx, g.hit.ty + 22, 0.3 + ((g.hit.ty + 22 - HORIZON) / 300) * 0.55, g.phase === "result" || hp > 0.6);
  }
  drawStumps(ctx, 0, false, g);
  if (playing && b) {
    // where the ball will pitch: an early read, hidden on harder matches
    if ((g.phase === "runup" || g.phase === "flight") && g.level < 4) {
      const m = project(b.xb, b.zb);
      ctx.strokeStyle = "rgba(33,78,52,.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(m.sx, m.sy, 9 * m.s, 4 * m.s, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawBowler(ctx, g);
  }
  let ball = null;
  if (b && g.phase === "flight") {
    const z = Math.min((g.now - b.t0) / b.dur, g.bowled ? 1 : 9),
      pos = ballAt(b, z),
      p = project(pos.x, z, pos.h);
    ball = { z, x: p.sx, y: p.sy, r: Math.max(2, 5.5 * p.s), shadow: groundY(z) };
  }
  if (ball && ball.z < 0.95) drawBall(ctx, ball.x, ball.y, ball.r, ball.shadow);
  drawBatter(ctx, g);
  if (ball && ball.z >= 0.95) drawBall(ctx, ball.x, ball.y, ball.r, ball.shadow);
  drawStumps(ctx, 1, g.bowled, g);

  if (g.hit && g.phase === "hit") {
    const h = g.hit,
      p = Math.min(1, (g.now - g.phaseAt) / h.dur),
      e = 1 - (1 - p) * (1 - p),
      x = lerp(h.from.sx, h.tx, e),
      gy = lerp(h.from.sy, h.ty, e),
      y = gy - h.arc * Math.sin(p * Math.PI);
    ctx.globalAlpha = h.res === 6 ? 1 - Math.max(0, p - 0.8) * 5 : 1;
    drawBall(ctx, x, y, lerp(5.5 * h.from.s, h.endR, e), h.res === 6 ? null : gy + 3);
    ctx.globalAlpha = 1;
  }
  if (g.pop) {
    const a = Math.min(1, (g.now - g.pop.at) / 160),
      scale = 0.6 + 0.4 * (1 - (1 - a) * (1 - a));
    ctx.save();
    ctx.translate(CX, 270);
    ctx.scale(scale, scale);
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(8,26,18,.88)";
    ctx.font = "800 46px Manrope, sans-serif";
    ctx.lineWidth = 8;
    ctx.strokeText(g.pop.text, 0, 0);
    ctx.fillStyle = g.pop.color;
    ctx.fillText(g.pop.text, 0, 0);
    if (g.pop.sub) {
      ctx.font = "600 14px 'DM Sans', sans-serif";
      ctx.lineWidth = 4;
      ctx.strokeText(g.pop.sub, 0, 26);
      ctx.fillStyle = "#fff";
      ctx.fillText(g.pop.sub, 0, 26);
    }
    ctx.restore();
  }
}

/* ---------- component ---------- */

const hudOf = (g, store) => ({
  phase: g.phase,
  score: g.score,
  wickets: g.wickets,
  balls: g.balls,
  target: g.target,
  log: [...g.log],
  level: g.level,
  result: g.result,
  streak: store.streak,
  best: store.best,
});

export default function CricketGame({ onClose, onBook }) {
  const canvasRef = useRef(null),
    storeRef = useRef(null),
    gameRef = useRef(null),
    audioRef = useRef(null),
    apiRef = useRef({});
  if (!storeRef.current) storeRef.current = loadStore();
  if (!gameRef.current) gameRef.current = createGame(storeRef.current);
  const [hud, setHud] = useState(() => hudOf(gameRef.current, storeRef.current));
  const [muted, setMuted] = useState(storeRef.current.muted);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    const g = gameRef.current,
      store = storeRef.current,
      canvas = canvasRef.current,
      ctx = canvas.getContext("2d"),
      dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);
    if (import.meta.env.DEV) window.__superOver = g;
    const sync = () => setHud(hudOf(g, store));
    const sound = (name, arg) => !mutedRef.current && audioRef.current?.[name](arg);
    const timingWord = (delta) => (delta < 0 ? "Too early" : "Too late");

    const finish = (res, text, sub) => {
      g.balls++;
      if (res === "W") {
        g.wickets++;
        sound("out");
      } else {
        g.score += res;
        if (res >= 4) {
          g.cheerUntil = g.now + 1500;
          sound("cheer", res === 6);
        }
      }
      g.log.push(res);
      g.pop = {
        text,
        sub,
        at: g.now,
        color: res === "W" ? "#ff6b6b" : res >= 4 ? LIME : "#fff",
      };
      g.phase = "result";
      g.phaseAt = g.now;
      sync();
    };
    const next = () => {
      const won = g.score >= g.target;
      if (!won && g.wickets < TOTAL_WICKETS && g.balls < TOTAL_BALLS) {
        newBall(g);
        return;
      }
      g.result = won ? "win" : g.score === g.target - 1 ? "tie" : "lose";
      if (won) {
        store.streak++;
        store.best = Math.max(store.best, store.streak);
        g.cheerUntil = g.now + 4000;
        sound("cheer", true);
      } else if (g.result === "lose") store.streak = 0;
      saveStore(store);
      g.phase = "over";
      g.pop = null;
      sync();
    };
    const start = () => {
      if (!audioRef.current) audioRef.current = createAudio();
      audioRef.current?.resume();
      g.level = store.streak;
      g.score = g.wickets = g.balls = 0;
      g.log = [];
      g.result = null;
      g.target = Math.min(36, 14 + g.level * 2 + Math.floor(rand(0, 7)));
      newBall(g);
      sync();
    };
    const shot = (dir) => {
      if (g.phase !== "flight" || g.swing) return;
      const b = g.ball,
        delta = g.now - (b.t0 + HIT_Z * b.dur),
        k = Math.max(0.72, 1 - 0.05 * g.level),
        off = Math.abs(delta),
        quality = off <= 48 * k ? "perfect" : off <= 105 * k ? "good" : off <= 175 * k ? "ok" : off <= 250 * k ? "poor" : null;
      g.swing = { dir, at: g.now, note: timingWord(delta) };
      if (!quality) return; // a swing and a miss: settled when the ball arrives
      const res = weighted(OUTCOMES[Math.abs(dir - b.line)][quality]);
      if (res === "m") {
        g.swing.note = "Wrong shot for that line";
        return;
      }
      const z = (g.now - b.t0) / b.dur,
        pos = ballAt(b, z);
      g.hit = makeHit(project(pos.x, z, pos.h), dir, res);
      g.hit.label = quality === "perfect" ? "Perfect timing" : quality === "good" ? "Good timing" : delta < 0 ? "A bit early" : "A bit late";
      g.phase = "hit";
      g.phaseAt = g.now;
      sound("hit", quality === "perfect" || quality === "good");
    };
    apiRef.current = { start, shot };

    const step = () => {
      const b = g.ball;
      if (g.phase === "runup") {
        if (g.now - g.phaseAt >= RUNUP) {
          g.phase = "flight";
          b.t0 = g.now;
        }
      } else if (g.phase === "flight") {
        const z = (g.now - b.t0) / b.dur;
        if (b.line === 0 && z >= 1) {
          g.bowled = true;
          finish("W", "BOWLED!", g.swing ? g.swing.note : "No shot offered");
        } else if (z >= 1.18)
          finish(0, g.swing ? "Missed!" : "Dot ball", g.swing ? g.swing.note : "Left alone");
      } else if (g.phase === "hit") {
        if (g.now - g.phaseAt >= g.hit.dur) {
          const r = g.hit.res;
          if (r === "c") finish("W", "CAUGHT!", g.hit.label);
          else
            finish(r, r === 6 ? "SIX!" : r === 4 ? "FOUR!" : r === 0 ? "Dot ball" : `${r} run${r > 1 ? "s" : ""}`, g.hit.label);
        }
      } else if (g.phase === "result" && g.now - g.phaseAt >= RESULT_HOLD) next();
    };

    let raf,
      last = performance.now();
    const loop = (time) => {
      g.now += Math.min(50, time - last); // a hidden tab pauses the match
      last = time;
      g.frame++;
      step();
      draw(ctx, g);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e) => {
      const key = e.key.toLowerCase();
      if (key === "escape") return onClose();
      const dir = { arrowleft: -1, a: -1, arrowup: 0, w: 0, " ": 0, arrowright: 1, d: 1 }[key];
      if (dir !== undefined) {
        e.preventDefault();
        shot(dir);
      } else if (key === "enter" && (g.phase === "menu" || g.phase === "over")) start();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      audioRef.current?.close();
    };
  }, []);

  const toggleMute = () => {
    storeRef.current.muted = !muted;
    saveStore(storeRef.current);
    setMuted(!muted);
  };
  const press = (dir) => (e) => {
    e.preventDefault();
    apiRef.current.shot(dir);
  };
  const tapStage = (e) => {
    const box = e.currentTarget.getBoundingClientRect(),
      third = (e.clientX - box.left) / box.width;
    apiRef.current.shot(third < 1 / 3 ? -1 : third > 2 / 3 ? 1 : 0);
  };
  const live = hud.phase !== "menu" && hud.phase !== "over",
    ballsLeft = TOTAL_BALLS - hud.balls,
    overStart = hud.balls ? Math.floor((hud.balls - 1) / 6) * 6 : 0;

  return (
    <div className="game-overlay" role="dialog" aria-modal="true" aria-label="Super Over cricket game">
      <div className="game-shell">
        <div className="game-top">
          <div>
            <span className="overline">SUPER OVER · MATCH {hud.level + 1}</span>
            <div className="game-score">
              {hud.score}/{hud.wickets}
              <small>
                {Math.floor(hud.balls / 6)}.{hud.balls % 6} of 2 overs
              </small>
            </div>
          </div>
          <div className="game-icons">
            <button aria-label={muted ? "Turn sound on" : "Turn sound off"} onClick={toggleMute}>
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
            <button aria-label="Close game" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="game-stage">
          <canvas ref={canvasRef} onPointerDown={tapStage} />
          {live && (
            <>
              <span className="game-need" role="status">
                Need {Math.max(0, hud.target - hud.score)} from {ballsLeft} {ballsLeft === 1 ? "ball" : "balls"}
              </span>
              <div className="game-log" aria-label="This over">
                {hud.log.slice(overStart).map((r, i) => (
                  <i key={i} className={`b${r}`}>
                    {r === 0 ? "•" : r}
                  </i>
                ))}
              </div>
            </>
          )}
          {!live && (
            <div className="game-panel">
              {hud.phase === "menu" ? (
                <>
                  <span className="overline">WHILE YOU WAIT</span>
                  <h3>Super Over</h3>
                  <p>
                    Chase the target in 2 overs with 3 wickets in hand. Watch the line, pick your shot, and swing as
                    the ball reaches the bat.
                  </p>
                </>
              ) : (
                <>
                  <span className="overline">
                    {hud.result === "win" ? "CHASE COMPLETE" : hud.result === "tie" ? "SCORES LEVEL" : "ALL OVER"}
                  </span>
                  <h3>{hud.result === "win" ? "You won!" : hud.result === "tie" ? "It's a tie!" : "So close."}</h3>
                  <p>
                    You made {hud.score}/{hud.wickets} chasing {hud.target}.
                    {hud.result === "win" ? " The next chase gets tougher." : " Pad up and go again."}
                  </p>
                </>
              )}
              <span className="game-streak">
                Win streak {hud.streak} · Best {hud.best}
              </span>
              <button className="lime" onClick={() => apiRef.current.start()}>
                {hud.phase === "menu" ? "Play" : hud.result === "win" ? "Next match" : "Play again"}
              </button>
              {hud.phase === "over" && (
                <button className="game-book" onClick={onBook}>
                  Book the real thing <ArrowUpRight size={15} />
                </button>
              )}
            </div>
          )}
        </div>
        <div className="game-controls">
          {[
            [-1, "Leg", "←"],
            [0, "Straight", "↑"],
            [1, "Off", "→"],
          ].map(([dir, label, key]) => (
            <button key={label} disabled={!live} onPointerDown={press(dir)}>
              {label}
              <small>{key}</small>
            </button>
          ))}
        </div>
        <p className="game-hint">Match the shot to the ball’s line. Tap a button, or use the arrow keys.</p>
      </div>
    </div>
  );
}
