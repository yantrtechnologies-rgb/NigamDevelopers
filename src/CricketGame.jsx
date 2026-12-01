import React, { useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX, ArrowUpRight } from "lucide-react";
import {
  W, H, CX, HORIZON, LIME, KITS, POSES,
  scaleAtY, groundY, project, unproject, lerp, rand, pick, clamp,
  makeBackdrop, drawCrowdFx, drawPlayer, drawBall, drawStumps, drawDust, batterPose, bowlerPose,
} from "./game/render.js";

// Super Over: you bowl two overs at the rivals, then chase what they made.
const HIT_Z = 0.9; // batting view: depth at which the ball meets your bat
const REL_Z = 0.97,
  BAT_Z = 0.08; // bowling view: where you let go, and where the rival batter stands
const RUNUP = 1000,
  BOWL_RUNUP = 1500,
  RESULT_HOLD = 1200;
const SWEET = 0.78; // where the release meter's green zone sits
const TOTAL_BALLS = 12,
  TOTAL_WICKETS = 3;
const STORE = "nigams-turf-super-over";

const weighted = (pairs) => {
  let r = Math.random();
  for (const [value, chance] of pairs) if ((r -= chance) < 0) return value;
  return pairs[pairs.length - 1][0];
};

// Batting: runs by timing quality and by how far the shot is from the ball's line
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

// Bowling: how dangerous each delivery is at each length, before accuracy and the batter's read.
const LENGTHS = [
  ["yorker", 0.15, "Yorker", "#ff6b6b"],
  ["full", 0.25, "Full", "#ffd166"],
  ["good", 0.42, "Good length", LIME],
  ["short", 0.62, "Short", "#7cc4ff"],
];
const AIM_MIN = 0.09;
const lengthOf = (z) => LENGTHS.find((l) => z < l[1]) || LENGTHS[3];
const THREAT = {
  pace: { yorker: 0.85, full: 0.45, good: 0.7, short: 0.55 },
  swing: { yorker: 0.6, full: 0.75, good: 0.75, short: 0.3 },
  spin: { yorker: 0.4, full: 0.6, good: 0.8, short: 0.25 },
};
const DELIVERIES = {
  pace: { dur: 700, move: 0, zone: 0.05 },
  swing: { dur: 860, move: -7, zone: 0.062 },
  spin: { dur: 1060, move: 8, zone: 0.078 },
};
const rivalShot = (threat) =>
  threat >= 0.8 ? [["W", 0.45], [0, 0.4], [1, 0.15]]
  : threat >= 0.6 ? [["W", 0.15], [0, 0.45], [1, 0.25], [2, 0.1], [4, 0.05]]
  : threat >= 0.4 ? [["W", 0.05], [0, 0.25], [1, 0.3], [2, 0.15], [4, 0.2], [6, 0.05]]
  : threat >= 0.2 ? [[0, 0.1], [1, 0.25], [2, 0.15], [4, 0.35], [6, 0.15]]
  : [[4, 0.45], [6, 0.4], [1, 0.15]];

const FIELD_BAT = [[52, 214], [306, 206], [118, 176], [246, 178], [22, 300], [338, 292], [150, 163], [222, 236]];
const FIELD_BOWL = [[50, 216], [308, 208], [104, 178], [258, 180], [24, 312], [336, 300], [96, 163], [250, 252]];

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
    groan: () => tone(300, 0.5, "sawtooth", 0.12, 70),
    close: () => ctx.close(),
  };
}

// The balls of the current over, for the chips shown on screen (wides don't count toward the six).
const overChips = (log) => {
  let legal = 0,
    start = 0;
  log.forEach((r, i) => {
    if (r === "wd") return;
    if (legal > 0 && legal % 6 === 0) start = i;
    legal++;
  });
  return log.slice(start);
};
const newInnings = () => ({ score: 0, wickets: 0, balls: 0, log: [] });

function createGame(store) {
  return {
    now: 0,
    phase: "menu",
    mode: "bowl",
    level: store.streak || 0,
    inn: newInnings(),
    rival: null,
    target: null,
    ball: null,
    swing: null,
    hit: null,
    pop: null,
    result: null,
    cheerUntil: 0,
    bowledAt: null,
    aim: { x: 0, z: 0.32 },
    del: null,
    lastDel: null,
    expect: null,
    trail: [],
    dust: null,
  };
}

