// ============================================================================
// 1. WEBGL CONTEXT & DETERMINISTIC MATH UTILITIES
// ============================================================================
const TAU = Math.PI * 2;
const cv = document.getElementById('gl');
const gl = cv.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true })
  || cv.getContext('experimental-webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
if (!gl) {
  document.body.innerHTML = '<div style="display:flex;height:100vh;align-items:center;justify-content:center;color:#fff;font-family:Tahoma,sans-serif;text-align:center;padding:24px;direction:rtl;">مرورگر یا دستگاه شما از WebGL پشتیبانی نمی‌کند. لطفاً با Chrome، Safari یا Firefox به‌روز باز کنید.</div>';
  throw new Error('WebGL unavailable');
}

let _s = 20261110;
function seedRng(s = 20261110) { _s = s >>> 0; }
function rand() { _s = (_s * 1664525 + 1013904223) >>> 0; return _s / 4294967296; }
const rnd = (a, b) => a + rand() * (b - a);
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const LIGHT_KEY = norm([-0.36, 0.64, 0.70]);
const LIGHT_RIM = norm([0.46, 0.34, -0.82]);

// Vertex layout: pos(3) + col(3) + vec(3) + seed(1) + flag(1) = 11 floats (44 bytes)
let PTS = [], GLOW = [], AMBIENT = [], HAIR = [], FIL = [], CONN = [], surfSamples = [];
function clearBuffers() {
  PTS = []; GLOW = []; AMBIENT = []; HAIR = []; FIL = []; CONN = []; surfSamples = [];
}
function put(arr, p, c, v, seed, flag) {
  arr.push(p[0], p[1], p[2], c[0], c[1], c[2], v[0], v[1], v[2], seed, flag);
}

function frame(center, axis) {
  const Z = norm(axis);
  let X = cross([0, 1, 0], Z);
  if (Math.hypot(X[0], X[1], X[2]) < 1e-3) X = [1, 0, 0];
  X = norm(X);
  const Y = cross(Z, X);
  return {
    pt: p => [
      center[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      center[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      center[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]
    ],
    dir: p => [
      X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]
    ]
  };
}

const bz = (a, c, b, t) => {
  const m = 1 - t;
  return [
    m * m * a[0] + 2 * m * t * c[0] + t * t * b[0],
    m * m * a[1] + 2 * m * t * c[1] + t * t * b[1],
    m * m * a[2] + 2 * m * t * c[2] + t * t * b[2]
  ];
};
const bzTan = (a, c, b, t) => norm([
  2 * (1 - t) * (c[0] - a[0]) + 2 * t * (b[0] - c[0]),
  2 * (1 - t) * (c[1] - a[1]) + 2 * t * (b[1] - c[1]),
  2 * (1 - t) * (c[2] - a[2]) + 2 * t * (b[2] - c[2])
]);

// ============================================================================
// 2. MUSEUM-GRADE LIGHTING, AMBIENT MOTES & TANGENT-ALIGNED BOTANICAL HELPERS
// ============================================================================
function shadeBotanical(baseCol, n, u, sssCol = null, boost = 1.0, aoDeep = 0.50) {
  const diff = Math.max(0, dot(n, LIGHT_KEY));
  const back = Math.max(0, dot(n, LIGHT_RIM));
  const fresnel = Math.pow(1.0 - Math.min(1.0, Math.abs(n[2])), 2.2);
  const ao = aoDeep + (1.0 - aoDeep) * smooth(0.0, 0.38, u);
  const tone = (0.34 + 0.78 * diff) * ao * boost;
  let r = baseCol[0] * tone;
  let g = baseCol[1] * tone;
  let b = baseCol[2] * tone;
  if (sssCol) {
    const glow = (0.14 * back + 0.25 * fresnel) * (0.42 + 0.58 * smooth(0.18, 0.92, u));
    r += sssCol[0] * glow;
    g += sssCol[1] * glow;
    b += sssCol[2] * glow;
  } else {
    const rim = 0.14 * fresnel + 0.10 * back;
    r += baseCol[0] * rim;
    g += baseCol[1] * rim;
    b += baseCol[2] * rim;
  }
  const j = rnd(0.92, 1.10);
  return [clamp(r * j), clamp(g * j), clamp(b * j)];
}

// Restrained museum-grade floating pollen/light motes around the specimen
function addAmbientMotes(tint, count = 210) {
  for (let i = 0; i < count; i++) {
    const th = rnd(0, TAU);
    const rad = rnd(0.75, 2.55);
    const y = rnd(-2.25, 1.75);
    const z = rnd(-1.4, 0.85);
    const p = [Math.cos(th) * rad, y, Math.sin(th) * rad * 0.45 + z * 0.5];
    const b = rnd(0.32, 0.92);
    const c = mix3(tint, [1.0, 0.96, 0.88], rand() * 0.42).map(x => x * b);
    put(AMBIENT, p, c, [rnd(-0.08, 0.08), rnd(0.04, 0.14), rnd(-0.05, 0.05)], rand(), rand());
  }
}

// Cylindrical quadratic Bezier stem oriented strictly perpendicular to curve tangent
function addStem(a, ctrl, b, rad, nPts = 2800, darkCol = [0.09, 0.24, 0.08], liteCol = [0.28, 0.50, 0.18], taper = 0.0, fuzz = 0) {
  for (let i = 0; i < nPts; i++) {
    const t = rand();
    const c = bz(a, ctrl, b, t);
    const T = bzTan(a, ctrl, b, t);
    let U = cross([0, 0, 1], T);
    if (Math.hypot(U[0], U[1], U[2]) < 0.05) U = cross([1, 0, 0], T);
    U = norm(U);
    const V = cross(T, U);
    const th = rnd(0, TAU);
    const rHere = rad * (1.0 + taper * t);
    const nx = Math.cos(th) * U[0] + Math.sin(th) * V[0];
    const ny = Math.cos(th) * U[1] + Math.sin(th) * V[1];
    const nz = Math.cos(th) * U[2] + Math.sin(th) * V[2];
    const p = [c[0] + nx * rHere, c[1] + ny * rHere, c[2] + nz * rHere];
    const n = [nx, ny, nz];
    const col = shadeBotanical(mix3(darkCol, liteCol, 0.22 + 0.78 * Math.max(0, dot(n, LIGHT_KEY))), n, 0.70, null, 1.06, 0.62);
    put(PTS, p, col, [0, 0, 0], rand(), 0);
    if (fuzz > 0 && rand() < fuzz) {
      const sd = rand();
      const fv = [nx * 0.035, ny * 0.035, nz * 0.035];
      put(HAIR, p, liteCol, fv, sd, 0);
      put(HAIR, p, [0.85, 0.90, 0.78], fv, sd, 1);
    }
    if (i % 60 === 0) surfSamples.push(p);
  }
}

// Whisper-soft organic botanical constellation threads
function addConnections(count = 680, tint = [1.0, 0.94, 0.90]) {
  if (surfSamples.length < 4) return;
  let made = 0, guard = 0;
  while (made < count && guard++ < count * 18) {
    const a = surfSamples[(rand() * surfSamples.length) | 0];
    const b = surfSamples[(rand() * surfSamples.length) | 0];
    const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.14 || dist > 0.68) continue;
    if (Math.abs(dy) < dist * 0.14 && rand() < 0.72) continue;
    const zBack = Math.min(a[2], b[2]) - rnd(0.08, 0.26);
    const g = rnd(0.24, 0.62) * (1.0 - dist * 0.58);
    const col = [g * tint[0], g * tint[1], g * tint[2]];
    put(CONN, [a[0], a[1], zBack], col, [0, 0, 0], rand(), 0);
    put(CONN, [b[0], b[1], zBack], col, [0, 0, 0], rand(), 0);
    made++;
  }
}

function petalSurface(o) {
  const N = 128, R = new Float32Array(N + 1), Zt = new Float32Array(N + 1), PH = new Float32Array(N + 1);
  let r = (o.r0 ?? 0.03) * o.L, z = 0;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const ph = o.phi0 + o.a1 * u + o.a2 * u * u * u;
    R[i] = r; Zt[i] = z; PH[i] = ph;
    r += Math.sin(ph) * o.L / N;
    z += Math.cos(ph) * o.L / N;
  }
  const ca = Math.cos(o.az), sa = Math.sin(o.az);
  const p1 = o.wp1 ?? 0.78, p2 = o.wp2 ?? 0.72;
  const notch = o.notch ?? 0.0;
  const width = u => o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), p1)), p2);

  function pos(u, v) {
    const uc = clamp(u, 0, 1);
    const uEff = notch > 0 ? uc * (1.0 - notch * Math.exp(-(v * v) / 0.045) * smooth(0.72, 1.0, uc)) : uc;
    const f = uEff * N, i = Math.min(N - 1, f | 0), t = f - i;
    const rr = R[i] + (R[i + 1] - R[i]) * t, zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t, ph = PH[i] + (PH[i + 1] - PH[i]) * t;
    const w = width(uc);
    const nr = -Math.cos(ph), nz = Math.sin(ph);
    const tw = o.tw * uc, ct = Math.cos(tw), st = Math.sin(tw);
    const off = w * (-o.k * v * v
      + o.ruf * Math.sin(uc * o.fr + o.ph + v * 1.35) * v * v * smooth(0.14, 0.58, uc)
      + o.ruf * 0.42 * Math.sin(uc * o.fr * 2.15 + o.ph * 2.0 - v * 2.1) * Math.abs(v) * v * v * uc
      - (o.keel ?? 0.08) * Math.exp(-(v * v) / 0.024));
    const sv = v * w;
    const sideAmt = sv * ct - off * st, nAmt = sv * st + off * ct;
    const rad = rr + nr * nAmt, zloc = zz + nz * nAmt, tang = sideAmt + o.bend * uc * uc * o.L;
    return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
  }
  function inner(u) {
    const i = Math.round(clamp(u, 0, 1) * N), ph = PH[i];
    return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
  }
  return { pos, width, inner };
}

