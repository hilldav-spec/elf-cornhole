/* Elf Cornhole. Santa and Mrs. Claus vs the reindeer. Static, no keys, no server. */
(function () {
'use strict';

/* ---------------- Rules (pure, testable) ---------------- */
const G = {
  BOARD_FRONT: 24, BOARD_BACK: 28, HALF_W: 1, HOLE_Z: 27.25, HOLE_R: 0.25, CAPTURE_R: 0.2,
  FRONT_H: 0.25, BACK_H: 1.0, AIM_SPAN: 2.4, Z_MIN: 22, Z_SPAN: 9,
};
G.P_GOLD = ((G.HOLE_Z - G.Z_MIN) / G.Z_SPAN) * 2 - 1; // power-meter value that lands on the hole
G.A_GOLD = 0; // aim center is the hole
const ARC_NAMES = ['flat', 'medium', 'lob'];
const ARC_GLYPH = ['—', '⌒', '︶'];
const ARC_APEX = [3.5, 6.5, 10];

function surfaceY(z) { return G.FRONT_H + (G.BACK_H - G.FRONT_H) * (z - G.BOARD_FRONT) / (G.BOARD_BACK - G.BOARD_FRONT); }
function onBoard(x, z) { return Math.abs(x) <= G.HALF_W && z >= G.BOARD_FRONT && z <= G.BOARD_BACK; }

function goldWidths() {
  return { gA: G.CAPTURE_R / G.AIM_SPAN, gP: G.CAPTURE_R / (G.Z_SPAN / 2) };
}
function difficulty(maxScore) {
  const m = Math.max(0, Math.min(25, maxScore));
  return { speed: 0.72 + 0.03 * m, ...goldWidths() };
}
function aimGoldFor() { return G.A_GOLD; }
function needleToWorld(a, p) {
  return { x: a * G.AIM_SPAN, z: G.Z_MIN + (p + 1) / 2 * G.Z_SPAN };
}
function gradeNeedle(v, gold, g) {
  const d = Math.abs(v - gold);
  return d <= g ? 'PERFECT' : d <= g * 2.2 ? 'CLOSE' : 'OFF';
}

/* Resolve one toss. a, p are needle values in [-1,1]. Landing equals the needles; gold is the hole. No hidden scatter. */
function resolveThrow(o) {
  const aGold = o.aGold != null ? o.aGold : G.A_GOLD;
  const pGold = o.pGold != null ? o.pGold : G.P_GOLD;
  const inA = Math.abs(o.a - aGold) <= o.gA;
  const inP = Math.abs(o.p - pGold) <= o.gP;
  let { x, z } = needleToWorld(o.a, o.p);
  if (inA && inP) { x = 0; z = G.HOLE_Z; }
  const out = { inA, inP, landX: x, landZ: z, x, z, result: 'snow', cat: '', slid: false, side: x < 0 ? 'left' : 'right' };
  if (Math.hypot(x, z - G.HOLE_Z) < G.CAPTURE_R) {
    out.result = 'hole'; out.cat = 'hole'; out.x = 0; out.z = G.HOLE_Z; out.landX = 0; out.landZ = G.HOLE_Z;
    return out;
  }
  if (onBoard(x, z)) { out.result = 'wood'; out.cat = 'wood'; return out; }
  if (z < G.BOARD_FRONT) out.cat = 'short';
  else if (z > G.BOARD_BACK) out.cat = 'airmail';
  else out.cat = 'wide';
  return out;
}

function points(result) { return result === 'hole' ? 3 : result === 'wood' ? 1 : 0; }
function scoreRound(clausResults, deerResults) {
  const c = clausResults.reduce((s, r) => s + points(r), 0);
  const d = deerResults.reduce((s, r) => s + points(r), 0);
  return { claus: c, deer: d, toClaus: Math.max(0, c - d), toDeer: Math.max(0, d - c) };
}
function checkEnd(c, d) {
  if (c >= 11 && d === 0) return { winner: 'claus', skunk: true };
  if (d >= 11 && c === 0) return { winner: 'deer', skunk: true };
  if (c >= 21 && c - d >= 2) return { winner: 'claus', skunk: false };
  if (d >= 21 && d - c >= 2) return { winner: 'deer', skunk: false };
  return null;
}
window.ElfRules = { G, resolveThrow, scoreRound, checkEnd, points, difficulty, aimGoldFor, goldWidths, needleToWorld, gradeNeedle, surfaceY, onBoard };
const TS = Math.max(0.02, Math.min(1, parseFloat(new URLSearchParams(location.search).get('speed')) || 1));

/* ---------------- Storage ---------------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const K_REC = 'elfCornhole.record', K_MATCH = 'elfCornhole.match', K_SOUND = 'elfCornhole.sound', K_CC = 'elfCornhole.cc';
let record = LS.get(K_REC, { w: 0, l: 0, skunksFor: 0, skunksAgainst: 0 });

/* ---------------- Audio ---------------- */
const Audio_ = {
  ctx: null, on: LS.get(K_SOUND, true), buffers: {}, manifest: null, current: null, unlocked: false, master: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.on ? 1 : 0; this.master.connect(this.ctx.destination);
  },
  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.unlocked) {
      const b = this.ctx.createBuffer(1, 1, 22050); const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      this.unlocked = true; this.loadAll();
    }
  },
  async loadManifest() {
    if (this.manifest) return this.manifest;
    try { const r = await fetch('voices.json', { cache: 'no-cache' }); this.manifest = await r.json(); }
    catch (e) { this.manifest = { elves: {}, lines: [] }; }
    return this.manifest;
  },
  async loadAll() {
    const m = await this.loadManifest();
    for (const l of m.lines) this.load(l);
  },
  load(l) {
    if (!this.ctx || this.buffers[l.id]) return this.buffers[l.id];
    this.buffers[l.id] = fetch(l.file).then(r => r.arrayBuffer()).then(ab => new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej))).catch(() => null);
    return this.buffers[l.id];
  },
  setOn(v) {
    this.on = v; LS.set(K_SOUND, v);
    if (this.master) this.master.gain.setTargetAtTime(v ? 1 : 0, this.ctx.currentTime, 0.02);
    if (!v) this.stopVoice();
  },
  stopVoice() { if (this.current) { try { this.current.stop(); } catch (e) {} this.current = null; } },
  /* Plays a line; resolves when done (or after a reading-time fallback). Never rejects. */
  speak(line) {
    const readMs = Math.max(1700, line.text.length * 52);
    return new Promise(async (resolve) => {
      let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
      const cap = (line.dur ? line.dur * 1000 : readMs) + 2500; setTimeout(finish, Math.max(cap, 2200) * TS);
      if (!this.on || !this.ctx) { setTimeout(finish, readMs * TS); return; }
      try {
        const buf = await Promise.race([this.load(line), new Promise(r => setTimeout(() => r(null), 1500))]);
        if (!buf || done) { setTimeout(finish, readMs); return; }
        this.stopVoice();
        const src = this.ctx.createBufferSource(); src.buffer = buf;
        const g = this.ctx.createGain(); g.gain.value = 1.0; src.connect(g); g.connect(this.master);
        src.onended = () => { if (this.current === src) this.current = null; setTimeout(finish, 250); };
        this.current = src; src.start(); this.played = (this.played || 0) + 1;
      } catch (e) { setTimeout(finish, readMs); }
    });
  },
  /* Synth effects */
  noise(dur) { const n = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate); const d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = this.ctx.createBufferSource(); s.buffer = n; return s; },
  env(node, t, a, peak, dec) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); node.connect(g); g.connect(this.master); return g; },
  sfx(kind) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime, c = this.ctx;
    try {
      if (kind === 'wood' || kind === 'hole') {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.18);
        this.env(o, t, 0.004, 0.9, 0.22); o.start(t); o.stop(t + 0.3);
        const n = this.noise(0.12); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2; n.connect(f);
        this.env(f, t, 0.002, 0.6, 0.09); n.start(t);
        if (kind === 'hole') {
          const w = c.createOscillator(); w.type = 'triangle'; w.frequency.setValueAtTime(1100, t + 0.08); w.frequency.exponentialRampToValueAtTime(160, t + 0.6);
          this.env(w, t + 0.08, 0.02, 0.35, 0.5); w.start(t + 0.08); w.stop(t + 0.75);
          [0, 0.09, 0.18].forEach((d, i) => { const b = c.createOscillator(); b.type = 'sine'; b.frequency.value = [1568, 1976, 2349][i]; this.env(b, t + 0.6 + d, 0.005, 0.18, 0.35); b.start(t + 0.6 + d); b.stop(t + 1.1 + d); });
        }
      } else if (kind === 'snow') {
        const n = this.noise(0.4); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(300, t + 0.3); n.connect(f);
        this.env(f, t, 0.01, 0.7, 0.32); n.start(t);
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.2); this.env(o, t, 0.005, 0.5, 0.2); o.start(t); o.stop(t + 0.3);
      } else if (kind === 'whoosh') {
        const n = this.noise(0.6); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2000, t + 0.25); f.frequency.exponentialRampToValueAtTime(600, t + 0.55); n.connect(f);
        this.env(f, t, 0.12, 0.35, 0.4); n.start(t);
      } else if (kind === 'lock') {
        const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 880; this.env(o, t, 0.002, 0.12, 0.06); o.start(t); o.stop(t + 0.1);
      } else if (kind === 'gold') {
        [1319, 1760].forEach((fq, i) => { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = fq; this.env(o, t + i * 0.06, 0.004, 0.22, 0.25); o.start(t + i * 0.06); o.stop(t + 0.4); });
      } else if (kind === 'moon') {
        const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
        this.env(o, t, 0.02, 0.35, 0.45); o.start(t); o.stop(t + 0.55);
        const b = c.createOscillator(); b.type = 'sine'; b.frequency.setValueAtTime(300, t + 0.5); b.frequency.exponentialRampToValueAtTime(120, t + 0.8); this.env(b, t + 0.5, 0.01, 0.5, 0.3); b.start(t + 0.5); b.stop(t + 0.9);
      } else if (kind === 'jingle') {
        const notes = [659, 659, 659, 0, 659, 659, 659, 0, 659, 784, 523, 587, 659];
        notes.forEach((fq, i) => { if (!fq) return; const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = fq; this.env(o, t + i * 0.16, 0.01, 0.25, 0.22); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.3); });
      } else if (kind === 'sad') {
        [392, 370, 349, 330].forEach((fq, i) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fq; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200; o.connect(f); this.env(f, t + i * 0.4, 0.02, 0.18, i === 3 ? 1.0 : 0.35); o.start(t + i * 0.4); o.stop(t + i * 0.4 + 1.2); });
      }
    } catch (e) {}
  },
};

