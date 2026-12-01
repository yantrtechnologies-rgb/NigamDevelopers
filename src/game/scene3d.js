// The 3D world for Super Over: ground, stands, floodlights, jointed players, ball and camera.
// Game logic works in "pitch units" (depth 0..1 between the creases); this file turns them into metres.
import * as THREE from "three";

export const PITCH = 20.12; // metres between the two sets of stumps
const END = PITCH / 2; // stumps stand at z = ±END; the camera sits behind +END
export const toZ = (z) => (z - 0.5) * PITCH;
export const toX = (x) => x * 0.033;
export const toY = (h) => h * 0.02;
export const BALL_R = 0.075; // about twice life size, so it reads on a phone
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const ease = (t) => 1 - (1 - t) * (1 - t);
const LIME = "#d8ef87";

/* ---------- textures ---------- */

function texture(w, h, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const grassTexture = () =>
  texture(1024, 1024, (c, w) => {
    c.fillStyle = "#2c8546";
    c.fillRect(0, 0, w, w);
    for (let i = 0; i < 20; i += 2) {
      c.fillStyle = "rgba(255,255,255,.07)";
      c.fillRect(0, i * 52, w, 52);
    }
    for (let i = 0; i < 20; i += 2) {
      c.fillStyle = "rgba(0,0,0,.035)";
      c.fillRect(i * 52, 0, 52, w);
    }
    const glow = c.createRadialGradient(w / 2, w / 2, 40, w / 2, w / 2, w / 2);
    glow.addColorStop(0, "rgba(190,255,170,.2)");
    glow.addColorStop(1, "rgba(0,20,10,.3)");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, w);
    for (let i = 0; i < 26000; i++) {
      c.fillStyle = Math.random() < 0.5 ? "rgba(235,255,200,.07)" : "rgba(0,30,10,.1)";
      c.fillRect(Math.random() * w, Math.random() * w, 2, 2);
    }
    c.strokeStyle = "rgba(255,255,255,.55)"; // inner ring
    c.lineWidth = 2;
    c.setLineDash([8, 12]);
    c.beginPath();
    c.arc(w / 2, w / 2, (27.4 / 136) * w, 0, Math.PI * 2);
    c.stroke();
  });
const pitchTexture = () =>
  texture(128, 1024, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, "#c2a873");
    g.addColorStop(0.5, "#d8c594");
    g.addColorStop(1, "#c2a873");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = Math.random() < 0.5 ? "rgba(90,60,20,.13)" : "rgba(255,250,225,.14)";
      c.fillRect(Math.random() * w, Math.random() * h, 2, 3);
    }
    const px = (x) => ((x + 1.525) / 3.05) * w,
      py = (z) => ((z + 12) / 24) * h;
    c.fillStyle = "rgba(96,64,28,.2)"; // worn patches at both ends
    for (const z of [-9.4, 9.4, -5, 4])
      for (const x of [-0.7, 0.7]) {
        c.beginPath();
        c.ellipse(px(x), py(z), 16, 34, 0, 0, Math.PI * 2);
        c.fill();
      }
    c.strokeStyle = "#fff";
    c.lineWidth = 2.5;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(px(-1.32), py(s * END));
      c.lineTo(px(1.32), py(s * END));
      c.moveTo(0, py(s * (END - 1.22)));
      c.lineTo(w, py(s * (END - 1.22)));
      for (const x of [-1.32, 1.32]) {
        c.moveTo(px(x), py(s * (END - 1.22)));
        c.lineTo(px(x), py(s * (END + 1.2)));
      }
      c.stroke();
    }
  });
