import * as THREE from "./three.module.min.js";

// ===========================================================================
// Words
// ===========================================================================
const params = new URLSearchParams(location.search);
let name = (params.get("name") || "Nikhila").trim();
name = name.charAt(0).toUpperCase() + name.slice(1);
const to = params.get("to") || "f";
const LIT = window.ROSE_LITERAL || {};
const phrases = [];
window.ROSE_LANGUAGES.forEach((l) => {
  const t = l.text || (to === "m" ? l.m : to === "f" ? l.f : null);
  if (t) phrases.push({ lang: l.lang, text: t.split("{n}").join(name), lit: LIT[l.lang] });
});
const english = "I like you, " + name;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

const segmenter = window.Intl && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const graphemes = (s) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));
// Scripts whose letters join or reorder are drawn as one straight run, not letter by letter.
const JOINED = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF]/;
let cursor = 0;

// ===========================================================================
// 2D helpers: shapes, paths, text along a path
// ===========================================================================
function bezier(p0, c1, c2, p, t) {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p[0],
    u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p[1],
  ];
}
function shapePoints(shape, scale, map, steps = 40) {
  const pts = [map(shape.start[0] * scale, shape.start[1] * scale)];
  let cur = shape.start;
  for (const [c1, c2, p] of shape.segs) {
    for (let i = 1; i <= steps; i++) {
      const q = bezier(cur, c1, c2, p, i / steps);
      pts.push(map(q[0] * scale, q[1] * scale));
    }
    cur = p;
  }
  return pts;
}
function toPath(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, L: cum[cum.length - 1] };
}
function pointAt(path, s) {
  const { pts, cum } = path;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m; else hi = m; }
  const f = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  const a = pts[lo], b = pts[hi];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}
function tracePath(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, n) => (n ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}

// Writes sentences along a path; returns where each one landed, for tap lookup.
function writeAlong(ctx, path, size, color, startCursor, hiIndex) {
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  const out = [];
  let s = size * 0.3, c = startCursor;
  const up = (a) => [Math.sin(a) * size * 0.35, -Math.cos(a) * size * 0.35];
  const sepW = ctx.measureText("  ·  ").width;
  while (s < path.L) {
    const i = c++ % phrases.length;
    const text = phrases[i].text;
    const hit = { i, pts: [] };
    const hi = out.length === hiIndex;
    if (hi) { ctx.save(); ctx.fillStyle = "#ffffff"; ctx.shadowColor = "rgba(255,255,255,.95)"; ctx.shadowBlur = size * 0.7; }
    else ctx.fillStyle = color;
    if (JOINED.test(text)) {
      const w = ctx.measureText(text).width;
      if (s + w > path.L) { if (hi) ctx.restore(); break; }
      const a = pointAt(path, s), b = pointAt(path, s + w);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(ang); ctx.textAlign = "left"; ctx.fillText(text, 0, 0); ctx.restore();
      const u = up(ang);
      for (let k = 0; k <= 4; k++) hit.pts.push([a.x + (b.x - a.x) * k / 4 + u[0], a.y + (b.y - a.y) * k / 4 + u[1]]);
      s += w;
    } else {
      ctx.textAlign = "center";
      for (const g of graphemes(text)) {
        const w = ctx.measureText(g).width;
        if (s + w > path.L) break;
        const m = pointAt(path, s + w / 2);
        ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.a); ctx.fillText(g, 0, 0); ctx.restore();
        const u = up(m.a);
        hit.pts.push([m.x + u[0], m.y + u[1]]);
        s += w;
      }
    }
    if (hi) ctx.restore();
    out.push(hit);
    s += sepW;
  }
  return { hits: out, cursor: c };
}

