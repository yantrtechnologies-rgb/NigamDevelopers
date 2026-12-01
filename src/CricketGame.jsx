import React, { useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX, ArrowUpRight, Star, HelpCircle } from "lucide-react";
import { createScene, toX, toY, toZ, BALL_R } from "./game/scene3d.js";
import { TEAMS, ROLES } from "./game/teams.js";

// Super Over: you bowl two overs at the rivals, then chase what they made.
// Rules and numbers are described in design/gdd/super-over.md.
// Depth runs 0..1 between the creases; your end (and the camera) is at 1.
const HIT_Z = 0.9; // batting: depth at which the ball meets your bat
const PASS_Z = 1.18; // batting: depth at which a missed ball is called dead
const REL_Z = 0.97,
  BAT_Z = 0.08; // bowling: where you let go, and where the rival batter stands
const RUNUP = 1000,
  BOWL_RUNUP = 1500,
  RESULT_HOLD = 1300;
const SWEET = 0.78; // where the release meter's green zone sits
const TOTAL_BALLS = 12,
  TOTAL_WICKETS = 3;
const STORE = "nigams-turf-super-over";
const LIME = "#d8ef87";

const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const weighted = (pairs) => {
  let r = Math.random();
  for (const [value, chance] of pairs) if ((r -= chance) < 0) return value;
  return pairs[pairs.length - 1][0];
};
const skill = (level) => Math.max(0.72, 1 - 0.05 * level); // timing windows shrink as you win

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
const TIMING = { perfect: 48, good: 105, ok: 175, poor: 250 }; // ms either side of the ideal moment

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

// team: your side. rival: a team id, or "random". opener: which of your three batters goes in first.
const FRESH = { streak: 0, best: 0, muted: false, seenHelp: false, team: TEAMS[0].id, rival: "random", opener: 0 };
// Your side, the rivals and your batting order for the saved choices.
function lineUp(store, keepRival) {
  const home = TEAMS.find((t) => t.id === store.team) || TEAMS[0],
    others = TEAMS.filter((t) => t !== home),
    away = others.find((t) => t.id === store.rival) || (keepRival && keepRival !== home ? keepRival : pick(others)),
    batters = [...home.players];
  batters.unshift(...batters.splice(store.opener < 3 ? store.opener : 0, 1));
  return { home, away, batters };
}
function loadStore() {
  try {
    return { ...FRESH, ...JSON.parse(localStorage.getItem(STORE)) };
  } catch {
    return { ...FRESH };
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
    bowlSide: -1, // -1 over the wicket, 1 around the wicket
    batX: 0, // how far your batter has moved across the crease, in pitch units
    ...lineUp(store),
    del: null,
    lastDel: null,
    expect: null,
  };
}
function resetBall(g, phase) {
  g.phase = phase;
  g.phaseAt = g.now;
  g.ball = g.swing = g.hit = g.pop = g.bowledAt = g.del = null;
  g.batX = 0;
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
  g.ball = { line, finalX, startX, zb, xb: startX + (finalX - startX) * (zb / HIT_Z) + turn, dur, bounceH: 22 + (0.72 - zb) * 60, t0: 0 };
}
function batBallAt(b, z) {
  if (z < b.zb) {
    const u = z / b.zb;
    return { x: lerp(b.startX, b.xb, u), h: 105 * (1 - Math.pow(u, 1.5)) };
  }
  const u = (z - b.zb) / (HIT_Z - b.zb);
  return { x: lerp(b.xb, b.finalX, u), h: b.bounceH * (1 - Math.pow(1 - Math.min(u, 1), 2)) + Math.max(0, u - 1) * 4 };
}
// Where a ball you hit goes, in metres. dir: -1 leg side, 0 straight, 1 off side.
function makeBatHit(from, dir, res) {
  const angle = dir ? dir * rand(0.9, 1.35) : rand(-0.25, 0.25);
  let dist, arc, dur, y = BALL_R;
  if (res === 6) [dist, arc, dur, y] = [82, 20, 1700, 9];
  else if (res === 4) [dist, arc, dur] = [61, 0.8, 1400];
  else if (res === "c") [dist, arc, dur, y] = [rand(20, 28), 13, 1400, 2];
  else if (res === 0) [dist, arc, dur] = [5, 0.15, 550];
  else [dist, arc, dur] = [rand(24, 34), 1.6, 950];
  return { from, to: { x: from.x + Math.sin(angle) * dist, y, z: from.z - Math.cos(angle) * dist }, arc, dur, res };
}

