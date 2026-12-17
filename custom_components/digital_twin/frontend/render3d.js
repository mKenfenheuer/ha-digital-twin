// Real-time 3D digital twin built with three.js (bundled in ./vendor).
// Plan coordinates (cm, x right / y down) map to world metres: x -> x, y -> z,
// elevation -> y (up).

import * as THREE from "./vendor/three.js";
import { deviceInfo, defaultDeviceZ } from "./glyphs.js";
import { moonPhasePath, skyState } from "./astro.js";
import { weatherState } from "./weather.js";
import { floorCanvas } from "./materials.js";
import { BLELOC_COLOR } from "./bleloc.js";

const floorTextures = new Map();
function floorTexture(kind) {
  const canvas = floorCanvas(kind);
  if (!canvas) return null;
  if (!floorTextures.has(kind)) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    floorTextures.set(kind, tex);
  }
  return floorTextures.get(kind);
}
import {
  dist,
  esc,
  humidityColor,
  openingGeometry,
  LINE_KINDS,
  formatValue,
  offsetPolygon,
  polygonArea,
  clipHalf,
  roofFaces,
  roofDrainage,
  columnHeight,
  roofOutline,
  isConvex,
  roofWallEdges,
  pointInPolygon,
  polygonCentroid,
  pvModules,
  roofHeightAt,
  serpentine,
  stairLayout,
  railingEdges,
  alongWall,
  heightToNextLevel,
  unitOf,
  domainOf,
  round,
  stateOf,
  temperatureColor,
  storeyIndex,
} from "./model.js";
import { gableRidge, lineFlow, openFraction, pvLive, roofUnder, roomLive, wallPieces } from "./render2d.js";

const S = 0.01; // cm -> m
const MAX_POINT_LIGHTS = 16;
const MAX_SHADOW_LIGHTS = 8;

const SHAPE_STYLE = {
  lawn: { color: "#7cb860", h: 2 },
  bed: { color: "#7a5a3a", h: 15 },
  hedge: { color: "#3f7d3a", h: 120 },
  path: { color: "#bdb7af", h: 3 },
  terrace: { color: "#c8a27a", h: 15 },
  driveway: { color: "#a8a29e", h: 2 },
  pool: { color: "#3ea6dc", h: 3, emissive: 0.15 },
  stairs: { color: "#d6d3d1", h: 20 },
  carport: { color: "#94a3b8", h: 4 },
  furniture: { color: "#a8a29e", h: 75 },
  slab: { color: "#d4d4d8", h: 20 },
  other: { color: "#94a3b8", h: 5 },
};

const HVAC = { heat: 0xf97316, cool: 0x38bdf8, fan: 0xe2e8f0 };

/**
 * White texture whose transparency is computed per pixel. Canvas gradients are
 * avoided on purpose: Safari dithers them, and WebGL amplifies that noise in
 * nearly transparent pixels into coloured speckles.
 */
function alphaTexture(w, h, alphaAt) {
  // Built from raw pixels, not a canvas: browsers with fingerprinting protection
  // (Safari, Firefox, Brave) add random noise to canvas pixels, which showed as grain.
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Rows are stored bottom-up, so the image keeps the canvas orientation.
      const i = ((h - 1 - y) * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, alphaAt(x, y))));
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  glowTexture = alphaTexture(128, 128, (x, y) => {
    const r = Math.hypot(x - 63.5, y - 63.5) / 64;
    if (r >= 1) return 0;
    // Bright core, soft falloff (as the former gradient stops 1 / 0.55 / 0).
    return r < 0.25 ? 1 - (r / 0.25) * 0.45 : 0.55 * Math.pow(1 - (r - 0.25) / 0.75, 2);
  });
  return glowTexture;
}

let awningTexture = null;
function getAwningTexture() {
  if (awningTexture) return awningTexture;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 16;
  const g = c.getContext("2d");
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? "#f5f5f4" : "#2f7f86";
    g.fillRect(i * 16, 0, 16, 16);
  }
  awningTexture = new THREE.CanvasTexture(c);
  awningTexture.colorSpace = THREE.SRGBColorSpace;
  return awningTexture;
}

const v3 = (x, y, z) => new THREE.Vector3(x * S, y * S, z * S);

function norm(v) {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

function planShape(pts) {
  const shape = new THREE.Shape();
  pts.forEach((p, i) => (i ? shape.lineTo(p[0] * S, -p[1] * S) : shape.moveTo(p[0] * S, -p[1] * S)));
  shape.closePath();
  return shape;
}

/** Horizontal slab from a plan polygon, top at y=0 (cm thickness h). */
function slabGeometry(pts, h, holes = []) {
  const shape = planShape(pts);
  for (const hole of holes) shape.holes.push(planShape(hole));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.5, h) * S, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Geometry from a list of triangles given as [x,y,z] in cm. */
function triGeometry(tris) {
  const pos = [];
  for (const t of tris) for (const p of t) pos.push(p[0] * S, p[1] * S, p[2] * S);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

const quad = (a, b, c, d) => [
  [a, b, c],
  [a, c, d],
];

/**
 * Keep the sloped roof faces only. The vertical gable triangles are left
 * open: the walls below reach up to the roof and close it at the wall line.
 */
function splitRoof(tris) {
  const top = [];
  for (const [a, b, c] of tris) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    if (Math.abs(n[1]) / len > 0.25) top.push([a, b, c]);
  }
  return { top: top.length ? triGeometry(top) : null, topTris: top };
}

/** Roof surfaces for gable, hip, shed and flat roofs: { top, topTris }. */
function roofGeometry(el) {
  const base = roofOutline(el);
  const pitch = Math.tan(((el.pitch ?? 35) * Math.PI) / 180);
  const P = (p, h = 0) => [p[0], h, p[1]];
  const tris = [];
  if (el.style === "flat") {
    return { top: slabGeometry(base, 25), topTris: [[[0, 25, 0], [0, 25, 100], [100, 25, 0]]] };
  }
  // Hip roofs over other outlines or with sides against a wall (a bay), and pyramids.
  if (el.style === "pyramid" || (el.style === "hip" && (base.length !== 4 || roofWallEdges(el).size))) {
    const faces = roofFaces(el);
    if (faces) {
      for (const { poly, plane } of faces) {
        const lift = (p) => P(p, plane.a * p[0] + plane.b * p[1] + plane.c);
        for (let i = 1; i < poly.length - 1; i++) tris.push([lift(poly[0]), lift(poly[i]), lift(poly[i + 1])]);
      }
      return splitRoof(tris);
    }
  }
  if ((el.style === "gable" || el.style === "hip") && base.length === 4) {
    const r = gableRidge({ ...el, points: base });
    const [a, b, c, d] = base;
    const span = r.alongAB ? dist(b, c) : dist(a, b);
    const h = (span / 2) * pitch;
    let rA = r.ridgeA;
    let rB = r.ridgeB;
    if (el.style === "hip") {
      const L = dist(rA, rB);
      const inset = Math.min(span / 2, L / 2 - 1);
      const u = norm([rB[0] - rA[0], rB[1] - rA[1]]);
      rA = [rA[0] + u[0] * inset, rA[1] + u[1] * inset];
      rB = [rB[0] - u[0] * inset, rB[1] - u[1] * inset];
    }
    const RA = P(rA, h);
    const RB = P(rB, h);
    if (r.alongAB) {
      tris.push(...quad(P(a), P(b), RB, RA), ...quad(P(c), P(d), RA, RB));
      tris.push([P(d), P(a), RA], [P(b), P(c), RB]);
    } else {
      tris.push(...quad(P(b), P(c), RB, RA), ...quad(P(d), P(a), RA, RB));
      tris.push([P(a), P(b), RA], [P(c), P(d), RB]);
    }
    return splitRoof(tris);
  }
  if (el.style === "shed") {
    const [a, b] = base;
    const u = norm([b[0] - a[0], b[1] - a[1]]);
    const n = [-u[1], u[0]];
    const heightAt = (p) => Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]) * pitch;
    const c0 = base[0];
    for (let i = 1; i < base.length - 1; i++) {
      tris.push([P(c0, heightAt(c0)), P(base[i], heightAt(base[i])), P(base[i + 1], heightAt(base[i + 1]))]);
    }
    for (let i = 0; i < base.length; i++) {
      const p = base[i];
      const q = base[(i + 1) % base.length];
      if (heightAt(p) + heightAt(q) > 1) tris.push(...quad(P(p), P(q), P(q, heightAt(q)), P(p, heightAt(p))));
    }
    return splitRoof(tris);
  }
  // Pyramid over any polygon.
  const c = polygonCentroid(base);
  let minD = Infinity;
  for (let i = 0; i < base.length; i++) {
    const p = base[i];
    const q = base[(i + 1) % base.length];
    const l = dist(p, q) || 1;
    minD = Math.min(minD, Math.abs((q[0] - p[0]) * (p[1] - c[1]) - (p[0] - c[0]) * (q[1] - p[1])) / l);
  }
  const apex = P(c, minD * pitch);
  for (let i = 0; i < base.length; i++) tris.push([P(base[i]), P(base[(i + 1) % base.length]), apex]);
  return splitRoof(tris);
}

// ------------------------------------------------------------ roof valleys
// Where two roofs overlap (main roof and cross gable), each one is cut away
// where it lies below the other, so they meet in valleys instead of running
// through each other. Works in plan coordinates with half-planes.

/** Height plane h = a·x + b·y + c of a roof triangle ([x, h, y] points), or null if vertical. */
function heightPlane([p, q, r], dh = 0) {
  const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const nx = u[1] * v[2] - u[2] * v[1];
  const ny = u[2] * v[0] - u[0] * v[2];
  const nz = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(ny) < 1e-9) return null;
  const a = -nx / ny;
  const b = -nz / ny;
  return { a, b, c: p[1] + dh - a * p[0] - b * p[2] };
}

/** The space under a convex roof: footprint half-planes plus its surface planes (absolute heights). */
function roofVolume(el, baseAbs) {
  if (el.style === "flat") return null;
  const poly = roofOutline(el);
  if (poly.length < 3 || !isConvex(poly)) return null;
  const sgn = polygonArea(poly) > 0 ? 1 : -1;
  const sides = poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    // Inside is where the cross product has the polygon's orientation.
    return { a: sgn * (q[1] - p[1]), b: -sgn * (q[0] - p[0]), c: sgn * ((q[0] - p[0]) * p[1] - (q[1] - p[1]) * p[0]) };
  });
  const planes = [];
  for (const t of roofGeometry(el).topTris) {
    const pl = heightPlane(t, baseAbs);
    if (pl && !planes.some((o) => Math.abs(o.a - pl.a) < 1e-6 && Math.abs(o.b - pl.b) < 1e-6 && Math.abs(o.c - pl.c) < 0.01)) planes.push(pl);
  }
  return planes.length ? { sides, planes, baseAbs } : null;
}

/** Roof triangles minus the parts that lie below one of the other roof volumes. */
function cutRoofTris(tris, baseAbs, volumes) {
  const out = [];
  for (const t of tris) {
    const own = heightPlane(t, baseAbs);
    let pieces = [t.map((p) => [p[0], p[2]])];
    if (own) {
      for (const vol of volumes) {
        // Below the other roof: own height < its surface plane (2 cm tolerance).
        const below = vol.planes.map((pl) => ({ a: own.a - pl.a, b: own.b - pl.b, c: own.c - pl.c + 2 }));
        // Only above the other roof's eaves: a lower roof (a bay) under an overhang stays.
        const aboveEaves = { a: -own.a, b: -own.b, c: -own.c + vol.baseAbs };
        const hps = [...vol.sides, aboveEaves, ...below];
        const next = [];
        for (const piece of pieces) {
          let cur = piece;
          for (const h of hps) {
            const outside = clipHalf(cur, { a: -h.a, b: -h.b, c: -h.c });
            if (outside.length >= 3) next.push(outside);
            cur = clipHalf(cur, h);
            if (cur.length < 3) break;
          }
        }
        pieces = next;
      }
    }
    for (const poly of pieces) {
      const lift = (p) => [p[0], own ? own.a * p[0] + own.b * p[1] + own.c - baseAbs : t[0][1], p[1]];
      for (let i = 1; i < poly.length - 1; i++) {
        const tri = [lift(poly[0]), lift(poly[i]), lift(poly[i + 1])];
        const area = Math.abs((tri[1][0] - tri[0][0]) * (tri[2][2] - tri[0][2]) - (tri[1][2] - tri[0][2]) * (tri[2][0] - tri[0][0]));
        if (area > 0.5) out.push(tri);
      }
    }
  }
  return out;
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.map && m.map !== glowTexture && ![...floorTextures.values()].includes(m.map) && m.map !== awningTexture) m.map.dispose();
        m.dispose();
      }
    }
  });
}

export class Twin3D {
  constructor(host, { onTap, onMoreInfo } = {}) {
    this.host = host;
    this.onTap = onTap;
    // Opens HA's more-info dialog for an entity (devices located by BLE-Loc).
    this.onMoreInfo = onMoreInfo;
    // cut: 1 = whole house; lower values slice the house horizontally from the top down.
    this.options = { explode: 0, cut: 1, showRoof: true, focusId: null, roomMode: "auto", labels: true, underground: false, bleloc: true };
    this.hass = null;
    this.config = null;
    this._buildKey = "";
    this._fitted = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // The scene is mostly static: shadow maps are redrawn only when something moved.
    this.renderer.shadowMap.autoUpdate = false;
    this._shadowDirty = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Clipping planes cut the roof at the height cut and attic walls at the roof slopes.
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = "dt3-canvas";
    host.appendChild(this.renderer.domElement);

    this.labelLayer = document.createElement("div");
    this.labelLayer.className = "dt3-labels";
    host.appendChild(this.labelLayer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
    this.camera.position.set(14, 16, 22);
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 200;
    this.controls.screenSpacePanning = false;

    this.hemi = new THREE.HemisphereLight(0xdbeafe, 0x6b7280, 1.4);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.moonLight = new THREE.DirectionalLight(0xa9c1ff, 0);
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.bias = -0.0005;
    this.moonLight.shadow.normalBias = 0.02;
    this.scene.add(this.moonLight, this.moonLight.target);
    this._buildSky();
    this._buildWeather();

    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(150, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x9cbf86, roughness: 1 })
    );
    this.ground.position.y = -0.03;
    this.ground.receiveShadow = true;
    // The ground does not hide what lies under it (pipes), but the house still does.
    this.ground.material.depthWrite = false;
    this.ground.renderOrder = -2;
    this.scene.add(this.ground);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    // Devices located by BLE-Loc live outside the rebuilt scene: they only move.
    this.bleRoot = new THREE.Group();
    this.scene.add(this.bleRoot);
    this._ble = new Map();
    this._bleDevices = [];

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._time = { last: performance.now(), elapsed: 0 };
    // Animation state (open fraction of doors, windows, covers) survives rebuilds.
    this._anim = new Map();
    this.dynamic = [];
    this.animated = [];
    this.labels = [];
    this.pickables = [];
    this.levelGroups = [];
    this.snowMats = [];
    this.snowCaps = [];
    this.snowFree = [];
    this.crowns = [];
    this.lampLights = [];
    this.wx = null;