// A drawable texture whose sentences can be looked up by UV and highlighted.
function textTarget(W, H, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const startCursor = cursor;
  const first = paint(ctx, startCursor, null);
  cursor = first.cursor;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const target = {
    tex, lines: first.lines,
    lookup(uv) {
      const px = uv.x * W, py = (1 - uv.y) * H;
      let best = null, bd = Infinity;
      target.lines.forEach((line, li) => line.forEach((s, si) => s.pts.forEach((q) => {
        const d = (q[0] - px) ** 2 + (q[1] - py) ** 2;
        if (d < bd) { bd = d; best = { li, si, i: s.i }; }
      })));
      return best;
    },
    highlight(h) { paint(ctx, startCursor, h); tex.needsUpdate = true; },
  };
  return target;
}

// ===========================================================================
// Rose petals
// ===========================================================================
const PETAL = { start: [0, 0], segs: [
  [[-22, -6], [-60, -38], [-54, -80]],
  [[-50, -106], [-24, -119], [0, -115]],
  [[24, -119], [50, -106], [54, -80]],
  [[60, -38], [22, -6], [0, 0]],
] };
const BOX = { x: -64, y: -124, w: 128, h: 130 };

function petalTexture(px, s, colors) {
  const W = px, H = Math.round(px * BOX.h / BOX.w), k = W / BOX.w;
  const map = (x, y) => [(x - BOX.x) * k, (y - BOX.y) * k];
  const outline = shapePoints(PETAL, 1, map);
  const scales = [0.92, 0.78, 0.64, 0.5, 0.36].slice(0, colors.length);
  const lines = scales.map((sc, ci) => ({
    path: toPath(shapePoints(PETAL, sc, map)),
    size: Math.min((ci === 0 ? 6.6 : 5.6 - ci * 0.3) / s, 11) * k,
    color: colors[ci],
  }));
  return textTarget(W, H, (ctx, c0, hl) => {
    ctx.clearRect(0, 0, W, H);
    tracePath(ctx, outline);
    const base = map(0, 0), tip = map(0, -112);
    const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
    g.addColorStop(0, "#1c0309"); g.addColorStop(0.4, "#5a0b20"); g.addColorStop(0.85, "#8e1633"); g.addColorStop(1, "#a52040");
    ctx.fillStyle = g; ctx.fill();
    ctx.save();
    tracePath(ctx, outline); ctx.clip();
    ctx.shadowColor = "rgba(255,80,120,.5)"; ctx.shadowBlur = 2.2 * k;
    let c = c0;
    const all = lines.map((ln, li) => {
      const r = writeAlong(ctx, ln.path, ln.size, ln.color, c, hl && hl.li === li ? hl.si : -1);
      c = r.cursor;
      return r.hits;
    });
    ctx.restore();
    return { lines: all, cursor: c };
  });
}

// Shape mask for the plain velvet petal backs.
const petalMask = (() => {
  const W = 256, H = 260, k = W / BOX.w;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
  tracePath(x, shapePoints(PETAL, 1, (a, b) => [(a - BOX.x) * k, (b - BOX.y) * k]));
  x.fillStyle = "#fff"; x.fill();
  return new THREE.CanvasTexture(c);
})();