let LP = [];
function addLeaf(origin, axis, az, L, wRatio = 0.14, dCol = [0.08, 0.24, 0.08], lCol = [0.30, 0.54, 0.20], nPts = 1350, opts = {}) {
  const fr = frame(origin, axis);
  const o = {
    L, W: L * wRatio, az,
    phi0: LP[0] ?? opts.phi0 ?? rnd(0.85, 1.25),
    a1: LP[1] ?? opts.a1 ?? rnd(0.25, 0.65),
    a2: LP[2] ?? opts.a2 ?? rnd(0.0, 0.42),
    tw: opts.tw ?? rnd(-0.32, 0.32),
    bend: opts.bend ?? rnd(-0.09, 0.09),
    k: opts.k ?? 0.42,
    ruf: opts.ruf ?? 0.04,
    fr: opts.fr ?? 9,
    ph: rnd(0, TAU),
    wp1: opts.wp1 ?? 0.72,
    wp2: opts.wp2 ?? 0.68,
    keel: opts.keel ?? 0.14
  };
  const S = petalSurface(o);
  const serrate = opts.serrate ?? 0;
  const midCol = opts.midCol ?? mix3(lCol, [0.74, 0.88, 0.64], 0.38);

  for (let i = 0; i < nPts; i++) {
    const u = Math.pow(rand(), 0.88);
    let v = rnd(-1, 1);
    if (serrate > 0 && Math.abs(v) > 0.72) {
      v *= 0.88 + serrate * (0.5 + 0.5 * Math.sin(u * 40.0));
    }
    const av = Math.abs(v);
    const P = S.pos(u, v), e = 0.005;
    const Pu = S.pos(u + e, v), Pv = S.pos(u, v + e);
    let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
    const ni = S.inner(u);
    if (dot(nl, ni) < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
    const W = fr.pt(P);

    const veinLat = Math.pow(0.5 + 0.5 * Math.cos((u * 14.0 - av * 2.8) * Math.PI), 10.0) * smooth(0.08, 0.9, u);
    let c = mix3(dCol, lCol, 0.22 + 0.54 * u * (0.42 + 0.58 * rand()));
    c = mix3(c, midCol, Math.max(Math.exp(-(v * v) / 0.004) * 0.76, veinLat * 0.30));
    if (opts.edgeTint) c = mix3(c, opts.edgeTint, smooth(0.84, 1.0, av) * 0.55);

    const shaded = shadeBotanical(c, n, u, [lCol[0] * 0.5, lCol[1] * 0.62, lCol[2] * 0.3], 1.02, 0.58);
    put(PTS, W, shaded, [0, 0, 0], rand(), 0);
    if (i % 34 === 0) surfSamples.push(W);
  }
}

const lf = (o, a, az, L, w = 0.14, n = 850, d, l, p = [], opts = {}) => {
  LP = p;
  addLeaf(o, a, az, L, w, d, l, n, opts);
  LP = [];
};

function blob(p, r, c, n = 90, sy = 1, sx = 1, sz = 1, glow = false) {
  for (let i = 0; i < n; i++) {
    const u = rnd(-1, 1), th = rnd(0, TAU), s = Math.sqrt(1 - u * u);
    const x = s * Math.cos(th), z = s * Math.sin(th);
    const nVec = norm([x, u, z]);
    const col = shadeBotanical(c, nVec, 0.74, c, 1.12, 0.62);
    const pos = [p[0] + x * r * sx, p[1] + u * r * sy, p[2] + z * r * sz];
    put(PTS, pos, col, [0, 0, 0], rand(), 0);
    if (glow && i % 6 === 0) put(GLOW, pos, col, [0, 0, 0], rand(), 0);
  }
}

function tep(f, o) {
  const z0 = o.az0 ?? rnd(0, TAU);
  const sss = o.sss ?? null;
  for (let i = 0; i < o.n; i++) {
    const p = Object.assign({
      L: o.L, W: o.W,
      az: z0 + i * TAU / o.n + rnd(-0.04, 0.04),
      phi0: 1, a1: 0.4, a2: 0.3,
      tw: rnd(-0.16, 0.16), bend: rnd(-0.05, 0.05),
      k: 0.3, ruf: 0.08, fr: 12, ph: rnd(0, TAU), keel: 0.05
    }, o.par ? o.par(i) : {});
    const S = petalSurface(p);
    for (let j = 0; j < o.pts; j++) {
      const u = Math.pow(rand(), 0.84);
      let v = rnd(-1, 1);
      if (rand() < 0.25) v = Math.sign(v) * Math.pow(Math.abs(v), 0.42);
      const av = Math.abs(v);
      const P = S.pos(u, v), e = 0.004;
      const Pu = S.pos(u + e, v), Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (dot(nl, ni) < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = f.dir(nl);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
      const c = o.col(u, v, av, i);
      const W = f.pt(P);
      const rim = Math.max(smooth(0.80, 1.0, u), smooth(0.82, 1.0, av) * 0.78);
      const col = shadeBotanical(c, n, u, sss || c, o.boost ?? 1.06, o.aoDeep ?? 0.50);
      put(PTS, W, col, [0, 0, 0], rand(), 0);
      if (rim > 0.65 && rand() < (o.glowRate ?? 0.055)) {
        put(GLOW, W, col.map(x => Math.min(1, x * 1.15)), [0, 0, 0], rand(), 0);
      }
      if (j % 32 === 0) surfSamples.push(W);
    }
    const hn = Math.min(o.hn ?? 20, 30);
    for (let j = 0; j < hn; j++) {
      const u = 0.34 + 0.64 * Math.pow(rand(), 0.78), v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v), Q = S.pos(Math.min(1.01, u + 0.028), v * 1.08);
      const d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      const V = f.dir(d).map(x => x * p.L * rnd(0.02, 0.042));
      const s = rand(), W = f.pt(P);
      put(HAIR, W, o.hair[0], V, s, 0);
      put(HAIR, W, o.hair[1], V, s, 1);
    }
  }
}

function stam(f, n, len, sp, c0, c1, ca, dr = 0, antherSize = 0.036, antherStretch = 1.0) {
  const b = rnd(0, TAU);
  for (let i = 0; i < n; i++) {
    const a = b + i * TAU / n + rnd(-0.14, 0.14);
    const l = len * rnd(0.84, 1.08);
    const at = t => [Math.cos(a) * sp * l * t * t, Math.sin(a) * sp * l * t * t, l * (t - dr * t * t)];
    const sd = rand();
    for (let s = 0; s < 14; s++) {
      const t0 = s / 14, t1 = (s + 1) / 14;
      put(FIL, f.pt(at(t0)), mix3(c0, c1, t0), [0, 0, 0], sd, t0 * 0.2);
      put(FIL, f.pt(at(t1)), mix3(c0, c1, t1), [0, 0, 0], sd, t1 * 0.2);
    }
    if (ca) {
      blob(f.pt(at(1)), antherSize * len + 0.008, ca, 26, antherStretch, 1.0, 0.72, true);
    }
  }
}

function pinn(p, d, len, n, w = 0.36, dCol = [0.08, 0.24, 0.08], lCol = [0.28, 0.52, 0.18], opts = {}) {
  d = norm(d);
  const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = norm(cross(d, up));
  const e = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
  addStem(p, [p[0] + d[0] * len * 0.5, p[1] + d[1] * len * 0.5 + 0.025, p[2] + d[2] * len * 0.5], e, 0.006, 120, dCol, lCol);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.42) / (n + 0.32);
    const q = [p[0] + d[0] * len * t, p[1] + d[1] * len * t, p[2] + d[2] * len * t];
    const ll = len * 0.38 * (1 - 0.26 * t);
    const lDir1 = norm([side[0] * 0.88 + d[0] * 0.44, side[1] * 0.88 + d[1] * 0.44 + 0.14, side[2] * 0.88 + d[2] * 0.44 + 0.18]);
    const lDir2 = norm([-side[0] * 0.88 + d[0] * 0.44, -side[1] * 0.88 + d[1] * 0.44 + 0.14, -side[2] * 0.88 + d[2] * 0.44 + 0.18]);
    lf(q, lDir1, 0, ll, w, 300, dCol, lCol, [1.34, 0.14, 0.10], opts);
    lf(q, lDir2, 0, ll, w, 300, dCol, lCol, [1.34, 0.14, 0.10], opts);
  }
  lf(e, norm([d[0], d[1] + 0.14, d[2] + 0.14]), 0, len * 0.42, w, 340, dCol, lCol, [1.34, 0.18, 0.10], opts);
}

function addRose(center, axis, L, opts = {}) {
  const fr = frame(center, axis);
  const nPetals = opts.petals || 32;
  const baseAz = opts.az0 ?? rnd(0, TAU);
  const goldenAngle = 2.3999632;
  const pal = opts.pal || {
    heart: [0.68, 0.08, 0.30],
    mid:   [0.95, 0.44, 0.68],
    rim:   [1.00, 0.88, 0.94],
    dark:  [0.28, 0.02, 0.12]
  };

  for (let i = 0; i < 650; i++) {
    const s = rand(), th = rnd(0, TAU);
    const rad = (0.04 + 0.10 * Math.sin(Math.PI * Math.pow(s, 0.68))) * L;
    const n = fr.dir([Math.cos(th), Math.sin(th), -0.35]);
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), (s - 1.0) * 0.18 * L]);
    put(PTS, p, shadeBotanical(mix3([0.10, 0.28, 0.09], [0.28, 0.52, 0.18], s), n, s), [0, 0, 0], rand(), 0);
  }
  for (let s = 0; s < 5; s++) {
    const saz = baseAz + (s * TAU) / 5;
    lf(fr.pt([0, 0, -0.02 * L]), fr.dir([Math.cos(saz) * 0.55, Math.sin(saz) * 0.55, -0.85]), saz, L * 0.48, 0.18, 420, [0.10, 0.28, 0.09], [0.28, 0.52, 0.18], [1.1, 0.35, 0.25]);
  }
  for (let k = 0; k < 420; k++) {
    const th = rnd(0, TAU), r = 0.10 * L * Math.sqrt(rand()), z = (0.08 + 0.13 * rand()) * L;
    const p = fr.pt([r * Math.cos(th), r * Math.sin(th), z]);
    const c = rand() < 0.68 ? [1.0, 0.84, 0.24] : [0.94, 0.52, 0.10];
    put(PTS, p, c, [0, 0, 0], rand(), 0);
    if (k % 8 === 0) put(GLOW, p, [1.0, 0.88, 0.35], [0, 0, 0], rand(), 0);
  }

  for (let idx = 0; idx < nPetals; idx++) {
    const t = idx / (nPetals - 1);
    const az = baseAz + idx * goldenAngle;
    const pL = L * (0.42 + 0.62 * Math.pow(t, 0.72));
    const pW = pL * (0.66 + 0.30 * t);
    const o = {
      L: pL, W: pW, az,
      r0: 0.028 + 0.13 * t,
      wp1: 0.50, wp2: 0.46,
      phi0: 0.12 + 0.98 * Math.pow(t, 1.12),
      a1: 0.26 + 0.50 * t,
      a2: -0.08 + 1.24 * Math.pow(t, 1.45),
      tw: rnd(-0.18, 0.18),
      bend: rnd(-0.07, 0.07),
      k: 0.45 - 0.17 * t,
      ruf: 0.06 + 0.10 * t,
      fr: rnd(10, 15),
      ph: rnd(0, TAU),
      keel: 0.02
    };
    const S = petalSurface(o);
    const nPts = (1800 + 1600 * t) | 0;
    for (let i = 0; i < nPts; i++) {
      const u = Math.pow(rand(), 0.84);
      let v = rnd(-1, 1);
      if (rand() < 0.22) v = Math.sign(v) * Math.pow(Math.abs(v), 0.44);
      const av = Math.abs(v);
      const P = S.pos(u, v), e = 0.004;
      const Pu = S.pos(u + e, v), Pv = S.pos(u, v + e);
      let nl = norm(cross([Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]], [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]));
      const ni = S.inner(u);
      if (dot(nl, ni) < 0) nl = [-nl[0], -nl[1], -nl[2]];
      let n = fr.dir(nl);
      if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
      const W = fr.pt(P);

      const vein = 0.5 + 0.5 * Math.cos(v * 20.0);
      let c = mix3(pal.heart, pal.mid, smooth(0.08, 0.72, u) * (0.40 + 0.60 * t));
      c = mix3(c, pal.dark, (1.0 - t) * (1.0 - smooth(0.30, 0.90, u)) * 0.68);
      c = mix3(c, pal.heart, vein * 0.14 * (1.0 - u));
      const rimMask = Math.max(smooth(0.75, 1.0, u), smooth(0.79, 1.0, av) * 0.80);
      c = mix3(c, pal.rim, rimMask * (0.46 + 0.50 * t));

      const shaded = shadeBotanical(c, n, u, pal.rim, 1.08, 0.46);
      put(PTS, W, shaded, [0, 0, 0], rand(), 0);
      if (rimMask > 0.66 && rand() < 0.055) put(GLOW, W, pal.rim, [0, 0, 0], rand(), 0);
      if (i % 38 === 0) surfSamples.push(W);
    }
  }
}

// ============================================================================
// 3. ALL 12 NATIVE IRANIAN FLOWERS (HIGH-PRECISION BOTANICAL EDITIONS)
// ============================================================================