    this._onDown = (e) => (this._down = { x: e.clientX, y: e.clientY, t: performance.now() });
    this._onUp = (e) => this._handleTap(e);
    this.renderer.domElement.addEventListener("pointerdown", this._onDown);
    this.renderer.domElement.addEventListener("pointerup", this._onUp);
    this._resize = new ResizeObserver(() => this.resize());
    this._resize.observe(host);
    this.resize();
  }

  // ------------------------------------------------------------ public API

  setConfig(config) {
    this.config = config;
    this._rebuildIfNeeded();
  }

  setOptions(opts) {
    Object.assign(this.options, opts);
    this._rebuildIfNeeded();
    this._applyFocus();
    if (this.hass) this.setHass(this.hass);
    this._syncBle();
  }

  setHass(hass) {
    this.hass = hass;
    if (!this.config) return;
    const ws = weatherState(hass, this.config.settings);
    const changed = (ws?.state || null) !== (this.wx?.state || null) || this._wxOff !== (this.config.settings?.weather_fx === false);
    if (changed) {
      this._wxOff = this.config.settings?.weather_fx === false;
      this.wx = this._wxOff ? null : ws;
      this._applySnow();
    }
    this._updateSky(changed);
    for (const d of this.dynamic) d(hass);
    this._assignLampShadows();
    this._shadowDirty = true;
  }

  /**
   * Only a few shadow maps fit into a shader, so they go to the brightest lamps that
   * are on. A lamp without a shadow would shine through every wall, so it stays dark
   * (its glow still shows); with at most MAX_SHADOW_LIGHTS lamps on, all of them light.
   */
  _assignLampShadows() {
    const on = (this.lampLights || []).filter((l) => l.userData.want > 0).sort((a, b) => b.userData.want - a.userData.want);
    const lit = new Set(on.slice(0, MAX_SHADOW_LIGHTS));
    for (const l of this.lampLights || []) {
      const cast = lit.has(l);
      if (l.castShadow !== cast) l.castShadow = cast;
      l.intensity = cast ? l.userData.want : 0;
    }
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._time.last = performance.now();
    this.renderer.setAnimationLoop(() => this._tick());
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
  }

  resetCamera() {
    this._fitted = false;
    this._fit();
  }

  /**
   * Point the camera at the visible house (the garden only if nothing else shows).
   * view: { position: [x, y, z], target: [x, y, z] } in metres, or a direction:
   * azimuth in compass degrees (0 = from the north, 180 = from the south; empty = the
   * default diagonal) and elevation in degrees (90 = straight down). zoom > 1 comes closer.
   */
  setView({ position = null, target = null, azimuth = null, elevation = null, zoom = 1 } = {}) {
    // The first fit also sizes the shadow cameras.
    if (!this._fitted) this._fit();
    if (position && target) {
      this.controls.target.set(...target);
      this.camera.position.set(...position);
      this.controls.update();
      return;
    }
    const box = new THREE.Box3();
    const visible = this.levelGroups.filter((g) => g.visible);
    for (const g of visible) if (g.userData.level.kind !== "garden") box.expandByObject(g);
    if (box.isEmpty()) for (const g of visible) box.expandByObject(g);
    if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(12, 3, 9));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    let dir;
    if (azimuth === null || azimuth === undefined || azimuth === "") {
      const e = elevation ?? 40;
      if (e >= 89.5) dir = new THREE.Vector3(0, 1, 0.0001);
      else {
        // The default diagonal, tilted to the requested elevation.
        const flat = new THREE.Vector3(0.45, 0, 0.75).normalize();
        const r = (e * Math.PI) / 180;
        dir = new THREE.Vector3(flat.x * Math.cos(r), Math.sin(r), flat.z * Math.cos(r));
      }
    } else {
      const north = this.config?.settings?.north || 0;
      const a = ((azimuth - north) * Math.PI) / 180;
      const r = (Math.min(89.9, elevation ?? 25) * Math.PI) / 180;
      dir = new THREE.Vector3(Math.sin(a) * Math.cos(r), Math.sin(r), -Math.cos(a) * Math.cos(r));
      // Straight down keeps north of the plan at the top.
      if (r > 1.566) dir.set(0, 1, 0.0001);
    }
    dir.normalize();
    // Fit the corners of the box into the view: x/y in the camera plane, z towards the camera.
    const radius = Math.max(2, size.length() / 2);
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanH = tanV * this.camera.aspect;
    const fwd = dir.clone().negate();
    const worldUp = Math.abs(dir.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const right = fwd.clone().cross(worldUp).normalize();
    const camUp = right.clone().cross(fwd).normalize();
    let need = 0;
    for (const cx of [box.min.x, box.max.x]) {
      for (const cy of [box.min.y, box.max.y]) {
        for (const cz of [box.min.z, box.max.z]) {
          const c = new THREE.Vector3(cx, cy, cz).sub(center);
          const z = c.dot(dir);
          need = Math.max(need, z + Math.abs(c.dot(right)) / tanH, z + Math.abs(c.dot(camUp)) / tanV);
        }
      }
    }
    const d = Math.max(2, need * 1.08) / Math.max(0.1, zoom || 1);
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(dir, d);
    this.camera.near = Math.max(0.05, radius / 100);
    this.camera.far = Math.max(this.camera.far, d * 6);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Current camera as { position, target } in metres (rounded), for a dashboard card. */
  cameraState() {
    const r = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100);
    return { position: r(this.camera.position), target: r(this.controls.target) };
  }

  dispose() {
    this.stop();
    this._resize.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this._onDown);
    this.renderer.domElement.removeEventListener("pointerup", this._onUp);
    this.controls.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelLayer.remove();
  }

  resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ build

  _rebuildIfNeeded() {
    if (!this.config) return;
    const o = this.options;
    const key = JSON.stringify([this.config.levels, this.config.settings, o.explode, o.cut, o.showRoof, !!o.underground, o.trees !== false, o.focusId || null]);
    if (key === this._buildKey) return;
    this._buildKey = key;
    this._build();
    this._applySnow();
    this._shadowDirty = true;
    this._applyFocus();
    // The rebuild removed every label; the BLE-Loc devices get theirs back.
    for (const o of this._ble.values()) this._bleLabel(o);
    this._syncBle();
    if (this.hass) this.setHass(this.hass);
    if (!this._fitted) this._fit();
  }

  _clear() {
    for (const l of this.labels) l.div.remove();
    this.labels = [];
    this.dynamic = [];
    this.animated = [];
    this.pickables = [];
    this.levelGroups = [];
    this.pointLights = 0;
    this.lampLights = [];
    this.snowMats = [];
    this.snowCaps = [];
    this.snowFree = [];
    this.crowns = [];
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      disposeTree(child);
    }
  }

  _build() {
    this._clear();
    this.mats = {
      lampOnly: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      wall: new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.9 }),
      wallTop: new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.9 }),
      snow: new THREE.MeshStandardMaterial({ color: 0xf6f8fb, roughness: 0.95 }),
      grass: new THREE.MeshStandardMaterial({ color: 0x6f9a58, roughness: 1 }),
      frame: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x7c5a3a, roughness: 1 }),
      device: new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 }),
      pick: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    };
    const levels = [...(this.config.levels || [])]
      .filter((l) => l.show_in_3d !== false)
      .sort((a, b) => (a.elevation || 0) - (b.elevation || 0));
    // Downpipes end on the ground below the lowest level.
    this._groundE = levels.length ? Math.min(0, levels[0].elevation || 0) : 0;
    // Height cut: a horizontal plane moving from the top of the house down.
    const house = levels.filter((l) => l.kind !== "garden");
    const cut = Math.max(0, Math.min(1, this.options.cut ?? 1));
    if (cut >= 0.999 || !house.length) {
      this._cutE = Infinity;
    } else {
      const minE = Math.min(...house.map((l) => l.elevation || 0));
      const topE = Math.max(
        ...house.map((l) => (l.elevation || 0) + Math.max(l.height || 0, l.elements.some((e) => e.type === "roof") ? 450 : 0))
      );
      this._cutE = minE + 20 + cut * (topE - minE - 20);
    }
    // Footprints of every level, used to close the gap between storeys.
    // Exploding separates storeys, so the garden, ground floor and garage stay together.
    const storey = storeyIndex(levels);
    this._storey = storey;
    // "Up to" a storey: walls do not rise into the storeys and roofs that are hidden.
    const focus = levels.find((l) => l.id === this.options.focusId);
    const topStorey = focus ? storey.get(focus.id) : Infinity;
    const shown = (l) => storey.get(l.id) <= topStorey;
    // What lies above a wall: the floors of higher levels (rooms, with 60 cm to spare,
    // since an upper floor may be set back from the walls below) and roofs.
    this._footprints = levels
      .filter((l) => l.kind !== "garden" && shown(l))
      .flatMap((l) => [
        {
          elevation: l.elevation || 0,
          floor: true,
          polys: l.elements.filter((e) => e.type === "room" && e.points?.length > 2).map((e) => offsetPolygon(e.points, 60)),
        },
        {
          elevation: l.elevation || 0,
          floor: false,
          polys: this.options.showRoof
            ? l.elements.filter((e) => e.type === "roof" && e.points?.length > 2).map((e) => offsetPolygon(roofOutline(e), 30))
            : [],
        },
      ])
      .filter((f) => f.polys.length);
    const levelY = (l) => ((l.elevation || 0) + this.options.explode * storey.get(l.id)) * S;
    this._cutPlane = Number.isFinite(this._cutE) ? new THREE.Plane(new THREE.Vector3(0, -1, 0), this._cutE * S) : null;
    // Roof volumes: walls reaching into a roof are trimmed along its slopes.
    this._roofClips = [];
    if (this.options.showRoof) {
      for (const l of levels.filter(shown)) {
        for (const r of l.elements) {
          if (r.type !== "roof" || !r.points || r.points.length < 3) continue;
          const baseCm = r.base ?? (l.kind === "roof" ? 0 : l.height || 260);
          const yOff = levelY(l) + baseCm * S;
          const planes = [];
          const seen = new Set();
          let maxH = 0;
          for (const [a, b, c] of roofGeometry(r).topTris) {
            maxH = Math.max(maxH, a[1], b[1], c[1]);
            const A = new THREE.Vector3(a[0] * S, a[1] * S + yOff, a[2] * S);
            const B = new THREE.Vector3(b[0] * S, b[1] * S + yOff, b[2] * S);
            const C = new THREE.Vector3(c[0] * S, c[1] * S + yOff, c[2] * S);
            const n = B.clone().sub(A).cross(C.clone().sub(A)).normalize();
            if (n.y < 0) n.negate();
            // Keep what is below the roof surface.
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n.negate(), A);
            const key = [plane.normal.x, plane.normal.y, plane.normal.z, plane.constant].map((v) => v.toFixed(3)).join();
            if (!seen.has(key)) {
              seen.add(key);
              planes.push(plane);
            }
          }
          this._roofClips.push({ el: r, poly: roofOutline(r), baseAbs: (l.elevation || 0) + baseCm, topAbs: (l.elevation || 0) + baseCm + maxH, planes, mats: new Map() });
        }
      }
    }
    levels.forEach((level) => {
      const g = new THREE.Group();
      g.userData.level = level;
      g.position.y = levelY(level);
      this.root.add(g);
      this.levelGroups.push(g);
      this._buildLevel(level, g);
    });
    // Everything visible receives shadows; otherwise lamps inside would light gutters,
    // railings and pipes outside straight through the walls.
    // Both sides of every surface cast shadows: with only the far side (the default),
    // a wall and a spot just behind it are nearly the same distance from a lamp, and the
    // light slipped through at corners and along the top and foot of walls.
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.lampOnly) o.receiveShadow = true;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m && m.shadowSide !== THREE.DoubleSide) m.shadowSide = THREE.DoubleSide;
      }
    });
    // Ground below everything at the lowest level.
    const minY = levels.length ? (levels[0].elevation || 0) * S : 0;
    this.ground.position.y = Math.min(0, minY) - 0.03;
  }

  _buildLevel(level, g) {
    const elev = level.elevation || 0;
    // Levels completely above the cut are not built (the garden always is).
    if (level.kind !== "garden" && elev >= this._cutE) return;
    const wallH = Math.max(5, this._cutE - elev);
    const below = (h) => elev + h <= this._cutE;
    for (const el of level.elements) {
      try {
        switch (el.type) {
          case "room":
            this._room(el, level, g);
            break;
          case "shape":
            this._shape(el, g, level);
            break;
          case "tree":
            if (this.options.trees !== false) this._tree(el, g);
            break;
          case "column":
            this._column(el, level, g);
            break;
          case "wall":
            this._wall(el, level, g, wallH);
            break;
          case "door":
            this._door(el, level, g, wallH);
            break;
          case "window":
            this._window(el, level, g, wallH);
            break;
          case "device":
            if (below(el.z ?? defaultDeviceZ(deviceInfo(this.hass, el).visual, level.height))) this._device(el, level, g);
            break;
          case "roof":
            // Cut through the roof instead of removing it, so rooms under the roof stay visible.
            if (this.options.showRoof && below(el.base ?? (level.kind === "roof" ? 0 : level.height || 260))) this._roof(el, level, g);
            break;
          case "label":
            this._label(g, v3(el.x, 20, el.y), () => esc(el.text), "free");
            break;
          case "pv":
            this._pv(el, level, g, below);
            break;
          case "line":
            this._line(el, level, g);
            break;
          default:
            break;
        }
      } catch (err) {
        // A malformed element must not break the whole scene.
        // eslint-disable-next-line no-console
        console.warn("digital-twin: cannot build", el, err);
      }
    }
    // The ceiling keeps lamp light inside even when the level above is hidden or cut away.
    // Rooms open up to the roof (no floor above, a shown roof over them) have none: the
    // roof is their ceiling.
    if (!["garden", "roof"].includes(level.kind)) {
      const ceiling = (level.height || 260) * S;
      const elev = level.elevation || 0;
      for (const el of level.elements) {
        if (el.type !== "room" || !el.points || el.points.length < 3) continue;
        const c = polygonCentroid(el.points);
        const floorAbove = (this._footprints || []).some((f) => f.floor && f.elevation > elev && f.polys.some((poly) => pointInPolygon(c, poly)));
        const roofAbove = (this._roofClips || []).some((r) => r.el.style !== "flat" && r.baseAbs > elev && pointInPolygon(c, r.poly));
        if (!floorAbove && roofAbove) continue;
        const m = this._lampOnly(slabGeometry(el.points, 12));
        m.position.y = ceiling;
        g.add(m);
      }
    }
  }

  /**
   * A mesh that only blocks lamp light: it casts shadows for point lights, but not
   * for the sun or the moon, and it is never drawn. Used for ceilings and the parts
   * of walls removed by the height cut, so lamps do not shine over them.
   */
  _lampOnly(geo) {
    const m = new THREE.Mesh(geo, this.mats.lampOnly);
    m.castShadow = true;
    m.receiveShadow = false;
    m.userData.lampOnly = true;
    const all = (geometry) => geometry.setDrawRange(0, Infinity);
    m.onBeforeRender = (r, sc, cam, geometry) => geometry.setDrawRange(0, 0);
    m.onAfterRender = (r, sc, cam, geometry) => all(geometry);
    // Directional lights (sun, moon) render their shadows with an orthographic camera.
    m.onBeforeShadow = (r, o, cam, shadowCam, geometry) => geometry.setDrawRange(0, shadowCam.isOrthographicCamera ? 0 : Infinity);
    m.onAfterShadow = (r, o, cam, shadowCam, geometry) => all(geometry);
    return m;
  }

  _pickable(obj, id) {
    obj.traverse((o) => {
      if (o.isMesh) {
        o.userData.elementId = id;
        this.pickables.push(o);
      }
    });
  }

  _label(group, pos, html, cls = "") {
    const div = document.createElement("div");
    div.className = `dt3-label ${cls}`;
    div.style.display = "none";
    this.labelLayer.appendChild(div);
    const label = { div, pos, group, html, last: "" };
    this.labels.push(label);
    return label;
  }

  _room(el, level, g) {
    if (!el.points || el.points.length < 3) return;
    // Floor material texture (1 m per repeat; the extruded slab's UVs are in metres).
    const map = floorTexture(el.floor);
    const base = new THREE.Color(map ? "#ffffff" : el.color || "#e7e1d6");
    const mat = new THREE.MeshStandardMaterial({
      color: base.clone(),
      map,
      roughness: el.floor === "marble" || el.floor === "tiles" ? 0.35 : el.floor === "carpet" ? 1 : 0.8,
    });
    // Stairwells and other floor openings on this level are cut out of the slab.
    const holes = level.elements
      .filter((o) => o.type === "shape" && o.kind === "opening" && o.points?.length > 2)
      .filter((o) => pointInPolygon(polygonCentroid(o.points), el.points))
      .map((o) => o.points);
    const mesh = new THREE.Mesh(slabGeometry(el.points, 8, holes), mat);
    mesh.position.y = -8 * S + 0.002;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    g.add(mesh);
    this._pickable(mesh, el.id);
    let fhMat = null;
    if (el.floor_heating) {
      // Underfloor heating loop as a flat pipe on the floor.
      const path = serpentine(el.points, el.fh_spacing || 25);
      const pos = [];
      const hw = 3;
      for (let i = 0; i < path.length - 1; i++) {
        const [ax, ay] = path[i];
        const [bx, by] = path[i + 1];
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const nx = (-(by - ay) / len) * hw;
        const ny = ((bx - ax) / len) * hw;
        const q = [
          [ax + nx, ay + ny],
          [bx + nx, by + ny],
          [bx - nx, by - ny],
          [ax - nx, ay - ny],
        ].map((p) => [p[0] * S, 0.6 * S, p[1] * S]);
        pos.push(...q[0], ...q[2], ...q[1], ...q[0], ...q[3], ...q[2]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      fhMat = new THREE.MeshStandardMaterial({ color: 0xc98b7d, roughness: 0.6, transparent: true, opacity: 0.7, side: THREE.DoubleSide, emissive: 0x000000 });
      const fh = new THREE.Mesh(geo, fhMat);
      fh.receiveShadow = true;
      g.add(fh);
    }
    const [cx, cy] = el.label_pos || polygonCentroid(el.points);
    const state = { info: null };
    const labelY = Math.min(120, Math.min(level.height || 260, this._cutE - (level.elevation || 0)) * 0.45);
    this._label(g, v3(cx, labelY, cy), () => {
      const i = state.info;
      let s = `<b>${esc(el.name || "")}</b>`;
      if (i) {
        const bits = [];
        if (i.temp != null) bits.push(`${round(i.temp)}°`);
        if (i.hum != null) bits.push(`${Math.round(i.hum)}%`);
        if (i.heating) bits.push("▲");
        if (i.cooling) bits.push("▼");
        if (bits.length) s += `<span>${bits.join(" ")}</span>`;
      }
      return s;
    }, "room");
    const target = new THREE.Color();
    const emissive = new THREE.Color();
    this.dynamic.push((hass) => {
      const info = roomLive({ hass }, el);
      state.info = info;
      const mode = this.options.roomMode;
      const settings = this.config.settings || {};
      target.copy(base);
      emissive.setRGB(0, 0, 0);
      if (mode === "temperature" && info.temp != null) target.set(temperatureColor(info.temp, settings));
      else if (mode === "humidity" && info.hum != null) target.set(humidityColor(info.hum, settings));
      else if (mode === "occupancy" && info.motion) target.set("#c4b5fd");
      if ((mode === "auto" || mode === "temperature") && info.heating) emissive.set(0xf97316);
      if ((mode === "auto" || mode === "temperature") && info.cooling) emissive.set(0x38bdf8);
      if (mode === "auto" && info.motion && !info.heating && !info.cooling) emissive.set(0x8b5cf6);
      mat.color.copy(target);
      if (fhMat) {
        // The loop glows while heating (orange) or cooling (blue).
        mat.userData.emissive = new THREE.Color(0);
        fhMat.userData.active = info.heating ? 0xff8100 : info.cooling ? 0x2b9af9 : null;
        fhMat.color.set(fhMat.userData.active ?? 0xc98b7d);
        fhMat.opacity = fhMat.userData.active ? 0.95 : 0.7;
      } else {
        mat.userData.emissive = emissive.clone();
      }
      mat.userData.pulse = false;
    });
    this.animated.push((dt, t) => {
      if (fhMat) {
        const a = fhMat.userData.active;
        fhMat.emissive.set(a ?? 0x000000);
        fhMat.emissiveIntensity = a ? 0.35 + 0.25 * Math.sin(t * 2.2) : 0;
      }
      const e = mat.userData.emissive;
      if (!e) return;
      const k = mat.userData.pulse ? 0.25 + 0.15 * Math.sin(t * 2.5) : 0.18;
      mat.emissive.copy(e).multiplyScalar(k);
    });
  }

  _shape(el, g, level) {
    if (!el.points || el.points.length < 2) return;
    if (el.kind === "stairs" && el.points.length >= 4) return this._stairs(el, g, level);
    if (el.kind === "balcony") return this._balcony(el, g, level);
    if (el.kind === "opening") return this._railing(g, railingEdges(level, el), el.railing_height || 100, el.id);
    const st = SHAPE_STYLE[el.kind] || SHAPE_STYLE.other;
    const h = el.height || st.h;
    const mat = new THREE.MeshStandardMaterial({
      color: el.color && !el.color.startsWith("url") ? el.color : st.color,
      roughness: el.kind === "pool" ? 0.15 : 0.95,
      metalness: 0,
      emissive: el.kind === "pool" ? new THREE.Color(st.color) : new THREE.Color(0),
      emissiveIntensity: st.emissive || 0,
      transparent: el.kind === "carport",
      opacity: el.kind === "carport" ? 0.7 : 1,
    });
    let mesh;
    if (el.points.length === 2 || (el.kind === "path" && el.points.length < 3)) {
      const [a, b] = el.points;
      const len = dist(a, b);
      const w = el.width || 100;
      mesh = new THREE.Mesh(new THREE.BoxGeometry(len * S, h * S, w * S), mat);
      mesh.position.set(((a[0] + b[0]) / 2) * S, (h / 2) * S, ((a[1] + b[1]) / 2) * S);
      mesh.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    } else {
      mesh = new THREE.Mesh(slabGeometry(el.points, h), mat);
      if (el.kind === "pool") mesh.position.y = -h * S + 0.003;
      // Lawn sits a little lower so paths, beds and terraces on it never flicker.
      if (el.kind === "lawn") mesh.position.y = -1.5 * S;
      if (el.kind === "carport") mesh.position.y = 230 * S;
    }
    mesh.receiveShadow = true;
    mesh.castShadow = h > 30;
    if (h <= 5 && el.kind !== "pool" && this.options.underground) {
      // Thin ground covers (lawn, paths, street) let underground lines show through.
      mat.depthWrite = false;
      mesh.renderOrder = -1;
    }
    g.add(mesh);
    if (el.kind === "lawn" || el.kind === "bed") {
      mat.userData.base = mat.color.clone();
      this.snowMats.push(mat);
    } else if (el.kind === "hedge" && el.points.length > 2) {
      const cap = new THREE.Mesh(slabGeometry(el.points, 4), this.mats.snow);
      cap.position.y = h * S;
      cap.visible = false;
      g.add(cap);
      this.snowCaps.push(cap);
    }
  }

  /**
   * Real steps: every tread is a block one riser plus a waist deep, so the
   * stair reads as a stepped slab with open space below the upper flight; a
   * landing slab and handrails on the free sides.
   */
  _stairs(el, g, level) {
    const rise = el.rise || heightToNextLevel(this.config.levels, level);
    const lay = stairLayout(el, rise);
    if (!lay) return;
    const mat = new THREE.MeshStandardMaterial({ color: el.color || 0xa47a52, roughness: 0.7 });
    const group = new THREE.Group();
    const WAIST = 16;
    const block = (q, top, depth) => {
      const [a, b, , d] = q;
      const bottom = Math.max(0, top - depth);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(dist(a, b) * S, (top - bottom) * S, dist(a, d) * S), mat);
      mesh.position.set(((q[0][0] + q[2][0]) / 2) * S, ((top + bottom) / 2) * S, ((q[0][1] + q[2][1]) / 2) * S);
      mesh.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    };
    for (const t of lay.treads) block(t.q, t.top, lay.riser + WAIST);
    if (lay.landing) block(lay.landing.q, lay.landing.top, WAIST + 4);
    if (el.railing !== "none") {
      const walls = level.elements || [];
      for (const rl of lay.rails || []) {
        if (rl.inner || !alongWall(walls, rl.a, rl.b)) this._stairRail(group, rl);
      }
    }
    g.add(group);
    this._pickable(group, el.id);
  }

  /** Sloped handrail with a knee rail and posts, following the tread line. */
  _stairRail(group, { a, b, h0, h1 }, height = 90) {
    const mat = this.mats.stairRail || (this.mats.stairRail = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.45, metalness: 0.3 }));
    const bar = (p, q, y0, y1, size) => {
      const dir = new THREE.Vector3((q[0] - p[0]) * S, (y1 - y0) * S, (q[1] - p[1]) * S);
      const len = dir.length();
      if (len < 1e-4) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(size * S, size * S, len), mat);
      m.position.set(((p[0] + q[0]) / 2) * S, ((y0 + y1) / 2) * S, ((p[1] + q[1]) / 2) * S);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
      m.castShadow = true;
      group.add(m);
    };
    bar(a, b, h0 + height, h1 + height, 5);
    bar(a, b, h0 + height / 2, h1 + height / 2, 3);
    const n = Math.max(1, Math.ceil(dist(a, b) / 100));
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      const y = h0 + (h1 - h0) * f;
      bar(p, p, y, y + height, 4);
    }
  }

  /** Balcony: slab with its top at the floor, railing on all free sides. */
  _balcony(el, g, level) {
    if (el.points.length < 3) return;
    const t = el.height || 18;
    const mat = new THREE.MeshStandardMaterial({ color: el.color && !el.color.startsWith("url") ? el.color : 0xc8a27a, roughness: 0.8 });
    const slab = new THREE.Mesh(slabGeometry(el.points, t), mat);
    slab.position.y = (2 - t) * S;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    this._pickable(slab, el.id);
    const rail = this._railing(g, railingEdges(level, el), el.railing_height || 100, el.id, 2);
    void rail;
  }

  /** Railing along edges: posts, handrail and a glass infill. */
  _railing(g, edges, height = 100, id = null, base = 0) {
    if (!edges.length) return null;
    const metal = this.mats.railing || (this.mats.railing = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.3, metalness: 0.7 }));
    const glass =
      this.mats.railGlass ||
      (this.mats.railGlass = new THREE.MeshStandardMaterial({ color: 0xbfdbfe, transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }));
    const group = new THREE.Group();
    for (const [a, b] of edges) {
      const len = dist(a, b);
      const ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const rail = new THREE.Mesh(new THREE.BoxGeometry((len + 5) * S, 5 * S, 5 * S), metal);
      rail.position.set(mid[0] * S, (base + height) * S, mid[1] * S);
      rail.rotation.y = ang;
      rail.castShadow = true;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(len * S, (height - 15) * S, 1 * S), glass);
      pane.position.set(mid[0] * S, (base + 8 + (height - 15) / 2) * S, mid[1] * S);
      pane.rotation.y = ang;
      group.add(rail, pane);
      const n = Math.max(1, Math.ceil(len / 120));
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const post = new THREE.Mesh(new THREE.BoxGeometry(4 * S, height * S, 4 * S), metal);
        post.position.set((a[0] + (b[0] - a[0]) * f) * S, (base + height / 2) * S, (a[1] + (b[1] - a[1]) * f) * S);
        post.castShadow = true;
        group.add(post);
      }
    }
    g.add(group);
    if (id) this._pickable(group, id);
    return group;
  }

  /** A round or square column from the floor up to the roof above (or its own height). */
  _column(el, level, g) {
    const H = columnHeight(this.config.levels, level, el);
    if (!(H > 0)) return;
    const size = el.size || 20;
    const geo =
      el.shape === "square" ? new THREE.BoxGeometry(size * S, H * S, size * S) : new THREE.CylinderGeometry((size / 2) * S, (size / 2) * S, H * S, 24);
    const mat = new THREE.MeshStandardMaterial({
      color: el.color || 0xefebe4,
      roughness: 0.7,
      clippingPlanes: this._cutPlane ? [this._cutPlane] : null,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(el.x * S, (H / 2) * S, el.y * S);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    this._pickable(m, el.id);
  }

  _tree(el, g) {
    const r = el.r || 150;
    const trunkH = el.height ? el.height * 0.35 : r * 0.9;
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.06 * S, r * 0.09 * S, trunkH * S, 8), this.mats.trunk);
    trunk.position.y = (trunkH / 2) * S;
    const crownMat = new THREE.MeshStandardMaterial({ color: el.color || 0x4f8f45, roughness: 0.9, flatShading: true });
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r * S, 1), crownMat);
    crown.position.y = (trunkH + r * 0.75) * S;
    crown.scale.y = el.height ? Math.max(0.6, (el.height - trunkH) / (2 * r)) : 1.05;
    trunk.castShadow = crown.castShadow = true;
    tree.add(trunk, crown);
    // Snow only on the upper part of the crown; the lawn below stays green.
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r * S * 1.04, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.33), this.mats.snow);
    cap.visible = false;
    crown.add(cap);
    const under = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85 * S, 24).rotateX(-Math.PI / 2), this.mats.grass);
    under.position.y = 3 * S;
    under.visible = false;
    tree.add(under);
    this.snowCaps.push(cap);
    this.snowFree.push(under);
    this.crowns.push({ crown, phase: Math.random() * 6 });
    tree.position.set(el.x * S, 0, el.y * S);
    g.add(tree);
  }

  _box(g, a, ux, uy, from, to, t, y0, y1, mats) {
    if (to - from < 0.5 || y1 - y0 < 0.5) return null;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry((to - from) * S, (y1 - y0) * S, t * S), mats);
    const c = (from + to) / 2;
    mesh.position.set((a[0] + ux * c) * S, ((y0 + y1) / 2) * S, (a[1] + uy * c) * S);
    mesh.rotation.y = -Math.atan2(uy, ux);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  }

  _wall(wall, level, g, wallH) {
    const { pieces, len, t } = wallPieces(level, wall);
    if (len < 1) return;
    const a = [wall.x1, wall.y1];
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const top0 = this._wallTop(level, wall, Math.min(wallH, wall.height || level.height || 260));
    const joined = top0.joined;
    const H0 = top0.h;
    const elev = level.elevation || 0;
    // Along the wall, the highest roof above each spot trims it: a facade under the main
    // roof and a cross gable follows both. Sections are found every 5 cm.
    const segs = [];
    const step = 5;
    for (let s0 = -t / 2; s0 < len + t / 2 - 0.01; s0 += step) {
      const s1 = Math.min(len + t / 2, s0 + step);
      const m = (s0 + s1) / 2;
      const clip = this._roofClipFor(level, wall, H0, [a[0] + ux * m, a[1] + uy * m]);
      const last = segs[segs.length - 1];
      if (last && last.clip === clip) last.to = s1;
      else segs.push({ from: s0, to: s1, clip });
    }
    for (const sg of segs) {
      let h = H0;
      // Under a roof, walls without a fixed height rise until they meet it (gables up
      // to the ridge); the roof planes trim them along the slopes. A wall with a floor
      // above ends at that floor.
      if (sg.clip && !wall.height && !top0.floor && !(this.options.explode > 0)) {
        h = Math.min(Math.max(H0, sg.clip.topAbs - elev), wallH);
      }
      const wm = sg.clip ? this._clipMat(sg.clip, this.mats.wall) : this.mats.wall;
      // The dark cut face only shows where a wall really ends (dollhouse view).
      const topMat = joined || sg.clip ? wm : this.mats.wallTop;
      sg.h = h;
      sg.mats = [wm, wm, topMat, wm, wm, wm];
    }
    const H = Math.max(...segs.map((sg) => sg.h));
    // A box from f to `to`, split where the roof above changes; top null = wall top.
    const boxes = (f, to, y0, top) => {
      for (const sg of segs) {
        const lo = Math.max(f, sg.from);
        const hi = Math.min(to, sg.to);
        if (hi - lo < 0.01) continue;
        this._box(g, a, ux, uy, lo, hi, t, y0, top === null ? sg.h : Math.min(top, sg.h), sg.mats);
      }
    };
    for (const [f, to] of pieces) boxes(f, to, 0, null);
    // Lamp light must not slip through the joints: a post at each end and a skirt
    // along the foot of the wall, where it meets the ground.
    const fullH = wall.height || level.height || 260;
    const lampBox = (from, to, y0, y1, th) => {
      const m = this._lampOnly(new THREE.BoxGeometry((to - from) * S, (y1 - y0) * S, th * S));
      const c = (from + to) / 2;
      m.position.set((a[0] + ux * c) * S, ((y0 + y1) / 2) * S, (a[1] + uy * c) * S);
      m.rotation.y = -Math.atan2(uy, ux);
      g.add(m);
    };
    lampBox(-t / 2, t / 2, -15, Math.max(H, fullH), t);
    lampBox(len - t / 2, len + t / 2, -15, Math.max(H, fullH), t);
    lampBox(-t / 2, len + t / 2, -15, 4, t);
    // Cut walls still keep lamp light inside up to their full height.
    if (H < fullH - 1) {
      for (const [f, to] of pieces) {
        if (to - f < 0.5) continue;
        const m = this._lampOnly(new THREE.BoxGeometry((to - f) * S, (fullH - H) * S, t * S));
        const c = (f + to) / 2;
        m.position.set((a[0] + ux * c) * S, ((H + fullH) / 2) * S, (a[1] + uy * c) * S);
        m.rotation.y = -Math.atan2(uy, ux);
        g.add(m);
      }
    }
    // Lintels above and parapets below the openings.
    for (const op of level.elements) {
      if ((op.type !== "door" && op.type !== "window") || op.wall !== wall.id) continue;
      const og = openingGeometry(wall, op);
      if (op.type === "door") {
        boxes(og.start, og.end, op.height || 210, null);
      } else {
        const sill = op.sill ?? 90;
        boxes(og.start, og.end, 0, sill);
        boxes(og.start, og.end, sill + (op.height || 120), null);
      }
    }
  }

  /** Let the height cut clip every material below obj (doors, windows, covers). */
  _clipTree(obj) {
    if (!this._cutPlane) return;
    obj.traverse((o) => {
      for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
        m.clippingPlanes = [this._cutPlane];
        m.clipShadows = true;
      }
    });
  }

  /** The roof whose volume this wall reaches into, if any. */
  _roofClipFor(level, wall, H, at = null) {
    const top = (level.elevation || 0) + H;
    const mid = at || [(wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2];
    // Where roofs overlap (main roof and cross gable), the highest roof at this spot counts.
    let best = null;
    let bestH = -Infinity;
    for (const r of this._roofClips || []) {
      // A roof resting on the wall (or just above it) counts too. Walls end under a
      // flat roof; raising them into its slab made both flicker.
      if (r.el.style === "flat" || top < r.baseAbs - 5 || !pointInPolygon(mid, r.poly)) continue;
      const h = r.baseAbs + roofHeightAt(r.el, mid);
      if (h > bestH) {
        bestH = h;
        best = r;
      }
    }
    return best;
  }

  _clipMat(roofClip, base) {
    if (!roofClip.mats.has(base)) {
      const m = base.clone();
      m.clippingPlanes = roofClip.planes;
      m.clipShadows = true;
      roofClip.mats.set(base, m);
    }
    return roofClip.mats.get(base);
  }

  /**
   * Walls continue up to the level above (floor slab or roof) when that level
   * covers them, so storeys do not float. Not when exploded or cut away.
   */
  _wallTop(level, wall, H) {
    const elev = level.elevation || 0;
    if (this.options.explode > 0 || wall.height || elev + H >= this._cutE) return { h: Math.min(H, this._cutE - elev), joined: false };
    const mid = [(wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2];
    let best = null;
    let floor = false;
    for (const f of this._footprints || []) {
      if (f.elevation <= elev || (best !== null && f.elevation > best)) continue;
      if (best !== null && f.elevation === best && !f.floor) continue;
      if (f.polys.some((poly) => pointInPolygon(mid, poly))) {
        best = f.elevation;
        floor = f.floor;
      }
    }
    if (best === null) return { h: H, joined: false };
    const gap = best - (elev + H);
    if (gap < 0 || gap > 120) return { h: H, joined: false };
    // Joined up to the next storey, unless the cut runs in between. Under a floor the
    // wall ends there (it does not rise on into a roof above that floor).
    return best > this._cutE ? { h: this._cutE - elev, joined: false } : { h: best - elev, joined: true, floor };
  }

  /** Persistent animation state per key; `value` is null until the first state arrives. */
  _st(key) {
    if (!this._anim.has(key)) this._anim.set(key, { value: null, target: 0, tilt: 0.5 });
    return this._anim.get(key);
  }

  /**
   * Animate state.value towards state.target and call apply(value) whenever it
   * changed. The first known state is shown immediately, without animation.
   */
  _animate(state, apply, speed = 4) {
    let drawn = NaN;
    let tilt = NaN;
    if (state.value !== null) {
      apply(state.value, state.tilt);
      drawn = state.value;
      tilt = state.tilt;
    }
    this.animated.push((dt) => {
      if (state.value === null) return;
      if (Math.abs(state.value - state.target) > 0.0005) state.value += (state.target - state.value) * Math.min(1, dt * speed);
      else state.value = state.target;
      if (state.value !== drawn || state.tilt !== tilt) {
        apply(state.value, state.tilt);
        drawn = state.value;
        tilt = state.tilt;
        this._shadowDirty = true;
      }
    });
  }

  _setTarget(state, target, tilt) {
    state.target = target;
    if (tilt !== undefined) state.tilt = tilt;
    if (state.value === null) state.value = target;
  }

  _door(door, level, g, wallH) {
    const wall = level.elements.find((w) => w.id === door.wall);
    if (!wall) return;
    const og = openingGeometry(wall, door);
    // Real door height; the height cut clips it instead of shrinking it.
    const dh = door.height || 210;
    const swing = door.swing === -1 ? -1 : 1;
    const color = new THREE.Color(door.color || (door.kind === "garage" ? "#e5e7eb" : "#b08a62"));
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    const group = new THREE.Group();
    g.add(group);
    const state = this._st(door.id);
    const baseRad = (og.angle * Math.PI) / 180;
    if (door.kind === "sliding") {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(og.w * S, dh * S, 4 * S), new THREE.MeshStandardMaterial({ color: 0xbfdbfe, transparent: true, opacity: 0.45 }));
      group.add(leaf);
      this._animate(state, (o) => {
        const c = og.w / 2 + o * og.w * 0.85;
        leaf.position.set((og.s[0] + og.ux * c + og.nx * og.t * 0.25) * S, (dh / 2) * S, (og.s[1] + og.uy * c + og.ny * og.t * 0.25) * S);
        leaf.rotation.y = -baseRad;
      });
    } else if (door.kind === "garage") {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(og.w * S, 1, 5 * S), mat);
      panel.rotation.y = -baseRad;
      panel.castShadow = true;
      group.add(panel);
      this._animate(
        state,
        (o) => {
          const h = Math.max(1, dh * (1 - o));
          panel.scale.y = h * S;
          panel.position.set(og.c[0] * S, (dh - h / 2) * S, og.c[1] * S);
        },
        2
      );
    } else {
      const leaves = [];
      const makeLeaf = (hinge, dirSign, width) => {
        const pivot = new THREE.Group();
        pivot.position.set(hinge[0] * S, 0, hinge[1] * S);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(width * S, dh * S, 4 * S), mat);
        leaf.position.set((width / 2) * S, (dh / 2) * S, 0);
        leaf.castShadow = true;
        pivot.add(leaf);
        group.add(pivot);
        const base = baseRad + (dirSign < 0 ? Math.PI : 0);
        leaves.push({ pivot, base, rot: (Math.PI / 2) * swing * dirSign });
      };
      if (door.kind === "double") {
        makeLeaf(og.s, 1, og.w / 2);
        makeLeaf(og.e, -1, og.w / 2);
      } else {
        const hs = door.hinge !== "end";
        makeLeaf(hs ? og.s : og.e, hs ? 1 : -1, og.w);
      }
      this._animate(state, (o) => {
        for (const l of leaves) l.pivot.rotation.y = -(l.base + l.rot * o);
      });
      if (state.value === null) for (const l of leaves) l.pivot.rotation.y = -l.base;
    }
    this._pickable(group, door.id);
    let lockMesh = null;
    if (door.lock_entity) {
      lockMesh = new THREE.Mesh(new THREE.SphereGeometry(5 * S, 16, 12), new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.6 }));
      lockMesh.position.set((og.c[0] - og.nx * og.t) * S, (dh + 15) * S, (og.c[1] - og.ny * og.t) * S);
      g.add(lockMesh);
      this._pickable(lockMesh, door.id);
    }
    if (door.cover_entity) this._cover(g, og, 0, dh, swing, door);
    this._clipTree(group);
    if (lockMesh) this._clipTree(lockMesh);
    this.dynamic.push((hass) => {
      const f = openFraction(hass, door.entity);
      this._setTarget(state, f || 0);
      mat.emissive.set(f > 0 ? 0xf97316 : 0x000000);
      mat.emissiveIntensity = f > 0 ? 0.35 : 0;
      if (lockMesh) {
        const locked = stateOf(hass, door.lock_entity)?.state === "locked";
        const c = locked ? 0x22c55e : 0xef4444;
        lockMesh.material.color.set(c);
        lockMesh.material.emissive.set(c);
      }
    });
  }

  _window(win, level, g, wallH) {
    const wall = level.elements.find((w) => w.id === win.wall);
    if (!wall) return;
    const og = openingGeometry(wall, win);
    const sill = win.sill ?? 90;
    if (sill >= wallH) return;
    const wh = win.height || 120;
    const swing = win.swing === -1 ? -1 : 1;
    const baseRad = (og.angle * Math.PI) / 180;
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd3f5, transparent: true, opacity: 0.38, roughness: 0.05, metalness: 0.1, emissive: 0x000000 });
    const sashes = win.sashes === 2 ? 2 : 1;
    const sw = og.w / sashes;
    const pivots = [];
    for (let i = 0; i < sashes; i++) {
      const pivot = new THREE.Group();
      const hinge = i === 0 ? og.s : og.e;
      pivot.position.set(hinge[0] * S, sill * S, hinge[1] * S);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(sw * S, wh * S, 3 * S), glassMat);
      glass.position.set((sw / 2) * S, (wh / 2) * S, 0);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(glass.geometry), new THREE.LineBasicMaterial({ color: 0xffffff }));
      edges.position.copy(glass.position);
      pivot.add(glass, edges);
      g.add(pivot);
      const base = baseRad + (i === 1 ? Math.PI : 0);
      pivots.push({ pivot, base, rot: ((60 * Math.PI) / 180) * swing * (i === 1 ? -1 : 1) });
      this._pickable(pivot, win.id);
    }
    const state = this._st(win.id);
    this._animate(state, (o) => {
      for (const p of pivots) p.pivot.rotation.y = -(p.base + p.rot * o);
    });
    if (state.value === null) for (const p of pivots) p.pivot.rotation.y = -p.base;
    if (win.cover_entity) this._cover(g, og, sill, wh, swing, win);
    for (const p of pivots) this._clipTree(p.pivot);
    this.dynamic.push((hass) => {
      const f = win.entity ? openFraction(hass, win.entity) : 0;
      this._setTarget(state, f || 0);
      glassMat.color.set(f > 0 ? 0xfdba74 : 0x9fd3f5);
      glassMat.emissive.set(f > 0 ? 0xf97316 : 0x000000);
      glassMat.emissiveIntensity = f > 0 ? 0.3 : 0;
    });
  }

  /**
   * Shading in front of an opening: roller shutter (Rollladen), external venetian
   * blind (Raffstore/Jalousie) with slat tilt, awning (Markise) or curtain.
   */
  _cover(g, og, bottom, height, swing, el) {
    const type = el.cover_type || "roller";
    const baseRad = (og.angle * Math.PI) / 180;
    const outside = -(og.t / 2 + 5) * swing; // offset along the wall normal
    const state = this._st(`${el.id}:cover`);
    const frame = new THREE.Group(); // x along the wall, z along the normal, y up
    frame.position.set(og.s[0] * S, bottom * S, og.s[1] * S);
    frame.rotation.y = -baseRad;
    g.add(frame);
    const zOut = outside * S;
    const zIn = (og.t / 2 + 6) * swing * S;
    const w = og.w;
    // After the rotation the frame's local z axis is the wall normal.
    const zSign = 1;
    const coverMat = new THREE.MeshStandardMaterial({ color: el.cover_color || (type === "venetian" ? 0x9ca3af : type === "curtain" ? 0xe7d8c9 : 0x6b7280), roughness: 0.75, side: THREE.DoubleSide });
    if (type === "roller" || type === "venetian") {
      const housing = new THREE.Mesh(new THREE.BoxGeometry((w + 8) * S, 16 * S, 16 * S), this.mats.dark);
      housing.position.set((w / 2) * S, (height + 8) * S, zOut * zSign);
      frame.add(housing);
    }
    if (type === "roller") {
      const curtain = new THREE.Mesh(new THREE.BoxGeometry((w + 4) * S, 1, 3 * S), coverMat);
      curtain.castShadow = true;
      frame.add(curtain);
      this._animate(
        state,
        (closed) => {
          const h = Math.max(0.5, height * closed);
          curtain.visible = closed > 0.01;
          curtain.scale.y = h * S;
          curtain.position.set((w / 2) * S, (height - h / 2) * S, zOut * zSign);
        },
        2.5
      );
    } else if (type === "venetian") {
      const pitch = 8;
      const n = Math.max(1, Math.ceil(height / pitch));
      const slats = [];
      for (let i = 0; i < n; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry((w + 4) * S, 0.6 * S, 8 * S), coverMat);
        slat.position.set((w / 2) * S, (height - (i + 0.5) * pitch) * S, zOut * zSign);
        slat.castShadow = true;
        frame.add(slat);
        slats.push(slat);
      }
      this._animate(
        state,
        (closed, tilt) => {
          const covered = height * closed;
          // HA tilt 100 % = open (slats horizontal), 0 % = closed (slats vertical).
          const angle = (1 - (tilt ?? 0.5)) * (Math.PI / 2) * 0.92;
          slats.forEach((sl, i) => {
            sl.visible = (i + 1) * pitch <= covered + pitch * 0.5;
            sl.rotation.x = angle;
          });
        },
        2.5
      );
    } else if (type === "awning") {
      const depth = el.awning_depth || 200;
      const tex = getAwningTexture();
      const fabric = new THREE.Mesh(new THREE.PlaneGeometry((w + 40) * S, 1), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
      fabric.castShadow = true;
      const pivot = new THREE.Group();
      pivot.position.set((w / 2) * S, (height + 30) * S, zOut * zSign);
      pivot.add(fabric);
      frame.add(pivot);
      this._animate(
        state,
        (ext) => {
          const d = Math.max(1, depth * ext);
          fabric.visible = ext > 0.02;
          fabric.scale.y = d * S;
          // Hangs outwards and slightly down (about 15°).
          const out = -swing;
          fabric.position.set(0, -Math.sin(0.26) * (d / 2) * S, out * Math.cos(0.26) * (d / 2) * S);
          fabric.rotation.x = out * (Math.PI / 2 + 0.26);
        },
        1.5
      );
    } else {
      // Curtain / interior blind: two panels closing from the sides.
      const left = new THREE.Mesh(new THREE.BoxGeometry(1, (height + 20) * S, 2 * S), coverMat);
      const right = left.clone();
      coverMat.transparent = true;
      coverMat.opacity = 0.92;
      frame.add(left, right);
      this._animate(
        state,
        (closed) => {
          const half = Math.max(4, (w / 2) * closed + 6);
          for (const [m, x] of [
            [left, half / 2 - 6],
            [right, w + 6 - half / 2],
          ]) {
            m.scale.x = half * S;
            m.position.set(x * S, ((height + 20) / 2 - 10) * S, zIn * zSign);
          }
        },
        2
      );
    }
    this._clipTree(frame);
    this.dynamic.push((hass) => {
      const pos = openFraction(hass, el.cover_entity);
      const tiltAttr = stateOf(hass, el.cover_entity)?.attributes?.current_tilt_position;
      const tilt = typeof tiltAttr === "number" ? tiltAttr / 100 : undefined;
      if (pos === null) return;
      // Awnings extend when open; all other covers close the opening.
      this._setTarget(state, type === "awning" ? pos : 1 - pos, tilt);
    });
  }

  _roof(el, level, g) {
    if (!el.points || el.points.length < 3) return;
    let { top, topTris } = roofGeometry(el);
    // Cut away what lies below other roofs, so overlapping roofs form valleys.
    const baseCm = el.base ?? (level.kind === "roof" ? 0 : level.height || 260);
    const baseAbs = (level.elevation || 0) + baseCm;
    const volumes = el.style === "flat" ? [] : (this._roofClips || []).filter((r) => r.el !== el).map((r) => roofVolume(r.el, r.baseAbs)).filter(Boolean);
    if (volumes.length) {
      top.dispose();
      const tris = cutRoofTris(topTris, baseAbs, volumes);
      top = tris.length ? triGeometry(tris) : null;
    }
    const mat = new THREE.MeshStandardMaterial({
      color: el.color || 0xb45f45,
      roughness: 0.8,
      side: THREE.DoubleSide,
      flatShading: true,
      transparent: !!el.opacity && el.opacity < 1,
      opacity: el.opacity || 1,
      clippingPlanes: this._cutPlane ? [this._cutPlane] : null,
      clipShadows: true,
    });
    mat.userData.base = mat.color.clone();
    this.snowMats.push(mat);
    const baseY = (el.base ?? (level.kind === "roof" ? 0 : level.height || 260)) * S;
    if (!top) return;
    const mesh = new THREE.Mesh(top, mat);
    mesh.position.y = baseY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    this._pickable(mesh, el.id);
    this._drainage(el, level, g, baseCm, baseAbs, volumes);
  }

  /** Gutters along the eaves and downpipes at the chosen corners, down to the ground. */
  _drainage(el, level, g, baseCm, baseAbs, volumes) {
    const { gutters, pipes } = roofDrainage(el);
    if (!gutters.length) return;
    const mat = new THREE.MeshStandardMaterial({
      color: el.gutter_color || 0xa3a8ad,
      roughness: 0.5,
      metalness: 0.3,
      clippingPlanes: this._cutPlane ? [this._cutPlane] : null,
    });
    // Parts of a gutter that run inside another roof (a valley) are left out.
    const hidden = (x, y, h) =>
      volumes.some(
        (v) =>
          h >= v.baseAbs - 10 &&
          v.sides.every((sd) => sd.a * x + sd.b * y + sd.c <= 0) &&
          v.planes.every((pl) => h <= pl.a * x + pl.b * y + pl.c - 2)
      );
    const group = new THREE.Group();
    const up = new THREE.Vector3(0, 1, 0);
    const tube = (a, b, r) => {
      const A = new THREE.Vector3(a[0] * S, a[1] * S, a[2] * S);
      const B = new THREE.Vector3(b[0] * S, b[1] * S, b[2] * S);
      const d = B.clone().sub(A);
      const len = d.length();
      if (len < 0.01) return;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * S, r * S, len, 10), mat);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(up, d.normalize());
      m.castShadow = true;
      group.add(m);
    };
    const gh = baseCm - 4;
    // Absolute height of the gutter, to compare with the other roofs.
    const ghAbs = (level.elevation || 0) + gh;
    for (const [p, q] of gutters) {
      const L = dist(p, q);
      const steps = Math.max(1, Math.ceil(L / 10));
      let start = null;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = p[0] + (q[0] - p[0]) * t;
        const y = p[1] + (q[1] - p[1]) * t;
        const off = hidden(x, y, ghAbs);
        if (!off && start === null) start = t;
        if ((off || k === steps) && start !== null) {
          const end = off ? (k - 1) / steps : t;
          if (end > start) {
            const at = (s) => [p[0] + (q[0] - p[0]) * s, gh, p[1] + (q[1] - p[1]) * s];
            tube(at(start), at(end), 6);
          }
          start = null;
        }
      }
    }
    const ground = Math.min(0, this._groundE ?? 0) - (level.elevation || 0);
    for (const { outlet, wall } of pipes) {
      if (hidden(outlet[0], outlet[1], ghAbs)) continue;
      const path = [
        [outlet[0], gh, outlet[1]],
        [outlet[0], gh - 20, outlet[1]],
        [wall[0], gh - 50, wall[1]],
        [wall[0], ground, wall[1]],
      ];
      for (let i = 0; i < path.length - 1; i++) tube(path[i], path[i + 1], 4);
    }
    g.add(group);
    this._pickable(group, el.id);
  }

  // ------------------------------------------------------------ energy

  _pv(el, level, g, below = () => true) {
    if (!el.points || el.points.length < 3) return;
    const roof = roofUnder(level, el);
    // Modules on a roof belong to it: hidden together with the roof.
    if (roof && !this.options.showRoof) return;
    const roofBase0 = roof ? roof.base ?? (level.kind === "roof" ? 0 : level.height || 260) : el.z ?? 8;
    if (!below(roofBase0)) return;
    const mods = pvModules(el, roof);
    if (!mods.length) return;
    const roofBase = roof ? roof.base ?? (level.kind === "roof" ? 0 : level.height || 260) : 0;
    const at = (p) => (roof ? roofBase + roofHeightAt(roof, p) + 6 : el.z ?? 8);
    const rise = el.tilt ? Math.sin((el.tilt * Math.PI) / 180) * (el.landscape ? el.module_w || 113 : el.module_h || 172) : 0;
    const pos = [];
    const edges = [];
    for (const { q } of mods) {
      const y = q.map((p, i) => at(p) + (i >= 2 ? rise : 0));
      const P = q.map((p, i) => [p[0] * S, y[i] * S, p[1] * S]);
      pos.push(...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]);
      for (let i = 0; i < 4; i++) edges.push(...P[i], ...P[(i + 1) % 4]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x14244d,
      metalness: 0.3,
      roughness: 0.32,
      side: THREE.DoubleSide,
      emissive: 0x3b5ba8,
      emissiveIntensity: 0,
      clippingPlanes: this._cutPlane ? [this._cutPlane] : null,
      clipShadows: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const egeo = new THREE.BufferGeometry();
    egeo.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
    const lines = new THREE.LineSegments(egeo, new THREE.LineBasicMaterial({ color: 0x8792a6, clippingPlanes: this._cutPlane ? [this._cutPlane] : null }));
    g.add(mesh, lines);
    this._pickable(mesh, el.id);
    const c = polygonCentroid(el.points);
    const state = { info: null };
    this._label(g, v3(c[0], at(c) + 40, c[1]), () => {
      const i = state.info;
      return i && i.w != null ? `${esc(formatValue(i.w, "W"))} · ${Math.round(i.frac * 100)} %` : "";
    }, "pv");
    this.dynamic.push((hass) => {
      state.info = pvLive(hass, el, mods.length);
    });
    this.animated.push((dt, t) => {
      const f = state.info?.frac || 0;
      mat.emissiveIntensity = f > 0 && !this.night ? f * (0.12 + 0.04 * Math.sin(t * 1.5)) : 0;
    });
  }

  /** Nearest device (any level) within `maxD` cm of a plan point: its height relative to `level`. */
  _deviceNear(p, level, maxD = 90, kind = null) {
    // Which devices a line of this medium may connect to.
    const fits = {
      electricity: ["grid", "meter_power", "solar_inverter", "battery", "ev_charger", "heat_pump", "switch"],
      solar: ["solar_inverter", "battery"],
      battery: ["battery", "solar_inverter"],
      gas: ["meter_gas", "water_heater", "radiator", "heat_pump"],
      water: ["meter_water", "water_heater", "sprinkler"],
      heating: ["radiator", "heat_pump", "water_heater", "thermostat"],
      sewer: [],
      data: null,
    }[kind ?? "data"];
    let best = null;
    for (const l of this.config.levels || []) {
      if (l.show_in_3d === false) continue;
      for (const d of l.elements) {
        if (d.type !== "device") continue;
        const dd = dist(p, [d.x, d.y]);
        if (dd > maxD || (best && dd >= best.d)) continue;
        const visual = deviceInfo(this.hass, d).visual;
        if (fits && !fits.includes(visual)) continue;
        const z = d.z ?? defaultDeviceZ(visual, l.height);
        // Floor-standing boxes are connected a bit above their base.
        const h = (l.elevation || 0) + z + (z < 5 ? 25 : 0) - (level.elevation || 0);
        best = { d: dd, x: d.x, y: d.y, h };
      }
    }
    return best;
  }

  /** Poles of all overhead lines: plan position and crossarm height (relative to `level`). */
  _poleNear(p, level, maxD = 120) {
    let best = null;
    for (const l of this.config.levels || []) {
      if (l.show_in_3d === false) continue;
      for (const e of l.elements) {
        if (e.type !== "line" || !e.overhead) continue;
        for (const q of e.points || []) {
          const d = dist(p, q);
          if (d <= maxD && (!best || d < best.d)) {
            best = { d, x: q[0], y: q[1], h: (l.elevation || 0) + (e.pole_height || 900) - 60 - (level.elevation || 0), ground: (l.elevation || 0) - (level.elevation || 0) };
          }
        }
      }
    }
    return best;
  }

  /** Overhead line: wooden poles with crossarm and three sagging wires. */
  _overheadLine(el, level, g) {
    const pts = el.points;
    const H = el.pole_height || 900;
    const kind = LINE_KINDS[el.kind] || LINE_KINDS.electricity;
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5534, roughness: 0.95 });
    const ins = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.4 });
    const wireMat = new THREE.LineBasicMaterial({ color: 0x2b2b2b });
    const group = new THREE.Group();
    const dirAt = (i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    };
    const arm = 70; // half crossarm length
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(11 * S, 14 * S, H * S, 10), wood);
      pole.position.set(x * S, (H / 2) * S, y * S);
      pole.castShadow = true;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(10 * S, 10 * S, arm * 2 * S), wood);
      cross.position.set(x * S, (H - 60) * S, y * S);
      cross.rotation.y = -dirAt(i);
      cross.castShadow = true;
      group.add(pole, cross);
      const a = dirAt(i);
      for (const off of [-arm + 8, 0, arm - 8]) {
        const insu = new THREE.Mesh(new THREE.CylinderGeometry(4 * S, 4 * S, 14 * S, 8), ins);
        const ox = -Math.sin(a) * off;
        const oy = Math.cos(a) * off;
        insu.position.set((x + ox) * S, (H - 48) * S, (y + oy) * S);
        group.add(insu);
      }
    }
    // Wires sag between poles (parabola, about 1.5 % of the span).
    const wirePts = [[], [], []];
    const center = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const span = dist(a, b);
      const sag = span * 0.015;
      const aa = dirAt(i);
      const ab = dirAt(i + 1);
      [-arm + 8, 0, arm - 8].forEach((off, w) => {
        for (let k = 0; k <= 16; k++) {
          const f = k / 16;
          const ox = -Math.sin(aa) * off * (1 - f) - Math.sin(ab) * off * f;
          const oy = Math.cos(aa) * off * (1 - f) + Math.cos(ab) * off * f;
          const p = [a[0] + (b[0] - a[0]) * f + ox, H - 41 - 4 * sag * f * (1 - f), a[1] + (b[1] - a[1]) * f + oy];
          if (k || !i) wirePts[w].push(p);
          if (w === 1 && (k || !i)) center.push(p);
        }
      });
    }
    for (const wp of wirePts) {
      const geo = new THREE.BufferGeometry().setFromPoints(wp.map((p) => new THREE.Vector3(p[0] * S, p[1] * S, p[2] * S)));
      group.add(new THREE.Line(geo, wireMat));
    }
    g.add(group);
    this._pickable(group, el.id);
    return { path: center, color: this._color(kind.color, "#488fc2") };
  }

  _line(el, level, g) {
    const pts = el.points || [];
    if (pts.length < 2) return;
    if (el.overhead) {
      const { path, color } = this._overheadLine(el, level, g);
      this._flow(el, g, path, color, 4, false);
      return;
    }
    const kind = LINE_KINDS[el.kind] || LINE_KINDS.electricity;
    const color = this._color(kind.color, "#488fc2");
    const under = (el.z || 0) < 0;
    // Lines in the ground only show when asked for (3D panel: Underground lines).
    if (under && !this.options.underground) return;
    const y = (el.z || 0) + (under ? 0 : 3);
    const r = Math.max(2, (el.width || 6) / 2);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, transparent: under, opacity: under ? 0.7 : 1 });
    // 3D path [x, height, y] in cm: the drawn line plus risers to the devices it
    // connects, or up to a cover plate at the surface for underground ends.
    const path = pts.map((p) => [p[0], y, p[1]]);
    const plates = [];
    const connect = (end) => {
      const p = pts[end === "start" ? 0 : pts.length - 1];
      const dev = this._deviceNear(p, level, 90, el.kind || "electricity");
      const pole = dev || !["electricity", "data"].includes(el.kind || "electricity") ? null : this._poleNear(p, level);
      let extra = [];
      if (dev) {
        extra = [[p[0], dev.h, p[1]], [dev.x, dev.h, dev.y]];
      } else if (pole) {
        // House connection runs to the pole and up to the crossarm.
        extra = [[pole.x, y, pole.y], [pole.x + 14, pole.ground + 20, pole.y], [pole.x + 14, pole.h, pole.y]];
      } else if (under) {
        extra = [[p[0], 4, p[1]]];
        plates.push(p);
      }
      if (end === "start") path.unshift(...extra.reverse());
      else path.push(...extra);
    };
    connect("start");
    connect("end");
    const group = new THREE.Group();
    const up = new THREE.Vector3(0, 1, 0);
    const lens = [0];
    for (let i = 0; i < path.length - 1; i++) {
      const a = new THREE.Vector3(...path[i]).multiplyScalar(S);
      const b = new THREE.Vector3(...path[i + 1]).multiplyScalar(S);
      const d = b.clone().sub(a);
      const len = d.length();
      lens.push(lens[i] + len / S);
      if (len < 0.005) continue;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r * S, r * S, len, 10), mat);
      seg.position.copy(a).add(b).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(up, d.normalize());
      seg.renderOrder = under ? 3 : 0;
      group.add(seg);
      if (i > 0) {
        const joint = new THREE.Mesh(new THREE.SphereGeometry(r * S, 10, 8), mat);
        joint.position.copy(a);
        joint.renderOrder = seg.renderOrder;
        group.add(joint);
      }
    }
    for (const p of plates) {
      // Connection point / manhole cover at the surface.
      const plate = new THREE.Mesh(new THREE.BoxGeometry(30 * S, 3 * S, 30 * S), this.mats.dark);
      plate.position.set(p[0] * S, 3 * S, p[1] * S);
      plate.receiveShadow = true;
      group.add(plate);
    }
    g.add(group);
    this._pickable(group, el.id);
    this._flow(el, g, path, color, r, under, lens);
  }

  /** Particles moving along a 3D path [x, h, y] (cm) with the line's flow value. */
  _flow(el, g, path, color, r, under, lens = null) {
    if (!lens) {
      lens = [0];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        lens.push(lens[i] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      }
    }
    const total = lens[lens.length - 1] || 1;
    const N = Math.max(4, Math.min(200, Math.round(total / 35)));
    const posArr = new Float32Array(N * 3);
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    const pmat = new THREE.PointsMaterial({ color: color.clone().offsetHSL(0, 0, 0.2), size: Math.max(0.06, r * S * 3.2), transparent: true });
    const points = new THREE.Points(pgeo, pmat);
    points.renderOrder = 4;
    points.visible = false;
    g.add(points);
    const at = (d) => {
      let i = 1;
      while (i < lens.length - 1 && lens[i] < d) i++;
      const a = path[i - 1];
      const b = path[i];
      const f = (d - lens[i - 1]) / (lens[i] - lens[i - 1] || 1);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    };
    const flow = { v: 0, offset: 0 };
    const mid = at(total / 2);
    const label = this._label(g, v3(mid[0], mid[1] + 25, mid[2]), () => "", "line");
    this.dynamic.push((hass) => {
      const v = lineFlow(hass, el);
      flow.v = v || 0;
      points.visible = !!v;
      if (v != null) {
        const unit = domainOf(el.entity) === "sensor" ? unitOf(hass, el.entity) : "";
        const text = unit === "W" || unit === "kW" ? formatValue(Math.abs(v), "W") : formatValue(Math.abs(v), unit);
        label.html = () => esc(text);
      }
    });
    this.animated.push((dt) => {
      if (!points.visible) return;
      const speed = 40 + 260 * Math.min(1, Math.abs(flow.v) / (el.max || 5000)); // cm per second
      flow.offset = (flow.offset + dt * speed * Math.sign(flow.v) + total) % total;
      for (let i = 0; i < N; i++) {
        const p = at((flow.offset + (i * total) / N) % total);
        posArr[i * 3] = p[0] * S;
        posArr[i * 3 + 1] = p[1] * S;
        posArr[i * 3 + 2] = p[2] * S;
      }
      pgeo.attributes.position.needsUpdate = true;
    });
  }

  // ------------------------------------------------------------ devices

  _device(el, level, g) {
    const info0 = deviceInfo(this.hass, el);
    const visual = info0.visual;
    const z = el.z ?? defaultDeviceZ(visual, level.height);
    const group = new THREE.Group();
    group.position.set(el.x * S, z * S, el.y * S);
    group.rotation.y = -((el.rotation || 0) * Math.PI) / 180;
    g.add(group);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.5, emissive: 0x000000 });
    const add = (geo, m = mat, pos = [0, 0, 0]) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(pos[0] * S, pos[1] * S, pos[2] * S);
      mesh.castShadow = false;
      group.add(mesh);
      return mesh;
    };
    const fx = {};
    switch (visual) {
      case "light": {
        add(new THREE.SphereGeometry(9 * S, 20, 14));
        add(new THREE.CylinderGeometry(1 * S, 1 * S, 15 * S, 6), this.mats.dark, [0, 9, 0]);
        this._lightFx(fx, group, el, 1);
        break;
      }
      case "led": {
        const len = el.length || 150;
        add(new THREE.BoxGeometry(len * S, 2 * S, 3 * S));
        this._lightFx(fx, group, el, len / 100);
        break;
      }
      case "fan": {
        add(new THREE.CylinderGeometry(7 * S, 7 * S, 8 * S, 16));
        const blades = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(55 * S, 1 * S, 11 * S), mat);
          b.position.x = 30 * S;
          const holder = new THREE.Group();
          holder.rotation.y = (i * Math.PI * 2) / 3;
          holder.add(b);
          blades.add(holder);
        }
        group.add(blades);
        fx.spin = blades;
        this._flowFx(fx, group, el, [0, -1, 0], 160);
        break;
      }
      case "ac": {
        add(new THREE.BoxGeometry(28 * S, 28 * S, 85 * S), mat);
        add(new THREE.BoxGeometry(2 * S, 4 * S, 70 * S), this.mats.dark, [14, -9, 0]);
        this._flowFx(fx, group, el, [1, -0.25, 0], 300);
        break;
      }
      case "radiator": {
        add(new THREE.BoxGeometry(8 * S, 55 * S, 100 * S), mat, [0, 27, 0]);
        this._flowFx(fx, group, el, [0.25, 1, 0], 120, true);
        fx.heatMat = mat;
        break;
      }
      case "tv": {
        add(new THREE.BoxGeometry(4 * S, 70 * S, 120 * S), this.mats.dark);
        fx.screen = add(new THREE.PlaneGeometry(116 * S, 66 * S), new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x000000 }), [2.2, 0, 0]);
        fx.screen.rotation.y = Math.PI / 2;
        break;
      }
      case "camera": {
        add(new THREE.BoxGeometry(18 * S, 9 * S, 9 * S), mat);
        const range = (el.radius || 450) * S;
        const fov = ((el.fov || 70) * Math.PI) / 180;
        const coneGeo = new THREE.ConeGeometry(Math.tan(fov / 2) * range, range, 24, 1, true);
        coneGeo.translate(0, -range / 2, 0);
        coneGeo.rotateZ(Math.PI / 2);
        const coneMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.rotation.z = -0.35;
        group.add(cone);
        fx.cone = coneMat;
        break;
      }
      case "vacuum": {
        add(new THREE.CylinderGeometry(17 * S, 17 * S, 9 * S, 24), mat, [0, -10, 0]);
        fx.spin = group;
        break;
      }
      case "speaker":
        add(new THREE.BoxGeometry(18 * S, 28 * S, 18 * S), mat);
        this._pulseFx(fx, group, el, 110);
        break;
      case "motion":
      case "smoke":
      case "leak":
      case "contact":
        add(new THREE.CylinderGeometry(7 * S, 7 * S, 4 * S, 20), mat);
        this._pulseFx(fx, group, el, visual === "contact" ? 50 : visual === "motion" ? 140 : 220, z);
        break;
      case "sprinkler":
        add(new THREE.CylinderGeometry(3 * S, 4 * S, 12 * S, 10), this.mats.dark);
        this._sprayFx(fx, group, el);
        break;
      case "battery":
        add(new THREE.BoxGeometry(22 * S, 110 * S, 60 * S), mat, [0, 55, 0]);
        fx.bar = add(new THREE.BoxGeometry(23 * S, 1, 8 * S), new THREE.MeshStandardMaterial({ color: 0x4db6ac, emissive: 0x4db6ac, emissiveIntensity: 0.6 }), [0, 0, 20]);
        break;
      case "solar_inverter":
        add(new THREE.BoxGeometry(16 * S, 50 * S, 40 * S), mat);
        break;
      case "heat_pump":
        add(new THREE.BoxGeometry(45 * S, 85 * S, 100 * S), mat, [0, 42, 0]);
        add(new THREE.CylinderGeometry(28 * S, 28 * S, 2 * S, 24), this.mats.dark, [23, 45, 0]).rotation.z = Math.PI / 2;
        this._flowFx(fx, group, el, [1, 0.1, 0], 220);
        break;
      case "water_heater":
        add(new THREE.CylinderGeometry(30 * S, 30 * S, 160 * S, 24), mat, [0, 80, 0]);
        fx.heatMat = mat;
        break;
      case "grid":
        add(new THREE.BoxGeometry(30 * S, 120 * S, 55 * S), mat, [0, 60, 0]);
        break;
      case "ev_charger":
        add(new THREE.BoxGeometry(12 * S, 40 * S, 26 * S), mat);
        break;
      case "meter_power":
      case "meter_gas":
      case "meter_water":
        add(new THREE.BoxGeometry(12 * S, 28 * S, 20 * S), mat);
        break;
      default:
        add(new THREE.BoxGeometry(10 * S, 10 * S, 10 * S), mat);
        break;
    }
    // Generous invisible hit target for small devices.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(22 * S, 8, 6), this.mats.pick);
    group.add(hit);
    this._pickable(group, el.id);
    const label = this._label(g, new THREE.Vector3(el.x * S, (z + 25) * S, el.y * S), () => "", "dev");
    this.dynamic.push((hass) => {
      const info = deviceInfo(hass, el);
      fx.info = info;
      if (fx.update) fx.update(info, hass);
      const on = info.active;
      const color = this._color(info.color, "#ff9800");
      if (visual === "light" || visual === "led") {
        mat.color.set(on ? color : 0xe5e7eb);
        mat.emissive.set(on ? color : 0x000000);
        mat.emissiveIntensity = on ? 1.5 * (fx.bright || 1) : 0;
      } else if (visual === "battery") {
        const soc = Math.max(0.02, Math.min(1, (info.soc ?? 0) / 100));
        fx.bar.scale.y = 108 * soc * S;
        fx.bar.position.y = 54 * soc * S + 1 * S;
        fx.bar.material.color.copy(color);
        fx.bar.material.emissive.copy(color);
        mat.emissive.copy(color);
        mat.emissiveIntensity = info.mode ? 0.25 : 0;
      } else if (visual === "radiator" || visual === "water_heater") {
        mat.emissive.set(info.mode === "heat" ? 0xf97316 : 0x000000);
        mat.emissiveIntensity = info.mode === "heat" ? 0.5 : 0;
      } else if (visual === "lock") {
        mat.color.copy(this._color(info.color, "#43a047"));
      } else if (["motion", "smoke", "leak", "contact", "switch", "generic", "speaker", "sprinkler", "solar_inverter", "grid", "ev_charger", "heat_pump", "meter_power", "meter_gas", "meter_water"].includes(visual)) {
        mat.color.set(on ? color : info.unavailable ? 0x9ca3af : 0xe5e7eb);
        mat.emissive.set(on ? color : 0x000000);
        mat.emissiveIntensity = on ? 0.5 : 0;
      }
      if (fx.screen) {
        fx.screen.material.emissive.set(on ? 0x93c5fd : 0x000000);
        fx.screen.material.emissiveIntensity = on ? 1.2 : 0;
      }
      if (fx.cone) {
        fx.cone.color.set(on ? 0xef4444 : 0x94a3b8);
        fx.cone.opacity = on ? 0.12 : 0.05;
      }
      const text = el.show_label ? el.label || info.label : info.label;
      label.html = () => (text ? esc(text) : "");
    });
    this.animated.push((dt, t) => {
      const info = fx.info;
      if (!info) return;
      if (fx.spin && info.active) fx.spin.rotation.y += dt * (visual === "vacuum" ? 1.5 : 9);
      if (fx.tick) fx.tick(dt, t, info);
    });
  }

  _lightFx(fx, group, el, size) {
    let light = null;
    if (this.pointLights < MAX_POINT_LIGHTS) {
      this.pointLights += 1;
      light = new THREE.PointLight(0xffd29a, 0, (el.radius || 300) * S * 2.6, 1.5);
      light.position.y = -12 * S;
      // Lamps cast shadows, so their light stays in the room and falls through windows
      // and doors. The shadow slots go to the lamps that are on (see _assignLampShadows).
      light.shadow.mapSize.set(512, 512);
      light.shadow.radius = 2;
      light.shadow.bias = -0.0005;
      light.shadow.normalBias = 0;
      light.shadow.camera.near = 0.05;
      light.shadow.camera.far = light.distance;
      this.lampLights.push(light);
      group.add(light);
    }
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xffd29a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
    );
    sprite.scale.setScalar(0.9 * size);
    group.add(sprite);
    fx.update = (info) => {
      const b = info.active ? (info.st?.attributes?.brightness ?? 255) / 255 : 0;
      fx.bright = Math.max(0.2, b);
      const c = this._color(info.color, "#ffd29a");
      if (light) {
        light.color.copy(c);
        // The wanted intensity; _assignLampShadows switches the light on with a shadow.
        light.userData.want = info.active ? (2.5 + 5 * b) * (this.night ? 2.2 : 1) : 0;
      }
      sprite.material.color.copy(c);
      sprite.material.opacity = info.active ? 0.35 + 0.6 * b : 0;
    };
  }

  _flowFx(fx, group, el, dir, length, rising = false) {
    const N = 60;
    const pos = new Float32Array(N * 3);
    const seeds = [];
    for (let i = 0; i < N; i++) seeds.push({ p: Math.random(), s: (Math.random() - 0.5) * 2, h: (Math.random() - 0.5) * 2 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0x38bdf8, size: 0.07, transparent: true, opacity: 0.8, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.visible = false;
    group.add(pts);
    const d = new THREE.Vector3(...dir).normalize();
    const prevUpdate = fx.update;
    fx.update = (info, hass) => {
      if (prevUpdate) prevUpdate(info, hass);
      pts.visible = !!info.mode && (!rising || info.mode === "heat");
      mat.color.set(HVAC[info.mode] || 0x38bdf8);
    };
    const prevTick = fx.tick;
    fx.tick = (dt, t, info) => {
      if (prevTick) prevTick(dt, t, info);
      if (!pts.visible) return;
      for (let i = 0; i < N; i++) {
        const s = seeds[i];
        s.p = (s.p + dt * (rising ? 0.35 : 0.6)) % 1;
        const L = s.p * length * S;
        const spread = (rising ? 0.25 : 0.5) * s.p + 0.1;
        // Local frame: d = main direction, side = perpendicular in plan, up.
        const wob = Math.sin(t * 3 + i) * 0.03;
        const x = d.x * L;
        const y = d.y * L + s.h * spread * 0.3 + wob;
        const z = s.s * spread * (rising ? 0.4 : 0.8);
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 0.85;
    };
  }

  _pulseFx(fx, group, el, radius, z = null) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = z != null ? (-z + 3) * S : 0;
    ring.visible = false;
    group.add(ring);
    const prevUpdate = fx.update;
    fx.update = (info, hass) => {
      if (prevUpdate) prevUpdate(info, hass);
      ring.visible = info.active;
      ringMat.color.copy(this._color(info.color, "#ff9800"));
    };
    fx.tick = (dt, t) => {
      if (!ring.visible) return;
      const p = (t * 0.8) % 1;
      ring.scale.setScalar(Math.max(0.01, p * radius * S));
      ringMat.opacity = 0.7 * (1 - p);
    };
  }

  _sprayFx(fx, group, el) {
    const N = 90;
    const r = (el.radius || 300) * S;
    const pos = new Float32Array(N * 3);
    const seeds = Array.from({ length: N }, () => ({ a: Math.random() * Math.PI * 2, p: Math.random() }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.06, transparent: true, opacity: 0.85, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.visible = false;
    group.add(pts);
    fx.update = (info) => {
      pts.visible = info.active;
    };
    fx.tick = (dt) => {
      if (!pts.visible) return;
      for (let i = 0; i < N; i++) {
        const s = seeds[i];
        s.p = (s.p + dt * 0.7) % 1;
        const d = s.p * r;
        pos[i * 3] = Math.cos(s.a) * d;
        pos[i * 3 + 1] = 0.1 + Math.sin(s.p * Math.PI) * 0.8;
        pos[i * 3 + 2] = Math.sin(s.a) * d;
      }
      geo.attributes.position.needsUpdate = true;
    };
  }

  /** Resolve theme colours such as "var(--state-active-color, #ff9800)". */
  _color(value, fallback) {
    let v = value;
    for (let i = 0; i < 5 && typeof v === "string" && v.startsWith("var("); i++) {
      const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.*))?\)$/.exec(v);
      if (!m) break;
      const css = getComputedStyle(this.host).getPropertyValue(m[1]).trim();
      v = css || m[2] || fallback;
    }
    const c = new THREE.Color();
    try {
      c.setStyle(v || fallback);
    } catch (e) {
      c.set(fallback);
    }
    return c;
  }

  // ------------------------------------------------------------ sky: sun, moon, stars

  _buildSky() {
    this.sky = new THREE.Group();
    this.scene.add(this.sky);
    this.sunDisc = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd36b, fog: false }));
    this.sunGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xffc46b, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    this.sunDisc.add(this.sunGlow);
    this.sunGlow.scale.setScalar(7);
    this._moonCanvas = document.createElement("canvas");
    this._moonCanvas.width = this._moonCanvas.height = 128;
    this._moonTex = new THREE.CanvasTexture(this._moonCanvas);
    this._moonTex.colorSpace = THREE.SRGBColorSpace;
    this.moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._moonTex, transparent: true, depthWrite: false, fog: false }));
    const N = 900;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      // Random points on the upper hemisphere of a unit sphere.
      const u = Math.random();
      const a = Math.random() * Math.PI * 2;
      const y = 0.05 + u * 0.95;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sgeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
    this.sky.add(this.sunDisc, this.moonSprite, this.stars);
  }

  _drawMoon(phase) {
    if (this._moonPhase !== undefined && Math.abs(this._moonPhase - phase) < 0.004) return;
    this._moonPhase = phase;
    const g = this._moonCanvas.getContext("2d");
    g.clearRect(0, 0, 128, 128);
    g.save();
    g.translate(64, 64);
    g.fillStyle = "rgba(70,80,105,0.85)";
    g.beginPath();
    g.arc(0, 0, 40, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f4f1e4";
    g.fill(new Path2D(moonPhasePath(phase, 40)));
    g.restore();
    this._moonTex.needsUpdate = true;
  }

  /** Place sun, moon and stars; set daylight, twilight or moonlight with shadows. */
  _updateSky(force = false) {
    const now = Date.now();
    const sunState = this.hass?.states?.["sun.sun"];
    if (!force && this._skyT && now - this._skyT < 30000 && this._skySun === sunState) return;
    this._skyT = now;
    this._shadowDirty = true;
    this._skySun = sunState;
    const sky = skyState(this.hass, new Date(now));
    this.skyInfo = sky;
    const smooth = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const north = this.config?.settings?.north || 0;
    const dir = (az, el) => {
      const a = ((az - north) * Math.PI) / 180;
      const e = (el * Math.PI) / 180;
      return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    };
    const sunEl = sky.sun ? sky.sun.elevation : 40;
    const sunAz = sky.sun ? sky.sun.azimuth : 160;
    const day = smooth(-6, 8, sunEl);
    const sunUp = smooth(-1, 6, sunEl);
    const moonEl = sky.moon ? sky.moon.elevation : -90;
    const moonUp = smooth(-1, 6, moonEl);
    const moonF = sky.moon ? sky.moon.fraction : 0;
    const c = this._center || new THREE.Vector3();
    const R = Math.max(20, (this._radius || 10) * 2);
    const far = R * 3;

    // Sun light, warm near the horizon.
    this.sun.position.copy(c).addScaledVector(dir(sunAz, Math.max(sunEl, 3)), R);
    this.sun.target.position.copy(c);
    const wx = this.wx || { clouds: 0, fog: 0, rain: 0, snow: 0, hail: 0 };
    const precip = Math.max(wx.rain, wx.snow, wx.hail);
    this.sun.intensity = 2.8 * sunUp * (1 - 0.78 * wx.clouds);
    this.sun.color.set(0xffa860).lerp(new THREE.Color(0xfff4e0), smooth(0, 25, sunEl));
    // Moonlight: weaker, bluish, scaled by phase; only when the sun is down.
    if (sky.moon) {
      this.moonLight.position.copy(c).addScaledVector(dir(sky.moon.azimuth, Math.max(moonEl, 5)), R);
      this.moonLight.target.position.copy(c);
    }
    // Night: moonlight scaled by phase, plus a little sky glow so the house stays readable.
    this.moonLight.intensity = (0.55 + 0.9 * moonUp * (0.2 + 0.8 * moonF)) * (1 - sunUp) * (1 - 0.6 * wx.clouds);
    this.sun.castShadow = sunUp > 0.05 && wx.clouds < 0.92;
    this.moonLight.castShadow = !this.sun.castShadow && this.moonLight.intensity > 0.04;

    // Sky colour: night, sunrise/sunset glow, day.
    const bg = new THREE.Color(0x13213f).lerp(new THREE.Color(0xbfe0f7), day);
    bg.lerp(new THREE.Color(0xf0a274), Math.max(0, 1 - Math.abs(sunEl) / 9) * 0.5 * (1 - wx.clouds));
    // Overcast skies turn grey; fog and precipitation shorten the view.
    bg.lerp(new THREE.Color(0x1a1f29).lerp(new THREE.Color(0xaab4bf), day), wx.clouds * 0.75);
    if (wx.fog) bg.lerp(new THREE.Color(0x2a2f38).lerp(new THREE.Color(0xd5dade), day), wx.fog);
    this.scene.background = bg;
    const haze = Math.max(wx.fog, precip * 0.45);
    this.scene.fog = new THREE.Fog(bg, 60 - 54 * haze, 220 - 180 * haze);
    // Night: low, bluish ambient; the moon (or sky glow) gives direction and shadows.
    this.hemi.intensity = 0.9 + 0.55 * day + 0.2 * moonUp * moonF * (1 - day) + 0.35 * wx.clouds * day;
    this.hemi.color.set(0x5b70b0).lerp(new THREE.Color(0xdbeafe), day);
    this.hemi.groundColor.set(0x161d30).lerp(new THREE.Color(0x6b7280), day);
    this.ground.material.color.set(0x445e3f).lerp(new THREE.Color(0x9cbf86), day);
    this.renderer.toneMappingExposure = 1.05 + 0.15 * (1 - day);
    if (wx.snowCover) this.ground.material.color.lerp(new THREE.Color(0xeef2f6).multiplyScalar(0.35 + 0.65 * day), wx.snowCover);

    // Visible sun disc, moon with its phase, stars.
    this.sunDisc.visible = sunEl > -3 && wx.clouds < 0.85;
    this.sunDisc.position.copy(c).addScaledVector(dir(sunAz, sunEl), far);
    this.sunDisc.scale.setScalar(R * 0.05);
    this.sunDisc.material.color.set(0xff8c42).lerp(new THREE.Color(0xfff1b8), smooth(0, 20, sunEl));
    this.moonSprite.visible = !!sky.moon && moonEl > -3 && wx.clouds < 0.85;
    if (sky.moon) {
      this._drawMoon(sky.moon.phase);
      this.moonSprite.position.copy(c).addScaledVector(dir(sky.moon.azimuth, moonEl), far);
      this.moonSprite.scale.setScalar(R * 0.16);
      this.moonSprite.material.opacity = 1 - 0.65 * day;
    }
    this.stars.position.copy(c);
    this.stars.scale.setScalar(far * 1.1);
    this.stars.material.opacity = Math.pow(1 - day, 2) * (1 - wx.clouds);
    this._skyDay = day;
    this.stars.visible = day < 0.9;
    this.night = sunEl < -3;
  }

  // ------------------------------------------------------------ weather

  _buildWeather() {
    const N = 4000;
    // Rain as short streaks, snow and hail as points.
    const rpos = new Float32Array(N * 6);
    const rgeo = new THREE.BufferGeometry();
    rgeo.setAttribute("position", new THREE.BufferAttribute(rpos, 3));
    this.rain = new THREE.LineSegments(rgeo, new THREE.LineBasicMaterial({ color: 0xaec6e0, transparent: true, opacity: 0.55, depthWrite: false }));
    const fpos = new Float32Array(N * 3);
    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute("position", new THREE.BufferAttribute(fpos, 3));
    this.flakes = new THREE.Points(fgeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.9, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.flakes.frustumCulled = false;
    this.rain.visible = this.flakes.visible = false;
    this._drops = Array.from({ length: N }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), w: Math.random() * 6 }));
    // Clouds: soft sprites drifting with the wind.
    const blobs = Array.from({ length: 14 }, () => ({ x: 40 + Math.random() * 176, y: 50 + Math.random() * 40, r: 26 + Math.random() * 30 }));
    const tex = alphaTexture(256, 128, (x, y) => {
      // Union of soft blobs ("source-over" of the former gradients).
      let keep = 1;
      for (const b of blobs) {
        const d = Math.hypot(x - b.x, y - b.y) / b.r;
        if (d < 1) keep *= 1 - 0.85 * (1 - d);
      }
      return 1 - keep;
    });
    this.clouds = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0 })
      );
      sp.userData = { u: Math.random(), v: Math.random(), h: Math.random() };
      this.clouds.add(sp);
    }
    this.scene.add(this.rain, this.flakes, this.clouds);
    this._flash = 0;
    this._nextFlash = 0;
  }

  /** Snow on top surfaces only: roofs, lawn and beds, caps on trees and hedges. */
  _applySnow() {
    const cover = this.wx?.snowCover || 0;
    const white = new THREE.Color(0xf4f7fa);
    for (const m of this.snowMats) {
      if (!m.userData.base) continue;
      m.color.copy(m.userData.base).lerp(white, cover * 0.85);
    }
    for (const c of this.snowCaps) c.visible = cover > 0.2;
    for (const f of this.snowFree) f.visible = cover > 0.2;
    this._shadowDirty = true;
  }

  _tickWeather(dt, t) {
    const wx = this.wx;
    const c = this._center || new THREE.Vector3();
    const R = Math.max(8, Math.min(35, (this._radius || 10) * 1.3));
    const top = c.y + R * 1.2 + 6;
    const bottom = this.ground.position.y;
    const windA = (((wx?.windTo ?? 90) - (this.config?.settings?.north || 0)) * Math.PI) / 180;
    const wind = Math.min(20, wx?.wind || 0);
    const wx_ = Math.sin(windA) * wind * 0.35;
    const wz = -Math.cos(windA) * wind * 0.35;
    const N = this._drops.length;
    const rainN = wx ? Math.round(N * Math.min(1, wx.rain)) : 0;
    const flakeN = wx ? Math.round(N * Math.min(1, Math.max(wx.snow, wx.hail) * 0.8)) : 0;
    this.rain.visible = rainN > 0;
    this.flakes.visible = flakeN > 0;
    const span = R * 2;
    const H = top - bottom;
    if (rainN) {
      const p = this.rain.geometry.attributes.position.array;
      const speed = 9;
      for (let i = 0; i < rainN; i++) {
        const d = this._drops[i];
        d.y -= (dt * speed) / H;
        if (d.y < 0) {
          d.y += 1;
          d.x = Math.random();
          d.z = Math.random();
        }
        const x = c.x - R + d.x * span + wx_ * (1 - d.y) * 0.5;
        const z = c.z - R + d.z * span + wz * (1 - d.y) * 0.5;
        const y = bottom + d.y * H;
        p.set([x, y, z, x - wx_ * 0.05, y + 0.35, z - wz * 0.05], i * 6);
      }
      this.rain.geometry.setDrawRange(0, rainN * 2);
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.material.color.set(this._skyDay > 0.4 ? 0xaec6e0 : 0x5b6d85);
    }
    if (flakeN) {
      const p = this.flakes.geometry.attributes.position.array;
      const hail = wx.hail > wx.snow;
      const speed = hail ? 10 : 1.1;
      this.flakes.material.size = hail ? 0.09 : 0.07;
      for (let i = 0; i < flakeN; i++) {
        const d = this._drops[N - 1 - i];
        d.y -= (dt * speed) / H;
        if (d.y < 0) {
          d.y += 1;
          d.x = Math.random();
          d.z = Math.random();
        }
        const wob = hail ? 0 : Math.sin(t * 1.3 + d.w) * 0.25;
        const x = c.x - R + d.x * span + wob + wx_ * (1 - d.y) * (hail ? 0.3 : 2);
        const z = c.z - R + d.z * span + Math.cos(t * 1.1 + d.w) * (hail ? 0 : 0.25) + wz * (1 - d.y) * (hail ? 0.3 : 2);
        p.set([x, bottom + d.y * H, z], i * 3);
      }
      this.flakes.geometry.setDrawRange(0, flakeN);
      this.flakes.geometry.attributes.position.needsUpdate = true;
    }
    // Clouds: far away in the sky around the camera, just above the horizon, so they
    // never come between the camera and the house.
    const cloudsN = wx ? Math.round(this.clouds.children.length * Math.min(1, wx.clouds * 1.1)) : 0;
    const cam = this.camera.position;
    const D = this.camera.far * 0.8;
    const shade = new THREE.Color(0x3a4150).lerp(new THREE.Color(0xffffff), (this._skyDay ?? 1) * (1 - 0.45 * Math.max(wx?.rain || 0, wx?.snow || 0, (wx?.clouds || 0) - 0.5)));
    this.clouds.children.forEach((sp, i) => {
      sp.visible = i < cloudsN;
      if (!sp.visible) return;
      const u = sp.userData;
      // Drift around the horizon with the wind.
      u.u = (u.u + dt * (0.0015 + wind * 0.0004) * (Math.sin(windA) >= 0 ? 1 : -1) + 1) % 1;
      const a = u.u * Math.PI * 2;
      const e = ((3 + u.h * 6) * Math.PI) / 180;
      sp.position.set(cam.x + Math.sin(a) * Math.cos(e) * D, cam.y + Math.sin(e) * D, cam.z - Math.cos(a) * Math.cos(e) * D);
      const k = 0.75 + u.v * 0.5;
      sp.scale.set(D * 0.42 * k, D * 0.13 * k, 1);
      sp.material.color.copy(shade);
      sp.material.opacity = 0.35 + 0.5 * Math.min(1, wx.clouds);
    });
    // Lightning flashes.
    if (wx?.lightning) {
      if (t > this._nextFlash) {
        this._flash = 0.18;
        this._nextFlash = t + 3 + Math.random() * 7;
      }
    }
    if (this._flash > 0) {
      this._flash -= dt;
      this.hemi.intensity += this._flash > 0.09 || this._flash < 0.04 ? 2.5 : -2.5;
      if (this._flash <= 0) this._updateSky(true);
    }
    // Trees sway in the wind.
    if (wind > 2) {
      const k = Math.min(1, wind / 18) * 0.06;
      for (const { crown, phase } of this.crowns) {
        crown.rotation.z = Math.sin(t * 1.6 + phase) * k;
        crown.rotation.x = Math.cos(t * 1.3 + phase) * k * 0.6;
      }
      if (t - (this._swayShadowT || 0) > 2) {
        this._swayShadowT = t;
        this._shadowDirty = true;
      }
    }
  }

  // ------------------------------------------------------------ focus, camera

  _applyFocus() {
    const focus = this.levelGroups.find((g) => g.userData.level.id === this.options.focusId);
    // "Up to" a level shows its whole storey and everything below it.
    const storey = this._storey || new Map();
    const top = focus ? storey.get(focus.userData.level.id) ?? 0 : Infinity;
    for (const g of this.levelGroups) {
      g.visible = (storey.get(g.userData.level.id) ?? 0) <= top;
    }
    this._shadowDirty = true;
  }

  _fit() {
    const box = new THREE.Box3();
    for (const g of this.levelGroups) box.expandByObject(g);
    if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(12, 3, 9));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(4, size.length() / 2);
    this._center = center;
    this._radius = radius;
    const sh = this.sun.shadow.camera;
    sh.left = sh.bottom = -radius * 1.3;
    sh.right = sh.top = radius * 1.3;
    sh.near = 0.5;
    sh.far = radius * 8;
    sh.updateProjectionMatrix();
    const mh = this.moonLight.shadow.camera;
    mh.left = mh.bottom = -radius * 1.3;
    mh.right = mh.top = radius * 1.3;
    mh.near = 0.5;
    mh.far = radius * 8;
    mh.updateProjectionMatrix();
    if (this._fitted) return;
    this._fitted = true;
    const d = (radius * 0.8) / Math.sin((this.camera.fov * Math.PI) / 360);
    this.controls.target.copy(center);
    this.camera.position.set(center.x + d * 0.45, center.y + d * 0.65, center.z + d * 0.75);
    this.camera.near = Math.max(0.05, radius / 100);
    // Far enough that the clouds (at 80 % of it) stay behind the house at full zoom-out.
    this.camera.far = Math.max(radius * 40, this.controls.maxDistance * 3);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    if (this.hass) this._updateSky(true);
  }

  // ------------------------------------------------------------ loop & picking

  _tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._time.last) / 1000);
    this._time.last = now;
    this._time.elapsed += dt;
    const t = this._time.elapsed;
    this.controls.update();
    if (this.hass && Date.now() - (this._skyT || 0) > 30000) this._updateSky(true);
    for (const a of this.animated) a(dt, t);
    this._tickBle(dt);
    this._tickWeather(dt, t);
    // Shadow maps (sun, moon, lamps) are redrawn at most 4 times per second.
    if (this._shadowDirty && now - (this._shadowT || 0) > 250) {
      this.renderer.shadowMap.needsUpdate = true;
      this._shadowDirty = false;
      this._shadowT = now;
    }
    this.renderer.render(this.scene, this.camera);
    this._updateLabels();
  }

  /** Hide labels whose anchor is behind walls, floors or the roof. */
  _updateOcclusion() {
    const occluders = [];
    this.root.traverseVisible((o) => {
      if (o.isMesh && !o.userData.lampOnly && o.material !== this.mats?.pick && !(o.material?.transparent)) occluders.push(o);
    });
    const cam = this.camera.position;
    const v = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const ray = new THREE.Raycaster();
    for (const l of this.labels) {
      v.copy(l.pos);
      l.group.localToWorld(v);
      dir.subVectors(v, cam);
      const d = dir.length();
      ray.set(cam, dir.normalize());
      ray.far = d - 0.15;
      l.hidden = ray.intersectObjects(occluders, false).length > 0;
    }
  }

  _updateLabels() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const show = this.options.labels;
    const v = new THREE.Vector3();
    // Occlusion is expensive: refresh it when the camera moved, at most 4x per second.
    const now = performance.now();
    const camKey = this.camera.position.toArray().map((x) => x.toFixed(2)).join() + this._buildKey.length + this.options.focusId;
    if (show && (camKey !== this._occKey || now - (this._occT || 0) > 2000) && now - (this._occT || 0) > 250) {
      this._occKey = camKey;
      this._occT = now;
      this._updateOcclusion();
    }
    // 1) project, 2) place by priority and hide what would overlap.
    const cand = [];
    for (const l of this.labels) {
      const html = show && l.group.visible && !l.hidden ? l.html() : "";
      if (!html) {
        if (l.shown) {
          l.div.style.display = "none";
          l.shown = false;
        }
        continue;
      }
      if (html !== l.last) {
        l.div.innerHTML = html;
        l.last = html;
        l.size = null;
      }
      v.copy(l.pos);
      l.group.localToWorld(v);
      v.project(this.camera);
      if (v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) {
        if (l.shown) {
          l.div.style.display = "none";
          l.shown = false;
        }
        continue;
      }
      cand.push({ l, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, depth: v.z });
    }
    // Devices located by BLE-Loc come first: they move, and a room name may give way to them.
    const prio = (l) => (l.div.classList.contains("ble") ? 4 : l.div.classList.contains("room") ? 3 : l.div.classList.contains("pv") ? 2 : 1);
    cand.sort((a, b) => prio(b.l) - prio(a.l) || a.depth - b.depth);
    const placed = [];
    for (const c of cand) {
      const { l } = c;
      if (!l.size) {
        l.div.style.display = "";
        l.size = [l.div.offsetWidth, l.div.offsetHeight];
      }
      const r = { x0: c.x - l.size[0] / 2 - 2, x1: c.x + l.size[0] / 2 + 2, y0: c.y - l.size[1] - 2, y1: c.y + 2 };
      const overlaps = placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0);
      if (overlaps) {
        if (l.shown !== false) {
          l.div.style.display = "none";
          l.shown = false;
        }
        continue;
      }
      placed.push(r);
      if (!l.shown) {
        l.div.style.display = "";
        l.shown = true;
      }
      l.div.style.transform = `translate(-50%,-100%) translate(${c.x}px,${c.y}px)`;
    }
  }

  _handleTap(e) {
    if (!this._down) return;
    const moved = Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y);
    const long = performance.now() - this._down.t > 500;
    this._down = null;
    if (moved > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visible = this.pickables.filter((o) => {
      let p = o;
      while (p) {
        if (!p.visible && p !== o) return false;
        p = p.parent;
      }
      return true;
    });
    const blePicks = [...this._ble.values()].filter((o) => o.group.visible && o.dev.entity_id).map((o) => o.pick);
    const hit = this.raycaster.intersectObjects([...visible, ...blePicks], false)[0];
    if (hit?.object.userData.bleId !== undefined) {
      const o = this._ble.get(hit.object.userData.bleId);
      if (o?.dev.entity_id && this.onMoreInfo) this.onMoreInfo(o.dev.entity_id);
      return;
    }
    if (hit && this.onTap) this.onTap(hit.object.userData.elementId, { long });
  }

  // ------------------------------------------------------------ BLE-Loc devices

  /**
   * Live positions of devices located by BLE-Loc (from placeBleDevices). Existing
   * objects move to their new place; the scene is not rebuilt.
   */
  setBleloc(devices) {
    this._bleDevices = Array.isArray(devices) ? devices : [];
    this._syncBle();
  }

  _bleAssets() {
    if (this._bleA) return this._bleA;
    const mats = (hex) => {
      const c = new THREE.Color(hex);
      return {
        head: new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.4 }),
        stick: new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
        disc: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }),
        ring: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
      };
    };
    this._bleA = {
      live: mats(BLELOC_COLOR),
      stale: mats(0x9e9e9e),
      head: new THREE.SphereGeometry(0.14, 24, 16),
      // A thin stick from the floor up to the head (1 m, scaled to the head height).
      stick: new THREE.CylinderGeometry(0.016, 0.016, 1, 8).translate(0, 0.5, 0),
      disc: new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2),
      ring: new THREE.RingGeometry(0.965, 1, 64).rotateX(-Math.PI / 2),
      pick: new THREE.SphereGeometry(0.3, 8, 6),
      pickMat: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    };
    return this._bleA;
  }

  _bleObject(dev) {
    const A = this._bleAssets();
    const HEAD = 1.2; // 120 cm above the floor of the level
    const group = new THREE.Group();
    const area = new THREE.Group();
    const disc = new THREE.Mesh(A.disc, A.live.disc);
    disc.position.y = 0.02;
    const ring = new THREE.Mesh(A.ring, A.live.ring);
    ring.position.y = 0.021;
    area.add(disc, ring);
    const stick = new THREE.Mesh(A.stick, A.live.stick);
    stick.scale.y = HEAD;
    const head = new THREE.Mesh(A.head, A.live.head);
    head.position.y = HEAD;
    const pick = new THREE.Mesh(A.pick, A.pickMat);
    pick.position.y = HEAD;
    pick.userData.bleId = dev.id;
    group.add(area, stick, head, pick);
    for (const m of [disc, ring]) m.renderOrder = 1;
    const o = { group, area, disc, ring, stick, head, pick, dev, target: new THREE.Vector3(), radius: 0, fresh: true, labelPos: new THREE.Vector3(0, HEAD + 0.2, 0), label: null };
    this._bleLabel(o);
    return o;
  }

  _bleLabel(o) {
    o.label = this._label(o.group, o.labelPos, () => esc(o.dev.name), `ble${o.dev.stale ? " stale" : ""}`);
  }

  _syncBle() {
    const show = this.options.bleloc !== false;
    const levels = new Map((this.config?.levels || []).map((l) => [l.id, l]));
    const storey = this._storey || new Map();
    const focus = this.options.focusId && storey.has(this.options.focusId) ? storey.get(this.options.focusId) : Infinity;
    const seen = new Set();
    const A = this._bleAssets();
    for (const dev of this._bleDevices) {
      const level = levels.get(dev.level?.id);
      if (!level) continue;
      seen.add(dev.id);
      let o = this._ble.get(dev.id);
      if (!o) {
        o = this._bleObject(dev);
        this._ble.set(dev.id, o);
        this.bleRoot.add(o.group);
      }
      const wasStale = o.dev.stale;
      o.dev = dev;
      const si = storey.get(level.id) ?? dev.storey ?? 0;
      const elev = level.elevation || 0;
      const cut = level.kind !== "garden" && elev >= (this._cutE ?? Infinity);
      o.group.visible = show && si <= focus && !cut;
      o.target.set(dev.x * S, (elev + (this.options.explode || 0) * si) * S, dev.y * S);
      o.radius = Math.max(0, dev.accuracy || 0) * S;
      const m = dev.stale ? A.stale : A.live;
      o.disc.material = m.disc;
      o.ring.material = m.ring;
      o.stick.material = m.stick;
      o.head.material = m.head;
      if (wasStale !== dev.stale && o.label) o.label.div.classList.toggle("stale", !!dev.stale);
      if (o.fresh) {
        o.fresh = false;
        o.group.position.copy(o.target);
        o.area.scale.set(o.radius || 1, 1, o.radius || 1);
      }
      o.area.visible = o.radius > 0;
    }
    for (const [id, o] of this._ble) {
      if (seen.has(id)) continue;
      this.bleRoot.remove(o.group);
      if (o.label) {
        o.label.div.remove();
        this.labels = this.labels.filter((l) => l !== o.label);
      }
      this._ble.delete(id);
    }
  }

  /** Glide towards the latest position (BLE-Loc sends at most two updates per second). */
  _tickBle(dt) {
    if (!this._ble.size) return;
    const k = 1 - Math.exp(-dt * 4);
    for (const o of this._ble.values()) {
      o.group.position.lerp(o.target, k);
      if (o.radius > 0) {
        const s = o.area.scale.x + (o.radius - o.area.scale.x) * k;
        o.area.scale.set(s, 1, s);
      }
    }
  }
}