/* ---------------- DOM ---------------- */
const $ = (id) => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const ui = {
  sClaus: $('sClaus'), sDeer: $('sDeer'), eClaus: $('eClaus'), eDeer: $('eDeer'), turn: $('turnLbl'),
  caption: $('caption'), capName: $('capName'), capText: $('capText'), pop: $('pop'),
  meters: $('meters'), aimWrap: $('aimWrap'), powWrap: $('powWrap'),
  aimGold: $('aimGold'), powGold: $('powGold'), aimNeedle: $('aimNeedle'), powNeedle: $('powNeedle'),
  aimGrade: $('aimGrade'), powGrade: $('powGrade'), hint: $('hint'), pads: $('pads'), arcLbl: $('arcLbl'),
  overlay: $('overlay'), card: $('card'), sound: $('soundBtn'), cc: $('ccBtn'), menu: $('menuBtn'), help: $('helpBtn'),
};
let ccOn = LS.get(K_CC, false);
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  makeScenery();
}
window.addEventListener('resize', resize);

/* ---------------- Camera / projection ---------------- */
const CAM = { z: 10, y: 3.4 };
let F = 1000, HORIZON = 200, CX = 0;
function setupCamera() {
  const bw = Math.min(W * 0.5, H * 0.36);
  F = bw * 16 / 2;
  HORIZON = H * 0.2;
  const backY = HORIZON + (CAM.y - G.BACK_H) * F / (G.BOARD_BACK - CAM.z), frontY = HORIZON + (CAM.y - G.FRONT_H) * F / (G.BOARD_FRONT - CAM.z);
  const want = Math.min(H * 0.74, H - 135); if (frontY > want) HORIZON -= (frontY - want); if (HORIZON < H * 0.12) HORIZON = H * 0.12;
  CX = W / 2;
}
function proj(x, y, z) { const dz = Math.max(0.5, z - CAM.z); return { x: CX + x * F / dz, y: HORIZON + (CAM.y - y) * F / dz, s: F / dz }; }