/* ---------- bowling: you bowl at the rival ---------- */

// Turns the aim, delivery type and release accuracy into the ball's path and what the batter does with it.
function buildDelivery(g) {
  const { type, acc } = g.del,
    spec = DELIVERIES[type],
    loose = 1 - acc,
    x0 = 19 * g.bowlSide,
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
    bounceH: 14 + (zb - AIM_MIN) * 70,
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
    return { z, x: lerp(b.x0, b.xb, u) + (b.type === "swing" ? 7 * Math.sin(u * Math.PI) : 0), h: 112 * (1 - Math.pow(u, 1.5)) };
  }
  const u = (p - pb) / (1 - pb);
  return { z, x: lerp(b.xb, b.xf, u), h: b.bounceH * (1 - Math.pow(1 - Math.min(u, 1), 2)) };
}
// Where the rival's shot goes, in metres: square of the wicket, so it stays in view.
function makeBowlHit(from, b) {
  const { res, side } = b,
    angle = side * rand(0.95, 1.6);
  let dist, arc, dur, y = BALL_R;
  if (res === 6) [dist, arc, dur, y] = [80, 20, 1700, 9];
  else if (res === 4) [dist, arc, dur] = [60, 0.8, 1400];
  else if (res === "W") [dist, arc, dur, y] = [rand(18, 25), 12, 1400, 2];
  else if (res === 0) [dist, arc, dur] = [3.5, 0.15, 500];
  else [dist, arc, dur] = [rand(22, 32), 1.6, 950];
  return { from, to: { x: from.x + Math.sin(angle) * dist, y, z: from.z + Math.cos(angle) * dist }, arc, dur, res };
}

// The ball's position in metres while it is in play, or null.
function ballWorld(g) {
  const b = g.ball;
  if (!b) return null;
  if (g.phase === "hit" && g.hit) {
    const h = g.hit,
      p = Math.min(1, (g.now - g.phaseAt) / h.dur),
      e = 1 - Math.pow(1 - p, 1.5);
    return { x: lerp(h.from.x, h.to.x, e), y: lerp(h.from.y, h.to.y, e) + h.arc * Math.sin(p * Math.PI), z: lerp(h.from.z, h.to.z, e) };
  }
  if (g.phase !== "flight" || g.bowledAt != null) return null;
  if (g.mode === "bat") {
    const z = (g.now - b.t0) / b.dur,
      pos = batBallAt(b, z);
    return { x: toX(pos.x), y: toY(pos.h) + BALL_R, z: toZ(z) };
  }
  const pos = bowlBallAt(b, (g.now - b.t0) / b.dur);
  return { x: toX(pos.x), y: toY(pos.h) + BALL_R, z: toZ(pos.z) };
}

const striker = (g) => g.batters[Math.min(g.inn.wickets, g.batters.length - 1)];
const batSkill = (g) => skill(g.level) * ROLES[striker(g)[2]].window;
// The shot the ball asks for from where your batter now stands: -1 leg, 0 straight, 1 off.
function lineFor(g) {
  const gap = g.ball.finalX - g.batX;
  return gap < -8.5 ? -1 : gap > 8.5 ? 1 : 0;
}
// Runs for a shot: a power hitter clears the rope more often, an anchor is rarely caught.
function batOutcome(match, quality, role) {
  let table = OUTCOMES[match][quality];
  if (match === 0 && role === "power" && quality === "perfect") table = [[6, 0.88], [4, 0.12]];
  if (match === 0 && role === "power" && quality === "good") table = [[4, 0.6], [6, 0.15], [2, 0.25]];
  if (role === "anchor") {
    if (match === 0 && quality === "perfect") table = [[6, 0.45], [4, 0.55]];
    table = table.flatMap(([value, chance]) => (value === "c" ? [["c", chance / 2], [0, chance / 2]] : [[value, chance]]));
  }
  return weighted(table);
}