function resetBall(g, phase) {
  g.phase = phase;
  g.phaseAt = g.now;
  g.ball = null;
  g.swing = null;
  g.hit = null;
  g.pop = null;
  g.bowledAt = null;
  g.del = null;
  g.trail = [];
  g.dust = null;
}

/* ---------- batting: the rival bowls at you ---------- */

function newBatBall(g) {
  resetBall(g, "runup");
  const level = g.level,
    line = pick([-1, -1, 0, 0, 1, 1]),
    finalX = line * 17 + rand(-3, 3),
    startX = pick([-20, 20]),
    zb = rand(0.5, 0.72),
    turn = level === 0 ? 0 : rand(-1, 1) * Math.min(12, 3 + level * 2);
  let dur = Math.max(680, rand(950, 1300) - level * 30);
  if (Math.random() < 0.15) dur *= 1.25; // the slower ball
  g.ball = { line, finalX, startX, zb, xb: startX + (finalX - startX) * (zb / HIT_Z) + turn, dur, bounceH: 13 + (0.72 - zb) * 50, t0: 0 };
}
function batBallAt(b, z) {
  if (z < b.zb) {
    const u = z / b.zb;
    return { x: lerp(b.startX, b.xb, u), h: 105 * (1 - Math.pow(u, 1.5)) };
  }
  const u = (z - b.zb) / (HIT_Z - b.zb);
  return { x: lerp(b.xb, b.finalX, u), h: b.bounceH * (1 - Math.pow(1 - Math.min(u, 1), 2)) + Math.max(0, u - 1) * 4 };
}
function makeBatHit(from, dir, res) {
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
  return { from, tx, ty, arc, dur, endR, res, fade: res === 6 };
}

/* ---------- bowling: you bowl at the rival ---------- */

// Turns the aim, delivery type and release accuracy into the ball's path and what the batter does with it.
function buildDelivery(g) {
  const { type, acc } = g.del,
    spec = DELIVERIES[type],
    loose = 1 - acc,
    x0 = -19,
    zb = clamp(g.aim.z + rand(-1, 1) * loose * 0.13, AIM_MIN, 0.62),
    xb = g.aim.x + rand(-1, 1) * loose * 16,
    xf = xb + (xb - x0) * 0.12 + spec.move * (0.5 + 0.5 * acc),
    length = lengthOf(zb),
    fullToss = g.aim.z < 0.15 && acc < 0.4,
    wide = xf < -27 || xf > 22;
  let threat = (fullToss ? 0.15 : THREAT[type][length[0]]) * (0.35 + 0.65 * acc);
  if (Math.abs(xf) < 8) threat += 0.05;
  else if (xf > 8) threat -= 0.2; // drifting down the leg side is easy runs
  if (g.expect === "front") threat += length[0] === "short" ? 0.15 : length[0] === "good" ? 0.05 : -0.25;
  if (g.expect === "back") threat += length[0] === "short" ? -0.25 : length[0] === "good" ? 0 : 0.15;
  if (g.lastDel && g.lastDel.type === type && g.lastDel.length === length[0]) threat -= 0.12; // he has seen that one
  threat += rand(-0.08, 0.08) - 0.03 * g.level;

  const res = wide ? "wd" : weighted(rivalShot(threat)),
    onStumps = Math.abs(xf) < 8,
    kind = res !== "W" ? null : onStumps ? "bowled" : xf <= -8 ? "behind" : "caught",
    contact = typeof res === "number" ? res > 0 || onStumps || Math.random() < 0.5 : kind === "caught";
  g.lastDel = { type, length: length[0] };
  g.ball = {
    type, x0, zb, xb, xf, res, kind, contact, wide,
    dur: spec.dur,
    bounceH: 8 + (zb - AIM_MIN) * 55,
    side: xf < -4 ? -1 : xf > 4 ? 1 : pick([-1, 1]),
    label: `${fullToss ? "Full toss" : length[2]} · ${g.del.note}`,
    t0: g.now,
  };
}
// p: 0 at release, 1 as the ball reaches the batter, a little more if it goes through to the keeper.
function bowlBallAt(b, p) {
  const z = lerp(REL_Z, BAT_Z, p),
    pb = (REL_Z - b.zb) / (REL_Z - BAT_Z);
  if (p < pb) {
    const u = p / pb;
    return { z, x: lerp(b.x0, b.xb, u) + (b.type === "swing" ? 7 * Math.sin(u * Math.PI) : 0), h: 116 * (1 - Math.pow(u, 1.5)) };
  }
  const u = (p - pb) / (1 - pb);
  return { z, x: lerp(b.xb, b.xf, u), h: b.bounceH * (1 - Math.pow(1 - Math.min(u, 1), 2)) };
}
function makeBowlHit(from, b) {
  const { res, side } = b;
  let tx, ty, arc, dur = 900, endR = 4;
  if (res === 6) {
    tx = CX + side * rand(90, 170);
    ty = 36;
    arc = 20;
    dur = 1150;
    endR = 7;
  } else if (res === 4) {
    tx = side < 0 ? -6 : W + 6;
    ty = rand(300, 420);
    arc = 4;
    endR = 6;
  } else if (res === "W") {
    tx = CX + side * rand(60, 120);
    ty = rand(232, 282);
    arc = 62;
    dur = 1050;
  } else if (res === 0) {
    tx = from.sx + side * 8;
    ty = from.sy + 24;
    arc = 3;
    dur = 450;
    endR = 2.6;
  } else {
    tx = CX + side * rand(70, 130);
    ty = rand(250, 330);
    arc = 8;
    dur = 800;
  }
  return { from, tx, ty, arc, dur, endR, res, fade: res === 6 };
}