/* ---------------- Scenery (cached) ---------------- */
let sceneCanvas = null; const flakes = []; let stars = [];
function makeScenery() {
  setupCamera();
  sceneCanvas = document.createElement('canvas'); sceneCanvas.width = Math.round(W * DPR); sceneCanvas.height = Math.round(H * DPR);
  const c = sceneCanvas.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sky = c.createLinearGradient(0, 0, 0, HORIZON); sky.addColorStop(0, '#050b1f'); sky.addColorStop(1, '#2b3f78');
  c.fillStyle = sky; c.fillRect(0, 0, W, HORIZON + 2);
  stars = []; for (let i = 0; i < 90; i++) stars.push([Math.random() * W, Math.random() * HORIZON * 0.9, Math.random() * 1.4 + 0.3, Math.random() * 6]);
  // moon
  c.fillStyle = '#fff8d8'; c.beginPath(); c.arc(W * 0.83, HORIZON * 0.35, Math.max(14, H * 0.04), 0, 7); c.fill();
  c.fillStyle = '#2b3f78'; c.globalAlpha = 0.25; c.beginPath(); c.arc(W * 0.83 + 6, HORIZON * 0.35 - 3, Math.max(14, H * 0.04) * 0.3, 0, 7); c.fill(); c.globalAlpha = 1;
  // hills
  c.fillStyle = '#c9d6ee'; c.beginPath(); c.moveTo(0, HORIZON);
  for (let x = 0; x <= W; x += 20) c.lineTo(x, HORIZON - 18 - 14 * Math.sin(x / 90) - 8 * Math.sin(x / 33)); c.lineTo(W, HORIZON + 2); c.lineTo(0, HORIZON + 2); c.fill();
  // ground
  const gr = c.createLinearGradient(0, HORIZON, 0, H); gr.addColorStop(0, '#dfe8f7'); gr.addColorStop(1, '#ffffff');
  c.fillStyle = gr; c.fillRect(0, HORIZON, W, H - HORIZON);
  // cabin at far end
  const cab = proj(-9, 0, 60), cab2 = proj(-3, 0, 60), top = proj(-9, 6, 60);
  const cw = cab2.x - cab.x, ch = cab.y - top.y;
  c.fillStyle = '#6b3a1e'; c.fillRect(cab.x, top.y, cw, ch);
  c.fillStyle = '#f3f6ff'; c.beginPath(); c.moveTo(cab.x - cw * 0.12, top.y); c.lineTo(cab.x + cw / 2, top.y - ch * 0.6); c.lineTo(cab2.x + cw * 0.12, top.y); c.fill();
  c.fillStyle = '#ffcf5a'; c.fillRect(cab.x + cw * 0.15, top.y + ch * 0.3, cw * 0.22, ch * 0.3); c.fillRect(cab.x + cw * 0.62, top.y + ch * 0.3, cw * 0.22, ch * 0.3);
  // fence
  c.strokeStyle = '#8a6a4a'; c.lineWidth = 2;
  const fl = proj(-30, 0, 45), fr = proj(30, 0, 45), ft = proj(0, 3, 45);
  c.beginPath(); c.moveTo(0, ft.y + 3); c.lineTo(W, ft.y + 3); c.moveTo(0, (ft.y + fl.y) / 2); c.lineTo(W, (ft.y + fl.y) / 2); c.stroke();
  for (let x = -30; x <= 30; x += 2) { const a = proj(x, 0, 45), b = proj(x, 3.4, 45); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  // string lights on fence
  for (let x = -30; x <= 30; x += 0.7) { const p = proj(x, 3.1 + 0.25 * Math.sin(x * 2.3), 45); c.fillStyle = ['#ff4d4d', '#ffd84a', '#4dff88', '#4dc3ff'][Math.abs(Math.round(x / 0.7)) % 4]; c.beginPath(); c.arc(p.x, p.y, Math.max(1.5, p.s * 0.08), 0, 7); c.fill(); }
  // trees along sides
  const trees = [[-6, 34], [6.5, 31], [-7, 27], [7.5, 23], [-9, 19], [10, 40], [-11, 44], [5.5, 48]];
  trees.sort((a, b) => b[1] - a[1]).forEach(([x, z]) => drawTree(c, x, z));
  // lane wear
  c.fillStyle = 'rgba(160,180,215,0.25)';
  const l1 = proj(-1.8, 0, 11.5), l2 = proj(1.8, 0, 11.5), l3 = proj(1.3, 0, 29), l4 = proj(-1.3, 0, 29);
  c.beginPath(); c.moveTo(l1.x, l1.y); c.lineTo(l2.x, l2.y); c.lineTo(l3.x, l3.y); c.lineTo(l4.x, l4.y); c.fill();
  if (!flakes.length) for (let i = 0; i < 70; i++) flakes.push({ x: Math.random(), y: Math.random(), r: Math.random() * 2 + 0.6, v: Math.random() * 0.04 + 0.02, w: Math.random() * 6 });
}
function drawTree(c, x, z) {
  const b = proj(x, 0, z), t = proj(x, 9, z), wd = 2.6 * b.s;
  c.fillStyle = '#4a2c16'; c.fillRect(b.x - wd * 0.08, b.y - (b.y - t.y) * 0.18, wd * 0.16, (b.y - t.y) * 0.18);
  for (let i = 0; i < 3; i++) {
    const y0 = b.y - (b.y - t.y) * (0.15 + i * 0.27), y1 = b.y - (b.y - t.y) * (0.55 + i * 0.22), ww = wd * (1 - i * 0.25);
    c.fillStyle = '#1d5a34'; c.beginPath(); c.moveTo(b.x - ww / 2, y0); c.lineTo(b.x, y1); c.lineTo(b.x + ww / 2, y0); c.fill();
    c.fillStyle = '#f3f8ff'; c.beginPath(); c.moveTo(b.x - ww * 0.28, y0 - (y0 - y1) * 0.45); c.lineTo(b.x, y1); c.lineTo(b.x + ww * 0.28, y0 - (y0 - y1) * 0.45); c.fill();
  }
}

/* ---------------- Board ---------------- */
function drawBoard(c) {
  const FL = proj(-1, G.FRONT_H, 24), FR = proj(1, G.FRONT_H, 24), BL = proj(-1, G.BACK_H, 28), BR = proj(1, G.BACK_H, 28);
  const FLg = proj(-1, 0, 24), FRg = proj(1, 0, 24), BLg = proj(-1.2, 0, 28.6), BRg = proj(1.2, 0, 28.6);
  // shadow
  c.fillStyle = 'rgba(40,60,100,0.25)'; c.beginPath(); c.moveTo(FLg.x - 4, FLg.y + 2); c.lineTo(FRg.x + 4, FRg.y + 2); c.lineTo(BRg.x, BRg.y); c.lineTo(BLg.x, BLg.y); c.fill();
  // back legs peeking out
  c.fillStyle = '#7a4d23';
  [[-0.9], [0.9]].forEach(([x]) => { const t = proj(x, G.BACK_H, 27.9), b = proj(x, 0, 28.1); c.fillRect(t.x - 2, t.y, 4, Math.max(2, b.y - t.y)); });
  // top
  const g = c.createLinearGradient(0, BL.y, 0, FL.y); g.addColorStop(0, '#c9935a'); g.addColorStop(1, '#e8b77b');
  c.fillStyle = g; c.beginPath(); c.moveTo(FL.x, FL.y); c.lineTo(FR.x, FR.y); c.lineTo(BR.x, BR.y); c.lineTo(BL.x, BL.y); c.closePath(); c.fill();
  // wood grain
  c.strokeStyle = 'rgba(120,70,30,0.18)'; c.lineWidth = 1;
  for (let i = 1; i < 8; i++) { const x = -1 + i * 0.25; const a = proj(x, G.FRONT_H, 24), b = proj(x, G.BACK_H, 28); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  // candy-cane border stripes
  for (const side of [-1, 1]) {
    for (let z = 24; z < 28; z += 0.25) {
      const i = Math.round((z - 24) / 0.25);
      c.fillStyle = i % 2 ? '#d62828' : '#ffffff';
      const a = proj(side * 1, surfaceY(z), z), b = proj(side * 0.86, surfaceY(z), z), d = proj(side * 0.86, surfaceY(z + 0.25), z + 0.25), e = proj(side * 1, surfaceY(z + 0.25), z + 0.25);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(d.x, d.y); c.lineTo(e.x, e.y); c.fill();
    }
  }
  // painted wreath around hole + logo
  ellipseOnBoard(c, 0, G.HOLE_Z, 0.5, 'rgba(30,122,53,0.85)');
  ellipseOnBoard(c, 0, G.HOLE_Z, 0.36, 'rgba(214,40,40,0.9)');
  // star logo
  const sp = proj(0, surfaceY(25.4), 25.4); c.save(); c.translate(sp.x, sp.y); c.scale(1, 0.45); star(c, 0, 0, 0.42 * sp.s, '#1e7a35'); c.restore();
  // hole
  ellipseOnBoard(c, 0, G.HOLE_Z, G.HOLE_R, '#1a0f08');
  ellipseOnBoard(c, 0, G.HOLE_Z + 0.04, G.HOLE_R * 0.85, '#000');
  // front frame face
  c.fillStyle = '#9b6533'; c.beginPath(); c.moveTo(FL.x, FL.y); c.lineTo(FR.x, FR.y); c.lineTo(FRg.x, FRg.y); c.lineTo(FLg.x, FLg.y); c.fill();
  c.strokeStyle = '#6b4220'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(FL.x, FL.y); c.lineTo(FR.x, FR.y); c.lineTo(BR.x, BR.y); c.lineTo(BL.x, BL.y); c.closePath(); c.stroke();
}
function ellipseOnBoard(c, cx, cz, r, color) {
  c.fillStyle = color; c.beginPath();
  for (let i = 0; i <= 32; i++) { const a = i / 32 * Math.PI * 2; const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; const p = proj(x, surfaceY(z) + 0.005, z); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
  c.fill();
}
function star(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.fill(); }

/* ---------------- Elves ---------------- */
const ELF_STYLE = {
  jingles:  { tunic: '#2fa14a', hat: '#d62828', trim: '#fff', skin: '#ffd6b0' },
  grumbles: { tunic: '#1f5d33', hat: '#6b4a2b', trim: '#d9c49a', skin: '#f0c49a', beard: true },
  twinkle:  { tunic: '#3cb371', hat: '#ff5fa2', trim: '#fff', skin: '#ffe0c4', pigtails: true },
  noodle:   { tunic: '#7ac142', hat: '#ffd84a', trim: '#d62828', skin: '#ffd2a8', tall: true },
};

const SPR = {};
function loadSprites() {
  ['santa', 'mrs', 'rudolph', 'blitzen', 'jingles', 'grumbles', 'twinkle', 'noodle'].forEach((n) => {
    const im = new Image();
    im.onload = () => { SPR[n] = im; };
    im.src = 'sprites/' + n + '.webp';
  });
}

/* pose: fly | lie | stand | moon. s = pixels per foot. */
function drawElf(c, x, y, s, rot, elf, pose, t) {
  const img = SPR[elf];
  if (img) {
    if (pose === 'moon') pose = 'stand';
    const h = s * (pose === 'lie' ? 1.2 : pose === 'fly' ? 1.35 : 1.75);
    const w = h * (img.width / img.height);
    c.save(); c.translate(x, y); c.rotate(rot || 0);
    if (pose === 'lie' || pose === 'fly') c.drawImage(img, -w / 2, -h / 2, w, h);
    else c.drawImage(img, -w / 2, -h, w, h);
    c.restore();
    return;
  }
  const st = ELF_STYLE[elf] || ELF_STYLE.jingles; const u = s * 0.11; // elf ~ 1.4 ft tall in units of u (about 13u)
  c.save(); c.translate(x, y); c.rotate(rot || 0);
  const flail = pose === 'fly' ? Math.sin(t * 25) * 0.7 : 0;
  // legs (striped)
  const leg = (dx, ang) => { c.save(); c.translate(dx, 2 * u); c.rotate(ang); c.fillStyle = '#fff'; c.fillRect(-0.8 * u, 0, 1.6 * u, 4 * u); c.fillStyle = '#d62828'; for (let i = 0; i < 4; i += 1.4) c.fillRect(-0.8 * u, i * u, 1.6 * u, 0.7 * u); c.fillStyle = '#2b1a0e'; c.beginPath(); c.ellipse(0.7 * u, 4.2 * u, 1.6 * u, 0.8 * u, 0, 0, 7); c.fill(); c.restore(); };
  if (pose === 'moon') {
    // back view, bent over, bare bum
    leg(-1.2 * u, 0.1); leg(1.2 * u, -0.1);
    c.fillStyle = '#ffb3b3'; c.beginPath(); c.arc(-1.3 * u, 1.2 * u, 2 * u, 0, 7); c.arc(1.3 * u, 1.2 * u, 2 * u, 0, 7); c.fill();
    c.strokeStyle = '#d98080'; c.lineWidth = Math.max(1, u * 0.3); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 2.6 * u); c.stroke();
    c.fillStyle = '#2b5fa8'; c.fillRect(-2.6 * u, 3.0 * u, 5.2 * u, 1.2 * u); // pants at knees
    c.fillStyle = st.tunic; c.beginPath(); c.ellipse(0, -2.4 * u, 3 * u, 2.6 * u, 0, 0, 7); c.fill();
    // head peeking from under arm
    c.fillStyle = st.skin; c.beginPath(); c.arc(2.6 * u, -0.6 * u, 1.6 * u, 0, 7); c.fill();
    c.fillStyle = '#000'; c.beginPath(); c.arc(3.0 * u, -0.8 * u, 0.25 * u, 0, 7); c.fill();
    c.fillStyle = st.hat; c.beginPath(); c.moveTo(1.4 * u, -1.4 * u); c.lineTo(4.4 * u, -0.6 * u); c.lineTo(5.8 * u, 1.6 * u); c.fill();
    // sparkle
    const sp = (Math.sin(t * 10) + 1) / 2; c.globalAlpha = 0.5 + sp * 0.5; star(c, -3.6 * u, -0.4 * u, 1.1 * u, '#fff'); star(c, 3.4 * u, 2.4 * u, 0.8 * u, '#ffe680'); c.globalAlpha = 1;
    c.restore(); return;
  }
  leg(-1.1 * u, 0.15 + flail); leg(1.1 * u, -0.15 - flail);
  // body
  c.fillStyle = st.tunic; c.beginPath(); c.moveTo(-3 * u, 2.6 * u); c.lineTo(-2 * u, -2.2 * u); c.lineTo(2 * u, -2.2 * u); c.lineTo(3 * u, 2.6 * u); c.closePath(); c.fill();
  c.fillStyle = '#2b1a0e'; c.fillRect(-2.5 * u, 0.4 * u, 5 * u, 0.8 * u); c.fillStyle = '#ffd84a'; c.fillRect(-0.5 * u, 0.3 * u, 1 * u, 1 * u);
  // zig-zag hem
  c.fillStyle = st.trim; for (let i = -3; i < 3; i++) { c.beginPath(); c.moveTo(i * u, 2.6 * u); c.lineTo((i + 0.5) * u, 3.4 * u); c.lineTo((i + 1) * u, 2.6 * u); c.fill(); }
  // arms
  const arm = (side) => { c.save(); c.translate(side * 2 * u, -1.6 * u); c.rotate(side * (0.6 + (pose === 'fly' ? 1.6 + flail : pose === 'stand' ? 2.4 + Math.sin(t * 12) * 0.4 : 0.2))); c.fillStyle = st.tunic; c.fillRect(-0.6 * u, 0, 1.2 * u, 3.4 * u); c.fillStyle = st.skin; c.beginPath(); c.arc(0, 3.6 * u, 0.8 * u, 0, 7); c.fill(); c.restore(); };
  arm(-1); arm(1);
  // head
  c.fillStyle = st.skin;
  c.beginPath(); c.moveTo(-1.6 * u, -4.2 * u); c.lineTo(-3.4 * u, -5.4 * u); c.lineTo(-1.8 * u, -3.4 * u); c.fill(); // ears
  c.beginPath(); c.moveTo(1.6 * u, -4.2 * u); c.lineTo(3.4 * u, -5.4 * u); c.lineTo(1.8 * u, -3.4 * u); c.fill();
  c.beginPath(); c.arc(0, -4 * u, 2 * u, 0, 7); c.fill();
  if (st.pigtails) { c.fillStyle = '#c0392b'; c.beginPath(); c.arc(-2.2 * u, -3 * u, 0.9 * u, 0, 7); c.arc(2.2 * u, -3 * u, 0.9 * u, 0, 7); c.fill(); }
  if (st.beard) { c.fillStyle = '#eee'; c.beginPath(); c.moveTo(-1.6 * u, -3.4 * u); c.lineTo(0, -0.8 * u); c.lineTo(1.6 * u, -3.4 * u); c.fill(); }
  c.fillStyle = '#000'; c.beginPath(); c.arc(-0.7 * u, -4.3 * u, 0.28 * u, 0, 7); c.arc(0.7 * u, -4.3 * u, 0.28 * u, 0, 7); c.fill();
  c.fillStyle = '#ff8a8a'; c.beginPath(); c.arc(0, -3.8 * u, 0.4 * u, 0, 7); c.fill();
  c.strokeStyle = '#7a1010'; c.lineWidth = Math.max(1, u * 0.3); c.beginPath();
  if (pose === 'fly') c.arc(0, -3.0 * u, 0.6 * u, 0, 7); else if (st.beard) { c.moveTo(-0.6 * u, -3.1 * u); c.lineTo(0.6 * u, -3.1 * u); } else c.arc(0, -3.4 * u, 0.7 * u, 0.2, Math.PI - 0.2);
  c.stroke();
  // hat
  const tall = st.tall ? 1.5 : 1;
  c.fillStyle = st.hat; c.beginPath(); c.moveTo(-2.1 * u, -5 * u); c.quadraticCurveTo(0, -9 * u * tall, 3.4 * u, -7.4 * u * tall); c.lineTo(2.1 * u, -5 * u); c.fill();
  c.fillStyle = st.trim; c.fillRect(-2.2 * u, -5.4 * u, 4.4 * u, 0.9 * u);
  c.fillStyle = '#ffd84a'; c.beginPath(); c.arc(3.4 * u, -7.4 * u * tall, 0.7 * u, 0, 7); c.fill();
  c.restore();
}

/* ---------------- Characters ---------------- */
function drawThrower(c, who, x, y, sc, swing, t) {
  const img = SPR[who];
  if (img) {
    const bob = Math.sin(t * 3) * 3 * sc;
    const h = (who === 'rudolph' || who === 'blitzen' ? 220 : 248) * sc;
    const w = h * (img.width / img.height);
    const flip = x > W * 0.6;
    c.save();
    c.translate(x, y + bob);
    c.rotate((swing || 0) * (flip ? 0.18 : -0.22));
    if (flip) c.scale(-1, 1);
    c.drawImage(img, -w / 2, -h + 8, w, h);
    c.restore();
    return;
  }
  c.save(); c.translate(x, y); c.scale(sc, sc);
  const bob = Math.sin(t * 3) * 2;
  if (who === 'santa' || who === 'mrs') {
    const coat = '#c81d25';
    c.fillStyle = '#222'; c.fillRect(-30, -10, 22, 14); c.fillRect(8, -10, 22, 14); // boots
    c.fillStyle = coat; c.beginPath(); c.ellipse(0, -70 + bob, 52, 62, 0, 0, 7); c.fill();
    if (who === 'mrs') { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-28, -60); c.lineTo(28, -60); c.lineTo(36, -10); c.lineTo(-36, -10); c.fill(); c.fillStyle = '#2d7a3e'; c.fillRect(-24, -52, 48, 6); }
    else { c.fillStyle = '#111'; c.fillRect(-52, -66 + bob, 104, 12); c.fillStyle = '#ffd84a'; c.fillRect(-9, -68 + bob, 18, 16); c.fillStyle = '#fff'; c.fillRect(-4, -130 + bob, 8, 60); }
    // throwing arm
    c.save(); c.translate(38, -100 + bob); c.rotate(-1.2 + swing * 2.6); c.fillStyle = coat; c.fillRect(-9, 0, 18, 48); c.fillStyle = '#fff'; c.fillRect(-10, 42, 20, 8); c.fillStyle = '#f5c9a0'; c.beginPath(); c.arc(0, 56, 9, 0, 7); c.fill(); c.restore();
    c.save(); c.translate(-38, -100 + bob); c.rotate(0.4); c.fillStyle = coat; c.fillRect(-9, 0, 18, 46); c.fillStyle = '#f5c9a0'; c.beginPath(); c.arc(0, 52, 9, 0, 7); c.fill(); c.restore();
    // head
    c.fillStyle = '#f5c9a0'; c.beginPath(); c.arc(0, -150 + bob, 30, 0, 7); c.fill();
    if (who === 'santa') {
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-32, -150 + bob); c.quadraticCurveTo(0, -60 + bob, 32, -150 + bob); c.quadraticCurveTo(0, -128 + bob, -32, -150 + bob); c.fill();
      c.fillStyle = '#c81d25'; c.beginPath(); c.moveTo(-30, -168 + bob); c.quadraticCurveTo(10, -230 + bob, 48, -190 + bob); c.lineTo(30, -168 + bob); c.fill();
      c.fillStyle = '#fff'; c.fillRect(-33, -176 + bob, 66, 14); c.beginPath(); c.arc(48, -190 + bob, 9, 0, 7); c.fill();
      c.fillStyle = '#e88'; c.beginPath(); c.arc(0, -146 + bob, 6, 0, 7); c.fill();
    } else {
      c.fillStyle = '#f2f2f2'; c.beginPath(); c.arc(0, -168 + bob, 28, Math.PI, 0); c.fill(); c.beginPath(); c.arc(0, -196 + bob, 13, 0, 7); c.fill();
      c.strokeStyle = '#333'; c.lineWidth = 2.5; c.beginPath(); c.arc(-10, -152 + bob, 7, 0, 7); c.arc(10, -152 + bob, 7, 0, 7); c.stroke();
      c.fillStyle = '#e66'; c.beginPath(); c.arc(0, -136 + bob, 5, 0, Math.PI); c.fill();
    }
    c.fillStyle = '#000'; c.beginPath(); c.arc(-10, -152 + bob, 3, 0, 7); c.arc(10, -152 + bob, 3, 0, 7); c.fill();
  } else {
    const fur = who === 'rudolph' ? '#8b5a2b' : '#7a4f2a';
    c.fillStyle = '#3a2412'; c.fillRect(-26, -40, 12, 44); c.fillRect(14, -40, 12, 44);
    c.fillStyle = fur; c.beginPath(); c.ellipse(0, -80 + bob, 40, 56, 0, 0, 7); c.fill();
    c.fillStyle = '#e8cfa8'; c.beginPath(); c.ellipse(0, -70 + bob, 22, 36, 0, 0, 7); c.fill();
    if (who === 'blitzen') { c.fillStyle = '#2b6fd6'; c.fillRect(-30, -128 + bob, 60, 12); c.fillRect(14, -126 + bob, 12, 34); }
    c.save(); c.translate(32, -110 + bob); c.rotate(-1.2 + swing * 2.6); c.fillStyle = fur; c.fillRect(-8, 0, 16, 46); c.fillStyle = '#2b1a0e'; c.fillRect(-9, 42, 18, 10); c.restore();
    c.fillStyle = fur; c.beginPath(); c.ellipse(0, -150 + bob, 28, 32, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(0, -128 + bob, 20, 16, 0, 0, 7); c.fill();
    c.strokeStyle = '#c9a36a'; c.lineWidth = 6; c.lineCap = 'round';
    for (const sgn of [-1, 1]) { c.beginPath(); c.moveTo(sgn * 14, -176 + bob); c.lineTo(sgn * 30, -214 + bob); c.moveTo(sgn * 22, -196 + bob); c.lineTo(sgn * 42, -200 + bob); c.moveTo(sgn * 27, -207 + bob); c.lineTo(sgn * 22, -230 + bob); c.stroke(); }
    c.fillStyle = '#000'; c.beginPath(); c.arc(-11, -156 + bob, 4, 0, 7); c.arc(11, -156 + bob, 4, 0, 7); c.fill();
    if (who === 'rudolph') { const gl = c.createRadialGradient(0, -122 + bob, 2, 0, -122 + bob, 30); gl.addColorStop(0, 'rgba(255,40,40,0.9)'); gl.addColorStop(1, 'rgba(255,40,40,0)'); c.fillStyle = gl; c.beginPath(); c.arc(0, -122 + bob, 30, 0, 7); c.fill(); c.fillStyle = '#ff2020'; }
    else c.fillStyle = '#2b1a0e';
    c.beginPath(); c.arc(0, -122 + bob, 9, 0, 7); c.fill();
  }
  c.restore();
}

/* ---------------- Game state ---------------- */
const NAMES = { santa: 'Santa', mrs: 'Mrs. Claus', rudolph: 'Rudolph', blitzen: 'Blitzen' };
const ELF_KEYS = ['jingles', 'grumbles', 'twinkle', 'noodle'];
let M = null; // match
let S = { phase: 'title', t: 0, stance: 0, arc: 1, aim: 0, pow: 0, aimPhase: 0, powPhase: 0, lockedA: null, lockedP: null, swing: 0, flight: null, moon: null, busy: false, diff: difficulty(0), aGold: 0, gA: goldWidths().gA, gP: goldWidths().gP, curElf: 'jingles', lastIds: [], playerTosses: 0 };

function newMatch() {
  M = { claus: 0, deer: 0, round: 1, first: 'claus', throws: [], over: null, elfBag: [] };
  saveMatch();
}
function saveMatch() { if (M && !M.over) LS.set(K_MATCH, M); else LS.del(K_MATCH); }
function endName(round) { return round % 2 === 1 ? 'santa' : 'mrs'; }
function playerWho() { return endName(M.round); }
function deerWho() { return M.round % 2 === 1 ? 'rudolph' : 'blitzen'; }
function teamOfThrow(i) { const second = M.first === 'claus' ? 'deer' : 'claus'; return i % 2 === 0 ? M.first : second; }
function remaining(team) { return 4 - M.throws.filter(t => t.team === team).length; }
function nextElf() {
  if (!M.elfBag || !M.elfBag.length) { M.elfBag = ELF_KEYS.slice().sort(() => Math.random() - 0.5); }
  return M.elfBag.pop();
}

/* ---------------- Lines ---------------- */
let LINES = [];
function pickLine(filter, preferElf) {
  let pool = LINES.filter(filter);
  if (preferElf) { const own = pool.filter(l => l.elf === preferElf); if (own.length) pool = own; }
  if (!pool.length) return null;
  const fresh = pool.filter(l => !S.lastIds.includes(l.id)); if (fresh.length) pool = fresh;
  const l = pool[Math.floor(Math.random() * pool.length)];
  S.lastIds.push(l.id); if (S.lastIds.length > 8) S.lastIds.shift();
  return l;
}
function elfName(elf) { const m = Audio_.manifest; return (m && m.elves && m.elves[elf] && m.elves[elf].name) || elf; }
let capTimer = 0;
function showCaption(line, sx, sy) {
  if (!ccOn || !line) return;
  ui.capName.textContent = elfName(line.elf) + ':'; ui.capText.textContent = line.text;
  const cw = Math.min(560, W * 0.88);
  const x = Math.max(cw / 2 + 6, Math.min(W - cw / 2 - 6, sx == null ? W / 2 : sx));
  const y = Math.max(150, Math.min(H * 0.55, (sy == null ? H * 0.35 : sy) - 60));
  ui.caption.style.left = x + 'px'; ui.caption.style.top = y + 'px';
  ui.caption.classList.remove('hidden');
  clearTimeout(capTimer);
}
function hideCaption(delay) { clearTimeout(capTimer); capTimer = setTimeout(() => ui.caption.classList.add('hidden'), delay || 0); }
async function say(line, sx, sy) { if (!line) return; if (ccOn) showCaption(line, sx, sy); await Audio_.speak(line); hideCaption(300); }
let popTimer = 0;
function flashPop(text, kind, sx, sy) {
  ui.pop.textContent = text;
  ui.pop.className = kind || 'plus';
  ui.pop.style.left = (sx == null ? W / 2 : sx) + 'px';
  ui.pop.style.top = (sy == null ? H * 0.4 : sy) + 'px';
  clearTimeout(popTimer);
  popTimer = setTimeout(() => { ui.pop.classList.add('fade'); setTimeout(() => ui.pop.classList.add('hidden'), 280); }, 700 * TS);
}

/* ---------------- Turn flow ---------------- */
function elfIcons(team) {
  const r = M ? remaining(team) : 4;
  return Array.from({ length: 4 }, (_, i) => '<i class="elfico' + (i < r ? ' on' : '') + '"></i>').join('');
}
function updateHUD() {
  ui.sClaus.textContent = M ? M.claus : 0; ui.sDeer.textContent = M ? M.deer : 0;
  ui.eClaus.innerHTML = elfIcons('claus'); ui.eDeer.innerHTML = elfIcons('deer');
}
function currentTeam() { return teamOfThrow(M.throws.length); }

function startThrow() {
  if (!M || M.over) return;
  updateHUD();
  if (M.throws.length >= 8) { endRound(); return; }
  const team = currentTeam();
  S.curElf = nextElf();
  S.lockedA = null; S.lockedP = null; S.swing = 0; S.flight = null;
  const mx = Math.max(M.claus, M.deer); S.diff = difficulty(mx);
  if (team === 'claus') {
    S.stance = Math.round((Math.random() * 2.4 - 1.2) * 10) / 10;
    recomputeGold();
    S.aimPhase = Math.random() * 4; S.powPhase = Math.random() * 4;
    S.phase = 'aim';
    ui.turn.textContent = NAMES[playerWho()];
    ui.meters.classList.remove('hidden'); ui.pads.classList.remove('hidden');
    ui.aimWrap.className = 'meterwrap active'; ui.powWrap.className = 'meterwrap';
    hideGrades();
    const showHint = (S.playerTosses || 0) < 2;
    ui.hint.textContent = 'Tap on gold ×2';
    ui.hint.classList.toggle('hidden', !showHint);
    if (Math.random() < 0.3) { const l = pickLine(x => x.cat === 'pickup', S.curElf); if (l) say(l, W * 0.4, H * 0.6); }
  } else {
    S.phase = 'cpu'; S.cpuT = 0;
    ui.turn.textContent = NAMES[deerWho()];
    ui.meters.classList.add('hidden'); ui.pads.classList.add('hidden');
    hideGrades();
    if (Math.random() < 0.18) { const l = pickLine(x => x.cat === 'pickup', S.curElf); if (l) say(l, W * 0.4, H * 0.6); }
  }
  layoutMeters();
}
function recomputeGold() {
  S.aGold = G.A_GOLD;
  const w = goldWidths();
  S.gA = w.gA; S.gP = w.gP;
  S.diff = { speed: S.diff.speed, gA: w.gA, gP: w.gP };
  layoutMeters();
}
function layoutMeters() {
  const pct = (v) => ((v + 1) / 2 * 100);
  ui.aimGold.style.left = pct(S.aGold - S.gA) + '%'; ui.aimGold.style.width = (S.gA * 100) + '%';
  ui.powGold.style.left = pct(G.P_GOLD - S.gP) + '%'; ui.powGold.style.width = (S.gP * 100) + '%';
  ui.arcLbl.textContent = ARC_GLYPH[S.arc];
}
function hideGrades() { ui.aimGrade.classList.add('hidden'); ui.powGrade.classList.add('hidden'); }
function placeGrade(el, value, gold, g) {
  const label = gradeNeedle(value, gold, g);
  el.textContent = label;
  el.className = 'grade ' + (label === 'PERFECT' ? '' : label === 'CLOSE' ? 'close' : 'off');
  el.style.left = ((value + 1) / 2 * 100) + '%';
  el.classList.remove('hidden');
}
function tri(ph) { const f = ph - Math.floor(ph); return f < 0.5 ? -1 + 4 * f : 3 - 4 * f; }

function lock() {
  if (S.phase === 'aim') {
    S.lockedA = S.aim; Audio_.sfx(Math.abs(S.aim - S.aGold) <= S.gA ? 'gold' : 'lock');
    S.phase = 'power'; ui.aimWrap.className = 'meterwrap locked'; ui.powWrap.className = 'meterwrap active';
    placeGrade(ui.aimGrade, S.lockedA, S.aGold, S.gA);
  } else if (S.phase === 'power') {
    S.lockedP = S.pow; Audio_.sfx(Math.abs(S.pow - G.P_GOLD) <= S.gP ? 'gold' : 'lock');
    ui.powWrap.className = 'meterwrap locked'; ui.pads.classList.add('hidden');
    placeGrade(ui.powGrade, S.lockedP, G.P_GOLD, S.gP);
    S.playerTosses = (S.playerTosses || 0) + 1;
    launch('claus', S.lockedA, S.lockedP, S.stance, S.arc);
  }
}
function cpuThrow() {
  const who = deerWho();
  const skill = (who === 'rudolph' ? 0.40 : 0.36) + Math.min(0.08, M.deer * 0.003);
  const stance = Math.round((Math.random() * 2 - 1) * 10) / 10;
  const w = goldWidths();
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / 1.5; };
  const miss = (gold, g) => { const e = Math.max(g * 1.05, Math.abs(gauss() * 0.16) + g); return gold + (Math.random() < 0.5 ? -e : e); };
  const a = Math.random() < skill + 0.25 ? G.A_GOLD + (Math.random() - 0.5) * w.gA : miss(G.A_GOLD, w.gA);
  const p = Math.random() < skill ? G.P_GOLD + (Math.random() - 0.5) * w.gP : miss(G.P_GOLD, w.gP);
  S.aGold = G.A_GOLD; S.gA = w.gA; S.gP = w.gP;
  launch('deer', Math.max(-1, Math.min(1, a)), Math.max(-1, Math.min(1, p)), stance, Math.floor(Math.random() * 3));
}
function launch(team, a, p, stance, arc) {
  const res = resolveThrow({ a, p, stance, arc, aGold: S.aGold, pGold: G.P_GOLD, gA: S.gA, gP: S.gP });
  res.team = team; res.elf = S.curElf; res.arc = arc; res.stance = stance; res.who = team === 'claus' ? playerWho() : deerWho();
  S.flight = { res, t: 0, dur: 1.15 + arc * 0.15, apex: ARC_APEX[arc], phase: 'air' };
  S.phase = 'flight'; S.swing = 0.01;
  Audio_.sfx('whoosh');
  setTimeout(() => ui.meters.classList.add('hidden'), 350);
}
function flightPos(f, t) {
  const r = f.res; const u = Math.min(1, t);
  const x0 = r.stance * 0.3 - 1.2, z0 = 13, y0 = 2.6;
  const yEnd = r.result === 'snow' ? 0.1 : (onBoard(r.landX, r.landZ) ? surfaceY(r.landZ) + 0.05 : 0.1);
  const x = x0 + (r.landX - x0) * u, z = z0 + (r.landZ - z0) * u;
  const y = y0 + (yEnd - y0) * u + 4 * f.apex * u * (1 - u);
  return { x, y, z };
}
async function landed(f) {
  const r = f.res;
  Audio_.sfx(r.result === 'snow' ? (onBoard(r.landX, r.landZ) ? 'wood' : 'snow') : r.result === 'hole' && !r.slideIn ? 'hole' : 'wood');
  if (r.slideIn) setTimeout(() => Audio_.sfx('hole'), 380);
  if (r.offBack) setTimeout(() => Audio_.sfx('snow'), 420);
  M.throws.push({ team: r.team, result: r.result, x: r.x, z: r.z, elf: r.elf, cat: r.cat, who: r.who, inA: r.inA, inP: r.inP });
  saveMatch(); updateHUD();
  const sp = proj(r.x, r.result === 'snow' ? 0 : surfaceY(Math.min(28, Math.max(G.BOARD_FRONT, r.z))), r.z);
  const pop = r.result === 'hole' ? '+3' : r.result === 'wood' ? '+1' : 'MISS';
  flashPop(pop, r.result === 'snow' ? 'miss' : 'plus', sp.x, sp.y);
  await wait(280);
  let cat = r.cat;
  if (r.team === 'claus' && (!r.inA || !r.inP) && r.result !== 'hole' && r.result !== 'wood' && Math.random() < 0.45) cat = 'missgold';
  let filter = (l) => l.cat === cat;
  if (cat === 'wide') filter = (l) => l.cat === 'wide' && !(/left/i.test(l.text) && r.side === 'right') && !(/right/i.test(l.text) && r.side === 'left');
  const line = pickLine(filter, r.elf);
  if (line) await say(line, sp.x, sp.y);
  // heckle from an elf stuck on the board
  const nextIdx = M.throws.length;
  if (nextIdx < 8 && Math.random() < 0.42) await heckle(teamOfThrow(nextIdx) === 'claus' ? playerWho() : deerWho());
  S.flight = null;
  startThrow();
}
async function heckle(target) {
  const boardElves = M.throws.filter(t => t.result === 'wood');
  if (!boardElves.length) return;
  const isDeer = target === 'rudolph' || target === 'blitzen';
  const ok = (l) => (l.cat === 'heckle' || l.cat === 'moon') && (l.target === target || l.target === 'any' || (isDeer && l.target === 'reindeer')) && boardElves.some(b => b.elf === l.elf);
  const line = pickLine(ok);
  if (!line) return;
  const cands = boardElves.filter(b => b.elf === line.elf);
  const perf = cands[cands.length - 1];
  S.moon = { elf: perf, t: 0, moon: line.cat === 'moon' || Math.random() < 0.5 };
  if (S.moon.moon) Audio_.sfx('moon');
  const sp = proj(perf.x, surfaceY(perf.z), perf.z);
  await wait(250);
  await say(line, sp.x, sp.y);
  S.moon = null;
}
function wait(ms) { return new Promise(r => setTimeout(r, ms * TS)); }