const crowdTexture = () =>
  texture(512, 256, (c, w, h) => {
    c.fillStyle = "#0d1716";
    c.fillRect(0, 0, w, h);
    const clothes = ["#c9b39a", "#a57c5c", "#e8e2d2", "#7d93a8", "#b35252", LIME, "#586b7d", "#d9a441", "#8e5a7a", "#3f6e8c", "#efefef", "#6a8f5e"];
    for (let y = 6; y < h - 6; y += 5) {
      if (y > 118 && y < 138) continue; // concourse between the two tiers
      for (let x = Math.random() * 4; x < w; x += 4 + Math.random() * 1.5) {
        if (Math.random() < 0.06) continue;
        c.globalAlpha = 0.55 + Math.random() * 0.45;
        c.fillStyle = clothes[Math.floor(Math.random() * clothes.length)];
        c.fillRect(x, y, 3, 3.4);
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = "rgba(255,222,160,.5)";
    for (let x = 6; x < w; x += 22) c.fillRect(x, 124, 12, 7);
    c.fillStyle = "rgba(0,0,0,.55)";
    for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 3, h);
  });
const boardTexture = () =>
  texture(1024, 32, (c, w, h) => {
    const boards = [[LIME, "#173e2b", "NIGAM'S TURF"], ["#f4f6f1", "#173e2b", "BOOK YOUR SLOT"], ["#173e2b", LIME, "SAMBALPUR"], [LIME, "#173e2b", "NIGAM'S TURF"]];
    c.font = "700 20px Manrope, Arial, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    boards.forEach(([bg, fg, text], i) => {
      c.fillStyle = bg;
      c.fillRect(i * 256, 0, 254, h);
      c.fillStyle = fg;
      c.fillText(text, i * 256 + 127, h / 2 + 1);
    });
  });
const glowTexture = () =>
  texture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, "rgba(255,252,230,1)");
    g.addColorStop(0.2, "rgba(255,248,215,.55)");
    g.addColorStop(1, "rgba(255,248,215,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
const skyTexture = () =>
  texture(8, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#040b14");
    g.addColorStop(0.55, "#0c2030");
    g.addColorStop(1, "#27474a");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
// A shirt number that can be redrawn when the team or batter changes.
function numberLabel() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.draw = (text, color) => {
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = color;
    c.font = "800 44px Manrope, Arial, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 32, 35);
    t.needsUpdate = true;
  };
  return t;
}

/* ---------- players ---------- */

const lambert = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const kit = (top, leg, pad, skin, trim, helmet) => ({ top: lambert(top), leg: lambert(leg), pad: lambert(pad), skin: lambert(skin), trim: lambert(trim), helmet: lambert(helmet), trimColor: trim });
const SHADOW = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
const WOOD = lambert("#e6cf98");
const DARK = lambert("#22262a");

// A limb segment hanging down from its joint.
function segment(radius, length, material) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10), material);
  mesh.position.y = -length / 2;
  return mesh;
}
function part(geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  return mesh;
}