/* ---------- drawing ---------- */

function fielders(ctx, spots, kit, catchAt, catching) {
  const all = spots.map(([x, y]) => ({ x, y, pose: POSES.ready }));
  if (catchAt) all.push({ x: catchAt.tx, y: catchAt.ty + 24, pose: catching ? POSES.catch : POSES.ready });
  all.sort((a, b) => a.y - b.y);
  for (const f of all)
    drawPlayer(ctx, f.x, f.y, Math.max(0.2, scaleAtY(f.y)), f.pose, kit, { view: f.y > 215 && kit === KITS.home ? "back" : "front" });
}

function ballWithTrail(ctx, g, x, y, r, shadowY) {
  g.trail.push({ x, y, r });
  if (g.trail.length > 5) g.trail.shift();
  g.trail.forEach((t, i) => {
    ctx.fillStyle = `rgba(255,255,255,${0.07 * (i + 1)})`;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r * 0.85, 0, Math.PI * 2);
    ctx.fill();
  });
  drawBall(ctx, x, y, r, shadowY, g.now / 40);
}

function drawHitBall(ctx, g) {
  const h = g.hit,
    p = Math.min(1, (g.now - g.phaseAt) / h.dur),
    e = 1 - (1 - p) * (1 - p),
    x = lerp(h.from.sx, h.tx, e),
    gy = lerp(h.from.sy, h.ty, e);
  ctx.globalAlpha = h.fade ? 1 - Math.max(0, p - 0.8) * 5 : 1;
  ballWithTrail(ctx, g, x, gy - h.arc * Math.sin(p * Math.PI), lerp(Math.max(2, 5.5 * h.from.s), h.endR, e), h.fade ? null : gy + 3);
  ctx.globalAlpha = 1;
}