function endRound() {
  S.phase = 'roundEnd';
  const c = M.throws.filter(t => t.team === 'claus').map(t => t.result), d = M.throws.filter(t => t.team === 'deer').map(t => t.result);
  const sc = scoreRound(c, d);
  M.claus += sc.toClaus; M.deer += sc.toDeer;
  const end = checkEnd(M.claus, M.deer);
  if (sc.toClaus) M.first = 'claus'; else if (sc.toDeer) M.first = 'deer';
  M.round += 1; M.throws = [];
  if (end) M.over = end;
  saveMatch(); updateHUD();
  const delta = sc.toClaus ? '+' + sc.toClaus : sc.toDeer ? '+' + sc.toDeer : 'WASH';
  showCard(`<button class="flashcard" id="contBtn"><div class="big">${delta}</div><div class="sub">${M.claus} – ${M.deer}</div></button>`);
  $('contBtn').onclick = () => { hideCard(); end ? gameOver() : startThrow(); };
}
async function gameOver() {
  const e = M.over; S.phase = 'over';
  if (e.winner === 'claus') { record.w++; if (e.skunk) record.skunksFor++; } else { record.l++; if (e.skunk) record.skunksAgainst++; }
  LS.set(K_REC, record); LS.del(K_MATCH);
  const win = e.winner === 'claus';
  Audio_.sfx(win ? 'jingle' : 'sad');
  const title = e.skunk ? (win ? 'SKUNK' : 'SKUNKED') : (win ? 'YOU WIN' : 'REINDEER WIN');
  showCard(`<h2>${title}</h2><p class="big">${M.claus} – ${M.deer}</p>
    <p class="small">${record.w} W – ${record.l} L</p>
    <button class="btn" id="againBtn">Play again</button> <button class="btn ghost" id="homeBtn">Title</button>`);
  $('againBtn').onclick = () => { hideCard(); newMatch(); startThrow(); };
  $('homeBtn').onclick = () => { titleScreen(); };
  const cat = win ? (e.skunk ? 'skunkwin' : 'win') : (e.skunk ? 'skunklose' : 'lose');
  await wait(600);
  await say(pickLine(l => l.cat === cat), W / 2, H * 0.3);
}