// 1. لاله واژگون · Fritillaria imperialis
function addFritCrown(c, a, L) {
  const b0 = rnd(0, TAU);
  for (let i = 0; i < 6; i++) {
    const az = b0 + i * TAU / 6 + rnd(-0.04, 0.04);
    const dx = Math.cos(az), dz = Math.sin(az);
    const pedTip = [c[0] + dx * 0.46 * L, c[1] - 0.05 * L, c[2] + dz * 0.46 * L];
    const pedCtrl = [c[0] + dx * 0.30 * L, c[1] + 0.30 * L, c[2] + dz * 0.30 * L];
    addStem(c, pedCtrl, pedTip, 0.011 * L, 260, [0.16, 0.28, 0.09], [0.34, 0.50, 0.16]);
    const f = frame(pedTip, [dx * 0.18, -1.0, dz * 0.18]);
    tep(f, {
      n: 6, L: 0.84 * L, W: 0.22 * L, pts: 1120,
      par: j => ({
        r0: 0.06, phi0: 0.86, a1: -1.78, a2: 1.88,
        k: 0.38, ruf: 0.03, wp1: 0.58, wp2: 0.50,
        W: 0.22 * L * (j % 2 ? 1.0 : 0.90)
      }),
      col: (u, v) => {
        const base = mix3([1.0, 0.56, 0.06], [0.92, 0.20, 0.02], smooth(0.06, 0.72, u));
        // Iconic dark mahogany checkered/reticulated throat veins
        const grid = (0.5 + 0.5 * Math.cos(v * 26.0)) * (0.5 + 0.5 * Math.cos(u * 28.0));
        const vein = (0.5 + 0.5 * Math.cos(v * 22.0)) * 0.38;
        let q = mix3(base, [0.38, 0.04, 0.02], (grid * 0.42 + vein * 0.30) * smooth(0.10, 0.92, u));
        return mix3(q, [1.0, 0.90, 0.48], smooth(0.86, 1.0, u) * 0.46);
      },
      sss: [1.0, 0.46, 0.10],
      hair: [[1.0, 0.58, 0.2], [1.0, 0.9, 0.5]],
      hn: 10,
      aoDeep: 0.44
    });
    stam(f, 6, 0.90 * L, 0.075, [0.98, 0.95, 0.72], [1.0, 0.96, 0.84], [0.96, 0.78, 0.16], 0.0, 0.040, 1.6);
    // Glossy cream-gold nectar beads inside bell base
    for (let p = 0; p < 6; p++) {
      const pa = b0 + p * TAU / 6;
      blob(f.pt([0.07 * L * Math.cos(pa), 0.07 * L * Math.sin(pa), 0.13 * L]), 0.021 * L, [1.0, 0.98, 0.88], 10, 1, 1, 1, true);
    }
  }
  // Lush upright pineapple-like tuft crown of vibrant glossy emerald leaves
  for (let i = 0; i < 20; i++) {
    const tier = i / 20;
    const az = i * 2.3999632;
    const spread = 0.20 + 0.54 * (1.0 - tier);
    const len = L * (0.64 + 0.36 * (1.0 - tier));
    lf([c[0], c[1] + 0.06 * L + tier * 0.14 * L, c[2]],
       [Math.cos(az) * spread, 1.0, Math.sin(az) * spread],
       az, len, 0.125, 520,
       [0.08, 0.28, 0.08], [0.32, 0.62, 0.20],
       [0.50, 0.44, 0.22], { keel: 0.16 });
  }
}

function buildFrit() {
  // Asymmetric graceful swaying heights instead of rigid parallel soldiers
  const plants = [
    { x: -0.04, y: 0.84, L: 1.04, rx: 0.00, cx: 0.16 },
    { x: -1.16, y: 0.10, L: 0.84, rx: -0.34, cx: -0.92 },
    { x: 1.14,  y: -0.18, L: 0.80, rx: 0.32, cx: 0.94 }
  ];
  for (const p of plants) {
    const root = [p.rx, -2.55, 0.02];
    const ctrl = [p.cx, (p.y - 2.55) * 0.48, 0.10];
    addStem([p.x, p.y, 0.1], ctrl, root, 0.036 * p.L, 3000, [0.13, 0.28, 0.09], [0.32, 0.54, 0.18]);
    addFritCrown([p.x, p.y, 0.1], [0, 1, 0], p.L);
    for (let j = 0; j < 4; j++) {
      const t = 0.36 + j * 0.15;
      const base = bz([p.x, p.y, 0.1], ctrl, root, t);
      for (let k = 0; k < 4; k++) {
        const az = k * TAU / 4 + j * 0.82;
        lf(base, [Math.cos(az) * 0.84, 0.50, Math.sin(az) * 0.84], az, 0.88 * p.L * (1.0 - 0.1 * j), 0.13, 420,
           [0.08, 0.25, 0.08], [0.30, 0.56, 0.18], [0.64, 0.52, 0.28]);
      }
    }
  }
  addConnections(560, [1.0, 0.62, 0.32]);
  addAmbientMotes([1.0, 0.64, 0.26]);
}

// 2. سوسن چلچراغ · Lilium ledebourii
function addLiliumBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 6, L, W: L * 0.205, pts: 2800,
    par: i => ({
      r0: 0.04, phi0: 0.50, a1: 0.78, a2: 2.22,
      k: 0.25, ruf: 0.12, fr: 16,
      W: L * (i % 2 ? 0.225 : 0.185)
    }),
    col: (u, v, av) => {
      let q = mix3([0.56, 0.80, 0.38], [1.0, 0.99, 0.97], smooth(0.0, 0.28, u));
      q = mix3(q, [0.95, 0.91, 0.94], smooth(0.68, 1.0, av) * 0.28 * smooth(0.3, 1.0, u));
      q = mix3(q, [0.54, 0.78, 0.34], Math.exp(-(v * v) / 0.015) * (1.0 - smooth(0.05, 0.44, u)) * 0.74);
      if (u > 0.10 && u < 0.48 && av < 0.64 && rand() < 0.015) return [0.34, 0.11, 0.12];
      return q;
    },
    sss: [0.94, 0.99, 0.88],
    hair: [[1.0, 1.0, 0.97], [1.0, 1.0, 1.0]],
    hn: 20,
    glowRate: 0.065
  });
  stam(f, 6, L * 0.70, 0.34, [0.94, 0.97, 0.82], [0.99, 0.98, 0.90], [0.78, 0.22, 0.08], 0.14, 0.048, 2.3);
  stam(f, 1, L * 0.80, 0.06, [0.70, 0.88, 0.54], [0.85, 0.94, 0.72], [0.68, 0.84, 0.46], 0.0, 0.042, 1.2);
}

function buildLilium() {
  const top = [-0.14, 1.26, 0.08];
  const ctrl = [0.24, -0.52, 0.04];
  const root = [-0.02, -2.55, -0.14];
  addStem(top, ctrl, root, 0.028, 3400, [0.10, 0.24, 0.09], [0.28, 0.52, 0.18]);
  blob([top[0], top[1] + 0.09, top[2] + 0.02], 0.068, [0.90, 0.96, 0.78], 150, 2.45, 0.88, 0.88, true);

  const blooms = [
    { t: 0.14, d: [0.84, -0.22, 0.50], L: 0.86, len: 0.44 },
    { t: 0.31, d: [-0.86, -0.20, 0.46], L: 0.95, len: 0.48 },
    { t: 0.49, d: [0.80, -0.26, 0.54], L: 0.92, len: 0.44 },
    { t: 0.66, d: [-0.56, -0.18, 0.80], L: 0.82, len: 0.38 }
  ];
  for (const bl of blooms) {
    const b = bz(top, ctrl, root, bl.t);
    const dn = norm(bl.d);
    const end = [b[0] + dn[0] * bl.len, b[1] + dn[1] * bl.len, b[2] + dn[2] * bl.len];
    const pCtrl = [b[0] + dn[0] * bl.len * 0.48, b[1] + 0.18, b[2] + dn[2] * bl.len * 0.48];
    addStem(b, pCtrl, end, 0.011, 220, [0.14, 0.30, 0.11], [0.32, 0.52, 0.18]);
    addLiliumBloom(end, dn, bl.L);
  }
  for (let i = 0; i < 26; i++) {
    const t = 0.20 + (i / 26) * 0.72;
    const base = bz(top, ctrl, root, t);
    const az = i * 2.3999632;
    lf(base, [Math.cos(az) * 0.80, 0.48, Math.sin(az) * 0.80], az, 0.70 * (1.0 - 0.22 * (1 - t)), 0.105, 360,
       [0.09, 0.25, 0.09], [0.30, 0.54, 0.20], [0.66, 0.48, 0.28]);
  }
  addConnections(520, [0.95, 1.0, 0.90]);
  addAmbientMotes([0.92, 0.98, 0.86]);
}

// 3. گل محمدی · Rosa × damascena
const DAM = {
  heart: [0.72, 0.10, 0.36],
  mid:   [0.95, 0.46, 0.68],
  rim:   [1.00, 0.88, 0.94],
  dark:  [0.28, 0.02, 0.13]
};

function buildDamask() {
  const root = [0.0, -2.55, -0.18];
  // Spacious breathing room so each velvety Damask rosette shines individually
  const roses = [
    { c: [0.0, 0.58, 0.36],    a: [0.04, 0.30, 0.95],  L: 0.72, n: 34, ctrl: [0.08, -0.9, 0.05] },
    { c: [-1.06, 0.14, 0.22],  a: [-0.46, 0.26, 0.85], L: 0.58, n: 28, ctrl: [-0.74, -1.05, -0.02] },
    { c: [1.08, 0.02, 0.24],   a: [0.46, 0.24, 0.85],  L: 0.60, n: 28, ctrl: [0.76, -1.10, -0.02] },
    { c: [-0.52, -0.84, 0.30], a: [-0.26, 0.16, 0.95], L: 0.52, n: 26, ctrl: [-0.34, -1.62, 0.06] },
    { c: [0.56, -0.92, 0.32],  a: [0.28, 0.16, 0.95],  L: 0.50, n: 26, ctrl: [0.36, -1.68, 0.06] }
  ];
  for (const r of roses) {
    addStem(r.c, r.ctrl, root, 0.024, 2000, [0.15, 0.28, 0.10], [0.34, 0.48, 0.18]);
    for (let k = 0; k < 7; k++) {
      const p = bz(r.c, r.ctrl, root, 0.26 + k * 0.09);
      const s = k % 2 ? 1 : -1;
      for (let j = 0; j < 7; j++) {
        put(PTS, [p[0] + s * 0.011 * j, p[1] - 0.003 * j * j, p[2]], [0.56, 0.22, 0.16], [0, 0, 0], rand(), 0);
      }
    }
    addRose(r.c, r.a, r.L, { petals: r.n, pal: DAM });
  }
  for (const [bp, bctrl] of [[[-0.64, 1.12, 0.12], [-0.52, -0.2, 0.05]], [[0.68, 1.02, 0.08], [0.54, -0.25, 0.02]]]) {
    addStem(bp, bctrl, root, 0.015, 1100, [0.15, 0.28, 0.10], [0.34, 0.48, 0.18]);
    blob(bp, 0.080, [0.95, 0.34, 0.58], 150, 1.55, 0.9, 0.9, true);
    blob([bp[0], bp[1] - 0.08, bp[2]], 0.068, [0.18, 0.38, 0.14], 90, 1.1);
  }
  const leaves = [
    [[-0.44, -0.34, 0.04], [-0.95, 0.32, 0.30], 0.92],
    [[0.44, -0.34, 0.04],  [0.95, 0.32, 0.30],  0.92],
    [[-0.26, -1.26, 0.06], [-0.82, 0.46, 0.40], 0.94],
    [[0.28, -1.30, 0.06],  [0.82, 0.46, 0.40],  0.94],
    [[-0.84, -0.68, -0.02], [-0.92, 0.20, 0.35], 0.78],
    [[0.86, -0.68, -0.02],  [0.92, 0.20, 0.35],  0.78],
    [[0.0, 0.06, -0.14],    [0.10, 0.85, 0.35],  0.76]
  ];
  for (const [p, d, len] of leaves) {
    pinn(p, d, len, 2, 0.46, [0.08, 0.24, 0.08], [0.28, 0.52, 0.18], { serrate: 0.16, edgeTint: [0.48, 0.22, 0.26] });
  }
  addConnections(540, [1.0, 0.80, 0.90]);
  addAmbientMotes([0.96, 0.62, 0.78]);
}