// Curved petal: cupped across its width, edges rolled back and tip curled on outer petals.
// +Z faces the rose center.
function petalGeometry(cup, roll, curl) {
  const w = BOX.w / 100, h = BOX.h / 100;
  const g = new THREE.PlaneGeometry(w, h, 18, 22);
  g.translate(0, h / 2 - (BOX.y + BOX.h) / 100, 0);
  const pos = g.attributes.position, colors = [];
  for (let n = 0; n < pos.count; n++) {
    const x = pos.getX(n), y = pos.getY(n);
    const v = Math.min(Math.max(y / 1.15, 0), 1.05), xn = x / 0.6, x2 = Math.min(xn * xn, 1.3);
    const z = cup * x2 * (0.35 + 0.65 * v) - roll * x2 * v * v - curl * Math.pow(Math.max(0, v - 0.55), 2) * 2.4;
    pos.setZ(n, z);
    const shade = 0.55 + 0.45 * Math.min(v * 1.3, 1);
    colors.push(shade, shade, shade);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// ===========================================================================
// Scene setup
// ===========================================================================
const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80);

scene.add(new THREE.HemisphereLight(0xffe0e8, 0x22040c, 1.7));
const key = new THREE.DirectionalLight(0xfff2f2, 2.4); key.position.set(-2.5, 5, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xff4d75, 1.4); rim.position.set(3, 1.5, -4); scene.add(rim);

const head = new THREE.Group();        // spins
const plant = new THREE.Group();       // stem and leaves, still
scene.add(plant, head);
const pickables = [];

// Petals in a golden-angle spiral, like a real rose: tight upright center, open outer petals.
const N = 26;
const petals = [];
for (let i = 0; i < N; i++) {
  const t = i / (N - 1);
  const s = 0.34 + 0.98 * Math.pow(t, 0.85);
  const px = Math.round(224 + 420 * t);
  const colors = t > 0.6 ? ["#ff7593", "#f85479", "#e83a60", "#cc2a4d", "#a71b3b"]
    : t > 0.3 ? ["#ff86a1", "#fb5f81", "#ea4166", "#cf3254"]
    : ["#ffa9bb", "#ff7c99", "#f2587b"];
  const target = petalTexture(px, s, colors);
  const geo = petalGeometry(0.42 - 0.3 * t, t > 0.45 ? 0.55 * (t - 0.45) / 0.55 : 0, 0.34 * Math.max(0, t - 0.35));
  const front = new THREE.MeshLambertMaterial({
    map: target.tex, emissive: 0xffffff, emissiveMap: target.tex, emissiveIntensity: 0.32,
    vertexColors: true, alphaTest: 0.5, alphaToCoverage: true,
  });
  const back = new THREE.MeshLambertMaterial({
    color: 0x8a1a34, emissive: 0x2a0410, alphaMap: petalMask, alphaTest: 0.5, alphaToCoverage: true, side: THREE.BackSide,
  });
  const pivot = new THREE.Object3D();
  pivot.rotation.y = i * 2.39996;
  const hinge = new THREE.Object3D();
  hinge.position.set(0, 0.02 * (1 - t), -(0.015 + 0.2 * t));
  hinge.scale.setScalar(s);
  const mf = new THREE.Mesh(geo, front), mb = new THREE.Mesh(geo, back);
  mf.userData.target = mb.userData.target = target;
  hinge.add(mf, mb); pivot.add(hinge); head.add(pivot);
  pickables.push(mf, mb);
  petals.push({ hinge, open: 0.04 + 1.32 * Math.pow(t, 1.5), closed: 0.03 + 0.05 * t, delay: 0.9 + (1 - t) * 2.2 });
}

// Sepals under the head.
(function sepals() {
  const c = document.createElement("canvas"); c.width = 128; c.height = 256;
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 256, 0, 0); g.addColorStop(0, "#14361c"); g.addColorStop(1, "#4f9e5e");
  x.fillStyle = g; x.beginPath(); x.moveTo(64, 256); x.bezierCurveTo(8, 200, 36, 70, 64, 0); x.bezierCurveTo(92, 70, 120, 200, 64, 256); x.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(0.4, 0.85, 4, 8); geo.translate(0, 0.425, 0);
  const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide });
  for (let j = 0; j < 5; j++) {
    const pv = new THREE.Object3D(); pv.rotation.y = j * Math.PI * 2 / 5 + 0.3;
    const h = new THREE.Object3D(); h.position.set(0, -0.06, -0.1); h.rotation.x = -2.1;
    h.add(new THREE.Mesh(geo, mat)); pv.add(h); head.add(pv);
  }
  const hip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshLambertMaterial({ color: 0x2f6b3c }));
  hip.position.y = -0.1; hip.scale.y = 0.8; head.add(hip);
})();