/* ---------------- Cards ---------------- */
function showCard(html) { ui.card.innerHTML = html; ui.overlay.classList.remove('hidden'); }
function hideCard() { ui.overlay.classList.add('hidden'); }
function helpText() {
  return `<h2>How to play</h2>
    <ul class="howto">
      <li>Tap or press <b>Space</b> once to lock <b>aim</b>, then again for <b>distance</b>. Catch the gold — that's the hole.</li>
      <li>The marker on the board follows the needles. Where they stop is where the elf lands.</li>
      <li>◀ ▶ shift stance. ▲ ▼ change the toss height (looks only; the needles still set the landing).</li>
      <li>Hole 3, wood 1, snow 0. Four each, only the difference scores. First to 21, win by 2. 11–0 is a skunk.</li>
      <li>Needles speed up as the score climbs. 🔊 sound, CC captions (off by default), C toggles captions, M toggles sound.</li>
    </ul>
    <button class="btn" id="helpClose">Close</button>`;
}
function titleScreen() {
  S.phase = 'title'; ui.meters.classList.add('hidden'); ui.pads.classList.add('hidden'); ui.turn.textContent = '';
  const saved = LS.get(K_MATCH, null);
  const canResume = saved && !saved.over && typeof saved.claus === 'number';
  showCard(`<h1>ELF CORNHOLE</h1>
    <p>${record.w} W – ${record.l} L</p>
    ${canResume ? `<button class="btn alt" id="resumeBtn">Resume ${saved.claus}–${saved.deer}</button>` : ''}
    <button class="btn" id="playBtn">${canResume ? 'New match' : 'Play'}</button>`);
  $('playBtn').onclick = () => { Audio_.unlock(); hideCard(); newMatch(); S.playerTosses = 0; intro(); };
  if (canResume) $('resumeBtn').onclick = () => { Audio_.unlock(); hideCard(); M = saved; M.throws = M.throws || []; S.playerTosses = 2; startThrow(); };
}
async function intro() {
  S.phase = 'intro'; updateHUD();
  await Audio_.loadManifest();
  const l = pickLine(x => x.cat === 'welcome');
  if (l) await say(l, W / 2, H * 0.35);
  startThrow();
}