// 4. لاله ایرانی · Wild Tulipa
function addTulipBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 6, L, W: L * 0.39, pts: 2700,
    par: i => ({
      r0: 0.12, phi0: 0.30, a1: 0.48, a2: 0.22,
      k: 0.44, ruf: 0.022, wp1: 0.54, wp2: 0.48,
      W: L * (i % 2 ? 0.41 : 0.34),
      L: L * (i % 2 ? 1.0 : 0.94)
    }),
    col: (u, v, av) => {
      const silk = 0.5 + 0.5 * Math.cos(v * 20.0);
      let q = mix3([0.64, 0.02, 0.04], [0.99, 0.14, 0.05], smooth(0.08, 0.78, u));
      q = mix3(q, [1.0, 0.28, 0.14], silk * 0.12 * smooth(0.2, 0.9, u));
      // Razor-crisp jet-black basal star blotch bordered cleanly in bright gold
      const starEdge = 0.23 + 0.06 * (1.0 - av * av);
      const blotch = 1.0 - smooth(starEdge - 0.05, starEdge, u);
      const goldBand = smooth(starEdge - 0.02, starEdge + 0.015, u) * (1.0 - smooth(starEdge + 0.03, starEdge + 0.085, u));
      q = mix3(q, [1.0, 0.86, 0.12], goldBand * 0.96);
      q = mix3(q, [0.04, 0.01, 0.02], blotch * 0.98);
      return q;
    },
    sss: [1.0, 0.18, 0.08],
    hair: [[1.0, 0.42, 0.28], [1.0, 0.88, 0.65]],
    hn: 12,
    aoDeep: 0.42
  });
  stam(f, 6, L * 0.38, 0.14, [0.14, 0.12, 0.14], [0.22, 0.16, 0.18], [0.06, 0.04, 0.08], 0.0, 0.046, 1.9);
  blob(f.pt([0, 0, L * 0.28]), 0.048 * L, [0.88, 0.92, 0.44], 42, 1.25);
}

function buildTulip() {
  const root = [0.0, -2.55, -0.10];
  const blooms = [
    { c: [0.0, 0.80, 0.26],   a: [0.02, 0.38, 0.92], L: 1.00, ctrl: [0.05, -0.9, 0.02] },
    { c: [-0.86, 0.14, 0.18], a: [-0.36, 0.32, 0.88], L: 0.88, ctrl: [-0.50, -1.2, 0.02] },
    { c: [0.88, -0.04, 0.18], a: [0.36, 0.30, 0.88],  L: 0.86, ctrl: [0.50, -1.28, 0.02] }
  ];
  for (const b of blooms) {
    addStem(b.c, b.ctrl, root, 0.028, 2400, [0.12, 0.28, 0.24], [0.36, 0.58, 0.48]);
    addTulipBloom(b.c, b.a, b.L);
  }
  const leaves = [
    [[-0.06, -2.35, -0.08], [-0.46, 1.0, 0.22], 2.95, 2.22, 0.115],
    [[0.06, -2.35, -0.08],  [0.46, 1.0, 0.22],  0.20, 2.22, 0.115],
    [[-0.02, -2.35, -0.06], [-0.16, 1.0, 0.32], 1.65, 2.02, 0.105],
    [[0.04, -2.35, -0.06],  [0.20, 1.0, 0.30],  4.55, 1.92, 0.100]
  ];
  for (const [o, a, az, L, w] of leaves) {
    lf(o, a, az, L, w, 1650, [0.10, 0.28, 0.26], [0.36, 0.62, 0.54], [0.16, 0.34, 0.50], { ruf: 0.06, fr: 7, k: 0.34 });
  }
  addConnections(520, [1.0, 0.72, 0.58]);
  addAmbientMotes([1.0, 0.36, 0.22]);
}

// 5. زنبق ایرانی · Iris persica
function addIrisBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 3, L: L * 0.98, W: L * 0.33, pts: 2800, az0: Math.PI / 2,
    par: () => ({ r0: 0.05, phi0: 1.20, a1: 0.50, a2: 1.06, k: 0.12, ruf: 0.075, fr: 10, wp1: 0.62, wp2: 0.52 }),
    col: (u, v, av) => {
      let q = mix3([0.60, 0.86, 0.82], [0.76, 0.88, 0.98], smooth(0.18, 0.95, u));
      // Velvet deep-indigo blotch
      const violet = smooth(0.45, 0.64, u) * (1.0 - smooth(0.86, 1.0, u)) * (1.0 - smooth(0.32, 0.74, av));
      q = mix3(q, [0.18, 0.05, 0.44], violet * 0.98);
      // Jewel-bright saffron-yellow central crest
      const crest = smooth(0.12, 0.24, u) * (1.0 - smooth(0.56, 0.76, u)) * (1.0 - smooth(0.06, 0.16, av));
      q = mix3(q, [1.0, 0.82, 0.12], crest * 0.98);
      const vein = (0.5 + 0.5 * Math.cos(v * 26.0)) * smooth(0.15, 0.55, u) * (1.0 - smooth(0.68, 0.88, u)) * smooth(0.14, 0.55, av);
      return mix3(q, [0.24, 0.12, 0.46], vein * 0.36);
    },
    sss: [0.74, 0.90, 1.0],
    hair: [[0.84, 0.94, 1.0], [1, 1, 1]],
    hn: 20,
    glowRate: 0.065
  });
  tep(f, {
    n: 3, L: L * 0.54, W: L * 0.19, pts: 1050, az0: Math.PI / 2 + Math.PI / 3,
    par: () => ({ r0: 0.04, phi0: 1.48, a1: 0.24, a2: 0.20, k: 0.16, wp1: 0.58, wp2: 0.5 }),
    col: u => mix3([0.62, 0.86, 0.86], [0.84, 0.93, 1.0], smooth(0.1, 0.9, u)),
    sss: [0.82, 0.94, 1.0],
    hair: [[0.84, 0.94, 1.0], [1, 1, 1]],
    hn: 10
  });
  tep(f, {
    n: 3, L: L * 0.58, W: L * 0.11, pts: 850, az0: Math.PI / 2,
    par: () => ({ r0: 0.03, phi0: 0.44, a1: 0.36, a2: 0.42, k: 0.18, wp1: 0.65, wp2: 0.55 }),
    col: u => mix3([0.74, 0.89, 0.92], [0.92, 0.97, 1.0], u),
    sss: [0.90, 0.96, 1.0],
    hair: [[0.9, 0.95, 1.0], [1, 1, 1]],
    hn: 8
  });
}

function buildIris() {
  const root = [0.0, -2.55, -0.10];
  const blooms = [
    { c: [0.0, 0.78, 0.28],    a: [0.0, 0.28, 0.96], L: 1.06, ctrl: [0.02, -0.92, 0.04] },
    { c: [-1.02, -0.06, 0.20], a: [-0.36, 0.24, 0.90], L: 0.86, ctrl: [-0.56, -1.32, 0.02] },
    { c: [1.02, -0.16, 0.20],  a: [0.36, 0.22, 0.91],  L: 0.86, ctrl: [0.56, -1.36, 0.02] }
  ];
  for (const b of blooms) {
    addStem(b.c, b.ctrl, root, 0.024, 2100, [0.15, 0.30, 0.24], [0.42, 0.66, 0.56]);
    addIrisBloom(b.c, b.a, b.L);
  }
  const leaves = [
    [[-0.08, -2.35, -0.08], [-0.46, 1.0, 0.22], 2.95, 2.02, 0.080],
    [[0.08, -2.35, -0.08],  [0.46, 1.0, 0.22],  0.18, 2.02, 0.080],
    [[-0.03, -2.35, -0.06], [-0.14, 1.0, 0.30], 1.72, 1.78, 0.075],
    [[0.05, -2.35, -0.06],  [0.18, 1.0, 0.30],  4.50, 1.74, 0.075]
  ];
  for (const [o, a, az, L, w] of leaves) {
    lf(o, a, az, L, w, 1450, [0.14, 0.30, 0.24], [0.44, 0.66, 0.56], [0.16, 0.36, 0.52], { keel: 0.22 });
  }
  addConnections(500, [0.72, 0.88, 1.0]);
  addAmbientMotes([0.58, 0.78, 1.0]);
}

// 6. یاس سفید · Jasminum officinale
function addJasBloom(c, a, L) {
  const f = frame(c, a);
  for (let i = 0; i < 200; i++) {
    const s = rand(), th = rnd(0, TAU);
    const q = mix3([1.0, 0.98, 0.94], [0.95, 0.58, 0.72], s * 0.88);
    put(PTS, f.pt([0.028 * L * Math.cos(th), 0.028 * L * Math.sin(th), -0.58 * L * s]), q, [0, 0, 0], rand(), 0);
  }
  tep(f, {
    n: 5, L, W: L * 0.21, pts: 540,
    par: () => ({ r0: 0.04, phi0: 1.46, a1: 0.08, a2: 0.08, k: 0.14, ruf: 0.02, wp1: 0.64, wp2: 0.68 }),
    col: (u, v, av) => {
      let q = mix3([1.0, 0.98, 0.92], [1.0, 1.0, 1.0], smooth(0.0, 0.36, u));
      return mix3(q, [1.0, 0.74, 0.84], smooth(0.60, 1.0, av) * 0.32 * (1.0 - u));
    },
    sss: [1.0, 0.95, 0.98],
    hair: [[1, 1, 1], [1, 1, 1]],
    hn: 4,
    glowRate: 0.09
  });
  blob(f.pt([0, 0, 0.02 * L]), 0.044 * L, [1.0, 0.88, 0.30], 18, 1, 1, 1, true);
}

function buildJas() {
  const root = [0.02, -2.55, -0.18];
  const vines = [
    [[-1.24, 0.92, 0.18], [-1.42, -0.35, 0.28]],
    [[-0.32, 1.32, 0.14], [-0.14, -0.32, 0.34]],
    [[0.48, 1.24, 0.16],  [0.54, -0.32, 0.32]],
    [[1.24, 0.80, 0.15],  [1.42, -0.38, 0.26]],
    [[-0.92, -0.34, 0.16], [-1.14, -1.48, 0.20]],
    [[0.92, -0.38, 0.14],  [1.12, -1.50, 0.20]]
  ];
  for (const [top, ctrl] of vines) {
    addStem(top, ctrl, root, 0.015, 1500, [0.10, 0.25, 0.08], [0.28, 0.50, 0.18]);
    for (let k = 0; k < 6; k++) {
      const t = 0.05 + k * 0.11;
      const p = bz(top, ctrl, root, t);
      const side = (k % 2 ? 1 : -1);
      pinn(p, [side * rnd(0.58, 0.95), rnd(0.05, 0.62), 0.45], 0.48, 2, 0.36, [0.07, 0.22, 0.07], [0.26, 0.50, 0.17]);
      if (k === 0 || k === 2 || k === 4) {
        addJasBloom([p[0] + side * rnd(0.08, 0.16), p[1] + 0.05, p[2] + 0.16], [side * 0.28, rnd(0.05, 0.42), 1.0], rnd(0.28, 0.36));
      } else if (k === 1 || k === 3) {
        blob([p[0] + side * 0.09, p[1] + 0.03, p[2] + 0.10], 0.034, [1.0, 0.72, 0.82], 36, 2.5, 0.8, 0.8, true);
      }
    }
  }
  addConnections(440, [0.98, 0.96, 1.0]);
  addAmbientMotes([1.0, 0.94, 0.96]);
}

// 7. نرگس · Narcissus tazetta
function addNarcBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 6, L, W: L * 0.56, pts: 1400,
    par: i => ({
      r0: 0.10, phi0: 1.38, a1: 0.08, a2: 0.06,
      k: 0.10, ruf: 0.03, wp1: 0.58, wp2: 0.46,
      L: L * (i % 2 ? 0.92 : 1.0)
    }),
    col: u => mix3([0.99, 0.96, 0.82], [1.0, 1.0, 1.0], smooth(0.08, 0.55, u)),
    sss: [1.0, 0.98, 0.88],
    hair: [[1, 1, 0.92], [1, 1, 1]],
    hn: 8,
    glowRate: 0.065
  });
  for (let i = 0; i < 1100; i++) {
    const s = rand(), th = rnd(0, TAU);
    const pleat = 1.0 + 0.17 * s * Math.cos(12.0 * th);
    const r = L * (0.16 + 0.115 * s) * pleat;
    let q = mix3([0.98, 0.70, 0.05], [1.0, 0.38, 0.03], smooth(0.25, 0.95, s));
    if (s > 0.86) q = mix3(q, [1.0, 0.86, 0.28], 0.45);
    const pos = f.pt([r * Math.cos(th), r * Math.sin(th), L * (0.04 + 0.29 * s)]);
    put(PTS, pos, q, [0, 0, 0], rand(), 0);
    if (s > 0.85 && i % 10 === 0) put(GLOW, pos, [1.0, 0.58, 0.12], [0, 0, 0], rand(), 0);
  }
  blob(f.pt([0, 0, 0.08 * L]), 0.08 * L, [1.0, 0.88, 0.24], 36, 0.6, 1, 1, true);
}