// A jointed player facing +z. "N" is the limb on the -x side (a right-hander's right arm), "P" the +x side.
function makeRig(k, o = {}) {
  let label = null;
  const root = new THREE.Group(),
    shadow = part(new THREE.CircleGeometry(0.5, 20), SHADOW, 0, 0.02, 0);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.25, 0.8, 1);
  root.add(shadow);
  const hips = new THREE.Group(),
    torso = new THREE.Group(),
    head = new THREE.Group();
  root.add(hips);
  const pelvis = part(new THREE.SphereGeometry(0.17, 14, 10), k.leg);
  pelvis.scale.set(1.12, 0.8, 0.85);
  hips.add(pelvis, torso);
  const chest = part(new THREE.CapsuleGeometry(0.165, 0.3, 4, 14), k.top, 0, 0.32, 0);
  chest.scale.set(1.16, 1, 0.76);
  torso.add(chest, head);
  if (o.number) {
    const num = part(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: (label = numberLabel()), transparent: true }), 0, 0.38, -0.13);
    num.rotation.y = Math.PI;
    torso.add(num);
  }
  head.position.y = 0.6;
  head.add(part(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), k.skin, 0, 0.04, 0), part(new THREE.SphereGeometry(0.105, 16, 12), k.skin, 0, 0.17, 0));
  if (o.helmet) {
    head.add(part(new THREE.SphereGeometry(0.128, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), k.helmet, 0, 0.185, -0.005), part(new THREE.BoxGeometry(0.2, 0.02, 0.1), k.helmet, 0, 0.19, 0.13));
    for (const y of [0.1, 0.13, 0.16]) head.add(part(new THREE.BoxGeometry(0.17, 0.008, 0.008), DARK, 0, y, 0.125));
  } else {
    const hair = part(new THREE.SphereGeometry(0.108, 14, 10), DARK, 0, 0.175, -0.014);
    head.add(hair, part(new THREE.SphereGeometry(0.113, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), k.trim, 0, 0.185, 0), part(new THREE.BoxGeometry(0.15, 0.016, 0.09), k.trim, 0, 0.2, 0.12));
  }
  const limb = (side, isArm) => {
    const joint = new THREE.Group(),
      bend = new THREE.Group();
    if (isArm) {
      joint.position.set(side * 0.215, 0.5, 0);
      torso.add(joint);
      bend.position.y = -0.28;
      const hand = part(new THREE.SphereGeometry(o.gloves ? 0.062 : 0.045, 10, 8), o.gloves ? k.pad : k.skin, 0, -0.28, 0);
      joint.add(segment(0.056, 0.3, k.top), bend);
      bend.add(segment(0.044, 0.28, k.skin), hand);
      return { joint, bend, hand };
    }
    joint.position.set(side * 0.1, -0.02, 0);
    hips.add(joint);
    bend.position.y = -0.45;
    joint.add(segment(0.082, 0.47, k.leg), bend);
    bend.add(segment(0.062, 0.45, k.leg), part(new THREE.BoxGeometry(0.1, 0.07, 0.25), lambert("#f1f1ea"), 0, -0.455, 0.05));
    if (o.pads) {
      const pad = part(new THREE.CapsuleGeometry(0.075, 0.36, 4, 10), k.pad, 0, -0.2, 0.035);
      pad.scale.set(1, 1, 0.7);
      bend.add(pad);
    }
    return { joint, bend };
  };
  const rig = { root, hips, torso, head, label, armN: limb(-1, true), armP: limb(1, true), legN: limb(-1, false), legP: limb(1, false) };
  if (o.bat) {
    // The bat is placed by the pose in the player's own space; the hands are posed to meet it.
    const bat = new THREE.Group(),
      face = new THREE.Group();
    face.rotation.y = Math.PI / 2;
    face.add(part(new THREE.CylinderGeometry(0.017, 0.017, 0.3, 8), DARK, 0, -0.1, 0), part(new THREE.BoxGeometry(0.108, 0.56, 0.045), WOOD, 0, -0.53, 0), part(new THREE.BoxGeometry(0.11, 0.07, 0.047), k.trim, 0, -0.4, 0));
    bat.add(face);
    root.add(bat);
    rig.bat = bat;
  }
  return rig;
}