/* ---------------- Input ---------------- */
function onAction() { Audio_.unlock(); if (S.phase === 'aim' || S.phase === 'power') lock(); }
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); onAction(); });
document.addEventListener('pointerdown', () => Audio_.unlock(), { capture: true });
function nudge(k) {
  if (S.phase !== 'aim' && S.phase !== 'power') return;
  if ((k === 'a' || k === 'd') && S.phase === 'aim') { S.stance = Math.max(-1.6, Math.min(1.6, Math.round((S.stance + (k === 'a' ? -0.2 : 0.2)) * 10) / 10)); recomputeGold(); }
  if (k === 'w' || k === 's') { S.arc = Math.max(0, Math.min(2, S.arc + (k === 'w' ? 1 : -1))); layoutMeters(); }
}
document.querySelectorAll('#pads button').forEach(b => b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); Audio_.unlock(); nudge(b.dataset.k); }));
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'spacebar' || k === 'enter') {
    e.preventDefault(); Audio_.unlock();
    if (!ui.overlay.classList.contains('hidden')) { const b = ui.card.querySelector('#contBtn, #againBtn, #resumeBtn, #playBtn, #helpClose'); if (b && !e.repeat) b.click(); return; }
    if (!e.repeat) onAction(); return;
  }
  if ('adws'.includes(k) && k.length === 1) { e.preventDefault(); nudge(k); }
  if (k === 'arrowleft') nudge('a'); if (k === 'arrowright') nudge('d'); if (k === 'arrowup') nudge('w'); if (k === 'arrowdown') nudge('s');
  if (k === 'm') toggleSound();
  if (k === 'c') { e.preventDefault(); toggleCC(); }
  if (k === '?' || k === 'h') { e.preventDefault(); showHelp(); }
});
function toggleSound() { Audio_.unlock(); Audio_.setOn(!Audio_.on); paintSound(); }
function paintSound() { ui.sound.textContent = Audio_.on ? '🔊' : '🔇'; ui.sound.classList.toggle('off', !Audio_.on); ui.sound.setAttribute('aria-label', Audio_.on ? 'Sound on' : 'Sound off'); }
function toggleCC() { ccOn = !ccOn; LS.set(K_CC, ccOn); paintCC(); if (!ccOn) ui.caption.classList.add('hidden'); }
function paintCC() {
  ui.cc.classList.toggle('off', !ccOn);
  ui.cc.setAttribute('aria-label', ccOn ? 'Captions on' : 'Captions off');
  ui.cc.setAttribute('aria-pressed', ccOn ? 'true' : 'false');
}
function showHelp() {
  Audio_.unlock();
  const back = S.phase;
  showCard(helpText());
  $('helpClose').onclick = () => { hideCard(); if (back === 'title' || back === 'over') titleScreen(); };
}
ui.sound.addEventListener('click', (e) => { e.stopPropagation(); toggleSound(); });
ui.cc.addEventListener('click', (e) => { e.stopPropagation(); toggleCC(); });
ui.help.addEventListener('click', (e) => { e.stopPropagation(); showHelp(); });
ui.menu.addEventListener('click', (e) => { e.stopPropagation(); if (S.phase === 'aim' || S.phase === 'power' || S.phase === 'title' || S.phase === 'over' || S.phase === 'cpu') titleScreen(); });