function addNarcUmbel(c, a, L, n = 4) {
  const f = frame(c, a);
  blob(f.pt([0, 0, -0.05 * L]), 0.060 * L, [0.78, 0.65, 0.42], 75, 1.85, 0.85, 0.85);
  for (let i = 0; i < n; i++) {
    const az = i * TAU / n + rnd(-0.1, 0.1);
    const d = [Math.cos(az) * 0.92, Math.sin(az) * 0.92, rnd(0.26, 0.54)];
    const q = d.map(x => x * 0.48 * L);
    const e = f.pt(q);
    addStem(c, f.pt([q[0] * 0.5, q[1] * 0.5, q[2] * 0.5 + 0.05]), e, 0.008, 150, [0.16, 0.34, 0.20], [0.34, 0.58, 0.36]);
    addNarcBloom(e, f.dir(norm([d[0] * 0.55, d[1] * 0.55, d[2] + 0.92])), L * 0.41);
  }
}

function buildNarc() {
  const root = [0.0, -2.55, -0.10];
  // Clearly separated umbels so every single golden corona reads cleanly
  const umbels = [
    { c: [0.0, 0.82, 0.22],    a: [0.0, 0.28, 0.96], L: 1.00, n: 5, ctrl: [0.02, -0.95, 0.02] },
    { c: [-1.04, 0.04, 0.18],  a: [-0.36, 0.26, 0.89], L: 0.90, n: 4, ctrl: [-0.56, -1.28, 0.0] },
    { c: [1.04, -0.12, 0.18],  a: [0.36, 0.26, 0.89], L: 0.88, n: 4, ctrl: [0.58, -1.32, 0.0] }
  ];
  for (const u of umbels) {
    addStem(u.c, u.ctrl, root, 0.022, 1900, [0.12, 0.30, 0.22], [0.34, 0.62, 0.48]);
    addNarcUmbel(u.c, u.a, u.L, u.n);
  }
  const leaves = [
    [[-0.08, -2.35, -0.08], [-0.50, 1.0, 0.26], 2.95, 2.30, 0.074],
    [[0.08, -2.35, -0.08],  [0.50, 1.0, 0.26],  0.20, 2.30, 0.074],
    [[-0.02, -2.35, -0.06], [-0.14, 1.0, 0.34], 1.72, 2.08, 0.070],
    [[0.04, -2.35, -0.06],  [0.20, 1.0, 0.34],  4.45, 2.02, 0.070]
  ];
  for (const [o, a, az, L, w] of leaves) {
    lf(o, a, az, L, w, 1450, [0.11, 0.30, 0.24], [0.36, 0.64, 0.50], [0.12, 0.32, 0.48]);
  }
  addConnections(480, [1.0, 0.94, 0.72]);
  addAmbientMotes([1.0, 0.86, 0.38]);
}

// 8. نیلوفر آبی · Nymphaea caerulea
function addLotusBloom(c, a, L, openAmt = 0.75) {
  const f = frame(c, a);
  tep(f, {
    n: 4, L: 0.78 * L, W: 0.16 * L, pts: 460,
    par: () => ({ r0: 0.05, phi0: 1.08 + 0.2 * openAmt, a1: 0.24, a2: 0.22, k: 0.18, wp1: 0.72, wp2: 0.62 }),
    col: u => mix3([0.16, 0.36, 0.20], [0.38, 0.52, 0.42], u),
    hair: [[0.4, 0.6, 0.4], [0.6, 0.8, 0.6]],
    hn: 4
  });
  for (let r = 0; r < 3; r++) {
    tep(f, {
      n: [8, 7, 6][r],
      L: L * [1.0, 0.88, 0.72][r],
      W: L * [0.165, 0.145, 0.125][r],
      pts: [1150, 1050, 950][r],
      az0: r * 0.45,
      par: () => {
        const pClosed = [0.42, 0.32, 0.22][r];
        const pOpen = [1.26, 1.04, 0.78][r];
        return {
          r0: 0.04,
          phi0: pClosed + openAmt * (pOpen - pClosed),
          a1: [0.18, 0.14, 0.10][r] * (1.0 - 0.5 * openAmt),
          a2: [0.75, 0.55, 0.35][r] * (1.0 - 0.82 * openAmt),
          k: 0.28 - 0.14 * openAmt,
          ruf: 0.02, wp1: 0.82, wp2: 0.66
        };
      },
      col: (u, v, av) => {
        let q = mix3([0.97, 0.99, 1.0], [0.38, 0.68, 1.0], smooth(0.14, 0.66, u));
        return mix3(q, [0.34, 0.38, 0.96], smooth(0.68, 1.0, u) * 0.65 + smooth(0.84, 1.0, av) * 0.22);
      },
      sss: [0.58, 0.84, 1.0],
      hair: [[0.55, 0.76, 1.0], [0.92, 0.96, 1.0]],
      hn: 10,
      glowRate: 0.08
    });
  }
  stam(f, 38, 0.34 * L, 0.24 + 0.28 * openAmt, [1.0, 0.82, 0.16], [1.0, 0.92, 0.38], [1.0, 0.84, 0.18], 0.0, 0.044, 1.4);
  blob(f.pt([0, 0, 0.04 * L]), 0.08 * L, [0.98, 0.84, 0.20], 60, 0.6, 1, 1, true);
}

function addLilyPad(c, r) {
  const notchAz = rnd(-0.6, 0.6) + Math.PI * 0.5;
  for (let i = 0; i < 4800; i++) {
    const t = Math.sqrt(rand());
    const th = notchAz + rnd(0.22, TAU - 0.22);
    const vn = Math.pow(0.5 + 0.5 * Math.cos(th * 16.0), 8.0);
    // Flattened perspective ellipse so pads float naturally on water surface
    const p = [c[0] + r * t * Math.cos(th), c[1] + r * t * Math.sin(th) * 0.42, c[2] + r * 0.10 * t * t];
    let q = mix3([0.07, 0.30, 0.14], [0.22, 0.56, 0.28], 0.32 * t + 0.28 * rand());
    q = mix3(q, [0.44, 0.72, 0.40], vn * 0.34);
    q = mix3(q, [0.34, 0.15, 0.18], smooth(0.90, 1.0, t) * 0.55);
    put(PTS, p, shadeBotanical(q, [0, 0.82, 0.57], 0.75), [0, 0, 0], rand(), 0);
    if (i % 45 === 0) surfSamples.push(p);
  }
}

function buildLotus() {
  const wc = [0.0, -1.04, 0.12];
  for (let ring = 0; ring < 8; ring++) {
    const rr = 0.48 + ring * 0.30;
    const pts = 200 + ring * 48;
    for (let i = 0; i < pts; i++) {
      const th = (i / pts) * TAU + rnd(-0.02, 0.02);
      const a = 0.26 * (1.0 - ring / 9.0);
      put(PTS, [wc[0] + Math.cos(th) * rr * 1.18, wc[1] + Math.sin(th) * rr * 0.34 - 0.12, wc[2] - 0.18],
          [0.14 * a * 2.2, 0.38 * a * 2.5, 0.76 * a * 2.7], [0, 0, 0], rand(), 0);
    }
  }
  // Subtle shimmering water reflection beneath the hero lotus bloom
  for (let i = 0; i < 240; i++) {
    const rx = rnd(-0.42, 0.42), ry = rnd(-1.42, -0.82);
    const f = (1.0 - Math.abs(rx) / 0.42) * (1.0 - Math.abs(ry + 1.12) / 0.32);
    if (f > 0) {
      put(GLOW, [rx, ry, 0.06], [0.35 * f, 0.62 * f, 0.98 * f], [0, 0, 0], rand(), 0);
    }
  }
  const pads = [
    [-0.98, -0.96, 0.70],
    [0.95, -1.04, 0.64],
    [0.02, -1.24, 0.66],
    [1.38, -0.78, 0.38],
    [-1.40, -0.78, 0.36]
  ];
  for (const [x, y, r] of pads) addLilyPad([x, y, 0.18], r);

  const root = [0.0, -2.02, -0.05];
  addStem([0.0, 0.24, 0.32], [0.04, -0.8, 0.1], root, 0.028, 1600, [0.14, 0.32, 0.18], [0.30, 0.54, 0.32]);
  addLotusBloom([0.0, 0.24, 0.32], [0.0, 0.54, 0.84], 1.12, 0.92);

  addStem([0.96, -0.32, 0.24], [0.65, -1.1, 0.08], root, 0.022, 1100, [0.14, 0.32, 0.18], [0.30, 0.54, 0.32]);
  addLotusBloom([0.96, -0.32, 0.24], [0.22, 0.94, 0.26], 0.84, 0.32);

  addStem([-0.84, -0.14, 0.22], [-0.55, -1.0, 0.08], root, 0.020, 1000, [0.14, 0.32, 0.18], [0.30, 0.54, 0.32]);
  blob([-0.84, -0.04, 0.22], 0.115, [0.46, 0.68, 0.98], 180, 2.38, 0.85, 0.85, true);
  blob([-0.84, -0.18, 0.22], 0.09, [0.18, 0.38, 0.20], 90, 1.3);

  addConnections(420, [0.58, 0.82, 1.0]);
  addAmbientMotes([0.48, 0.78, 1.0]);
}

// 9. گل زعفران · Crocus sativus
function addCrocusBloom(c, a, L) {
  const f = frame(c, a);
  for (let i = 0; i < 240; i++) {
    const s = rand(), th = rnd(0, TAU);
    put(PTS, f.pt([0.045 * L * Math.cos(th), 0.045 * L * Math.sin(th), -0.62 * L * s]),
        mix3([0.98, 0.95, 1.0], [0.76, 0.62, 0.90], s), [0, 0, 0], rand(), 0);
  }
  tep(f, {
    n: 6, L, W: L * 0.29, pts: 2400,
    par: i => ({ r0: 0.07, phi0: 0.18, a1: 0.38, a2: 0.34, k: 0.44, ruf: 0.03, L: L * (i % 2 ? 0.94 : 1.0) }),
    col: (u, v) => {
      let q = mix3([0.46, 0.18, 0.80], [0.76, 0.50, 0.98], smooth(0.10, 0.88, u));
      const vein = Math.pow(0.5 + 0.5 * Math.cos(v * 26.0), 3.0);
      q = mix3(q, [0.24, 0.05, 0.48], vein * 0.48 * (1.0 - 0.32 * u));
      return mix3(q, [0.98, 0.95, 1.0], (1.0 - smooth(0.0, 0.15, u)) * 0.76);
    },
    sss: [0.88, 0.62, 1.0],
    hair: [[0.82, 0.66, 0.98], [1, 0.95, 1]],
    hn: 14,
    glowRate: 0.075
  });
  // Sleek flowing crimson-red saffron trumpet stigmas draping outside the violet petals
  const sb = rnd(0, TAU);
  for (let i = 0; i < 3; i++) {
    const az = sb + i * TAU / 3 + rnd(-0.14, 0.14);
    const l = L * 1.30 * rnd(0.96, 1.08);
    const at = t => [Math.cos(az) * 0.82 * l * t * t, Math.sin(az) * 0.82 * l * t * t, l * (t - 0.66 * t * t)];
    const sd = rand();
    for (let s = 0; s < 32; s++) {
      const t0 = s / 32, t1 = (s + 1) / 32;
      const c0 = mix3([0.86, 0.02, 0.05], [1.0, 0.15, 0.06], t0);
      const c1 = mix3([0.86, 0.02, 0.05], [1.0, 0.15, 0.06], t1);
      put(FIL, f.pt(at(t0)), c0, [0, 0, 0], sd, t0 * 0.12);
      put(FIL, f.pt(at(t1)), c1, [0, 0, 0], sd, t1 * 0.12);
      // Continuous silk-like ribbon body widening gracefully toward trumpet tip
      const w = 0.008 * L * (1.0 + 3.2 * Math.pow(t0, 2.2));
      blob(f.pt(at(t0)), w, c0, 7, 1.0, 1.0, 1.0, t0 > 0.65);
    }
  }
  stam(f, 3, L * 0.50, 0.12, [1.0, 0.86, 0.24], [1.0, 0.92, 0.40], [1.0, 0.78, 0.10], 0.0, 0.046, 2.1);
}