// ===========================================================================
// Stem: a curved tube wrapped in green text, with thorns
// ===========================================================================
const STEM_LEN = 7.6;
const stemCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, -0.08, 0), new THREE.Vector3(0.05, -1.5, 0.03), new THREE.Vector3(-0.05, -3.0, 0),
  new THREE.Vector3(0.05, -4.5, -0.03), new THREE.Vector3(-0.04, -6.0, 0), new THREE.Vector3(0, -STEM_LEN, 0),
]);
const STEM_R = 0.065;
(function stem() {
  const W = 2048, H = 256, ROWS = 3, rowH = H / ROWS;
  const repeat = (STEM_LEN * (H / (2 * Math.PI * STEM_R))) / W;
  const target = textTarget(W, H, (ctx, c0, hl) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#173f20"); g.addColorStop(0.5, "#24592f"); g.addColorStop(1, "#173f20");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.font = `600 ${rowH * 0.5}px ${FONT}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    let c = c0;
    const lines = [];
    for (let r = 0; r < ROWS; r++) {
      const y = rowH * (r + 0.5), hits = [];
      let x = 0;
      while (x < W) {
        const i = c++ % phrases.length, txt = phrases[i].text + "  ·  ", w = ctx.measureText(txt).width;
        ctx.fillStyle = hl && hl.li === r && hl.si === hits.length ? "#ffffff" : "#8fe09c";
        ctx.fillText(txt, x, y);
        if (x + w > W) ctx.fillText(txt, x - W, y);
        const pts = [];
        for (let q = 0; q <= 6; q++) pts.push([(x + w * q / 6) % W, y]);
        hits.push({ i, pts });
        x += w;
      }
      lines.push(hits);
    }
    return { lines, cursor: c };
  });
  target.tex.wrapS = target.tex.wrapT = THREE.RepeatWrapping;
  target.tex.repeat.set(repeat, 1);
  const baseLookup = target.lookup;
  target.lookup = (uv) => baseLookup({ x: (uv.x * repeat) % 1, y: uv.y });
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(stemCurve, 160, STEM_R, 12, false),
    new THREE.MeshLambertMaterial({ map: target.tex, emissive: 0xffffff, emissiveMap: target.tex, emissiveIntensity: 0.25 }),
  );
  mesh.userData.target = target;
  plant.add(mesh); pickables.push(mesh);

  const thornMat = new THREE.MeshLambertMaterial({ color: 0x6b2a22 });
  const thornGeo = new THREE.ConeGeometry(0.03, 0.12, 6); thornGeo.translate(0, 0.06, 0);
  for (let n = 0; n < 9; n++) {
    const u = 0.08 + n * 0.1 + 0.03 * Math.sin(n * 7);
    const p = stemCurve.getPointAt(u), a = n * 2.4;
    const th = new THREE.Mesh(thornGeo, thornMat);
    th.position.copy(p).add(new THREE.Vector3(Math.cos(a) * STEM_R, 0, Math.sin(a) * STEM_R));
    th.lookAt(p.clone().add(new THREE.Vector3(Math.cos(a), -0.6, Math.sin(a))));
    th.rotateX(Math.PI / 2);
    plant.add(th);
  }
})();

