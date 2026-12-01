// Drawing for the Super Over game: stadium backdrop, players, ball and stumps.
// The pitch uses a simple perspective where depth z runs 0 (far crease) to 1 (near crease).
export const W = 360,
  H = 520,
  CX = W / 2;
export const HORIZON = 150,
  FAR_Y = 205,
  NEAR_Y = 452;
const DEPTH = 2.1,
  S0 = 1 / (1 + DEPTH);
export const LIME = "#d8ef87";

export const scaleAt = (z) => 1 / (1 + DEPTH * (1 - z));
export const groundY = (z) => FAR_Y + ((NEAR_Y - FAR_Y) * (scaleAt(z) - S0)) / (1 - S0);
export const project = (x, z, h = 0) => {
  const s = scaleAt(z);
  return { sx: CX + x * s, sy: groundY(z) - h * s, s };
};
export const scaleAtY = (y) => S0 + ((y - FAR_Y) * (1 - S0)) / (NEAR_Y - FAR_Y);
export const unproject = (sx, sy) => {
  const s = scaleAtY(sy);
  return { x: (sx - CX) / s, z: 1 - (1 / s - 1) / DEPTH };
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function disc(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function oval(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
}
function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
function quad(ctx, x0, z0, x1, z1) {
  const a = project(-x0, z0),
    b = project(x0, z0),
    c = project(x1, z1),
    d = project(-x1, z1);
  ctx.beginPath();
  ctx.moveTo(a.sx, a.sy);
  ctx.lineTo(b.sx, b.sy);
  ctx.lineTo(c.sx, c.sy);
  ctx.lineTo(d.sx, d.sy);
  ctx.fill();
}

/* ---------- stadium (drawn once to an offscreen canvas) ---------- */

const STAND_TOP = 74,
  STAND_BOTTOM = 141;
const rise = (x) => 16 * Math.pow((x - CX) / CX, 2); // stands climb toward the corners

// photo: an optional loaded image of a real stadium, used for the sky and stands.
export function makeBackdrop(dpr, photo) {
  const canvas = document.createElement("canvas");
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext("2d"),
    r = seeded(11);
  ctx.scale(dpr, dpr);

  let g;
  if (photo) {
    // a real floodlit ground behind the far boundary
    ctx.drawImage(photo, 0, 0, W, HORIZON - 9);
    g = ctx.createLinearGradient(0, HORIZON - 40, 0, HORIZON - 9);
    g.addColorStop(0, "rgba(6,18,14,0)");
    g.addColorStop(1, "rgba(6,18,14,.35)");
    ctx.fillStyle = g;
    ctx.fillRect(0, HORIZON - 40, W, 31);
  } else {
    g = ctx.createLinearGradient(0, 0, 0, HORIZON);
    g.addColorStop(0, "#040b14");
    g.addColorStop(0.6, "#0c2030");
    g.addColorStop(1, "#2a4a4c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, HORIZON);
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.4})`;
      ctx.fillRect(r() * W, r() * 55, 1, 1);
    }

    // roof and its lit edge
    ctx.fillStyle = "#081118";
    ctx.beginPath();
    ctx.moveTo(0, 60 - rise(0));
    for (let x = 0; x <= W; x += 6) ctx.lineTo(x, 60 - rise(x));
    for (let x = W; x >= 0; x -= 6) ctx.lineTo(x, STAND_TOP + 1 - rise(x));
    ctx.fill();
    ctx.strokeStyle = "#4a6672";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 6) ctx.lineTo(x, STAND_TOP - rise(x));
    ctx.stroke();

    // two tiers of crowd with a concourse of lit boxes between them
    ctx.fillStyle = "#0b1716";
    ctx.beginPath();
    ctx.moveTo(0, STAND_TOP - rise(0));
    for (let x = 0; x <= W; x += 6) ctx.lineTo(x, STAND_TOP - rise(x));
    ctx.lineTo(W, HORIZON);
    ctx.lineTo(0, HORIZON);
    ctx.fill();
    const clothes = ["#c9b39a", "#a57c5c", "#e8e2d2", "#7d93a8", "#b35252", LIME, "#586b7d", "#d9a441", "#8e5a7a", "#3f6e8c", "#efefef", "#6a8f5e"];
    for (const [top, bottom, bright] of [
      [STAND_TOP + 2, 104, 0.6],
      [111, STAND_BOTTOM, 0.95],
    ]) {
      for (let y = top; y < bottom; y += 2.1) {
        for (let x = r() * 2; x < W; x += 2 + r() * 0.9) {
          if (r() < 0.07) continue;
          const lift = rise(x) * ((HORIZON - y) / (HORIZON - STAND_TOP));
          ctx.globalAlpha = bright * (0.5 + r() * 0.5);
          ctx.fillStyle = clothes[Math.floor(r() * clothes.length)];
          ctx.fillRect(x, y - lift + r(), 1.5, 1.6);
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(0,0,0,.5)";
      for (let x = 22; x < W; x += 45) ctx.fillRect(x, top - rise(x), 1.3, bottom - top);
    }
    for (let x = 0; x < W; x += 6) {
      const lift = rise(x) * 0.6;
      ctx.fillStyle = "#0a1213";
      ctx.fillRect(x, 104 - lift, 6, 7);
      if ((x / 6) % 2 === 0) {
        ctx.fillStyle = `rgba(255,222,160,${0.25 + r() * 0.35})`;
        ctx.fillRect(x + 1, 105.5 - lift, 4.5, 3);
      }
    }
    ctx.fillStyle = "rgba(4,12,16,.2)";
    ctx.fillRect(0, STAND_TOP - 16, W, HORIZON - STAND_TOP + 16);
    ctx.fillStyle = "#07090b"; // sight screen behind the far stumps
    ctx.fillRect(CX - 27, 106, 54, 35);
    ctx.strokeStyle = "#26323a";
    ctx.strokeRect(CX - 27, 106, 54, 35);

    // floodlights
    for (const x of [34, 122, 238, 326]) {
      const y = 24 - rise(x) * 0.5;
      ctx.fillStyle = "#0a1218";
      ctx.fillRect(x - 1.3, y + 8, 2.6, 46);
      g = ctx.createLinearGradient(0, y, 0, HORIZON + 120);
      g.addColorStop(0, "rgba(255,248,215,.09)");
      g.addColorStop(1, "rgba(255,248,215,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 12, y);
      ctx.lineTo(x + 12, y);
      ctx.lineTo(x + 110, HORIZON + 120);
      ctx.lineTo(x - 110, HORIZON + 120);
      ctx.fill();
      g = ctx.createRadialGradient(x, y, 2, x, y, 58);
      g.addColorStop(0, "rgba(255,250,225,.8)");
      g.addColorStop(0.25, "rgba(255,248,215,.28)");
      g.addColorStop(1, "rgba(255,248,215,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 58, y - 58, 116, 116);
      ctx.fillStyle = "#18232b";
      ctx.fillRect(x - 15, y - 8, 30, 16);
      ctx.fillStyle = "#fffdf0";
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) disc(ctx, x - 11.5 + i * 4.6, y - 4.5 + j * 4.5, 1.5);
      g = ctx.createLinearGradient(x - 70, 0, x + 70, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,255,255,.5)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 70, y - 0.5, 140, 1);
    }

  }

  // advertising boards
  const boards = [
    [LIME, "#173e2b", "NIGAM'S TURF"],
    ["#f4f6f1", "#173e2b", "BOOK YOUR SLOT"],
    ["#173e2b", LIME, "SAMBALPUR"],
  ];
  ctx.font = "700 5.5px Manrope, sans-serif";
  ctx.textAlign = "center";
  for (let i = 0; i * 60 < W; i++) {
    const [bg, fg, text] = boards[i % 3];
    ctx.fillStyle = bg;
    ctx.fillRect(i * 60, HORIZON - 9, 59.4, 9);
    ctx.fillStyle = fg;
    ctx.fillText(text, i * 60 + 30, HORIZON - 2.6);
  }
  g = ctx.createLinearGradient(0, HORIZON - 9, 0, HORIZON);
  g.addColorStop(0, "rgba(255,255,255,.18)");
  g.addColorStop(1, "rgba(0,0,0,.18)");
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON - 9, W, 9);

  // outfield
  g = ctx.createRadialGradient(CX, 320, 30, CX, 320, 330);
  g.addColorStop(0, "#43a35a");
  g.addColorStop(0.55, "#2f8347");
  g.addColorStop(1, "#1b5932");
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON, W, H - HORIZON);
  let band = 0;
  for (let z = -1.4; z < 1.3; z += 0.22, band++) {
    const y0 = Math.max(HORIZON, groundY(z)),
      y1 = Math.min(H, groundY(z + 0.22));
    if (y1 <= y0) continue;
    ctx.fillStyle = band % 2 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.07)";
    ctx.fillRect(0, y0, W, y1 - y0);
  }
  for (let i = 0; i < 9000; i++) {
    const y = HORIZON + r() * (H - HORIZON),
      size = 0.5 + ((y - HORIZON) / (H - HORIZON)) * 1.5;
    ctx.fillStyle = r() < 0.5 ? "rgba(235,255,200,.06)" : "rgba(0,30,10,.09)";
    ctx.fillRect(r() * W, y, size, size * 0.6);
  }
  ctx.strokeStyle = "rgba(0,0,0,.35)";
  ctx.lineWidth = 2.4;
  line(ctx, 0, HORIZON + 6.2, W, HORIZON + 6.2);
  ctx.strokeStyle = "#f3f3ea";
  ctx.lineWidth = 1.7;
  line(ctx, 0, HORIZON + 5, W, HORIZON + 5);
  ctx.strokeStyle = "rgba(255,255,255,.4)"; // inner ring
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  for (let a = Math.PI; a <= Math.PI * 2; a += 0.02) {
    const p = project(820 * Math.cos(a), 0.5 + 1.3 * Math.sin(a));
    ctx.lineTo(p.sx, p.sy);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // pitch
  g = ctx.createLinearGradient(0, FAR_Y, 0, H);
  g.addColorStop(0, "#dccb9c");
  g.addColorStop(0.5, "#cdb682");
  g.addColorStop(1, "#bfa56f");
  ctx.fillStyle = g;
  quad(ctx, 46, -0.12, 46, 1.2);
  ctx.fillStyle = "rgba(255,255,240,.1)";
  quad(ctx, 14, -0.12, 14, 1.2);
  for (let i = 0; i < 1400; i++) {
    const p = project((r() * 2 - 1) * 45, -0.1 + r() * 1.25);
    ctx.fillStyle = r() < 0.5 ? "rgba(90,60,20,.12)" : "rgba(255,250,225,.12)";
    ctx.fillRect(p.sx, p.sy, 1.4 * p.s + 0.3, 0.9 * p.s + 0.2);
  }
  ctx.fillStyle = "rgba(96,64,28,.16)"; // worn patches where bowlers land and batters stand
  for (const [x, z, rx, rz] of [[-22, 0.06, 12, 0.07], [22, 0.06, 12, 0.07], [-22, 0.95, 12, 0.05], [22, 0.95, 12, 0.05], [0, 0.93, 16, 0.035], [0, 0.08, 16, 0.045], [4, 0.6, 12, 0.07], [-6, 0.35, 10, 0.06]]) {
    const p = project(x, z);
    oval(ctx, p.sx, p.sy, rx * p.s, (groundY(z + rz) - groundY(z - rz)) / 2);
  }
  ctx.strokeStyle = "rgba(255,255,255,.9)";
  for (const [zb, zp] of [[0, 0.07], [1, 0.93]]) {
    for (const [z, half] of [[zb, 40], [zp, 46]]) {
      const l = project(-half, z),
        q = project(half, z);
      ctx.lineWidth = Math.max(0.9, 2.4 * l.s);
      line(ctx, l.sx, l.sy, q.sx, q.sy);
    }
    for (const side of [-1, 1]) {
      const a = project(side * 40, zb + (zb ? 0.05 : -0.06)),
        b = project(side * 40, zp);
      ctx.lineWidth = Math.max(0.9, 2 * b.s);
      line(ctx, a.sx, a.sy, b.sx, b.sy);
    }
  }

  g = ctx.createRadialGradient(CX, 300, 190, CX, 300, 430);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,.5)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  return canvas;
}

// Camera flashes in the stands, and a shimmer when the crowd is up.
export function drawCrowdFx(ctx, cheering, photo) {
  const n = cheering ? 26 : Math.random() < 0.25 ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * W,
      y = photo ? 112 + Math.random() * 24 : STAND_TOP + 4 + Math.random() * (STAND_BOTTOM - STAND_TOP - 6) - rise(x) * 0.5;
    ctx.fillStyle = cheering && Math.random() < 0.5 ? LIME : "#ffffff";
    ctx.globalAlpha = 0.5 + Math.random() * 0.5;
    ctx.fillRect(x, y, 1.8, 1.8);
  }
  ctx.globalAlpha = 1;
}

/* ---------- players ---------- */

const tone = (main, light, dark) => ({ main, light, dark });
export const KITS = {
  home: {
    top: tone("#c6de62", "#e6f4a4", "#8ea83e"),
    leg: tone("#c6de62", "#e6f4a4", "#8ea83e"),
    pad: tone("#eef2dc", "#ffffff", "#b3ba9b"),
    skin: tone("#b47a4f", "#d39b72", "#855231"),
    trim: "#173e2b",
    helmet: "#143626",
    helmetHi: "#4c8a66",
  },
  rival: {
    top: tone("#a8243a", "#d6586a", "#6c1122"),
    leg: tone("#a8243a", "#d6586a", "#6c1122"),
    pad: tone("#e9e9ee", "#ffffff", "#a9abb8"),
    skin: tone("#9a6842", "#bd8a63", "#6e4526"),
    trim: "#f2c14e",
    helmet: "#560d1b",
    helmetHi: "#b0485a",
  },
};

const BASE = {
  hipY: -50, lean: 0, bob: 0,
  kL: [-7, -26], fL: [-8, 0], kR: [7, -26], fR: [8, 0],
  eL: [-15, -67], hL: [-14, -51], eR: [15, -67], hR: [14, -51],
};
const pose = (o) => ({ ...BASE, ...o });
export const POSES = {
  stand: pose({}),
  ready: pose({ hipY: -45, kL: [-10, -24], fL: [-11, 0], kR: [10, -24], fR: [11, 0], eL: [-15, -60], hL: [-11, -36], eR: [15, -60], hR: [11, -36] }),
  catch: pose({ eL: [-12, -92], hL: [-4, -108], eR: [12, -92], hR: [4, -108] }),
  crouch: pose({ hipY: -30, kL: [-14, -22], fL: [-9, 0], kR: [14, -22], fR: [9, 0], eL: [-11, -46], hL: [-3, -34], eR: [11, -46], hR: [3, -34] }),
  batStance: pose({ hipY: -47, lean: 2, kL: [-9, -25], fL: [-11, 0], kR: [8, -25], fR: [10, 0], eL: [-2, -66], hL: [11, -52], eR: [17, -66], hR: [13, -49] }),
  batLift: pose({ hipY: -47, lean: 3, kL: [-9, -25], fL: [-11, 0], kR: [8, -25], fR: [10, 0], eL: [2, -76], hL: [15, -78], eR: [20, -72], hR: [17, -75] }),
  shotStraight: pose({ hipY: -48, lean: 1, kL: [-12, -25], fL: [-14, 0], kR: [8, -26], fR: [10, 0], eL: [0, -88], hL: [8, -98], eR: [15, -86], hR: [10, -95] }),
  shotLeg: pose({ hipY: -47, lean: -4, kL: [-10, -25], fL: [-13, 0], kR: [8, -25], fR: [10, 0], eL: [-18, -74], hL: [-22, -66], eR: [-2, -70], hR: [-19, -63] }),
  shotOff: pose({ hipY: -47, lean: 5, kL: [-9, -25], fL: [-11, 0], kR: [10, -25], fR: [13, 0], eL: [8, -70], hL: [25, -68], eR: [22, -74], hR: [27, -65] }),
  runA: pose({ kL: [-8, -30], fL: [-10, -9], kR: [8, -25], fR: [8, 0], eL: [-16, -68], hL: [-12, -58], eR: [16, -70], hR: [13, -80] }),
  runB: pose({ kL: [-8, -25], fL: [-8, 0], kR: [8, -30], fR: [10, -9], eL: [-16, -70], hL: [-13, -80], eR: [16, -68], hR: [12, -58] }),
  gather: pose({ bob: -7, kL: [-8, -28], fL: [-9, -5], kR: [9, -27], fR: [9, -3], eL: [-14, -94], hL: [-9, -106], eR: [15, -90], hR: [12, -102] }),
  release: pose({ lean: -3, kL: [-11, -25], fL: [-12, 0], kR: [11, -27], fR: [11, -2], eL: [-15, -68], hL: [-10, -55], eR: [13, -101], hR: [15, -117] }),
  follow: pose({ lean: -6, bob: 3, kL: [-11, -24], fL: [-13, 0], kR: [10, -27], fR: [8, -4], eL: [-17, -66], hL: [-15, -52], eR: [5, -66], hR: [-6, -52] }),
};
export function lerpPose(a, b, t) {
  const out = {};
  for (const key in a)
    out[key] = Array.isArray(a[key]) ? [lerp(a[key][0], b[key][0], t), lerp(a[key][1], b[key][1], t)] : lerp(a[key], b[key], t);
  return out;
}
const ease = (t) => 1 - (1 - t) * (1 - t);

// lift: 0 (bat grounded) to 1 (full backlift). swing: { dir, p } once a shot is played.
export function batterPose(lift, swing) {
  if (!swing) return { pose: lerpPose(POSES.batStance, POSES.batLift, lift), bat: { a: lerp(-0.35, -2.74, lift), l: 1 } };
  const p = ease(swing.p),
    end = swing.dir < 0 ? POSES.shotLeg : swing.dir > 0 ? POSES.shotOff : POSES.shotStraight;
  return {
    pose: lerpPose(POSES.batLift, end, p),
    bat: {
      a: lerp(-2.74, swing.dir < 0 ? 1.9 : swing.dir > 0 ? -1.3 : -3.3, p),
      l: swing.dir === 0 ? 1 - 0.8 * Math.sin(p * Math.PI) : 1,
    },
  };
}
// p: run-up progress 0..1. since: ms after the ball left the hand (null before release).
export function bowlerPose(p, since, now) {
  if (since != null) return lerpPose(POSES.release, POSES.follow, ease(Math.min(1, since / 240)));
  if (p < 0.72) {
    const stride = Math.sin(now / 70);
    return { ...lerpPose(POSES.runA, POSES.runB, (stride + 1) / 2), bob: -Math.abs(stride) * 3 };
  }
  if (p < 0.88) return lerpPose(POSES.runA, POSES.gather, (p - 0.72) / 0.16);
  return lerpPose(POSES.gather, POSES.release, (p - 0.88) / 0.12);
}

function limb(ctx, a, b, w, c) {
  ctx.lineCap = "round";
  for (const [dx, lw, col] of [[0, w, c.dark], [-w * 0.1, w * 0.76, c.main], [-w * 0.22, w * 0.26, c.light]]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    line(ctx, a[0] + dx, a[1], b[0] + dx, b[1]);
  }
}

// o: { view: "back" | "front", flip, helmet, pads, gloves, armsBack, number, bat: { a, l }, ball }
export function drawPlayer(ctx, x, y, s, p, kit, o = {}) {
  const back = o.view !== "front";
  ctx.save();
  ctx.translate(x, y);
  ctx.save();
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,.2)"; // crossed shadows from the floodlights
  for (const d of [-1, 1]) oval(ctx, d * 11, 2, 21, 4.2, d * 0.16);
  ctx.restore();
  ctx.scale(o.flip ? -s : s, s);
  ctx.translate(0, p.bob);
  const hipY = p.hipY,
    shY = hipY - 34,
    lean = p.lean,
    shL = [-11.5 + lean, shY],
    shR = [11.5 + lean, shY];

  for (const [hx, k, f] of [[-5.5, p.kL, p.fL], [5.5, p.kR, p.fR]]) {
    limb(ctx, [hx, hipY], k, 8.6, kit.leg);
    if (o.pads) {
      limb(ctx, [k[0], k[1] - 3], [f[0], f[1] - 3], 9.6, kit.pad);
      if (back) {
        limb(ctx, [k[0], k[1] + 2], [f[0], f[1] - 4], 5.6, kit.leg);
        ctx.strokeStyle = kit.pad.main;
        ctx.lineWidth = 1.4;
        for (const t of [0.3, 0.65]) {
          const sx = lerp(k[0], f[0], t),
            sy = lerp(k[1], f[1], t);
          line(ctx, sx - 4.4, sy, sx + 4.4, sy);
        }
      } else {
        ctx.strokeStyle = "rgba(0,0,0,.18)";
        ctx.lineWidth = 0.8;
        for (const dx of [-2, 2]) line(ctx, k[0] + dx, k[1], f[0] + dx, f[1] - 4);
      }
    } else limb(ctx, k, [f[0], f[1] - 3], 6.8, kit.leg);
    ctx.fillStyle = "#f1f1ea";
    oval(ctx, f[0], f[1] - 2, 5.2, 3);
    ctx.fillStyle = "#22262a";
    ctx.fillRect(f[0] - 5, f[1] - 0.6, 10, 1.4);
  }

  const arm = (sh, e, h) => {
    limb(ctx, sh, e, 6.6, kit.top);
    limb(ctx, e, h, 5, kit.skin);
  };
  const hands = () => {
    for (const h of [p.hL, p.hR]) {
      ctx.fillStyle = o.gloves ? kit.pad.dark : kit.skin.dark;
      disc(ctx, h[0], h[1], o.gloves ? 4.6 : 3);
      ctx.fillStyle = o.gloves ? kit.pad.main : kit.skin.main;
      disc(ctx, h[0] - 0.6, h[1] - 0.5, o.gloves ? 3.8 : 2.4);
    }
  };
  if (o.armsBack) {
    arm(shL, p.eL, p.hL);
    arm(shR, p.eR, p.hR);
  }

  // hips and jersey
  ctx.fillStyle = kit.leg.dark;
  ctx.fillRect(-9, hipY - 3, 18, 9);
  ctx.fillStyle = kit.leg.main;
  ctx.fillRect(-8.5, hipY - 3, 13, 8.5);
  const jersey = ctx.createLinearGradient(shL[0], 0, shR[0], 0);
  jersey.addColorStop(0, kit.top.dark);
  jersey.addColorStop(0.3, kit.top.main);
  jersey.addColorStop(0.48, kit.top.light);
  jersey.addColorStop(0.72, kit.top.main);
  jersey.addColorStop(1, kit.top.dark);
  ctx.fillStyle = jersey;
  ctx.beginPath();
  ctx.moveTo(shL[0], shY + 2);
  ctx.quadraticCurveTo(shL[0] + 1, shY - 3.5, lean - 4, shY - 4.5);
  ctx.lineTo(lean + 4, shY - 4.5);
  ctx.quadraticCurveTo(shR[0] - 1, shY - 3.5, shR[0], shY + 2);
  ctx.lineTo(9 + lean * 0.3, hipY - 5);
  ctx.lineTo(9.2, hipY + 2);
  ctx.lineTo(-9.2, hipY + 2);
  ctx.lineTo(-9 + lean * 0.3, hipY - 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = kit.trim;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.8;
  line(ctx, shL[0] + 1.2, shY + 5, -8.4 + lean * 0.3, hipY - 4);
  line(ctx, shR[0] - 1.2, shY + 5, 8.4 + lean * 0.3, hipY - 4);
  ctx.globalAlpha = 1;
  ctx.fillStyle = kit.trim;
  if (back && o.number && !o.flip) {
    ctx.font = "800 12px Manrope, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(o.number, lean * 0.7, shY + 21);
    ctx.fillRect(lean * 0.7 - 6, shY + 6, 12, 1.6);
  } else if (!back) {
    ctx.fillRect(-8 + lean * 0.5, shY + 12, 16, 2.4);
    ctx.fillStyle = kit.skin.main;
    ctx.beginPath();
    ctx.moveTo(lean - 3.2, shY - 4.5);
    ctx.lineTo(lean + 3.2, shY - 4.5);
    ctx.lineTo(lean, shY + 1.5);
    ctx.fill();
  }

  if (!o.armsBack) {
    arm(shL, p.eL, p.hL);
    arm(shR, p.eR, p.hR);
  }

  // head
  const hx = lean,
    hy = shY - 13;
  limb(ctx, [lean, shY - 3], [hx, hy + 5], 4.6, kit.skin);
  if (o.helmet) {
    if (!back) {
      ctx.fillStyle = kit.skin.main;
      oval(ctx, hx, hy + 2, 6.4, 7);
    }
    const shell = ctx.createRadialGradient(hx - 3, hy - 5, 1, hx, hy, 11);
    shell.addColorStop(0, kit.helmetHi);
    shell.addColorStop(1, kit.helmet);
    ctx.fillStyle = shell;
    if (back) {
      oval(ctx, hx, hy, 8.3, 8.8);
      ctx.strokeStyle = "rgba(0,0,0,.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(hx, hy + 1, 8, 7.4, 0, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(hx, hy - 1, 8.6, 8.6, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = kit.helmet;
      oval(ctx, hx, hy - 1, 10, 2.1);
      ctx.strokeStyle = "#cfd5d8";
      ctx.lineWidth = 0.8;
      for (const dy of [2.2, 4.7, 7.2]) line(ctx, hx - 5.6, hy + dy, hx + 5.6, hy + dy);
    }
  } else {
    ctx.fillStyle = kit.skin.main;
    disc(ctx, hx, hy, 7);
    ctx.fillStyle = kit.skin.light;
    disc(ctx, hx - 1.6, hy - 0.5, 4.2);
    if (back) {
      ctx.fillStyle = "#1c1410";
      ctx.beginPath();
      ctx.ellipse(hx, hy + 0.5, 7.1, 6.2, 0, 0.05 * Math.PI, 0.95 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = kit.trim;
    ctx.beginPath();
    ctx.ellipse(hx, hy - 1.2, 7.5, 7.5, 0, Math.PI * 1.02, -0.02 * Math.PI);
    ctx.fill();
    if (!back) oval(ctx, hx, hy - 1.6, 8.8, 1.8);
  }

  if (o.bat) {
    ctx.save();
    ctx.translate((p.hL[0] + p.hR[0]) / 2, (p.hL[1] + p.hR[1]) / 2);
    ctx.rotate(o.bat.a);
    ctx.scale(1, o.bat.l);
    ctx.fillStyle = "#2a2320";
    ctx.fillRect(-1.7, -5, 3.4, 17);
    const wood = ctx.createLinearGradient(-5, 0, 5, 0);
    wood.addColorStop(0, "#b99658");
    wood.addColorStop(0.35, "#f6e4b3");
    wood.addColorStop(1, "#cba866");
    ctx.fillStyle = wood;
    ctx.beginPath();
    ctx.moveTo(-2, 11);
    ctx.lineTo(-5, 16);
    ctx.lineTo(-5, 50);
    ctx.quadraticCurveTo(0, 54, 5, 50);
    ctx.lineTo(5, 16);
    ctx.lineTo(2, 11);
    ctx.fill();
    ctx.fillStyle = kit.trim;
    ctx.fillRect(-5, 22, 10, 5);
    ctx.restore();
  }
  hands();
  if (o.ball) {
    ctx.fillStyle = "#fff";
    disc(ctx, p.hR[0] + 1, p.hR[1] - 3, 3.4);
  }
  ctx.restore();
}

/* ---------- ball and stumps ---------- */

export function drawBall(ctx, x, y, r, shadowY, spin = 0) {
  if (shadowY != null) {
    ctx.fillStyle = "rgba(0,0,0,.3)";
    oval(ctx, x, shadowY, r * 1.25, r * 0.45);
  }
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(1, "#c3cbcc");
  ctx.fillStyle = g;
  disc(ctx, x, y, r);
  if (r > 2.6) {
    ctx.strokeStyle = "rgba(60,90,70,.7)";
    ctx.lineWidth = Math.max(0.6, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.92, r * 0.3, spin, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// broken: 0..1 progress of the stumps flying apart (LED bails light up, as in T20s).
export function drawStumps(ctx, z, broken = 0) {
  const base = project(0, z),
    s = base.s;
  ctx.fillStyle = "rgba(0,0,0,.22)";
  oval(ctx, base.sx + 5 * s, base.sy + 1, 13 * s, 2.6 * s);
  [-6, 0, 6].forEach((x, i) => {
    const p = project(x, z);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(broken * ((i - 1) * 0.6 + 0.14));
    const wood = ctx.createLinearGradient(-1.8 * s, 0, 1.8 * s, 0);
    wood.addColorStop(0, "#fff8dc");
    wood.addColorStop(1, "#c9aa62");
    ctx.fillStyle = wood;
    ctx.fillRect(-1.8 * s, -36 * s, 3.6 * s, 36 * s);
    ctx.restore();
  });
  const l = project(-7, z, 36),
    r = project(7, z, 36);
  if (!broken) {
    ctx.fillStyle = "#fff6d6";
    ctx.fillRect(l.sx, l.sy - 1.6 * s, r.sx - l.sx, 2.3 * s);
  } else {
    ctx.fillStyle = "#ff4d4d";
    ctx.shadowColor = "#ff4d4d";
    ctx.shadowBlur = 8;
    ctx.fillRect(l.sx - 16 * s * broken, l.sy - 30 * s * broken, 6 * s, 2 * s);
    ctx.fillRect(r.sx + 9 * s * broken, r.sy - 40 * s * broken, 6 * s, 2 * s);
    ctx.shadowBlur = 0;
  }
}

export function drawDust(ctx, x, y, s, t) {
  ctx.fillStyle = `rgba(214,196,150,${0.45 * (1 - t)})`;
  oval(ctx, x, y - 2 * s * t, (5 + 12 * t) * s, (2 + 4 * t) * s);
}