function buildSaff() {
  const specs = [
    [-0.08, -0.32, 0.34, 0.04, 1.14],
    [-0.92, -0.68, 0.24, -0.22, 0.96],
    [0.88,  -0.72, 0.26, 0.22, 0.98],
    [-0.46, -1.06, 0.38, -0.10, 0.90],
    [0.46,  -1.10, 0.36, 0.12, 0.88]
  ];
  for (const [x, y, z, ax, L] of specs) {
    const root = [x * 0.92, -1.96, z - 0.1];
    addStem([x, y, z], [x, y - 0.35, z], root, 0.017, 540, [0.85, 0.82, 0.92], [0.97, 0.95, 1.0]);
    addCrocusBloom([x, y, z], [ax, 0.80, 0.58], L);
  }
  for (let i = 0; i < 18; i++) {
    const ox = (i - 8.5) * 0.15 + rnd(-0.04, 0.04);
    lf([ox, -1.96, -0.06], [ox * 0.52, 1.0, 0.18], rnd(0, TAU), rnd(1.60, 2.22), 0.032, 480,
       [0.09, 0.26, 0.10], [0.28, 0.54, 0.22], [0.35, 0.42, 0.38], { midCol: [0.92, 0.97, 0.92] });
  }
  addConnections(440, [0.88, 0.62, 1.0]);
  addAmbientMotes([0.82, 0.46, 0.98]);
}

// 10. گلنار · Punica granatum
function addPomBloom(c, a, L) {
  const f = frame(c, a);
  for (let i = 0; i < 2200; i++) {
    const s = rand(), th = rnd(0, TAU);
    const bulge = 0.055 + 0.13 * Math.sin(Math.PI * Math.pow(s, 0.82)) + 0.04 * s;
    const r = L * bulge;
    const n = f.dir([Math.cos(th), Math.sin(th), 0.25]);
    const pos = f.pt([r * Math.cos(th), r * Math.sin(th), L * (-0.42 + 0.64 * s)]);
    put(PTS, pos, shadeBotanical(mix3([0.74, 0.10, 0.02], [1.0, 0.34, 0.06], s), n, s, [1.0, 0.35, 0.08], 1.18, 0.56), [0, 0, 0], rand(), 0);
  }
  const g = frame(f.pt([0, 0, 0.20 * L]), a);
  tep(g, {
    n: 6, L: 0.36 * L, W: 0.10 * L, pts: 340,
    par: () => ({ r0: 0.36, phi0: 0.42, a1: 0.28, a2: 0.12, k: 0.12 }),
    col: u => mix3([0.78, 0.10, 0.02], [0.98, 0.30, 0.06], u),
    sss: [1.0, 0.36, 0.08],
    hair: [[1, 0.4, 0.2], [1, 0.7, 0.4]],
    hn: 4
  });
  tep(g, {
    n: 6, L: 0.84 * L, W: 0.36 * L, pts: 1850,
    par: () => ({ r0: 0.18, phi0: 0.78, a1: 0.88, a2: 0.38, k: 0.22, ruf: 0.40, fr: 26, wp1: 0.58, wp2: 0.48 }),
    col: (u, v, av) => {
      let q = mix3([0.84, 0.06, 0.02], [1.0, 0.30, 0.04], smooth(0.10, 0.88, u));
      return mix3(q, [1.0, 0.62, 0.16], smooth(0.76, 1.0, av) * 0.52);
    },
    sss: [1.0, 0.44, 0.12],
    hair: [[1, 0.4, 0.18], [1, 0.82, 0.45]],
    hn: 16,
    glowRate: 0.09
  });
  stam(g, 36, 0.34 * L, 0.32, [1.0, 0.68, 0.08], [1.0, 0.88, 0.24], [1.0, 0.82, 0.18], 0.0, 0.038, 1.2);
}

function buildPom() {
  const root = [0.0, -2.55, -0.14];
  const branches = [
    { c: [-0.74, 0.38, 0.24], a: [-0.52, 0.32, 0.79], L: 0.88, ctrl: [-0.42, -1.0, 0.02], bloom: true },
    { c: [0.76, 0.54, 0.22],  a: [0.54, 0.34, 0.77],  L: 0.84, ctrl: [0.44, -0.95, 0.02], bloom: true },
    { c: [0.04, -0.44, 0.28], a: [0.08, 0.36, 0.93],  L: 0.84, ctrl: [0.08, -1.5, 0.08],  bloom: true },
    { c: [-0.10, 1.08, 0.14], a: [0, 1, 0],           L: 1.0,  ctrl: [0.0, -0.6, 0.02],   bloom: false }
  ];
  // Attach glossy dark emerald leaves cleanly to the woody branches (zero floating leaves!)
  for (const b of branches) {
    addStem(b.c, b.ctrl, root, 0.024, 1800, [0.22, 0.16, 0.09], [0.40, 0.30, 0.16]);
    if (b.bloom) {
      addPomBloom(b.c, b.a, b.L);
    } else {
      blob(b.c, 0.10, [0.94, 0.20, 0.04], 180, 1.68, 0.90, 0.90, true);
    }
    for (let k = 0; k < 6; k++) {
      const t = 0.22 + k * 0.11;
      const p = bz(b.c, b.ctrl, root, t);
      const s = k % 2 ? 1 : -1;
      lf(p, [s * rnd(0.55, 0.95), rnd(0.10, 0.60), 0.45], rnd(0, TAU), rnd(0.48, 0.62), 0.22, 420,
         [0.06, 0.26, 0.07], [0.22, 0.56, 0.16], [0.95, 0.25, 0.15]);
    }
  }
  addConnections(460, [1.0, 0.52, 0.28]);
  addAmbientMotes([1.0, 0.48, 0.20]);
}

// 11. نسترن وحشی · Rosa canina
function addDogBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 5, L, W: L * 0.68, pts: 1850,
    par: () => ({ r0: 0.07, phi0: 1.24, a1: 0.22, a2: 0.14, k: 0.26, ruf: 0.05, wp1: 0.54, wp2: 0.44, fr: 8, notch: 0.13 }),
    col: (u) => {
      let q = mix3([1.0, 0.97, 0.96], [0.98, 0.62, 0.78], smooth(0.44, 1.0, u) * 0.94);
      return mix3(q, [1.0, 0.88, 0.34], (1.0 - smooth(0.0, 0.16, u)) * 0.90);
    },
    sss: [1.0, 0.82, 0.88],
    hair: [[1.0, 0.82, 0.88], [1, 0.97, 0.98]],
    hn: 14,
    glowRate: 0.075
  });
  stam(f, 30, 0.24 * L, 0.88, [1.0, 0.84, 0.22], [1.0, 0.92, 0.42], [1.0, 0.78, 0.12], 0.0, 0.044, 1.25);
}

function buildDog() {
  const root = [0.0, -2.55, -0.18];
  // Romantic asymmetric arching hedgerow canes instead of a rigid pitchfork
  const canes = [
    { top: [-1.32, 0.64, 0.10], ctrl: [-0.96, -0.05, 0.14], blooms: [0.06, 0.32, 0.58], hips: [0.20, 0.48] },
    { top: [1.26, 0.96, 0.16],  ctrl: [0.76, -0.12, 0.12],  blooms: [0.08, 0.38, 0.64], hips: [0.24, 0.52] },
    { top: [-0.22, 1.12, 0.24], ctrl: [0.18, -0.58, 0.22],  blooms: [0.04, 0.30],       hips: [0.18, 0.46] }
  ];
  for (const cane of canes) {
    addStem(cane.top, cane.ctrl, root, 0.020, 2200, [0.22, 0.12, 0.07], [0.46, 0.28, 0.14]);
    for (let k = 0; k < 12; k++) {
      const p = bz(cane.top, cane.ctrl, root, 0.08 + 0.065 * k), s = k % 2 ? 1 : -1;
      for (let j = 0; j < 7; j++) {
        put(PTS, [p[0] + s * 0.015 * j, p[1] - 0.004 * j * j, p[2]], [0.64, 0.28, 0.16], [0, 0, 0], rand(), 0);
      }
    }
    for (let k = 0; k < 7; k++) {
      const t = 0.05 + 0.105 * k;
      const p = bz(cane.top, cane.ctrl, root, t);
      const s = k % 2 ? 1 : -1;
      pinn(p, [s * rnd(0.58, 0.95), rnd(0.0, 0.65), 0.45], 0.48, 2, 0.40, [0.10, 0.28, 0.09], [0.30, 0.56, 0.20], { serrate: 0.16 });
    }
    for (const t of cane.blooms) {
      const p = bz(cane.top, cane.ctrl, root, t);
      const s = p[0] >= 0 ? 1 : -1;
      addDogBloom([p[0] + s * 0.06, p[1] + 0.04, p[2] + 0.14], [s * 0.24, rnd(0.0, 0.42), 1.0], rnd(0.32, 0.44));
    }
    for (const t of cane.hips) {
      const p = bz(cane.top, cane.ctrl, root, t);
      const s = p[0] >= 0 ? -1 : 1;
      blob([p[0] + s * 0.09, p[1], p[2] + 0.08], 0.056, [0.94, 0.12, 0.05], 150, 1.55, 0.85, 0.85, true);
    }
  }
  addConnections(460, [1.0, 0.86, 0.92]);
  addAmbientMotes([1.0, 0.78, 0.88]);
}

// 12. شقایق وحشی · Papaver
function addPoppyBloom(c, a, L) {
  const f = frame(c, a);
  tep(f, {
    n: 4, L, W: L * 0.74, pts: 2950,
    par: i => ({
      r0: 0.06, phi0: 0.78, a1: 0.46, a2: 0.32,
      k: 0.24, ruf: 0.32, fr: 14, wp1: 0.48, wp2: 0.38,
      W: L * (i % 2 ? 0.66 : 0.78), L: L * (i % 2 ? 0.92 : 1.0)
    }),
    col: (u, v, av) => {
      let q = mix3([0.97, 0.08, 0.04], [0.88, 0.03, 0.04], smooth(0.22, 1.0, u));
      q = mix3(q, [1.0, 0.34, 0.18], smooth(0.80, 1.0, av) * 0.40);
      return mix3(q, [0.03, 0.01, 0.02], (1.0 - smooth(0.10, 0.38, u)) * (1.0 - smooth(0.22, 0.78, av)) * 0.99);
    },
    sss: [1.0, 0.18, 0.08],
    hair: [[0.92, 0.18, 0.12], [1.0, 0.68, 0.56]],
    hn: 18,
    glowRate: 0.065,
    aoDeep: 0.44
  });
  blob(f.pt([0, 0, 0.06 * L]), 0.082 * L, [0.46, 0.66, 0.34], 180, 1.05);
  for (let i = 0; i < 190; i++) {
    const th = rnd(0, TAU), r = 0.092 * L * Math.sqrt(rand());
    const ray = Math.pow(0.5 + 0.5 * Math.cos(10.0 * th), 4.0);
    put(PTS, f.pt([r * Math.cos(th), r * Math.sin(th), 0.148 * L]),
        mix3([0.20, 0.32, 0.14], [0.84, 0.92, 0.58], ray), [0, 0, 0], rand(), 0);
  }
  stam(f, 38, 0.20 * L, 0.92, [0.10, 0.06, 0.12], [0.16, 0.10, 0.22], [0.10, 0.08, 0.18], 0.0, 0.032, 1.1);
}