// What the timing meter shows right now: zones and needle as fractions of its width, or null to hide it.
function meterOf(g) {
  if (g.mode === "bowl" && g.phase === "runup") {
    const zone = DELIVERIES[g.del.type].zone * Math.max(0.7, 1 - 0.05 * g.level);
    return { ok: [SWEET - zone * 3.5, zone * 7], good: [SWEET - zone, zone * 2], needle: g.del.tap ?? (g.now - g.phaseAt) / BOWL_RUNUP, label: g.del.note || "Release in the green" };
  }
  if (g.mode === "bat" && g.phase === "flight") {
    const total = PASS_Z * g.ball.dur,
      k = batSkill(g),
      centre = HIT_Z / PASS_Z,
      half = (ms) => (ms * k) / total;
    return { ok: [centre - half(TIMING.ok), half(TIMING.ok) * 2], good: [centre - half(TIMING.good), half(TIMING.good) * 2], needle: g.swing?.needle ?? (g.now - g.ball.t0) / total, label: g.swing ? g.swing.note : "Swing in the green" };
  }
  return null;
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
  aimLength: lengthOf(g.aim.z)[2],
  hint: g.mode === "bat" && g.level < 2 && g.phase === "flight" && !g.swing ? lineFor(g) : null,
  home: g.home,
  away: g.away,
  batter: striker(g),
  bowlSide: g.bowlSide,
  pop: g.pop,
  level: g.level,
  result: g.result,
  streak: store.streak,
  best: store.best,
});