// ===========================================================================
// Leaves: 3D leaves holding the photos, with a border of green text
// ===========================================================================
const LEAF_Y = [-1.55, -2.75, -3.95, -5.15, -6.35];
const leaves = [];
function loadPhoto(srcs) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => (srcs.length > 1 ? loadPhoto(srcs.slice(1)).then(resolve) : resolve(null));
    img.src = srcs[0];
  });
}
function leafTexture(photo, angle) {
  const W = 1024, H = 640, cx = 520, cy = 320;
  const LEAF = { start: [-480, 0], segs: [[[-300, -300], [200, -330], [470, 0]], [[200, 330], [-300, 300], [-480, 0]]] };
  const id = (x, y) => [x + cx, y + cy];
  const outer = shapePoints(LEAF, 1, id, 60);
  // Serrated edge
  const serr = outer.map((p, n) => {
    const a = outer[Math.max(0, n - 1)], b = outer[Math.min(outer.length - 1, n + 1)];
    const nx = b[1] - a[1], ny = -(b[0] - a[0]), l = Math.hypot(nx, ny) || 1, o = n % 4 < 2 ? 7 : -3;
    return [p[0] + nx / l * o, p[1] + ny / l * o];
  });
  const inner = shapePoints(LEAF, 0.84, id, 60);
  const textPath = toPath(shapePoints(LEAF, 0.92, id, 60));
  return textTarget(W, H, (ctx, c0, hl) => {
    ctx.clearRect(0, 0, W, H);
    tracePath(ctx, serr);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#2e7a3e"); g.addColorStop(1, "#163f20");
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = "#7fd08c"; ctx.lineWidth = 3; ctx.stroke();
    ctx.save();
    tracePath(ctx, inner); ctx.clip();
    if (photo) {
      // Counter-rotate the photo so it stands upright once the leaf is angled.
      const bw = 820, bh = 520, ca = Math.abs(Math.cos(angle)), sa = Math.abs(Math.sin(angle));
      const needW = bw * ca + bh * sa, needH = bw * sa + bh * ca;
      const sc = Math.max(needW / photo.width, needH / photo.height);
      ctx.translate(cx, cy); ctx.rotate(angle);
      ctx.drawImage(photo, -photo.width * sc / 2, -photo.height * sc / 2, photo.width * sc, photo.height * sc);
    } else {
      ctx.fillStyle = "#1f4d2a"; ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    tracePath(ctx, inner); ctx.strokeStyle = "rgba(160,240,170,.6)"; ctx.lineWidth = 3; ctx.stroke();
    ctx.shadowColor = "rgba(120,255,150,.45)"; ctx.shadowBlur = 4;
    const r = writeAlong(ctx, textPath, 30, "#b9f5c2", c0, hl ? hl.si : -1);
    ctx.shadowBlur = 0;
    return { lines: [r.hits], cursor: r.cursor };
  });
}
function leafGeometry() {
  const w = 1.6, h = 1.0;
  const g = new THREE.PlaneGeometry(w, h, 24, 14);
  g.translate(w / 2 - 0.04 * w, 0, 0);
  const pos = g.attributes.position;
  for (let n = 0; n < pos.count; n++) {
    const x = pos.getX(n), y = pos.getY(n), u = x / w, yn = y / (h / 2);
    pos.setZ(n, -0.09 * yn * yn + 0.16 * u * u);
  }
  g.computeVertexNormals();
  return g;
}
const leafGeo = leafGeometry();
LEAF_Y.forEach((y, i) => {
  const right = i % 2 === 1;
  const angle = right ? 0.5 : Math.PI - 0.5;
  const u = -y / STEM_LEN, p = stemCurve.getPointAt(Math.min(u, 1));
  const root = new THREE.Object3D(); root.position.copy(p); root.position.z += 0.02;
  const petiole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.22, 8), new THREE.MeshLambertMaterial({ color: 0x2f6b3c }));
  petiole.rotation.z = -Math.PI / 2; petiole.position.x = 0.11;
  const blade = new THREE.Object3D(); blade.position.x = 0.2;
  root.add(petiole, blade);
  plant.add(root);
  const leaf = { root, blade, angle, right, y, shown: 0, target: 0, mesh: null };
  root.scale.setScalar(0.001);
  leaves.push(leaf);
  loadPhoto(["leaf" + (i + 1) + ".jpg", "photos/leaf" + (i + 1) + ".jpg"]).then((photo) => {
    const target = leafTexture(photo, angle);
    const mat = new THREE.MeshBasicMaterial({ map: target.tex, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(leafGeo, mat);
    mesh.userData.target = target;
    blade.add(mesh); pickables.push(mesh); leaf.mesh = mesh;
  });
});

// Sparkles drifting up around the whole plant.
const sparkles = (function () {
  const n = 220, pos = new Float32Array(n * 3), speed = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const r = 0.5 + Math.random() * 2.6, a = Math.random() * Math.PI * 2;
    pos[k * 3] = Math.cos(a) * r; pos[k * 3 + 1] = -8 + Math.random() * 10.5; pos[k * 3 + 2] = Math.sin(a) * r - 0.4;
    speed[k] = 0.04 + Math.random() * 0.1;
  }
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,225,235,1)"); g.addColorStop(0.3, "rgba(255,120,150,.55)"); g.addColorStop(1, "rgba(255,80,120,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.06, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  return { pos, speed, mat, pts, n };
})();