function buildPoppy() {
  const root = [0.0, -2.55, -0.14];
  const blooms = [
    { c: [-0.14, 0.68, 0.30], a: [-0.08, 0.32, 0.94], L: 0.66, ctrl: [-0.08, -0.95, 0.04] },
    { c: [-0.94, 0.14, 0.20], a: [-0.44, 0.30, 0.84], L: 0.58, ctrl: [-0.56, -1.25, 0.02] },
    { c: [0.90, 0.28, 0.24],  a: [0.42, 0.28, 0.86],  L: 0.62, ctrl: [0.54, -1.18, 0.02] },
    { c: [-0.50, -0.50, 0.25], a: [-0.26, 0.16, 0.95], L: 0.52, ctrl: [-0.32, -1.55, 0.04] },
    { c: [0.56, -0.56, 0.25], a: [0.28, 0.16, 0.95],  L: 0.54, ctrl: [0.34, -1.58, 0.04] }
  ];
  for (const b of blooms) {
    addStem(b.c, b.ctrl, root, 0.015, 1700, [0.12, 0.28, 0.11], [0.32, 0.54, 0.22], 0.0, 0.06);
    addPoppyBloom(b.c, b.a, b.L);
  }
  for (const [bp, bctrl] of [[[0.26, 1.06, 0.04], [0.10, -0.25, -0.02]], [[-1.12, -0.44, 0.12], [-0.76, -1.28, 0.02]]]) {
    addStem(bp, bctrl, root, 0.012, 1050, [0.14, 0.30, 0.12], [0.34, 0.54, 0.22], 0.0, 0.08);
    blob(bp, 0.074, [0.36, 0.58, 0.20], 130, 1.55, 0.86, 0.86);
  }
  const leaves = [
    [[-0.24, -1.45, 0.0], [-0.72, 0.8, 0.3], 2.8, 0.88, 0.22],
    [[0.24, -1.48, 0.0],  [0.72, 0.8, 0.3],  0.3, 0.88, 0.22],
    [[0.0, -1.18, 0.06],  [0.0, 0.9, 0.45], 1.5, 0.74, 0.22],
    [[-0.52, -1.02, 0.0], [-0.86, 0.5, 0.35], 3.0, 0.68, 0.20],
    [[0.52, -1.02, 0.0],  [0.86, 0.5, 0.35],  0.1, 0.68, 0.20]
  ];
  for (const [o, a, az, L, w] of leaves) {
    lf(o, a, az, L, w, 580, [0.12, 0.28, 0.12], [0.34, 0.56, 0.24], [0.48, 0.60, 0.38], { serrate: 0.24 });
  }
  addConnections(460, [1.0, 0.48, 0.44]);
  addAmbientMotes([1.0, 0.34, 0.22]);
}

// ============================================================================
// 4. WEBGL SHADERS (SOFT GLOWING POINT SPRITES + AMBIENT MOTES + UNFURL)
// ============================================================================
const VS = `
attribute vec3 aPos, aCol, aVec;
attribute vec2 aSF;
uniform mat3 uR;
uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uCamW, uCamY, uBloom, uDir, uSoft, uAmbient;
varying vec4 vC;
varying float vSoft;

vec3 flow(vec3 p, float t) {
  return vec3(
    sin(p.y * 1.8 + t * 0.52) + 0.55 * sin(p.z * 2.9 + p.x * 1.2 + t * 0.35),
    sin(p.x * 2.1 + t * 0.45 + 1.7) + 0.55 * sin(p.z * 2.6 - t * 0.39 + p.y * 0.8),
    sin(p.x * 2.7 + p.y * 1.1 + t * 0.41) + 0.55 * sin(p.y * 2.3 - t * 0.49)
  );
}

void main() {
  float s = aSF.x;
  float tip = aSF.y;
  vec3 p = aPos;
  float fade = 1.0;
  float unfurl = 1.0;

  if (uAmbient > 0.5) {
    // Slow museum-gallery drifting pollen motes
    p += aVec * (sin(uT * 0.42 + s * 22.0) * 0.8);
    p.y += sin(uT * 0.28 + tip * 19.0) * 0.16;
    p.x += cos(uT * 0.24 + s * 17.0) * 0.14;
    fade = 0.52 + 0.48 * sin(uT * 0.9 + s * 31.0);
  } else {
    float radial = length(p.xz);
    float heightNorm = clamp((p.y + 2.65) / 4.2, 0.0, 1.0);
    float stagger = clamp(heightNorm * 0.34 + radial * 0.18 + s * 0.15, 0.0, 0.68);
    float b = clamp((uBloom - stagger) / max(0.001, 1.0 - stagger), 0.0, 1.0);
    float inv = 1.0 - b;
    unfurl = 1.0 - inv * inv * inv * (1.0 - 0.36 * sin(b * 3.14159265));

    vec3 budAnchor = vec3(0.0, -2.45, -0.15);
    vec3 rel = p - budAnchor;
    float twist = (1.0 - unfurl) * 1.3 * uDir;
    float ct = cos(twist), st = sin(twist);
    rel.xz = mat2(ct, -st, st, ct) * rel.xz;
    rel.xz *= mix(0.06, 1.0, unfurl);
    rel.y *= mix(0.14, 1.0, smoothstep(0.0, 0.85, unfurl));
    p = budAnchor + rel;

    p += 0.034 * flow(p, uT);
    p += 0.008 * flow(p * 3.4 + 4.0, uT * 1.8);
    p += 0.0024 * vec3(
      sin(uT * 2.2 + s * 86.0),
      cos(uT * 2.7 + s * 66.0),
      sin(uT * 1.6 + s * 48.0)
    );

    vec3 hv = aVec * uHair * (0.72 + 0.45 * sin(uT * 1.4 + s * 38.0));
    hv += length(aVec) * 0.30 * vec3(
      sin(uT * 2.0 + s * 59.0),
      cos(uT * 1.6 + s * 45.0),
      sin(uT * 1.2 + s * 27.0)
    );
    p += tip * hv * unfurl;
    fade = smoothstep(0.0, 0.35, b);
  }

  vec3 q = uR * p;
  float w = max(0.5, uCamW - q.z);
  gl_Position = vec4(q.x * uF / uAsp, (q.y + uCamY) * uF, (-q.z * 0.15 - uBias) * w, w);
  float sizeScale = uAmbient > 0.5 ? (0.65 + 0.9 * s) : (0.35 + 0.65 * unfurl) * (0.86 + 0.32 * s);
  gl_PointSize = uPs * sizeScale * uCamW / w;
  float aMul = uAmbient > 0.5 ? 1.0 : (1.0 - 0.42 * tip);
  vC = vec4(aCol * (0.48 + 0.52 * fade), uAlpha * fade * aMul);
  vSoft = uSoft;
}
`;

const FS_PTS = `
precision mediump float;
varying vec4 vC;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float edge = mix(smoothstep(1.0, 0.22, r2), exp(-r2 * 3.1), vSoft);
  float core = exp(-r2 * 5.6) * (1.0 - vSoft) * 0.26;
  gl_FragColor = vec4(vC.rgb * (1.0 + core), vC.a * edge);
}
`;

const FS_LINE = `
precision mediump float;
varying vec4 vC;
void main() {
  gl_FragColor = vC;
}
`;

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function makeProgram(vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  for (const n of ['aPos', 'aCol', 'aVec', 'aSF']) loc[n] = gl.getAttribLocation(p, n);
  const U = {};
  for (const n of ['uR', 'uT', 'uF', 'uAsp', 'uPs', 'uAlpha', 'uBias', 'uHair', 'uCamW', 'uCamY', 'uBloom', 'uDir', 'uSoft', 'uAmbient']) {
    U[n] = gl.getUniformLocation(p, n);
  }
  return { p, loc, U };
}

const P_PTS = makeProgram(VS, FS_PTS);
const P_LINE = makeProgram(VS, FS_LINE);

const flowerCache = Object.create(null);
let B = null;

function createSlot(arr) {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
  return { b, n: arr.length / 11 };
}

function getFlowerBuffers(key, buildFn) {
  if (flowerCache[key]) return flowerCache[key];
  seedRng(20261110);
  clearBuffers();
  buildFn();
  const bufs = {
    pts:  createSlot(PTS),
    glow: createSlot(GLOW),
    amb:  createSlot(AMBIENT),
    hair: createSlot(HAIR),
    fil:  createSlot(FIL),
    conn: createSlot(CONN)
  };
  clearBuffers(); // Release JS arrays after GPU upload
  flowerCache[key] = bufs;
  return bufs;
}

function bindBuf(progObj, o) {
  gl.bindBuffer(gl.ARRAY_BUFFER, o.b);
  const S = 44, loc = progObj.loc;
  gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, S, 0);
  gl.enableVertexAttribArray(loc.aCol); gl.vertexAttribPointer(loc.aCol, 3, gl.FLOAT, false, S, 12);
  gl.enableVertexAttribArray(loc.aVec); gl.vertexAttribPointer(loc.aVec, 3, gl.FLOAT, false, S, 24);
  gl.enableVertexAttribArray(loc.aSF);  gl.vertexAttribPointer(loc.aSF,  2, gl.FLOAT, false, S, 36);
}

// ============================================================================
// 5. FLOWER METADATA, FRAMING & ACCENT PALETTE
// ============================================================================
const FLOWER_META = {
  frit: {
    label: '<b>لاله واژگون</b><i>Fritillaria imperialis</i><span class="sub">دامنه‌های زاگرس و غرب ایران</span>',
    accent: '#f27424', soft: 'rgba(242,116,36,0.22)',
    camW: 7.5, camY: 0.34, spanY: 3.18, spanX: 3.20, build: buildFrit
  },
  lilium: {
    label: '<b>سوسن چلچراغ</b><i>Lilium ledebourii</i><span class="sub">داماش گیلان و البرز</span>',
    accent: '#dce6c8', soft: 'rgba(210,224,185,0.18)',
    camW: 7.5, camY: 0.32, spanY: 3.10, spanX: 2.85, build: buildLilium
  },
  damask: {
    label: '<b>گل محمدی</b><i>Rosa × damascena</i><span class="sub">کاشان، قمصر و فارس</span>',
    accent: '#ec7ca4', soft: 'rgba(236,124,164,0.22)',
    camW: 7.5, camY: 0.30, spanY: 2.95, spanX: 3.05, build: buildDamask
  },
  tulip: {
    label: '<b>لاله ایرانی</b><i>Tulipa</i><span class="sub">کوهستان‌های البرز و زاگرس</span>',
    accent: '#eb3b2e', soft: 'rgba(235,59,46,0.22)',
    camW: 7.5, camY: 0.30, spanY: 2.98, spanX: 2.80, build: buildTulip
  },
  iris: {
    label: '<b>زنبق ایرانی</b><i>Iris persica</i><span class="sub">سردشت و ارتفاعات غرب ایران</span>',
    accent: '#82b6e6', soft: 'rgba(130,182,230,0.20)',
    camW: 7.5, camY: 0.30, spanY: 2.95, spanX: 2.98, build: buildIris
  },
  jasmine: {
    label: '<b>یاس سفید</b><i>Jasminum officinale</i><span class="sub">جنگل‌های شمال و گیلان</span>',
    accent: '#f5d9e2', soft: 'rgba(245,217,226,0.18)',
    camW: 7.5, camY: 0.32, spanY: 3.02, spanX: 3.05, build: buildJas
  },
  narcissus: {
    label: '<b>نرگس</b><i>Narcissus tazetta</i><span class="sub">کازرون، بهبهان و فارس</span>',
    accent: '#f5b82e', soft: 'rgba(245,184,46,0.20)',
    camW: 7.5, camY: 0.30, spanY: 2.98, spanX: 3.00, build: buildNarc
  },
  lotus: {
    label: '<b>نیلوفر آبی</b><i>Nymphaea caerulea</i><span class="sub">تالاب‌های انزلی و فارس</span>',
    accent: '#639cf5', soft: 'rgba(99,156,245,0.22)',
    camW: 7.5, camY: 0.36, spanY: 2.65, spanX: 3.05, build: buildLotus
  },
  saffron: {
    label: '<b>گل زعفران</b><i>Crocus sativus</i><span class="sub">قائنات و خراسان</span>',
    accent: '#a972e8', soft: 'rgba(169,114,232,0.22)',
    camW: 7.5, camY: 0.72, spanY: 2.58, spanX: 2.85, build: buildSaff
  },
  pomegranate: {
    label: '<b>گلنار</b><i>Punica granatum</i><span class="sub">یزد، ساوه و فارس</span>',
    accent: '#f25824', soft: 'rgba(242,88,36,0.22)',
    camW: 7.5, camY: 0.30, spanY: 2.92, spanX: 2.75, build: buildPom
  },
  dogrose: {
    label: '<b>نسترن وحشی</b><i>Rosa canina</i><span class="sub">البرز و دامنه‌های خزری</span>',
    accent: '#f29eb8', soft: 'rgba(242,158,184,0.20)',
    camW: 7.5, camY: 0.32, spanY: 3.02, spanX: 3.10, build: buildDog
  },
  poppy: {
    label: '<b>شقایق وحشی</b><i>Papaver</i><span class="sub">دشت‌های البرز، زاگرس و خراسان</span>',
    accent: '#e63022', soft: 'rgba(230,48,34,0.22)',
    camW: 7.5, camY: 0.30, spanY: 2.98, spanX: 2.85, build: buildPoppy
  }
};