/* ---------------- Render loop ---------------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; S.t += dt;
  try { update(dt); render(); } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
function update(dt) {
  if (S.phase === 'aim') { S.aimPhase += dt * S.diff.speed; S.aim = tri(S.aimPhase); }
  if (S.phase === 'aim' || S.phase === 'power') { S.powPhase += dt * S.diff.speed * (S.phase === 'power' ? 1.15 : 0); }
  if (S.phase === 'power') S.pow = tri(S.powPhase);
  ui.aimNeedle.style.left = ((S.lockedA != null ? S.lockedA : S.aim) + 1) / 2 * 100 + '%';
  ui.powNeedle.style.left = ((S.lockedP != null ? S.lockedP : S.pow) + 1) / 2 * 100 + '%';
  if (S.phase === 'cpu') { S.cpuT += dt; if (S.cpuT > 1.3 && !S.busy) { S.busy = true; try { cpuThrow(); } finally { S.busy = false; } } }
  if (S.swing > 0 && S.swing < 1) S.swing = Math.min(1, S.swing + dt * 4);
  if (S.phase === 'flight' && S.flight) {
    const f = S.flight; f.t += dt / f.dur;
    if (f.t >= 1 && f.phase === 'air') { f.phase = 'down'; S.phase = 'landed'; landed(f).catch(e => { console.error(e); S.flight = null; startThrow(); }); }
  }
  if (S.flight && S.flight.phase === 'down') S.flight.slideT = Math.min(1, (S.flight.slideT || 0) + dt * 2.2);
  if (S.moon) S.moon.t += dt;
  for (const fl of flakes) { fl.y += fl.v * dt * 3; fl.x += Math.sin(S.t + fl.w) * 0.0008; if (fl.y > 1) { fl.y = -0.02; fl.x = Math.random(); } }
}
function render() {
  if (!sceneCanvas) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(sceneCanvas, 0, 0); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  for (const s of stars) { ctx.globalAlpha = 0.5 + 0.5 * Math.sin(S.t * 2 + s[3]); ctx.fillStyle = '#fff'; ctx.fillRect(s[0], s[1], s[2], s[2]); } ctx.globalAlpha = 1;
  const thrown = M ? M.throws : [];
  const flying = S.flight && S.flight.phase === 'air';
  drawBoard(ctx);
  // ghost target: aim slides it left-right on the hole; after lock, distance walks it down the lane
  if (M && (S.phase === 'aim' || S.phase === 'power')) {
    const a = S.lockedA != null ? S.lockedA : S.aim;
    const pn = S.phase === 'power' ? (S.lockedP != null ? S.lockedP : S.pow) : G.P_GOLD;
    const wld = needleToWorld(a, pn);
    const yMark = onBoard(wld.x, wld.z) ? surfaceY(wld.z) + 0.03 : 0.03;
    const pm = proj(wld.x, yMark, wld.z);
    const wouldHole = (S.phase === 'aim' && Math.abs(a - S.aGold) <= S.gA) || (S.phase === 'power' && Math.abs(a - S.aGold) <= S.gA && Math.abs(pn - G.P_GOLD) <= S.gP);
    ctx.save();
    ctx.strokeStyle = wouldHole ? 'rgba(255,216,74,0.95)' : 'rgba(255,255,255,0.85)';
    ctx.fillStyle = wouldHole ? 'rgba(255,216,74,0.28)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 4]);
    const rx = Math.max(7, pm.s * 0.28), ry = Math.max(3, pm.s * 0.11);
    ctx.beginPath(); ctx.ellipse(pm.x, pm.y, rx, ry, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(pm.x - rx, pm.y); ctx.lineTo(pm.x + rx, pm.y); ctx.moveTo(pm.x, pm.y - ry); ctx.lineTo(pm.x, pm.y + ry); ctx.stroke();
    ctx.restore();
  }
  const drawLanded = (t) => {
    if (t.result === 'hole') return;
    const x = t.x, z = t.z;
    const y = t.result === 'wood' ? surfaceY(Math.min(G.BOARD_BACK, Math.max(G.BOARD_FRONT, z))) : 0;
    const p = proj(x, y, z);
    if (S.moon && S.moon.elf === t) {
      const jump = Math.abs(Math.sin(S.moon.t * 7)) * p.s * 0.55 * Math.max(0, 1 - S.moon.t / 1.4);
      drawElf(ctx, p.x, p.y - jump, p.s * 0.85, 0, t.elf, S.moon.moon && S.moon.t > 0.4 ? 'moon' : 'stand', S.t);
      return;
    }
    const rot = (t.team === 'claus' ? 1 : -1) * (Math.PI / 2 - 0.15) + (t.z * 3 % 1 - 0.5) * 0.4;
    ctx.save(); ctx.globalAlpha = t.result === 'snow' ? 0.9 : 1;
    drawElf(ctx, p.x, p.y - p.s * 0.04, p.s * 0.95, rot, t.elf, 'lie', S.t);
    ctx.restore();
  };
  // hole badges: show count of elves in hole as feet sticking out
  const inHole = thrown.filter(t => t.result === 'hole');
  if (inHole.length) {
    const hp = proj(0, surfaceY(G.HOLE_Z), G.HOLE_Z);
    inHole.forEach((t, i) => { ctx.save(); ctx.translate(hp.x + (i - (inHole.length - 1) / 2) * hp.s * 0.12, hp.y - hp.s * 0.02); ctx.rotate(Math.sin(S.t * 6 + i) * 0.25); ctx.fillStyle = '#2b1a0e'; ctx.beginPath(); ctx.ellipse(0, -hp.s * 0.1, hp.s * 0.05, hp.s * 0.09, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#d62828'; ctx.fillRect(-hp.s * 0.02, -hp.s * 0.05, hp.s * 0.04, hp.s * 0.06); ctx.restore(); });
  }
  thrown.slice().sort((a, b) => b.z - a.z).forEach(drawLanded);
  // thrower in foreground
  const throwing = M && (S.phase === 'aim' || S.phase === 'power' || S.phase === 'cpu' || S.phase === 'flight' || S.phase === 'landed');
  if (M && S.phase !== 'title') {
    const team = S.flight ? S.flight.res.team : (M.throws.length < 8 ? currentTeam() : 'claus');
    const who = team === 'claus' ? playerWho() : deerWho();
    const other = team === 'claus' ? deerWho() : playerWho();
    const sc = Math.min(H / 520, W / 560) * 0.85;
    const stance = S.flight ? S.flight.res.stance : (team === 'claus' ? S.stance : 0);
    drawThrower(ctx, other, W * 0.86, H + 10, sc * 0.75, 0, S.t + 1);
    const tx = W * 0.24 + stance * W * 0.04;
    drawThrower(ctx, who, tx, H + 14, sc, throwing ? S.swing : 0, S.t);
    if (S.phase === 'aim' || S.phase === 'power' || S.phase === 'cpu') {
      // elf in hand
      drawElf(ctx, tx + 64 * sc, H - 60 * sc, 90 * sc, -0.6, S.curElf, 'fly', S.t * 0.2);

    }
  }
  // flying elf
  if (flying) {
    const f = S.flight; const pos = flightPos(f, f.t); const p = proj(pos.x, pos.y, pos.z);
    const fsc = Math.min(H / 520, W / 560) * 0.85; const hand = { x: W * 0.24 + f.res.stance * W * 0.04 + 64 * fsc, y: H - 60 * fsc };
    const k = Math.min(1, f.t / 0.35), e = k * k * (3 - 2 * k);
    const sx = hand.x + (p.x - hand.x) * e, sy = hand.y + (p.y - hand.y) * e;
    const size = (1 - e) * 90 * Math.min(H / 520, W / 560) + e * p.s * 0.5;
    // shadow on ground
    const gp = proj(pos.x, 0, pos.z); ctx.fillStyle = 'rgba(30,50,90,0.25)'; ctx.beginPath(); ctx.ellipse(gp.x, gp.y, gp.s * 0.3 * e + 2, gp.s * 0.08 * e + 1, 0, 0, 7); ctx.fill();
    drawElf(ctx, sx, sy, size, f.t * 12, f.res.elf, 'fly', S.t);
  }
  // snow
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const fl of flakes) { ctx.beginPath(); ctx.arc(fl.x * W, fl.y * H, fl.r, 0, 7); ctx.fill(); }
}

/* ---------------- Boot ---------------- */
window.addEventListener('error', (e) => console.error('ElfCornhole error', e.message));
window.addEventListener('unhandledrejection', (e) => console.error('ElfCornhole rejection', e.reason));
resize(); paintSound(); paintCC(); updateHUD(); loadSprites();
Audio_.loadManifest().then(m => { LINES = m.lines || []; });
titleScreen();
requestAnimationFrame(frame);
window.__elf = { S: () => S, M: () => M, lock, nudge, Audio: Audio_, startThrow, newMatch, endRound, checkEnd, setMatch: (m) => { M = m; }, SPR, cc: () => ccOn, setCC: (v) => { ccOn = !!v; LS.set(K_CC, ccOn); paintCC(); } };
})();