const REST = {
  hipsY: 0.95, torso: [0, 0, 0], head: [0, 0, 0],
  armN: [0, -0.08], elbowN: -0.1, armP: [0, 0.08], elbowP: -0.1,
  legN: [0, 0], kneeN: 0, legP: [0, 0], kneeP: 0,
  bat: { pos: [-0.05, 0.84, 0.36], tilt: [0, -0.35] },
};
const pose = (o) => ({ ...REST, ...o });
// Arms and legs: [swing, spread] where a negative swing reaches forward; elbows bend with negative values, knees with positive.
const POSES = {
  stand: pose({}),
  ready: pose({ hipsY: 0.83, torso: [0.42, 0, 0], head: [-0.3, 0, 0], armN: [-0.55, 0.05], elbowN: -0.35, armP: [-0.55, -0.05], elbowP: -0.35, legN: [-0.6, -0.14], kneeN: 0.95, legP: [-0.6, 0.14], kneeP: 0.95 }),
  catch: pose({ head: [-0.35, 0, 0], armN: [-2.85, 0.12], elbowN: -0.25, armP: [-2.85, -0.12], elbowP: -0.25 }),
  crouch: pose({ hipsY: 0.55, torso: [0.5, 0, 0], head: [-0.4, 0, 0], armN: [-0.7, 0.2], elbowN: -0.7, armP: [-0.7, -0.2], elbowP: -0.7, legN: [-1.55, -0.45], kneeN: 2.2, legP: [-1.55, 0.45], kneeP: 2.2 }),
  runA: pose({ torso: [0.22, 0, 0], armN: [0.75, 0], elbowN: -1.3, armP: [-0.75, 0], elbowP: -1.3, legN: [-0.75, 0], kneeN: 0.55, legP: [0.5, 0], kneeP: 1.25 }),
  runB: pose({ torso: [0.22, 0, 0], armN: [-0.75, 0], elbowN: -1.3, armP: [0.75, 0], elbowP: -1.3, legN: [0.5, 0], kneeN: 1.25, legP: [-0.75, 0], kneeP: 0.55 }),
  gather: pose({ hipsY: 1.08, torso: [-0.12, 0, 0], armN: [-1.3, 0.25], elbowN: -1.7, armP: [-2.7, -0.15], elbowP: -0.2, legN: [0.25, 0], kneeN: 0.4, legP: [-0.95, 0], kneeP: 1.25 }),
  release: pose({ torso: [0.28, 0, 0.12], head: [-0.2, 0, 0], armN: [-3.05, 0.06], elbowN: 0, armP: [0.7, 0.2], elbowP: -0.7, legN: [0.55, 0], kneeN: 0.95, legP: [-0.6, 0], kneeP: 0.05 }),
  follow: pose({ hipsY: 0.9, torso: [0.75, -0.35, 0], head: [-0.6, 0, 0], armN: [0.35, 0.55], elbowN: -0.35, armP: [1, 0.25], elbowP: -0.8, legN: [-0.95, 0], kneeN: 1.15, legP: [-0.25, 0], kneeP: 0.35 }),
  // batter: stands side-on, the +x side toward the bowler
  batStance: pose({ hipsY: 0.86, torso: [0.36, 0, 0], head: [-0.25, 1.15, 0], armN: [-0.62, 0.3], elbowN: -0.55, armP: [-0.62, -0.3], elbowP: -0.55, legN: [-0.45, -0.2], kneeN: 0.72, legP: [-0.45, 0.2], kneeP: 0.72, bat: { pos: [-0.05, 0.84, 0.36], tilt: [0, -0.35] } }),
  batLift: pose({ hipsY: 0.86, torso: [0.32, -0.25, 0], head: [-0.2, 1.25, 0], armN: [-0.95, -0.5], elbowN: -1.15, armP: [-1.15, -0.85], elbowP: -0.85, legN: [-0.45, -0.2], kneeN: 0.72, legP: [-0.45, 0.2], kneeP: 0.72, bat: { pos: [-0.28, 1.12, 0.3], tilt: [0, -2.6] } }),
  shotStraight: pose({ hipsY: 0.84, torso: [0.25, 0.6, 0], head: [-0.2, 0.7, 0], armN: [-2, 0.55], elbowN: -0.75, armP: [-2.1, 0.2], elbowP: -0.7, legN: [-0.3, -0.25], kneeN: 0.6, legP: [-0.75, 0.3], kneeP: 0.9, bat: { pos: [0.28, 1.28, 0.34], tilt: [0, 2.3] } }),
  shotOff: pose({ hipsY: 0.84, torso: [0.42, 0.1, 0], head: [-0.2, 0.6, 0], armN: [-1.5, 0.15], elbowN: -0.4, armP: [-1.5, -0.1], elbowP: -0.4, legN: [-0.45, -0.2], kneeN: 0.72, legP: [-0.7, 0.3], kneeP: 0.85, bat: { pos: [0.08, 1.02, 0.5], tilt: [-1.9, 0.3] } }),
  shotLeg: pose({ hipsY: 0.86, torso: [0.15, 1.25, 0], head: [-0.1, 0.2, 0], armN: [-1.35, 0.5], elbowN: -0.6, armP: [-1.4, 0.3], elbowP: -0.6, legN: [-0.35, -0.3], kneeN: 0.6, legP: [-0.5, 0.25], kneeP: 0.7, bat: { pos: [0.18, 1.16, 0.08], tilt: [1.9, 0.6] } }),
};
function mix(a, b, t) {
  if (typeof a === "number") return lerp(a, b, t);
  if (Array.isArray(a)) return a.map((v, i) => lerp(v, b[i], t));
  const out = {};
  for (const key in a) out[key] = mix(a[key], b[key], t);
  return out;
}
function applyPose(rig, p) {
  rig.hips.position.y = p.hipsY;
  rig.torso.rotation.set(...p.torso);
  rig.head.rotation.set(...p.head);
  for (const side of ["N", "P"]) {
    rig["arm" + side].joint.rotation.set(p["arm" + side][0], 0, p["arm" + side][1]);
    rig["arm" + side].bend.rotation.x = p["elbow" + side];
    rig["leg" + side].joint.rotation.set(p["leg" + side][0], 0, p["leg" + side][1]);
    rig["leg" + side].bend.rotation.x = p["knee" + side];
  }
  if (rig.bat) {
    rig.bat.position.set(...p.bat.pos);
    rig.bat.rotation.set(p.bat.tilt[0], 0, p.bat.tilt[1]);
  }
}
// lift: 0 (bat grounded) to 1 (full backlift). swing: { dir, p } once a shot is played.
function batterPose(lift, swing) {
  if (!swing) return mix(POSES.batStance, POSES.batLift, lift);
  return mix(POSES.batLift, swing.dir < 0 ? POSES.shotLeg : swing.dir > 0 ? POSES.shotOff : POSES.shotStraight, ease(swing.p));
}
// p: run-up progress 0..1. since: ms after the ball left the hand (null before release).
function bowlerPose(p, since, now) {
  if (since != null) return mix(POSES.release, POSES.follow, ease(clamp01(since / 260)));
  if (p < 0.72) {
    const stride = Math.sin(now / 75),
      run = mix(POSES.runA, POSES.runB, (stride + 1) / 2);
    run.hipsY += Math.abs(Math.cos(now / 75)) * 0.06;
    return run;
  }
  if (p < 0.88) return mix(POSES.runA, POSES.gather, (p - 0.72) / 0.16);
  return mix(POSES.gather, POSES.release, (p - 0.88) / 0.12);
}