const FLOWER_KEYS = Object.keys(FLOWER_META);
let currentFlower = 'frit';
const badgeEl = document.getElementById('badge');
const rootStyle = document.documentElement.style;
const bloom = { phase: 'opening', progress: 0.0, pendingKey: null, dir: 1.0 };

function applyFlowerGeometry(key) {
  const meta = FLOWER_META[key];
  if (!meta) return;
  currentFlower = key;

  rootStyle.setProperty('--accent', meta.accent);
  rootStyle.setProperty('--accent-soft', meta.soft);

  badgeEl.style.opacity = '0';
  badgeEl.style.transform = 'translateX(-50%) translateY(-4px)';
  setTimeout(() => {
    badgeEl.innerHTML = meta.label;
    badgeEl.style.opacity = '1';
    badgeEl.style.transform = 'translateX(-50%) translateY(0)';
  }, 130);

  document.querySelectorAll('.pill').forEach(btn => {
    const active = btn.dataset.flower === key;
    btn.classList.toggle('active', active);
    if (active) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  B = getFlowerBuffers(key, meta.build);
  if (window.location.hash !== '#' + key) {
    try { history.replaceState(null, '', '#' + key); } catch (_) {}
  }
}

function transitionToFlower(key, dir = 1.0) {
  if (!FLOWER_META[key]) return;
  if (key === currentFlower && bloom.phase === 'idle') return;
  bloom.dir = dir;
  bloom.pendingKey = key;
  if (bloom.phase !== 'closing') bloom.phase = 'closing';
}

function stepFlower(delta) {
  const idx = FLOWER_KEYS.indexOf(bloom.pendingKey || currentFlower);
  const nextIdx = (idx + delta + FLOWER_KEYS.length) % FLOWER_KEYS.length;
  transitionToFlower(FLOWER_KEYS[nextIdx], delta >= 0 ? 1.0 : -1.0);
}

document.getElementById('ui').addEventListener('click', e => {
  const btn = e.target.closest('.pill');
  if (btn && btn.dataset.flower) {
    const curIdx = FLOWER_KEYS.indexOf(currentFlower);
    const nextIdx = FLOWER_KEYS.indexOf(btn.dataset.flower);
    transitionToFlower(btn.dataset.flower, nextIdx >= curIdx ? 1.0 : -1.0);
  }
});

let paused = false;
const btnPause = document.getElementById('btn-pause');
const iconPause = document.getElementById('icon-pause');
function setPaused(val) {
  paused = val;
  iconPause.innerHTML = paused
    ? '<polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none"/>'
    : '<line x1="9" y1="5" x2="9" y2="19"/><line x1="15" y1="5" x2="15" y2="19"/>';
}
btnPause.addEventListener('click', () => setPaused(!paused));

const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
const zoom = { cur: 1.0, target: 1.0 };
document.getElementById('btn-reset').addEventListener('click', () => {
  mouse.tx = 0; mouse.ty = 0; zoom.target = 1.0;
});

const hintEl = document.getElementById('hint');
let hintHidden = false;
function hideHint() {
  if (!hintHidden && hintEl) { hintHidden = true; hintEl.style.opacity = '0'; }
}

function saveSnapshot() {
  try {
    const link = document.createElement('a');
    link.download = `persian-flora-${currentFlower}.png`;
    link.href = cv.toDataURL('image/png');
    link.click();
  } catch (err) {
    console.warn('Snapshot failed:', err);
  }
}

const btnShot = document.getElementById('btn-shot');
if (btnShot) btnShot.addEventListener('click', saveSnapshot);

const initialHash = window.location.hash.replace(/^#/, '');
const initialFlower = FLOWER_META[initialHash] ? initialHash : 'frit';
applyFlowerGeometry(initialFlower);
bloom.phase = 'opening';
bloom.progress = 0.0;

addEventListener('hashchange', () => {
  const key = window.location.hash.replace(/^#/, '');
  if (FLOWER_META[key] && key !== currentFlower) {
    const curIdx = FLOWER_KEYS.indexOf(currentFlower);
    const nextIdx = FLOWER_KEYS.indexOf(key);
    transitionToFlower(key, nextIdx >= curIdx ? 1.0 : -1.0);
  }
});

let W, H, DPR;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  gl.viewport(0, 0, cv.width, cv.height);
}
addEventListener('resize', resize);
resize();

let isDragging = false, lastX = 0, lastY = 0, pinchDist = 0;
cv.addEventListener('pointerdown', e => { isDragging = true; lastX = e.clientX; lastY = e.clientY; hideHint(); });
addEventListener('pointerup', () => { isDragging = false; });
addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse' && !isDragging) {
    mouse.tx = (e.clientX / W) * 2 - 1;
    mouse.ty = (e.clientY / H) * 2 - 1;
  } else if (isDragging) {
    const dx = (e.clientX - lastX) / Math.max(W, 1);
    const dy = (e.clientY - lastY) / Math.max(H, 1);
    lastX = e.clientX; lastY = e.clientY;
    mouse.tx = clamp(mouse.tx + dx * 2.4, -1.6, 1.6);
    mouse.ty = clamp(mouse.ty + dy * 2.4, -1.2, 1.2);
  }
});
cv.addEventListener('touchstart', e => {
  hideHint();
  if (e.touches.length === 2) {
    pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  }
}, { passive: true });
cv.addEventListener('touchmove', e => {
  if (e.touches.length === 2) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (pinchDist > 0) zoom.target = clamp(zoom.target * (d / pinchDist), 0.55, 2.20);
    pinchDist = d;
  }
}, { passive: true });
addEventListener('wheel', e => {
  e.preventDefault(); hideHint();
  zoom.target = clamp(zoom.target * Math.exp(-e.deltaY * 0.0012), 0.55, 2.20);
}, { passive: false });

let t = 0, last = performance.now();
const KEY_TO_INDEX = {
  '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5,
  '7': 6, '8': 7, '9': 8, '0': 9, '-': 10, '=': 11
};

addEventListener('keydown', e => {
  if (e.key === ' ') { setPaused(!paused); e.preventDefault(); }
  else if (e.key === 'r' || e.key === 'R') { mouse.tx = 0; mouse.ty = 0; zoom.target = 1.0; }
  else if (e.key === 's' || e.key === 'S') { e.preventDefault(); saveSnapshot(); }
  else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); stepFlower(1); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); stepFlower(-1); }
  else if (Object.prototype.hasOwnProperty.call(KEY_TO_INDEX, e.key)) {
    const idx = KEY_TO_INDEX[e.key];
    if (FLOWER_KEYS[idx]) {
      transitionToFlower(FLOWER_KEYS[idx], idx >= FLOWER_KEYS.indexOf(currentFlower) ? 1.0 : -1.0);
    }
  }
});

function setSharedUniforms(U, R, asp, meta, baseF, ps, isAmb = 0.0) {
  gl.uniformMatrix3fv(U.uR, false, R);
  gl.uniform1f(U.uT, t);
  gl.uniform1f(U.uAsp, asp);
  gl.uniform1f(U.uCamW, meta.camW);
  gl.uniform1f(U.uCamY, meta.camY);
  gl.uniform1f(U.uF, baseF * zoom.cur);
  gl.uniform1f(U.uPs, ps);
  gl.uniform1f(U.uHair, 1.0 + 0.32 * Math.sin(t * 0.55));
  gl.uniform1f(U.uBloom, bloom.progress);
  gl.uniform1f(U.uDir, bloom.dir);
  gl.uniform1f(U.uAmbient, isAmb);
}

function frameLoop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) t += dt;

  if (bloom.phase === 'closing') {
    bloom.progress = Math.max(0.0, bloom.progress - dt / 0.38);
    if (bloom.progress <= 0.0) {
      if (bloom.pendingKey) { applyFlowerGeometry(bloom.pendingKey); bloom.pendingKey = null; }
      bloom.phase = 'opening';
    }
  } else if (bloom.phase === 'opening') {
    bloom.progress = Math.min(1.0, bloom.progress + dt / 1.08);
    if (bloom.progress >= 1.0) bloom.phase = 'idle';
  }

  mouse.x += (mouse.tx - mouse.x) * 0.06;
  mouse.y += (mouse.ty - mouse.y) * 0.06;
  zoom.cur += (zoom.target - zoom.cur) * 0.08;

  const ay = Math.sin(t * 0.22) * 0.09 + mouse.x * 0.34;
  const ax = Math.sin(t * 0.16 + 1.0) * 0.04 + mouse.y * 0.18;
  const cy = Math.cos(ay), sy = Math.sin(ay);
  const cx = Math.cos(ax), sx = Math.sin(ax);
  const R = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];

  const meta = FLOWER_META[currentFlower];
  const asp = cv.width / cv.height;
  const usableSpanY = meta.spanY * 1.15;
  const baseF = Math.min(meta.camW / usableSpanY, (meta.camW * asp) / (meta.spanX * 1.10));
  const psBase = Math.max(2.05, (Math.min(cv.height, cv.width * 1.2) / 900) * 2.95 * Math.sqrt(zoom.cur));

  gl.depthMask(true);
  gl.clearColor(0.012, 0.014, 0.020, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);

  // 1. Subtle drifting museum pollen/light motes behind & around the flower
  gl.useProgram(P_PTS.p);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.depthMask(false);
  if (B.amb.n > 0) {
    setSharedUniforms(P_PTS.U, R, asp, meta, baseF, psBase * 2.1, 1.0);
    gl.uniform1f(P_PTS.U.uAlpha, 0.22);
    gl.uniform1f(P_PTS.U.uBias, -0.008);
    gl.uniform1f(P_PTS.U.uSoft, 1.0);
    bindBuf(P_PTS, B.amb);
    gl.drawArrays(gl.POINTS, 0, B.amb.n);
  }

  // 2. Main velvety point-cloud flora pass
  setSharedUniforms(P_PTS.U, R, asp, meta, baseF, psBase, 0.0);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(true);
  gl.uniform1f(P_PTS.U.uAlpha, 0.95);
  gl.uniform1f(P_PTS.U.uBias, 0.0);
  gl.uniform1f(P_PTS.U.uSoft, 0.0);
  bindBuf(P_PTS, B.pts);
  gl.drawArrays(gl.POINTS, 0, B.pts.n);

  // 3. Soft additive rim/pollen glow halo
  if (B.glow.n > 0) {
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.uniform1f(P_PTS.U.uPs, psBase * 2.45);
    gl.uniform1f(P_PTS.U.uAlpha, 0.22);
    gl.uniform1f(P_PTS.U.uBias, 0.003);
    gl.uniform1f(P_PTS.U.uSoft, 1.0);
    bindBuf(P_PTS, B.glow);
    gl.drawArrays(gl.POINTS, 0, B.glow.n);
  }

  // 4. Delicate lines: aura threads, stamen filaments & fine silk cilia
  gl.useProgram(P_LINE.p);
  setSharedUniforms(P_LINE.U, R, asp, meta, baseF, 1.0, 0.0);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);

  if (B.conn.n > 0) {
    gl.uniform1f(P_LINE.U.uAlpha, 0.055);
    gl.uniform1f(P_LINE.U.uBias, -0.004);
    bindBuf(P_LINE, B.conn);
    gl.drawArrays(gl.LINES, 0, B.conn.n);
  }
  if (B.fil.n > 0) {
    gl.uniform1f(P_LINE.U.uAlpha, 0.92);
    gl.uniform1f(P_LINE.U.uBias, 0.002);
    bindBuf(P_LINE, B.fil);
    gl.drawArrays(gl.LINES, 0, B.fil.n);
  }
  if (B.hair.n > 0) {
    gl.uniform1f(P_LINE.U.uAlpha, 0.34);
    gl.uniform1f(P_LINE.U.uBias, 0.004);
    bindBuf(P_LINE, B.hair);
    gl.drawArrays(gl.LINES, 0, B.hair.n);
  }

  requestAnimationFrame(frameLoop);
}
requestAnimationFrame(frameLoop);