function drawBatView(ctx, g) {
  const b = g.ball,
    caught = g.hit?.res === "c" ? g.hit : null;
  fielders(ctx, FIELD_BAT, KITS.rival, caught, caught && (g.phase === "result" || g.now - g.phaseAt > caught.dur * 0.6));
  drawStumps(ctx, 0);
  let z = null;
  if (b) {
    if ((g.phase === "runup" || g.phase === "flight") && g.level < 4) {
      const m = project(b.xb, b.zb); // where the ball will pitch: hidden on harder matches
      ctx.strokeStyle = "rgba(23,62,43,.6)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(m.sx, m.sy, 9 * m.s, 4 * m.s, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const running = g.phase === "runup",
      p = running ? (g.now - g.phaseAt) / RUNUP : 1,
      bz = running ? -0.55 + 0.49 * p : -0.06,
      at = project(b.startX + 15, bz);
    drawPlayer(ctx, at.sx, at.sy, at.s, bowlerPose(p, running ? null : g.now - b.t0, g.now), KITS.rival, { view: "front", flip: true, ball: running });
    if (g.phase === "flight") z = (g.now - b.t0) / b.dur;
  }
  const ball = () => {
    const pos = batBallAt(b, z),
      p = project(pos.x, z, pos.h);
    if (!g.dust && z >= b.zb) {
      const d = project(b.xb, b.zb);
      g.dust = { x: d.sx, y: d.sy, s: d.s, at: g.now };
    }
    ballWithTrail(ctx, g, p.sx, p.sy, Math.max(2, 5.5 * p.s), groundY(z));
  };
  if (g.dust && g.now - g.dust.at < 320) drawDust(ctx, g.dust.x, g.dust.y, g.dust.s, (g.now - g.dust.at) / 320);
  if (z != null && z < 0.95) ball();
  const lift = z == null ? 0 : clamp((z - 0.3) / 0.4, 0, 1),
    bat = batterPose(g.swing ? 1 : lift, g.swing && { dir: g.swing.dir, p: Math.min(1, (g.now - g.swing.at) / 170) });
  bat.pose.bob = Math.sin(g.now / 420) * 0.7;
  drawPlayer(ctx, CX - 31, 418, 0.95, bat.pose, KITS.home, { view: "back", helmet: true, pads: true, gloves: true, armsBack: !g.swing, number: "7", bat: bat.bat });
  if (z != null && z >= 0.95) ball();
  drawStumps(ctx, 1, g.bowledAt == null ? 0 : Math.min(1, (g.now - g.bowledAt) / 260));
}

function drawBowlView(ctx, g) {
  const b = g.ball,
    caught = g.hit?.res === "W" ? g.hit : null,
    keeper = project(3, -0.15);
  if (g.phase === "aim") {
    let from = AIM_MIN;
    for (const [, to, , color] of LENGTHS) {
      const a = project(-46, from),
        c = project(46, to),
        d = project(-46, to),
        e = project(46, from);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(e.sx, e.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.lineTo(d.sx, d.sy);
      ctx.fill();
      from = to;
    }
    ctx.globalAlpha = 1;
  }
  fielders(ctx, FIELD_BOWL, KITS.home, caught, caught && (g.phase === "result" || g.now - g.phaseAt > caught.dur * 0.6));
  drawPlayer(ctx, keeper.sx, keeper.sy, keeper.s, POSES.crouch, KITS.home, { view: "front", gloves: true });
  drawStumps(ctx, 0, g.bowledAt == null ? 0 : Math.min(1, (g.now - g.bowledAt) / 260));

  const flightP = b && g.phase === "flight" ? (g.now - b.t0) / b.dur : null,
    ball = () => {
      const pos = bowlBallAt(b, flightP),
        p = project(pos.x, pos.z, pos.h);
      if (!g.dust && pos.z <= b.zb) {
        const d = project(b.xb, b.zb);
        g.dust = { x: d.sx, y: d.sy, s: d.s, at: g.now };
      }
      ballWithTrail(ctx, g, p.sx, p.sy, Math.max(1.8, 5.5 * p.s), groundY(pos.z));
    };
  if (flightP != null && flightP > 1) ball(); // already past the batter
  const striker = project(28, BAT_Z),
    lift = flightP == null ? (b ? 1 : 0) : clamp((flightP - 0.3) / 0.4, 0, 1),
    bat = batterPose(g.swing ? 1 : lift, g.swing && { dir: g.swing.dir, p: Math.min(1, (g.now - g.swing.at) / 170) });
  drawPlayer(ctx, striker.sx, striker.sy, striker.s * 1.05, bat.pose, KITS.rival, { view: "front", flip: true, helmet: true, pads: true, gloves: true, bat: bat.bat });

  if (g.phase === "aim" || g.phase === "runup") {
    const m = project(g.aim.x, g.aim.z),
      pulse = 1 + Math.sin(g.now / 160) * 0.08;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(m.sx, m.sy, 12 * m.s * pulse, 5.5 * m.s * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = LIME;
    ctx.beginPath();
    ctx.ellipse(m.sx, m.sy, 4 * m.s, 2 * m.s, 0, 0, Math.PI * 2);
    ctx.fill();
    if (g.phase === "aim") {
      ctx.font = "700 10px Manrope, sans-serif";
      ctx.textAlign = "left";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(8,26,18,.85)";
      const label = lengthOf(g.aim.z)[2],
        lx = CX + 50 * m.s + 8;
      ctx.strokeText(label, lx, m.sy + 3);
      ctx.fillStyle = "#fff";
      ctx.fillText(label, lx, m.sy + 3);
    }
  }
  if (g.dust && g.now - g.dust.at < 320) drawDust(ctx, g.dust.x, g.dust.y, g.dust.s, (g.now - g.dust.at) / 320);
  if (flightP != null && flightP <= 1) ball();
  drawStumps(ctx, 1);

  // you, running in from behind the camera
  const running = g.phase === "runup",
    p = running ? (g.now - g.phaseAt) / BOWL_RUNUP : 0,
    bz = running ? lerp(1.13, REL_Z, p) : REL_Z,
    me = project(-34, bz),
    released = b && (g.phase === "flight" || g.phase === "hit" || g.phase === "result");
  const stance = released ? bowlerPose(1, g.now - b.t0, g.now) : running ? bowlerPose(p, null, g.now) : { ...POSES.stand, bob: Math.sin(g.now / 420) * 0.7 };
  drawPlayer(ctx, me.sx, me.sy, me.s, stance, KITS.home, { view: "back", number: "7", ball: !released });

  if (running) {
    // release meter: stop the needle in the green
    const x0 = 70,
      w = 220,
      y = H - 30,
      zone = DELIVERIES[g.del.type].zone * Math.max(0.7, 1 - 0.05 * g.level),
      needle = g.del.tap ?? p;
    ctx.fillStyle = "rgba(8,26,18,.85)";
    ctx.beginPath();
    ctx.roundRect(x0 - 6, y - 9, w + 12, 18, 9);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.18)";
    ctx.fillRect(x0, y - 3, w, 6);
    ctx.fillStyle = "#ffd166";
    ctx.fillRect(x0 + (SWEET - zone * 3.5) * w, y - 3, zone * 7 * w, 6);
    ctx.fillStyle = "#5fd16d";
    ctx.fillRect(x0 + (SWEET - zone) * w, y - 4, zone * 2 * w, 8);
    ctx.fillStyle = "#fff";
    ctx.fillRect(x0 + clamp(needle, 0, 1) * w - 1.5, y - 8, 3, 16);
    ctx.font = "700 9px Manrope, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(g.del.note || "TAP TO RELEASE IN THE GREEN", CX, y - 15);
  }
}

function draw(ctx, g, backdrop, hasPhoto) {
  ctx.drawImage(backdrop, 0, 0, W, H);
  drawCrowdFx(ctx, g.now < g.cheerUntil, hasPhoto);
  if (g.mode === "bowl") drawBowlView(ctx, g);
  else drawBatView(ctx, g);
  if (g.hit && g.phase === "hit") drawHitBall(ctx, g);
  if (g.pop) {
    const a = Math.min(1, (g.now - g.pop.at) / 160),
      scale = 0.6 + 0.4 * (1 - (1 - a) * (1 - a));
    ctx.save();
    ctx.translate(CX, 270);
    ctx.scale(scale, scale);
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(8,26,18,.88)";
    ctx.font = `800 ${g.pop.text.length > 9 ? 30 : 46}px Manrope, sans-serif`;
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
  mode: g.mode,
  score: g.inn.score,
  wickets: g.inn.wickets,
  balls: g.inn.balls,
  log: [...g.inn.log],
  target: g.target,
  rival: g.rival,
  expect: g.expect,
  released: !!g.del?.note,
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
    let backdrop = makeBackdrop(dpr),
      hasPhoto = false;
    const photo = new Image(); // the drawn stadium stays if the photo can't load
    photo.onload = () => {
      backdrop = makeBackdrop(dpr, photo);
      hasPhoto = true;
    };
    photo.src = "/game/stadium.jpg";
    if (import.meta.env.DEV) window.__superOver = g;
    const sync = () => setHud(hudOf(g, store));
    const sound = (name, arg) => !mutedRef.current && audioRef.current?.[name](arg);
    const timingWord = (delta) => (delta < 0 ? "Too early" : "Too late");
    const runsText = (r) => (r === 6 ? "SIX!" : r === 4 ? "FOUR!" : r === 0 ? "Dot ball" : `${r} run${r > 1 ? "s" : ""}`);

    // res: runs, "W" for a wicket, or "wd" for a wide (a run to the batting side, ball bowled again)
    const finish = (res, text, sub) => {
      const inn = g.inn,
        bowling = g.mode === "bowl",
        goodForYou = bowling ? res === "W" : res >= 4,
        badForYou = bowling ? res >= 4 : res === "W";
      if (res === "wd") inn.score++;
      else {
        inn.balls++;
        if (res === "W") inn.wickets++;
        else inn.score += res;
      }
      if (goodForYou) {
        g.cheerUntil = g.now + 1500;
        sound("cheer", res === 6 || res === "W");
      } else if (badForYou) sound("groan");
      inn.log.push(res);
      g.pop = { text, sub, at: g.now, color: goodForYou ? LIME : badForYou ? "#ff6b6b" : "#fff" };
      g.phase = "result";
      g.phaseAt = g.now;
      sync();
    };
    const newAim = () => {
      resetBall(g, "aim");
      g.expect = weighted([["front", 0.3], ["back", 0.3], [null, 0.4]]);
    };
    const next = () => {
      const inn = g.inn,
        done = inn.wickets >= TOTAL_WICKETS || inn.balls >= TOTAL_BALLS;
      if (g.mode === "bowl") {
        if (!done) newAim();
        else {
          g.rival = inn;
          g.target = inn.score + 1;
          resetBall(g, "break");
        }
        return sync();
      }
      const won = inn.score >= g.target;
      if (!won && !done) return newBatBall(g);
      g.result = won ? "win" : inn.score === g.target - 1 ? "tie" : "lose";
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
      if (g.phase === "break") {
        g.mode = "bat";
        g.inn = newInnings();
        newBatBall(g);
      } else {
        g.level = store.streak;
        g.mode = "bowl";
        g.inn = newInnings();
        g.rival = g.target = g.result = g.lastDel = null;
        g.aim = { x: 0, z: 0.32 };
        newAim();
      }
      sync();
    };

    const shot = (dir) => {
      if (g.mode !== "bat" || g.phase !== "flight" || g.swing) return;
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
        pos = batBallAt(b, z);
      g.hit = makeBatHit(project(pos.x, z, pos.h), dir, res);
      g.hit.label = quality === "perfect" ? "Perfect timing" : quality === "good" ? "Good timing" : delta < 0 ? "A bit early" : "A bit late";
      g.phase = "hit";
      g.phaseAt = g.now;
      g.trail = [];
      sound("hit", quality === "perfect" || quality === "good");
    };
    const aimAt = (x, z) => {
      if (g.mode === "bowl" && g.phase === "aim") g.aim = { x: clamp(x, -34, 30), z: clamp(z, AIM_MIN, 0.62) };
    };
    const bowl = (type) => {
      if (g.mode !== "bowl" || g.phase !== "aim") return;
      g.del = { type, acc: null, tap: null, note: null };
      g.phase = "runup";
      g.phaseAt = g.now;
      sync();
    };
    const release = () => {
      if (g.mode !== "bowl" || g.phase !== "runup" || g.del.note) return;
      const p = (g.now - g.phaseAt) / BOWL_RUNUP,
        zone = DELIVERIES[g.del.type].zone * Math.max(0.7, 1 - 0.05 * g.level),
        miss = Math.abs(p - SWEET);
      g.del.tap = p;
      g.del.acc = miss <= zone ? 1 : Math.max(0, 1 - (miss - zone) / (zone * 2.5));
      g.del.note = g.del.acc === 1 ? "Perfect release" : g.del.acc > 0.6 ? "Good release" : g.del.acc > 0.25 ? "Loose release" : "Poor release";
      sync();
    };
    apiRef.current = { start, shot, aimAt, bowl, release };

    const stepBat = () => {
      const b = g.ball;
      if (g.phase === "runup") {
        if (g.now - g.phaseAt >= RUNUP) {
          g.phase = "flight";
          b.t0 = g.now;
        }
      } else if (g.phase === "flight") {
        const z = (g.now - b.t0) / b.dur;
        if (b.line === 0 && z >= 1) {
          g.bowledAt = g.now;
          finish("W", "BOWLED!", g.swing ? g.swing.note : "No shot offered");
        } else if (z >= 1.18) finish(0, g.swing ? "Missed!" : "Dot ball", g.swing ? g.swing.note : "Left alone");
      } else if (g.phase === "hit" && g.now - g.phaseAt >= g.hit.dur) {
        const r = g.hit.res;
        if (r === "c") finish("W", "CAUGHT!", g.hit.label);
        else finish(r, runsText(r), g.hit.label);
      }
    };
    const stepBowl = () => {
      const b = g.ball;
      if (g.phase === "runup") {
        if (g.now - g.phaseAt >= BOWL_RUNUP) {
          if (!g.del.note) Object.assign(g.del, { acc: 0.1, tap: 1, note: "Late release" });
          buildDelivery(g);
          g.phase = "flight";
          sync();
        }
      } else if (g.phase === "flight") {
        const p = (g.now - b.t0) / b.dur;
        if (!g.swing && p >= 0.82 && !b.wide && (b.contact || b.kind || Math.random() < 0.03)) g.swing = { dir: -b.side, at: g.now };
        if (b.contact && p >= 1) {
          const pos = bowlBallAt(b, 1);
          g.hit = makeBowlHit(project(pos.x, pos.z, pos.h), b);
          g.phase = "hit";
          g.phaseAt = g.now;
          g.trail = [];
          sound("hit", b.res >= 4);
        } else if (b.kind === "bowled" && p >= REL_Z / (REL_Z - BAT_Z)) {
          g.bowledAt = g.now;
          finish("W", "BOWLED!", b.label);
        } else if (p >= 1.22) {
          if (b.wide) finish("wd", "WIDE", "1 run to the rivals, bowl it again");
          else if (b.kind === "behind") finish("W", "CAUGHT BEHIND!", b.label);
          else finish(0, "Beaten!", b.label);
        }
      } else if (g.phase === "hit" && g.now - g.phaseAt >= g.hit.dur) {
        if (b.res === "W") finish("W", "CAUGHT!", b.label);
        else finish(b.res, runsText(b.res), b.label);
      }
    };

    let raf,
      last = performance.now();
    const loop = (time) => {
      g.now += Math.min(50, time - last); // a hidden tab pauses the match
      last = time;
      if (g.phase === "result") {
        if (g.now - g.phaseAt >= RESULT_HOLD) next();
      } else if (g.mode === "bowl") stepBowl();
      else stepBat();
      draw(ctx, g, backdrop, hasPhoto);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e) => {
      const key = e.key.toLowerCase();
      if (key === "escape") return onClose();
      if (key === "enter" && ["menu", "break", "over"].includes(g.phase)) return start();
      const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (g.mode === "bat") {
        const dir = { arrowleft: -1, a: -1, arrowup: 0, w: 0, " ": 0, arrowright: 1, d: 1 }[key];
        if (dir === undefined) return;
        e.preventDefault();
        shot(dir);
      } else if (g.phase === "aim" && arrow) {
        e.preventDefault();
        aimAt(g.aim.x + arrow[0] * 3, g.aim.z + arrow[1] * 0.025);
      } else if (g.phase === "aim" && { 1: 1, 2: 1, 3: 1 }[key]) bowl(["pace", "swing", "spin"][key - 1]);
      else if (g.phase === "runup" && (key === " " || key === "enter")) {
        e.preventDefault();
        release();
      }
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
  const press = (action, arg) => (e) => {
    e.preventDefault();
    apiRef.current[action](arg);
  };
  const stagePoint = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * W, ((e.clientY - box.top) / box.height) * H];
  };
  const tapStage = (e) => {
    const [x, y] = stagePoint(e),
      g = gameRef.current,
      api = apiRef.current;
    if (g.mode === "bat") return api.shot(x < W / 3 ? -1 : x > (W * 2) / 3 ? 1 : 0);
    if (g.phase === "runup") return api.release();
    const at = unproject(x, y);
    api.aimAt(at.x, at.z);
  };
  const dragStage = (e) => {
    if (!e.buttons && e.pointerType === "mouse") return;
    const g = gameRef.current;
    if (g.mode !== "bowl" || g.phase !== "aim") return;
    const at = unproject(...stagePoint(e));
    apiRef.current.aimAt(at.x, at.z);
  };

  const bowling = hud.mode === "bowl",
    live = !["menu", "break", "over"].includes(hud.phase),
    ballsLeft = TOTAL_BALLS - hud.balls,
    chips = overChips(hud.log);
  const expectText = hud.expect === "front" ? "Batter is on the front foot" : hud.expect === "back" ? "Batter is hanging back" : "Batter is watchful";

  return (
    <div className="game-overlay" role="dialog" aria-modal="true" aria-label="Super Over cricket game">
      <div className="game-shell">
        <div className="game-top">
          <div>
            <span className="overline">
              SUPER OVER · MATCH {hud.level + 1}
              {live || hud.phase === "break" ? (bowling ? " · YOU BOWL" : " · YOU BAT") : ""}
            </span>
            <div className="game-score">
              <em>{bowling ? "Rivals" : "You"}</em> {hud.score}/{hud.wickets}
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
          <canvas ref={canvasRef} onPointerDown={tapStage} onPointerMove={dragStage} />
          {live && (
            <>
              <span className="game-need" role="status">
                {bowling
                  ? hud.phase === "aim" || hud.phase === "runup"
                    ? expectText
                    : `${ballsLeft} ${ballsLeft === 1 ? "ball" : "balls"} left`
                  : `Need ${Math.max(0, hud.target - hud.score)} from ${ballsLeft} ${ballsLeft === 1 ? "ball" : "balls"}`}
              </span>
              <div className={`game-log ${bowling ? "bowl" : ""}`} aria-label="This over">
                {chips.map((r, i) => (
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
                    Bowl 2 overs to keep the rivals down, then chase their score with 3 wickets in hand. Bat and bowl
                    your way to a win.
                  </p>
                </>
              ) : hud.phase === "break" ? (
                <>
                  <span className="overline">INNINGS BREAK</span>
                  <h3>Target {hud.target}</h3>
                  <p>
                    The rivals made {hud.rival.score}/{hud.rival.wickets}. Now you bat: match your shot to the ball’s
                    line and swing as it reaches the bat.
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
                    {hud.result === "win" ? " The next rivals bat better." : " Pad up and go again."}
                  </p>
                </>
              )}
              {hud.phase !== "break" && (
                <span className="game-streak">
                  Win streak {hud.streak} · Best {hud.best}
                </span>
              )}
              <button className="lime" onClick={() => apiRef.current.start()}>
                {hud.phase === "menu" ? "Play" : hud.phase === "break" ? "Start the chase" : hud.result === "win" ? "Next match" : "Play again"}
              </button>
              {hud.phase === "over" && (
                <button className="game-book" onClick={onBook}>
                  Book the real thing <ArrowUpRight size={15} />
                </button>
              )}
            </div>
          )}
        </div>
        {bowling && hud.phase !== "aim" && live ? (
          <div className="game-controls one">
            <button disabled={hud.phase !== "runup" || hud.released} onPointerDown={press("release")}>
              Release
              <small>Space</small>
            </button>
          </div>
        ) : (
          <div className="game-controls">
            {(bowling
              ? [["bowl", "pace", "Pace", "Fast and straight"], ["bowl", "swing", "Swing", "Moves away"], ["bowl", "spin", "Spin", "Turns in"]]
              : [["shot", -1, "Leg", "←"], ["shot", 0, "Straight", "↑"], ["shot", 1, "Off", "→"]]
            ).map(([action, arg, label, sub]) => (
              <button key={label} disabled={!live} onPointerDown={press(action, arg)}>
                {label}
                <small>{sub}</small>
              </button>
            ))}
          </div>
        )}
        <p className="game-hint">
          {bowling
            ? "Tap the pitch to aim, pick a delivery, then release when the needle is in the green."
            : "Match the shot to the ball’s line. Tap a button, or use the arrow keys."}
        </p>
      </div>
    </div>
  );
}