// ===========================================================================
// Camera: bloom view at the top, then the page scroll walks it down the stem
// ===========================================================================
let dHead = 6, dSide = 6, dAll = 12;
function frame() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  dHead = Math.max(1.8 / Math.tan(hf / 2), 2.0 / Math.tan(vf / 2));
  dSide = Math.max(1.95 / Math.tan(hf / 2), 1.6 / Math.tan(vf / 2));
  dAll = Math.max(2.1 / Math.tan(hf / 2), 5.7 / Math.tan(vf / 2));
  camera.updateProjectionMatrix();
}
const smooth = (a, b, t) => { t = Math.min(Math.max((t - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function scrollProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0;
}
// Where the camera wants to be for a scroll position (p) and bloom progress (b).
function desired(p, b, out) {
  const enter = smooth(0, 0.12, p), outro = smooth(0.86, 1, p);
  const walk = smooth(0.08, 0.86, p);
  let ty = lerp(-0.35, -1.2, enter);
  ty = lerp(ty, -6.4, walk);
  ty = lerp(ty, -3.05, outro);
  const elev = lerp(lerp(0.25 + 0.7 * b, 0.12, enter), 0.1, outro);
  const dist = lerp(lerp(dHead, dSide, enter), dAll, outro);
  out.look.set(0, ty, 0);
  out.pos.set(0, ty + Math.sin(elev) * dist, Math.cos(elev) * dist);
  return { p, enter };
}

// ===========================================================================
// Loop
// ===========================================================================
const ease = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hint = document.getElementById("hint"), endEl = document.getElementById("end");
const want = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const camLook = new THREE.Vector3();
const zoom = { dir: 0, t: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), from: { pos: new THREE.Vector3(), look: new THREE.Vector3() } };
let start = 0, last = 0, spin = 0, visible = true, first = true, measured = 0, slow = 0;

function tick(now) {
  requestAnimationFrame(tick);
  if (!visible) { last = now; return; }
  if (!start) start = now;
  const dt = Math.min((now - (last || now)) / 1000, 0.05);
  last = now;
  const t = (now - start) / 1000;

  // Lower the resolution if the phone struggles.
  if (t > 1 && pixelRatio > 1.2 && measured < 90) {
    measured++; if (dt > 0.024) slow++;
    if (measured === 90 && slow > 35) { pixelRatio = 1.2; renderer.setPixelRatio(pixelRatio); frame(); }
  }

  for (const pt of petals) pt.hinge.rotation.x = -(pt.closed + (pt.open - pt.closed) * ease((t - pt.delay) / 3));
  const b = ease((t - 0.4) / 5);
  head.scale.setScalar(0.75 + 0.25 * b);
  if (zoom.dir === 0) spin += dt * 0.14;
  head.rotation.y = spin;

  const st = desired(scrollProgress(), b, want);
  // Leaves unfold one by one as the camera reaches them, then stay open.
  for (const lf of leaves) {
    if (want.look.y < lf.y + 0.75 && t > 4) lf.target = 1;
    lf.shown += (lf.target - lf.shown) * (1 - Math.exp(-dt * 2.6));
    const k = lf.shown;
    lf.root.scale.setScalar(Math.max(0.001, k));
    lf.root.rotation.z = lerp(lf.right ? 1.35 : Math.PI - 1.35, lf.angle, k);
    lf.blade.rotation.x = (1 - k) * 1.3;
  }
  hint.classList.toggle("on", t > 5 && st.p < 0.03);
  endEl.style.opacity = smooth(0.9, 1, st.p).toFixed(3);

  sparkles.mat.opacity = 0.8 * ease((t - 1.5) / 2);
  for (let k = 0; k < sparkles.n; k++) {
    let y = sparkles.pos[k * 3 + 1] + sparkles.speed[k] * dt;
    if (y > 2.5) y = -8;
    sparkles.pos[k * 3 + 1] = y;
  }
  sparkles.pts.geometry.attributes.position.needsUpdate = true;

  if (zoom.dir) {
    zoom.t = Math.min(1, zoom.t + dt / 0.9);
    const k = easeIO(zoom.t);
    if (zoom.dir > 0) {
      camera.position.lerpVectors(zoom.from.pos, zoom.pos, k);
      camLook.lerpVectors(zoom.from.look, zoom.look, k);
    } else {
      camera.position.lerpVectors(zoom.pos, want.pos, k);
      camLook.lerpVectors(zoom.look, want.look, k);
      if (zoom.t >= 1) zoom.dir = 0;
    }
  } else if (first) {
    camera.position.copy(want.pos); camLook.copy(want.look); first = false;
  } else {
    const f = 1 - Math.exp(-dt * 7);
    camera.position.lerp(want.pos, f); camLook.lerp(want.look, f);
  }
  camera.lookAt(camLook);
  renderer.render(scene, camera);
}

frame();
canvas.classList.add("ready");
document.getElementById("loading").remove();
requestAnimationFrame(tick);
let lastW = window.innerWidth, lastH = window.innerHeight;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 120) return;
  lastW = window.innerWidth; lastH = window.innerHeight;
  frame();
});
document.addEventListener("visibilitychange", () => { visible = !document.hidden; });