/* ---------- the scene ---------- */

const FIELD_BAT = [[-18, -12], [20, -16], [-8, -30], [10, -32], [-30, -28], [32, -30], [2, -48], [-14, -52], [16, -55]];
const FIELD_BOWL = [[-16, -2], [17, -4], [-9, -22], [11, -24], [-28, -18], [30, -20], [-20, -40], [22, -42], [-2.4, -13.6]];

export function createScene(canvas, { runup, bowlRunup }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog("#1c3a3c", 95, 300);
  const camera = new THREE.PerspectiveCamera(40, 360 / 520, 0.3, 500);
  scene.add(new THREE.HemisphereLight("#dbe9ff", "#1f5230", 1.5));
  const sun = new THREE.DirectionalLight("#fff8e8", 1.9);
  sun.position.set(30, 60, 40);
  const fill = new THREE.DirectionalLight("#cfe0ff", 0.9);
  fill.position.set(-35, 50, -45);
  scene.add(sun, fill);

  // ground, pitch, rope
  const ground = part(new THREE.CircleGeometry(70, 72), lambert("#ffffff", { map: grassTexture() }));
  ground.rotation.x = -Math.PI / 2;
  const strip = part(new THREE.PlaneGeometry(3.05, 24), lambert("#ffffff", { map: pitchTexture() }), 0, 0.012, 0);
  strip.rotation.x = -Math.PI / 2;
  const rope = part(new THREE.TorusGeometry(62, 0.14, 6, 96), lambert("#f3f3ea"), 0, 0.12, 0);
  rope.rotation.x = Math.PI / 2;
  scene.add(ground, strip, rope);

  // boards, two tiers of crowd, roof
  const boards = boardTexture();
  boards.wrapS = THREE.RepeatWrapping;
  boards.repeat.x = -10; // seen from inside the ring, so mirrored back
  scene.add(part(new THREE.CylinderGeometry(67.5, 67.5, 1.5, 72, 1, true), new THREE.MeshBasicMaterial({ map: boards, side: THREE.BackSide }), 0, 0.75, 0));
  const crowd = crowdTexture();
  crowd.wrapS = THREE.RepeatWrapping;
  crowd.repeat.x = -14;
  const crowdMat = new THREE.MeshBasicMaterial({ map: crowd, side: THREE.BackSide, color: "#b8b8b8" });
  scene.add(part(new THREE.CylinderGeometry(104, 68, 26, 72, 1, true), crowdMat, 0, 14.5, 0));
  scene.add(part(new THREE.CylinderGeometry(112, 103, 5, 72, 1, true), new THREE.MeshBasicMaterial({ color: "#081118", side: THREE.DoubleSide }), 0, 30, 0));

  // floodlights
  const glow = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52,
      x = Math.sin(a) * 100,
      z = Math.cos(a) * 100;
    scene.add(part(new THREE.CylinderGeometry(0.5, 0.8, 50, 8), lambert("#0d151b"), x, 25, z));
    const lamps = part(new THREE.BoxGeometry(11, 6, 1), new THREE.MeshBasicMaterial({ color: "#fffbe6" }), x, 52, z);
    lamps.lookAt(0, 0, 0);
    const halo = new THREE.Sprite(glow);
    halo.position.set(x, 52, z);
    halo.scale.set(46, 46, 1);
    scene.add(lamps, halo);
  }

  // stumps at both ends
  const stumpMat = lambert("#f6e7b8"),
    bailMat = lambert("#fff6d6", { emissive: "#000000" });
  const makeStumps = (z) => {
    const group = new THREE.Group();
    group.position.z = z;
    const sticks = [-0.115, 0, 0.115].map((x) => {
      const pivot = new THREE.Group();
      pivot.position.x = x;
      pivot.add(part(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 8), stumpMat, 0, 0.36, 0));
      group.add(pivot);
      return pivot;
    });
    const bails = [-0.058, 0.058].map((x) => {
      const bail = part(new THREE.BoxGeometry(0.11, 0.022, 0.022), bailMat.clone(), x, 0.735, 0);
      group.add(bail);
      return bail;
    });
    scene.add(group);
    // t: 0 standing, up to 1 as the stumps are knocked back (LED bails light up)
    return (t, away) => {
      sticks.forEach((s, i) => s.rotation.set(away * t * 0.7, 0, t * (i - 1) * 0.55));
      bails.forEach((b, i) => {
        b.position.set((i ? 0.058 : -0.058) + (i ? 1 : -1) * t * 0.5, 0.735 + Math.sin(t * Math.PI * 0.75) * 0.9, away * t * 0.9);
        b.rotation.z = t * 5 * (i ? 1 : -1);
        b.material.emissive.set(t > 0 ? "#ff2a2a" : "#000000");
      });
    };
  };
  const nearStumps = makeStumps(END),
    farStumps = makeStumps(-END);

  // ball, its shadow and a short trail
  const ballMat = lambert("#ffffff", { emissive: "#555555" });
  const ball = part(new THREE.SphereGeometry(BALL_R, 16, 12), ballMat);
  const ballShadow = part(new THREE.CircleGeometry(BALL_R * 1.3, 12), SHADOW);
  ballShadow.rotation.x = -Math.PI / 2;
  const trail = Array.from({ length: 6 }, (_, i) => part(new THREE.SphereGeometry(BALL_R * 0.8, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.05 + i * 0.045, depthWrite: false })));
  let trailPoints = [];
  scene.add(ball, ballShadow, ...trail);

  // markers on the pitch
  const ringMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  const ring = part(new THREE.RingGeometry(0.5, 0.64, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  const dot = part(new THREE.CircleGeometry(0.5, 32), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.45, depthWrite: false }));
  dot.rotation.x = -Math.PI / 2;
  scene.add(ring, dot);
  const bands = new THREE.Group();
  scene.add(bands);
  const setBands = (lengths, from) => {
    bands.clear();
    let start = from;
    for (const [, to, , color] of lengths) {
      const band = part(new THREE.PlaneGeometry(3.05, (to - start) * PITCH), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }), 0, 0.02, toZ((start + to) / 2));
      band.rotation.x = -Math.PI / 2;
      bands.add(band);
      start = to;
    }
  };

  // teams
  const HOME = kit("#c6de62", "#c6de62", "#eef2dc", "#b47a4f", "#173e2b", "#143626"),
    RIVAL = kit("#a8243a", "#a8243a", "#e9e9ee", "#9a6842", "#f2c14e", "#560d1b");
  const add = (rig) => (scene.add(rig.root), rig);
  const batterOpts = { helmet: true, pads: true, gloves: true, bat: true };
  const me = { batter: add(makeRig(HOME, { ...batterOpts, number: "7" })), bowler: add(makeRig(HOME, { number: "7" })), keeper: add(makeRig(HOME, { gloves: true, pads: true })), field: FIELD_BOWL.map(() => add(makeRig(HOME))) };
  const them = { batter: add(makeRig(RIVAL, batterOpts)), bowler: add(makeRig(RIVAL)), field: FIELD_BAT.map(() => add(makeRig(RIVAL))) };
  applyPose(me.keeper, POSES.crouch);
  me.keeper.root.position.set(0.15, 0, -END - 2.7);

  const look = new THREE.Vector3(0, 1, -3),
    wantLook = new THREE.Vector3(),
    wantPos = new THREE.Vector3(),
    hand = new THREE.Vector3(),
    raycaster = new THREE.Raycaster(),
    floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let first = true;

  function placeFielders(rigs, spots, g, catchResult) {
    const hit = g.hit && g.hit.res === catchResult ? g.hit : null;
    let catcher = -1;
    if (hit) {
      let best = Infinity;
      spots.forEach(([x, z], i) => {
        const d = (x - hit.to.x) ** 2 + (z - hit.to.z) ** 2;
        if (d < best) [best, catcher] = [d, i];
      });
    }
    const striker = g.mode === "bowl" ? -END + 1.2 : END - 1.2;
    rigs.forEach((rig, i) => {
      let [x, z] = spots[i],
        p = POSES.ready;
      if (i === catcher) {
        const t = g.phase === "hit" ? clamp01((g.now - g.phaseAt) / (hit.dur * 0.85)) : 1;
        x = lerp(x, hit.to.x, ease(t));
        z = lerp(z, hit.to.z, ease(t));
        if (t > 0.65) p = POSES.catch;
      }
      rig.root.position.set(x, 0, z);
      rig.root.rotation.y = Math.atan2(-x, striker - z);
      applyPose(rig, p);
    });
  }

  // ballPos: the ball's position in metres, or null when it is in the bowler's hand or out of play.
  function update(g, ballPos) {
    const bowling = g.mode === "bowl",
      b = g.ball,
      swing = g.swing && { dir: g.swing.dir, p: clamp01((g.now - g.swing.at) / 170) };
    for (const rig of [me.batter, them.bowler, ...them.field]) rig.root.visible = !bowling;
    for (const rig of [me.bowler, me.keeper, them.batter, ...me.field]) rig.root.visible = bowling;
    let inHand = null;

    if (!bowling) {
      const z = b && g.phase === "flight" ? (g.now - b.t0) / b.dur : null,
        lift = b && g.phase !== "runup" ? (z == null ? 1 : clamp01((z - 0.3) / 0.4)) : 0;
      me.batter.root.position.set(-0.42 + toX(g.batX), 0, END - 1.15);
      me.batter.root.rotation.y = Math.PI / 2;
      applyPose(me.batter, batterPose(swing ? 1 : lift, swing));
      const running = g.phase === "runup",
        p = running ? (g.now - g.phaseAt) / runup : 1;
      them.bowler.root.position.set(toX(b ? b.startX : 20) + 0.215, 0, running ? lerp(toZ(-0.55), toZ(-0.03), p) : toZ(-0.03) + (b ? clamp01((g.now - b.t0) / 400) * 1.2 : 0));
      them.bowler.root.rotation.y = 0;
      applyPose(them.bowler, b ? bowlerPose(p, running ? null : g.now - b.t0, g.now) : POSES.stand);
      if (running) inHand = them.bowler;
      placeFielders(them.field, FIELD_BAT, g, "c");
      const showSpot = b && (g.phase === "runup" || g.phase === "flight") && g.level < 4;
      ring.visible = dot.visible = !!showSpot;
      if (showSpot) {
        ring.position.set(toX(b.xb), 0.03, toZ(b.zb));
        dot.position.set(toX(b.xb), 0.031, toZ(b.zb));
      }
      bands.visible = false;
      nearStumps(g.bowledAt == null ? 0 : clamp01((g.now - g.bowledAt) / 320), 1);
      farStumps(0, -1);
    } else {
      const flightP = b && g.phase === "flight" ? (g.now - b.t0) / b.dur : null,
        lift = b ? (flightP == null ? 1 : clamp01((flightP - 0.3) / 0.4)) : 0;
      them.batter.root.position.set(0.42, 0, -END + 1.15);
      them.batter.root.rotation.y = -Math.PI / 2;
      applyPose(them.batter, batterPose(swing ? 1 : lift, swing));
      const running = g.phase === "runup",
        p = running ? (g.now - g.phaseAt) / bowlRunup : 0,
        released = b && g.phase !== "aim" && g.phase !== "runup";
      me.bowler.root.position.set(toX(19 * g.bowlSide) - 0.215, 0, released ? toZ(0.97) - clamp01((g.now - b.t0) / 400) * 1.2 : running ? lerp(15, toZ(0.97), p) : 13.4);
      me.bowler.root.rotation.y = Math.PI;
      applyPose(me.bowler, released ? bowlerPose(1, g.now - b.t0, g.now) : running ? bowlerPose(p, null, g.now) : POSES.stand);
      if (!released) inHand = me.bowler;
      placeFielders(me.field, FIELD_BOWL, g, "W");
      const aiming = g.phase === "aim" || g.phase === "runup";
      ring.visible = dot.visible = aiming;
      if (aiming) {
        const pulse = 1 + Math.sin(g.now / 160) * 0.08;
        ring.position.set(toX(g.aim.x), 0.03, toZ(g.aim.z));
        ring.scale.setScalar(pulse * 1.7); // far away in this view, so drawn larger
        dot.scale.setScalar(1.7);
        dot.position.set(toX(g.aim.x), 0.031, toZ(g.aim.z));
      }
      bands.visible = g.phase === "aim";
      farStumps(g.bowledAt == null ? 0 : clamp01((g.now - g.bowledAt) / 320), -1);
      nearStumps(0, 1);
    }
    if (!bowling || !(g.phase === "aim" || g.phase === "runup")) {
      ring.scale.setScalar(1);
      dot.scale.setScalar(1);
    }

    // ball
    scene.updateMatrixWorld();
    if (!ballPos && inHand) {
      inHand.armN.hand.getWorldPosition(hand);
      ballPos = { x: hand.x, y: hand.y + 0.05, z: hand.z, held: true };
    }
    ball.visible = ballShadow.visible = !!ballPos;
    if (ballPos) {
      ball.position.set(ballPos.x, ballPos.y, ballPos.z);
      ballShadow.position.set(ballPos.x, 0.025, ballPos.z);
      ballShadow.visible = !ballPos.held && ballPos.y < 12;
      if (!ballPos.held) trailPoints.push(ball.position.clone());
    }
    if (!ballPos || ballPos.held) trailPoints = [];
    if (trailPoints.length > trail.length) trailPoints.shift();
    trail.forEach((t, i) => {
      const at = trailPoints[trailPoints.length - trail.length + i - 1];
      t.visible = !!at;
      if (at) t.position.copy(at);
    });
    crowdMat.color.setScalar(g.now < g.cheerUntil ? 0.82 + Math.sin(g.now / 60) * 0.12 : 0.72);

    // camera: behind your end, and it follows a ball that has been hit
    wantPos.set(bowling ? 0.4 : 0.25, bowling ? 4.3 : 2.9, bowling ? END + 12 : END + 6.2);
    wantLook.set(0, bowling ? 0 : 0.5, bowling ? -1 : -2);
    if (g.phase === "hit" && ballPos && !ballPos.held) {
      wantLook.x = lerp(wantLook.x, ballPos.x, 0.55);
      wantLook.y = lerp(wantLook.y, Math.min(ballPos.y, 14), 0.5);
      wantLook.z = lerp(wantLook.z, Math.min(ballPos.z, END - 4), 0.35);
    }
    if (first) {
      camera.position.copy(wantPos);
      look.copy(wantLook);
      first = false;
    }
    camera.position.lerp(wantPos, 0.08);
    look.lerp(wantLook, 0.07);
    camera.lookAt(look);
    renderer.render(scene, camera);
  }

  return {
    update,
    // home/rival: { top, trim, helmet } colours; number: the shirt number on your batter and bowler.
    setTeams(home, rival, number) {
      for (const [k, team] of [[HOME, home], [RIVAL, rival]]) {
        k.top.color.set(team.top);
        k.leg.color.set(team.top);
        k.trim.color.set(team.trim);
        k.helmet.color.set(team.helmet);
      }
      for (const rig of [me.batter, me.bowler]) rig.label.userData.draw(String(number), home.trim);
    },
    setBands,
    resize() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w / h > 1 ? 30 : 40;
      camera.updateProjectionMatrix();
    },
    // Where on the ground a tap landed, in pitch units; null if it missed the ground.
    pick(clientX, clientY) {
      const box = canvas.getBoundingClientRect(),
        out = new THREE.Vector3();
      raycaster.setFromCamera(new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1), camera);
      if (!raycaster.ray.intersectPlane(floor, out)) return null;
      return { x: out.x / 0.033, z: out.z / PITCH + 0.5 };
    },
    dispose() {
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [].concat(o.material || [])) {
          m.map?.dispose();
          m.dispose();
        }
      });
      scene.background.dispose();
      renderer.dispose();
    },
  };
}