// account: { signedIn, points: { balance, scored_today, daily_limit } | null }
// onMatchEnd(result) resolves to { awarded, reason, balance } for a signed-in player, or null.
export default function CricketGame({ onClose, onBook, account, onMatchEnd, onSignIn }) {
  const canvasRef = useRef(null),
    meterRef = useRef(null),
    storeRef = useRef(null),
    gameRef = useRef(null),
    audioRef = useRef(null),
    sceneRef = useRef(null),
    apiRef = useRef({}),
    propsRef = useRef({});
  propsRef.current = { onClose, onMatchEnd };
  if (!storeRef.current) storeRef.current = loadStore();
  if (!gameRef.current) gameRef.current = createGame(storeRef.current);
  const [hud, setHud] = useState(() => hudOf(gameRef.current, storeRef.current));
  const [muted, setMuted] = useState(storeRef.current.muted);
  const [help, setHelp] = useState(false);
  const [award, setAward] = useState(null); // null | "pending" | { awarded, reason, balance }
  const [broken, setBroken] = useState(false);
  const [setup, setSetup] = useState(false);
  const [prefs, setPrefs] = useState(() => ({ team: storeRef.current.team, rival: storeRef.current.rival, opener: storeRef.current.opener }));
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    const g = gameRef.current,
      store = storeRef.current,
      canvas = canvasRef.current;
    let scene;
    try {
      scene = createScene(canvas, { runup: RUNUP, bowlRunup: BOWL_RUNUP });
    } catch {
      setBroken(true); // no WebGL on this device
      return;
    }
    sceneRef.current = scene;
    scene.setBands(LENGTHS, AIM_MIN);
    scene.resize();
    const observer = new ResizeObserver(() => scene.resize());
    observer.observe(canvas);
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
      if (!won && !done) {
        scene.setTeams(g.home, g.away, striker(g)[1]); // the next batter's shirt
        newBatBall(g);
        return sync();
      }
      g.result = won ? "win" : inn.score === g.target - 1 ? "tie" : "lose";
      if (won) {
        store.streak++;
        store.best = Math.max(store.best, store.streak);
        g.cheerUntil = g.now + 4000;
        sound("cheer", true);
      } else if (g.result === "lose") store.streak = 0;
      saveStore(store);
      resetBall(g, "over");
      sync();
      // Only a finished match earns Turf Points.
      setAward("pending");
      Promise.resolve(propsRef.current.onMatchEnd?.(g.result))
        .then((earned) => setAward(earned || null))
        .catch(() => setAward(null));
    };
    // Puts the chosen teams' colours on the players. keepRival holds on to a "random" rival already drawn.
    const dress = (keepRival) => {
      Object.assign(g, lineUp(store, keepRival && g.away));
      scene.setTeams(g.home, g.away, g.batters[0][1]);
      sync();
    };
    dress();
    const start = () => {
      if (!audioRef.current) audioRef.current = createAudio();
      audioRef.current?.resume();
      if (g.phase === "break") {
        g.mode = "bat";
        g.inn = newInnings();
        scene.setTeams(g.home, g.away, striker(g)[1]);
        newBatBall(g);
      } else {
        dress();
        g.level = store.streak;
        g.mode = "bowl";
        g.inn = newInnings();
        g.rival = g.target = g.result = g.lastDel = null;
        g.aim = { x: 0, z: 0.32 };
        setAward(null);
        newAim();
      }
      sync();
    };

    const shot = (dir) => {
      if (g.mode !== "bat" || g.phase !== "flight" || g.swing) return;
      const b = g.ball,
        delta = g.now - (b.t0 + HIT_Z * b.dur),
        k = batSkill(g),
        off = Math.abs(delta),
        quality = Object.keys(TIMING).find((q) => off <= TIMING[q] * k) || null;
      g.swing = { dir, at: g.now, note: timingWord(delta), needle: (g.now - b.t0) / (PASS_Z * b.dur) };
      sync();
      if (!quality) return; // a swing and a miss: settled when the ball arrives
      const res = batOutcome(Math.abs(dir - lineFor(g)), quality, striker(g)[2]);
      if (res === "m") {
        g.swing.note = "Wrong shot for that line";
        return;
      }
      g.hit = makeBatHit(ballWorld(g), dir, res);
      g.hit.label = quality === "perfect" ? "Perfect timing" : quality === "good" ? "Good timing" : delta < 0 ? "A bit early" : "A bit late";
      g.phase = "hit";
      g.phaseAt = g.now;
      sound("hit", quality === "perfect" || quality === "good");
    };
    const aimAt = (x, z) => {
      if (g.mode !== "bowl" || g.phase !== "aim") return;
      const before = lengthOf(g.aim.z);
      g.aim = { x: clamp(x, -34, 30), z: clamp(z, AIM_MIN, 0.62) };
      if (lengthOf(g.aim.z) !== before) sync();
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
    // Batting: step across the crease before you swing. Bowling: switch the side you bowl from.
    const move = (dir) => {
      if (g.mode !== "bat" || (g.phase !== "runup" && g.phase !== "flight") || g.swing) return;
      g.batX = clamp(g.batX + dir * 6, -18, 18);
      sync();
    };
    const side = () => {
      if (g.mode !== "bowl" || g.phase !== "aim") return;
      g.bowlSide *= -1;
      sync();
    };
    Object.assign(apiRef.current, { start, shot, aimAt, bowl, release, move, side, dress });

    const stepBat = () => {
      const b = g.ball;
      if (g.phase === "runup") {
        if (g.now - g.phaseAt >= RUNUP) {
          g.phase = "flight";
          b.t0 = g.now;
          sync();
        }
      } else if (g.phase === "flight") {
        const z = (g.now - b.t0) / b.dur;
        if (b.line === 0 && z >= 1) {
          g.bowledAt = g.now;
          finish("W", "BOWLED!", g.swing ? g.swing.note : "No shot offered");
        } else if (z >= PASS_Z) finish(0, g.swing ? "Missed!" : "Dot ball", g.swing ? g.swing.note : "Left alone");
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
          g.hit = makeBowlHit(ballWorld(g), b);
          g.phase = "hit";
          g.phaseAt = g.now;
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
    const showMeter = () => {
      const el = meterRef.current,
        m = meterOf(g);
      if (!el) return;
      el.style.display = m ? "" : "none";
      if (!m) return;
      const [ok, good, needle, label] = el.children,
        pct = (v) => `${clamp(v, 0, 1) * 100}%`;
      ok.style.left = pct(m.ok[0]);
      ok.style.width = pct(m.ok[1]);
      good.style.left = pct(m.good[0]);
      good.style.width = pct(m.good[1]);
      needle.style.left = pct(m.needle);
      if (label.textContent !== m.label) label.textContent = m.label;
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
      scene.update(g, ballWorld(g));
      showMeter();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e) => {
      const key = e.key.toLowerCase();
      if (key === "escape") return propsRef.current.onClose();
      if (e.target.closest?.("button") && (key === "enter" || key === " ")) return;
      if (key === "enter" && ["menu", "break", "over"].includes(g.phase)) return apiRef.current.play();
      const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (g.mode === "bat") {
        const dir = { arrowleft: -1, arrowup: 0, w: 0, " ": 0, arrowright: 1 }[key],
          step = { a: -1, d: 1 }[key];
        if (step) return move(step);
        if (dir === undefined) return;
        e.preventDefault();
        shot(dir);
      } else if (g.phase === "aim" && arrow) {
        e.preventDefault();
        aimAt(g.aim.x + arrow[0] * 3, g.aim.z + arrow[1] * 0.025);
      } else if (g.phase === "aim" && { 1: 1, 2: 1, 3: 1 }[key]) bowl(["pace", "swing", "spin"][key - 1]);
      else if (g.phase === "aim" && key === "q") side();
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
      observer.disconnect();
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      audioRef.current?.close();
      scene.dispose();
    };
  }, []);

  // The first match starts with the how-to-play card.
  const play = () => {
    if (gameRef.current.phase === "menu" && !storeRef.current.seenHelp) return setHelp(true);
    apiRef.current.start();
  };
  apiRef.current.play = play;
  const closeHelp = () => {
    setHelp(false);
    if (storeRef.current.seenHelp) return;
    storeRef.current.seenHelp = true;
    saveStore(storeRef.current);
    apiRef.current.start();
  };
  const choose = (change) => {
    const next = { ...prefs, ...change };
    if (change.team) next.opener = 0;
    if (next.rival === next.team) next.rival = "random";
    Object.assign(storeRef.current, next);
    saveStore(storeRef.current);
    setPrefs(next);
    apiRef.current.dress?.(!change.rival && !change.team);
  };
  const toggleMute = () => {
    storeRef.current.muted = !muted;
    saveStore(storeRef.current);
    setMuted(!muted);
  };
  const press = (action, arg) => (e) => {
    e.preventDefault();
    apiRef.current[action](arg);
  };
  const tapStage = (e) => {
    const g = gameRef.current,
      api = apiRef.current,
      box = e.currentTarget.getBoundingClientRect(),
      x = (e.clientX - box.left) / box.width;
    if (g.mode === "bat") return api.shot(x < 1 / 3 ? -1 : x > 2 / 3 ? 1 : 0);
    if (g.phase === "runup") return api.release();
    const at = sceneRef.current?.pick(e.clientX, e.clientY);
    if (at) api.aimAt(at.x, at.z);
  };
  const dragStage = (e) => {
    const g = gameRef.current;
    if ((!e.buttons && e.pointerType === "mouse") || g.mode !== "bowl" || g.phase !== "aim") return;
    const at = sceneRef.current?.pick(e.clientX, e.clientY);
    if (at) apiRef.current.aimAt(at.x, at.z);
  };

  const bowling = hud.mode === "bowl",
    live = !["menu", "break", "over"].includes(hud.phase),
    ballsLeft = TOTAL_BALLS - hud.balls,
    chips = overChips(hud.log),
    points = account?.points,
    expectText = hud.expect === "front" ? "Batter is on the front foot: bowl it shorter" : hud.expect === "back" ? "Batter is hanging back: bowl it fuller" : "Batter is watchful";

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
              <em>{bowling ? hud.away.short : hud.home.short}</em> {hud.score}/{hud.wickets}
              <small>
                {Math.floor(hud.balls / 6)}.{hud.balls % 6} of 2 overs
              </small>
            </div>
          </div>
          <div className="game-icons">
            {points && (
              <span className="game-points" title="Turf Points: Rs 1 off a booking for each point">
                <Star size={13} /> {points.balance}
              </span>
            )}
            <button aria-label="How to play" onClick={() => setHelp(true)}>
              <HelpCircle size={18} />
            </button>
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
                  ? hud.phase === "aim"
                    ? `${expectText} · aiming ${hud.aimLength.toLowerCase()}`
                    : `${ballsLeft} ${ballsLeft === 1 ? "ball" : "balls"} left · ${TOTAL_WICKETS - hud.wickets} to get`
                  : `Need ${Math.max(0, hud.target - hud.score)} from ${ballsLeft} ${ballsLeft === 1 ? "ball" : "balls"}`}
              </span>
              <div className={`game-log ${bowling ? "bowl" : ""}`} aria-label="This over">
                {chips.map((r, i) => (
                  <i key={i} className={`b${r}`}>
                    {r === 0 ? "•" : r}
                  </i>
                ))}
              </div>
              {hud.pop && (
                <div key={hud.pop.at} className="game-pop" style={{ color: hud.pop.color }}>
                  <strong className={hud.pop.text.length > 9 ? "long" : ""}>{hud.pop.text}</strong>
                  <span>{hud.pop.sub}</span>
                </div>
              )}
            </>
          )}
          <div ref={meterRef} className="game-meter" style={{ display: "none" }}>
            <i className="ok" />
            <i className="good" />
            <b />
            <span />
          </div>
          {broken && (
            <div className="game-panel">
              <h3>3D not available</h3>
              <p>This browser could not start the 3D game. Try a newer browser or another device.</p>
            </div>
          )}
          {live && bowling && hud.phase === "aim" && (
            <button className="game-side" onPointerDown={press("side")}>
              {hud.bowlSide < 0 ? "Over the wicket" : "Around the wicket"} ⇄
            </button>
          )}
          {!live && !broken && !help && !setup && (
            <div className="game-panel">
              {hud.phase === "menu" ? (
                <>
                  <span className="overline">WHILE YOU WAIT</span>
                  <h3>Super Over</h3>
                  <p>Bowl 2 overs to keep the rivals down, then chase their score with 3 wickets in hand.</p>
                  <div className="game-teams">
                    <b style={{ background: hud.home.top, color: hud.home.trim }}>{hud.home.short}</b>
                    {hud.home.name} v {prefs.rival === "random" ? "a surprise rival" : hud.away.name}
                    <small>Opening batter: {hud.batter[0]}</small>
                    <button className="game-book" onClick={() => setSetup(true)}>
                      Change teams and batter
                    </button>
                  </div>
                </>
              ) : hud.phase === "break" ? (
                <>
                  <span className="overline">INNINGS BREAK</span>
                  <h3>Target {hud.target}</h3>
                  <p>
                    The rivals made {hud.rival.score}/{hud.rival.wickets}. Now you bat: pick the shot that matches the
                    ball’s line and swing when the meter is in the green.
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
              {hud.phase === "over" && account?.signedIn && award && (
                <div className="game-award">
                  {award === "pending" ? (
                    "Adding your Turf Points…"
                  ) : award.awarded > 0 ? (
                    <>
                      <strong>
                        <Star size={16} /> +{award.awarded} Turf Points
                      </strong>
                      You have {award.balance} points, worth ₹{award.balance} off bookings.
                    </>
                  ) : award.reason === "daily_limit" ? (
                    `You've earned points from ${award.daily_limit} matches today, the daily limit. Play on for fun.`
                  ) : (
                    "That match came too soon after the last one to earn points."
                  )}
                </div>
              )}
              {hud.phase !== "break" && !account?.signedIn && (
                <div className="game-award">
                  Sign in to earn Turf Points: 10 for a win, 2 for a finished match. Each point is ₹1 off a booking.
                  <button className="game-book" onClick={onSignIn}>
                    Sign in <ArrowUpRight size={15} />
                  </button>
                </div>
              )}
              {hud.phase === "menu" && account?.signedIn && points && (
                <span className="game-streak">
                  You have {points.balance} Turf Points · {Math.max(0, points.daily_limit - points.scored_today)} scoring matches left today
                </span>
              )}
              {hud.phase !== "break" && (
                <span className="game-streak">
                  Win streak {hud.streak} · Best {hud.best}
                </span>
              )}
              <button className="lime" onClick={play}>
                {hud.phase === "menu" ? "Play" : hud.phase === "break" ? "Start the chase" : hud.result === "win" ? "Next match" : "Play again"}
              </button>
              {hud.phase === "over" && (
                <button className="game-book" onClick={onBook}>
                  Book the real thing <ArrowUpRight size={15} />
                </button>
              )}
            </div>
          )}
          {setup && (
            <div className="game-panel game-setup">
              <span className="overline">MATCH SETUP</span>
              <div className="game-pick">
                <span>Your team: {hud.home.name}</span>
                <div>
                  {TEAMS.map((t) => (
                    <button key={t.id} className={prefs.team === t.id ? "on" : ""} style={{ background: t.top, color: t.trim }} aria-pressed={prefs.team === t.id} aria-label={t.name} onClick={() => choose({ team: t.id })}>
                      {t.short}
                    </button>
                  ))}
                </div>
              </div>
              <div className="game-pick">
                <span>Rivals: {prefs.rival === "random" ? "Surprise me" : hud.away.name}</span>
                <div>
                  <button className={prefs.rival === "random" ? "on any" : "any"} aria-pressed={prefs.rival === "random"} onClick={() => choose({ rival: "random" })}>
                    ?
                  </button>
                  {TEAMS.filter((t) => t.id !== prefs.team).map((t) => (
                    <button key={t.id} className={prefs.rival === t.id ? "on" : ""} style={{ background: t.top, color: t.trim }} aria-pressed={prefs.rival === t.id} aria-label={t.name} onClick={() => choose({ rival: t.id })}>
                      {t.short}
                    </button>
                  ))}
                </div>
              </div>
              <div className="game-pick">
                <span>Who opens the batting?</span>
                <div className="batters">
                  {hud.home.players.map(([name, number, role], i) => (
                    <button key={name} className={prefs.opener === i ? "on" : ""} aria-pressed={prefs.opener === i} onClick={() => choose({ opener: i })}>
                      <b>
                        {number} · {name}
                      </b>
                      <small>
                        {ROLES[role].label}: {ROLES[role].blurb}
                      </small>
                    </button>
                  ))}
                </div>
              </div>
              <button className="lime" onClick={() => setSetup(false)}>
                Done
              </button>
            </div>
          )}
          {help && (
            <div className="game-panel game-help">
              <span className="overline">HOW TO PLAY</span>
              <h3>Two overs each</h3>
              <ol>
                <li>
                  <b>You bowl first.</b> Tap the pitch to aim, pick Pace, Swing or Spin, then tap Release when the
                  needle is in the green.
                </li>
                <li>
                  <b>Then you bat.</b> Choose Leg, Straight or Off to match where the ball is going, and tap as the
                  needle reaches the green. Move steps your batter across the crease.
                </li>
                <li>
                  <b>Beat their score</b> before you run out of 12 balls or 3 wickets.
                </li>
              </ol>
              <button className="lime" onClick={closeHelp}>
                {storeRef.current.seenHelp ? "Got it" : "Start the match"}
              </button>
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
            {!bowling && live && (
              <div className="game-move">
                <button onPointerDown={press("move", -1)} aria-label="Move batter left">
                  ◀ Move
                </button>
                <span>
                  {hud.batter[0]} · {ROLES[hud.batter[2]].label}
                </span>
                <button onPointerDown={press("move", 1)} aria-label="Move batter right">
                  Move ▶
                </button>
              </div>
            )}
            {(bowling
              ? [["bowl", "pace", "Pace", "Fast and straight"], ["bowl", "swing", "Swing", "Moves away"], ["bowl", "spin", "Spin", "Turns in"]]
              : [["shot", -1, "Leg", "←"], ["shot", 0, "Straight", "↑"], ["shot", 1, "Off", "→"]]
            ).map(([action, arg, label, sub]) => (
              <button key={label} className={!bowling && hud.hint === arg ? "hint" : ""} disabled={!live} onPointerDown={press(action, arg)}>
                {label}
                <small>{sub}</small>
              </button>
            ))}
          </div>
        )}
        <p className="game-hint">
          {bowling
            ? "Tap the pitch to aim, pick a delivery, then release when the needle is in the green."
            : hud.level < 2
              ? "The glowing button is the right shot. Tap it when the needle is in the green. Move steps your batter across."
              : "Match the shot to the ball’s line and swing in the green. Move steps your batter across."}
        </p>
      </div>
    </div>
  );
}