// ===========================================================================
// Tap: fly to the sentence and explain it
// ===========================================================================
const root = document.documentElement;
const card = {
  lang: document.getElementById("card-lang"), native: document.getElementById("card-native"),
  en: document.getElementById("card-en"), lit: document.getElementById("card-lit"),
};
const raycaster = new THREE.Raycaster();
let zoomed = null;

function tap(x, y) {
  const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(pickables, false)[0];
  if (!hit || !hit.uv) return;
  const target = hit.object.userData.target;
  const found = target.lookup(hit.uv);
  if (!found) return;
  target.highlight(found);
  zoomed = target;

  zoom.from.pos.copy(camera.position); zoom.from.look.copy(camLook);
  const dir = camera.position.clone().sub(hit.point).normalize();
  zoom.pos.copy(hit.point).add(dir.multiplyScalar(1.6));
  zoom.look.copy(hit.point);
  zoom.t = 0; zoom.dir = 1;

  const p = phrases[found.i];
  card.lang.textContent = p.lang;
  card.native.textContent = p.text;
  card.en.textContent = p.lang === "English" ? "" : "English: " + english;
  card.lit.textContent = p.lit ? "Word for word: \u201C" + p.lit + "\u201D" : "";
  root.classList.add("zoomed");
}
function unzoom() {
  const tg = zoomed; zoomed = null;
  zoom.t = 0; zoom.dir = -1;
  setTimeout(() => tg.highlight(null), 450);
  root.classList.remove("zoomed");
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#share")) return;
  if (zoomed) return unzoom();
  tap(e.clientX, e.clientY);
});

document.getElementById("end-text").textContent = english;
document.getElementById("end-count").textContent = "in " + phrases.length + " languages";

const share = document.getElementById("share");
share.addEventListener("click", () => {
  const url = location.href;
  if (navigator.share) navigator.share({ title: "A rose for " + name, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => { share.textContent = "Link copied"; });
});
