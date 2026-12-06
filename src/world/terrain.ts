import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, makeNoise, rng, smoothstep } from '../core/math';
import type { SiteSpec } from '../game/types';
import type { Quality } from '../core/quality';
import { detailTexture } from './textures';

const UP = new THREE.Vector3(0, 1, 0);
const LOT = 70; // flat gravel lot around the tower (the van parks here)

const PALETTES = {
  forest: { grass: 0x4d6b32, forest: 0x2c4a26, rock: 0x6e6a62, dirt: 0x6b5a44, tree: [0.32, 0.38, 0.18] },
  dark: { grass: 0x3d5a2e, forest: 0x203a22, rock: 0x5c5a56, dirt: 0x584a3a, tree: [0.36, 0.3, 0.14] },
  alpine: { grass: 0x67684a, forest: 0x37492f, rock: 0x77736e, dirt: 0x6a6256, tree: [0.38, 0.25, 0.15] },
} as const;

/**
 * The landscape around one tower, built from its SiteSpec: heightfield, forest of swaying pines,
 * rocks and bushes near the clearing, an optional lake and railway, power lines to the settlement,
 * distant ridge silhouettes, and a settlement whose lights come on when the tower is restored.
 */
export class Terrain {
  group = new THREE.Group();
  heightAt: (x: number, z: number) => number;
  /** The settlement whose lights the tower brings back. */
  town: THREE.Vector3;
  townR: number;
  /** Tree crowns on a 6 m grid: x, z, radius. Used to tell a meadow landing from a tree landing. */
  private treeGrid = new Map<number, number[]>();
  windows!: THREE.InstancedMesh; private windowN = 0; private windowOrder: number[] = [];
  private streetLights: THREE.InstancedMesh | null = null;
  lit = 0; // fraction of the town that is lit
  private litApplied = -1;
  private warm = new THREE.Color(); private dark = new THREE.Color(0x0a0c10);
  private sway = { uTime: { value: 0 }, uWind: { value: 0 }, uWindDir: { value: new THREE.Vector2(1, 0) } };
  private lake: THREE.Mesh | null = null; private deep = new THREE.Color(0x0c1a22);
  private ridges: { mat: THREE.MeshBasicMaterial; k: number }[] = [];
  private noise: ReturnType<typeof makeNoise>;

  constructor(scene: THREE.Scene, readonly site: SiteSpec, q: Pick<Quality, 'density' | 'grass'>) {
    const noise = (this.noise = makeNoise(site.seed)); const r = rng(site.seed * 13 + 1); const S = site.settlement;
    this.town = new THREE.Vector3(S.x, S.y, S.z); this.townR = S.r;
    const sLen = Math.hypot(S.x, S.z); const ax = S.x / sLen, az = S.z / sLen; // unit vector toward the settlement
    const lakeY = site.lake ? this.baseHeight(site.lake.x, site.lake.z, ax, az) - 4 : 0;
    const h = (x: number, z: number) => {
      let y = this.baseHeight(x, z, ax, az);
      const dt = Math.hypot(x - S.x, z - S.z); const flat = smoothstep(S.r + 120, S.r - 40, dt); y = y * (1 - flat) + S.y * flat;
      if (site.rail !== undefined) { const k = smoothstep(70, 26, Math.abs(z - site.rail)); y = y * (1 - k) + S.y * k; }
      if (site.lake) { const L = site.lake; const dl = Math.hypot(x - L.x, z - L.z); const k = smoothstep(L.r * 1.25, L.r * 0.55, dl); y = y * (1 - k) + (lakeY - 9) * k; }
      const lot = smoothstep(LOT, 18, Math.hypot(x, z)); return y * (1 - lot);
    };
    this.heightAt = h;
    const pal = PALETTES[site.palette];
    const roadDist = (x: number, z: number) => { const along = x * ax + z * az; const across = -x * az + z * ax; return along < 10 || along > sLen ? 1e9 : Math.abs(across + 20 * Math.sin(along * 0.01)); };

    // ground: vertex colours by slope, height and snow; detail texture in the shader
    const SIZE = 3600, SEG = 180; const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute; const col = new Float32Array(pos.count * 3);
    const cGrass = new THREE.Color(pal.grass), cForest = new THREE.Color(pal.forest), cRock = new THREE.Color(pal.rock), cDirt = new THREE.Color(pal.dirt), cGravel = new THREE.Color(0x77736c), cTown = new THREE.Color(0x3c3a38), cSnow = new THREE.Color(0xe6ecf2), cMud = new THREE.Color(0x3a3a30);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i); const y = h(x, z); pos.setY(i, y);
      const slope = Math.abs(h(x + 6, z) - y) + Math.abs(h(x, z + 6) - y);
      c.copy(cForest).lerp(cGrass, noise.n2(x * 0.02, z * 0.02) * 0.6).lerp(cRock, smoothstep(14, 26, slope) * 0.9 + smoothstep(site.treeLine - 30, site.treeLine + 50, y) * 0.6);
      if (site.snowLine !== undefined) c.lerp(cSnow, smoothstep(site.snowLine - 25, site.snowLine + 25, y + (noise.n2(x * 0.03, z * 0.03) - 0.5) * 50) * (1 - smoothstep(22, 34, slope) * 0.7));
      c.lerp(cTown, smoothstep(S.r + 30, S.r - 60, Math.hypot(x - S.x, z - S.z)));
      c.lerp(cDirt, smoothstep(9, 3, roadDist(x, z)));
      if (site.rail !== undefined) c.lerp(cGravel, smoothstep(8, 3, Math.abs(z - site.rail)) * 0.8);
      if (site.lake) c.lerp(cMud, smoothstep(site.lake.r * 1.3, site.lake.r * 1.0, Math.hypot(x - site.lake.x, z - site.lake.z)) * 0.7);
      c.lerp(site.snowLine !== undefined && site.snowLine < 10 ? cSnow : cGravel, smoothstep(40, 16, Math.hypot(x, z)));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    const detail = detailTexture();
    groundMat.onBeforeCompile = (sh) => {
      sh.uniforms.uDetail = { value: detail };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDetail; varying vec3 vWPos; varying vec3 vWNrm;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float dDist = length(vWPos - cameraPosition); float near = 1.0 - smoothstep(70.0, 420.0, dDist);
          float grassD = texture2D(uDetail, vWPos.xz * 0.32).r * 0.6 + texture2D(uDetail, vWPos.xz * 0.055).r * 0.4;
          float rockD = texture2D(uDetail, vec2(vWPos.x + vWPos.z, vWPos.y) * 0.09).g * 0.6 + texture2D(uDetail, vWPos.xz * 0.11).g * 0.4;
          float rocky = smoothstep(0.86, 0.62, normalize(vWNrm).y);
          float det = mix(grassD, rockD, rocky);
          diffuseColor.rgb *= mix(1.0, 0.7 + 0.6 * det, near) * mix(1.0, 0.93 + 0.14 * texture2D(uDetail, vWPos.xz * 0.004).g, 1.0 - near);`);
    };
    const ground = new THREE.Mesh(geo, groundMat); ground.receiveShadow = true; this.group.add(ground);

    // forest: three-tier pines that bend with the wind (vertex shader), and trunks
    const tiers = [[2.4, 3.6, 3.4], [1.9, 3.1, 5.3], [1.25, 2.7, 7.1]].map(([rad, ht, y]) => { const g = new THREE.ConeGeometry(rad, ht, 7, 1); g.translate(0, y, 0); return g; });
    const treeGeo = mergeGeometries(tiers)!; tiers.forEach((g) => g.dispose());
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 5); trunkGeo.translate(0, 1.3, 0);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
    const sway = this.sway;
    treeMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, sway);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWind; uniform vec2 uWindDir;')
        .replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          float ph = instanceMatrix[3].x * 0.043 + instanceMatrix[3].z * 0.061;
          #else
          float ph = 0.0;
          #endif
          float hk = max(position.y - 1.6, 0.0) / 7.0; hk *= hk;
          float bend = (0.35 + 0.65 * uWind) * uWind * (0.55 + 0.3 * sin(uTime * 1.3 + ph) + 0.15 * sin(uTime * 3.1 + ph * 2.3)) * 1.1 * hk;
          mvPosition.xz += uWindDir * bend;
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;`);
    };
    const N = Math.round(5200 * site.forest * q.density);
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, Math.max(1, N)); const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1 }), Math.max(1, N));
    const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(); const tint = new THREE.Color(); let n = 0;
    const [hue, sat, lig] = pal.tree;
    for (let i = 0; i < N * 4 && n < N; i++) {
      const x = (r.next() - 0.5) * 3000, z = (r.next() - 0.5) * 3000; const y = h(x, z);
      if (Math.hypot(x, z) < 26 || Math.hypot(x - S.x, z - S.z) < S.r + 20 || y > site.treeLine || noise.n2(x * 0.004, z * 0.004) < 0.42) continue;
      if (roadDist(x, z) < 9 || (site.rail !== undefined && Math.abs(z - site.rail) < 20)) continue;
      if (site.lake && Math.hypot(x - site.lake.x, z - site.lake.z) < site.lake.r * 1.15) continue;
      const sc = 0.7 + r.next() * 0.9; p.set(x, y - 0.3, z); qt.setFromAxisAngle(UP, r.next() * 6.28); s.set(sc, sc * (0.9 + r.next() * 0.5), sc);
      { const key = Math.floor(x / 6) * 4096 + Math.floor(z / 6); let cell = this.treeGrid.get(key); if (!cell) this.treeGrid.set(key, (cell = [])); cell.push(x, z, 2.3 * sc); }
      m.compose(p, qt, s); trees.setMatrixAt(n, m); trunks.setMatrixAt(n, m); tint.setHSL(hue + r.next() * 0.06, sat + r.next() * 0.18, lig + r.next() * 0.11); trees.setColorAt(n, tint); n++;
    }
    trees.count = n; trunks.count = n; trees.instanceMatrix.needsUpdate = true; this.group.add(trees, trunks);

    // rocks and bushes around the clearing
    const nRock = Math.round((q.grass ? 260 : 110) * (site.shape === 'summit' ? 1.6 : 1)), nBush = Math.round((q.grass ? 420 : 160) * site.forest);
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), nRock);
    const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), Math.max(1, nBush));
    let nr = 0, nb = 0;
    for (let i = 0; i < nRock * 3 && nr < nRock; i++) {
      const a = r.next() * 6.28, d = 24 + Math.pow(r.next(), 1.6) * 420; const x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.hypot(x - 7, z - 13) < 9 || roadDist(x, z) < 6) continue;
      const sc = 0.3 + Math.pow(r.next(), 2.5) * 2.6; p.set(x, h(x, z) - sc * 0.35, z); qt.setFromEuler(new THREE.Euler(r.next() * 3, r.next() * 3, r.next() * 3)); s.set(sc * (0.8 + r.next() * 0.6), sc * (0.5 + r.next() * 0.4), sc * (0.8 + r.next() * 0.6));
      m.compose(p, qt, s); rocks.setMatrixAt(nr, m); tint.setHSL(0.08, 0.04 + r.next() * 0.05, 0.3 + r.next() * 0.18); rocks.setColorAt(nr, tint); nr++;
    }
    for (let i = 0; i < nBush * 3 && nb < nBush; i++) {
      const a = r.next() * 6.28, d = 28 + Math.pow(r.next(), 1.3) * 320; const x = Math.cos(a) * d, z = Math.sin(a) * d; const y = h(x, z); if (y > site.treeLine + 20 || roadDist(x, z) < 6 || Math.hypot(x - 7, z - 13) < 10) continue;
      if (site.snowLine !== undefined && y > site.snowLine) continue;
      const sc = 0.45 + r.next() * 0.9; p.set(x, y + sc * 0.25, z); qt.setFromAxisAngle(UP, r.next() * 6.28); s.set(sc * 1.3, sc * 0.75, sc * 1.2);
      m.compose(p, qt, s); bushes.setMatrixAt(nb, m); tint.setHSL(hue - 0.04 + r.next() * 0.1, sat * 0.9, lig + 0.04 + r.next() * 0.1); bushes.setColorAt(nb, tint); nb++;
    }
    rocks.count = nr; bushes.count = nb; rocks.receiveShadow = rocks.castShadow = true; bushes.receiveShadow = true; this.group.add(rocks, bushes);

    if (site.lake) {
      const L = site.lake; this.lake = new THREE.Mesh(new THREE.CircleGeometry(L.r * 1.3, 48), new THREE.MeshStandardMaterial({ color: 0x1a2a34, roughness: 0.06, metalness: 0.2 }));
      this.lake.rotation.x = -Math.PI / 2; this.lake.position.set(L.x, lakeY, L.z); this.lake.receiveShadow = true; this.group.add(this.lake);
    }
    if (site.rail !== undefined) this.buildRail(site.rail, S.y);
    this.buildPowerLine(h, ax, az, sLen);
    this.buildRidges(r);
    this.buildTown(r, S.kind);
    scene.add(this.group);
  }

  /** Raw hills before the lot, settlement, lake and railway are carved in. */
  private centre: number | null = null;
  private baseHeight(x: number, z: number, ax: number, az: number): number {
    // level the land with the tower base so the lot does not sit in a pit or on a pillar
    if (this.centre === null) { this.centre = 0; this.centre = this.rawHeight(0, 0, ax, az); }
    return this.rawHeight(x, z, ax, az) - this.centre * (1 - smoothstep(300, 1400, Math.hypot(x, z))) - (this.site.crest ?? 0) * smoothstep(50, 450, Math.hypot(x, z));
  }
  private rawHeight(x: number, z: number, ax: number, az: number): number {
    const site = this.site; const noise = this.noise; const d0 = Math.hypot(x, z);
    if (site.shape === 'summit') {
      const fall = -430 * Math.pow(smoothstep(40, 1500, d0), 0.75);
      const rough = (noise.fbm(x * 0.0022 + 5, z * 0.0022 + 1, 5) - 0.5) * 230 * smoothstep(60, 700, d0);
      const spurs = 70 * Math.pow(Math.abs(Math.sin(Math.atan2(z, x) * 2.5 + noise.n2(x * 0.001, z * 0.001) * 3)), 3) * smoothstep(80, 500, d0) * (1 - smoothstep(900, 1600, d0));
      return (fall + rough + spurs + noise.fbm(x * 0.012, z * 0.012, 3) * 10) * site.relief;
    }
    const along = x * ax + z * az, across = -x * az + z * ax;
    const corridor = smoothstep(420, 120, Math.abs(across)) * smoothstep(40, 260, along);
    let y = (noise.fbm(x * 0.0016 + 3, z * 0.0016 + 7, 5) - 0.45) * 260 * site.relief * (1 - 0.75 * corridor) + noise.fbm(x * 0.012, z * 0.012, 3) * 14 * site.relief;
    y += 40 * site.relief * Math.exp(-(along * along) / (2 * 260 * 260)) * (1 - 0.6 * corridor) - 70 * smoothstep(120, 600, along) * corridor;
    return y;
  }

  private buildRail(z: number, y: number) {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(3600, 0.5, 4), new THREE.MeshStandardMaterial({ color: 0x55524c, roughness: 1 })); bed.position.set(0, y + 0.2, z); bed.receiveShadow = true;
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.35, metalness: 0.8 });
    for (const o of [-0.72, 0.72]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(3600, 0.16, 0.1), steel); rail.position.set(0, y + 0.53, z + o); this.group.add(rail); }
    this.group.add(bed);
  }

  /** Wooden poles every ~55 m from the lot to the settlement, with three sagging wires. */
  private buildPowerLine(h: (x: number, z: number) => number, ax: number, az: number, len: number) {
    const step = 55; const n = Math.min(40, Math.floor((len - 60) / step)); if (n < 2) return;
    const poleG = new THREE.CylinderGeometry(0.14, 0.2, 10, 6); poleG.translate(0, 5, 0); const armG = new THREE.BoxGeometry(2.4, 0.16, 0.16); armG.translate(0, 9.3, 0);
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 });
    const poles = new THREE.InstancedMesh(poleG, wood, n), arms = new THREE.InstancedMesh(armG, wood, n);
    const tops: THREE.Vector3[] = []; const m = new THREE.Matrix4(); const q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(ax, az) + Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const along = 50 + i * step; const across = 14 - 20 * Math.sin(along * 0.01); /* beside the track */ const x = ax * along - az * across, z = az * along + ax * across; const y = h(x, z);
      m.compose(new THREE.Vector3(x, y - 0.3, z), q, new THREE.Vector3(1, 1, 1)); poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); tops.push(new THREE.Vector3(x, y + 9.3, z));
    }
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q); const pts: number[] = [];
    for (let i = 0; i + 1 < tops.length; i++) for (const o of [-1.05, 0, 1.05]) {
      const a = tops[i].clone().addScaledVector(right, o), b = tops[i + 1].clone().addScaledVector(right, o);
      for (let k = 0; k < 8; k++) { const t0 = k / 8, t1 = (k + 1) / 8; const sag = (t: number) => 4 * t * (1 - t) * 1.1; pts.push(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0 - sag(t0), a.z + (b.z - a.z) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1 - sag(t1), a.z + (b.z - a.z) * t1); }
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(poles, arms, new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1c1c1c })));
  }

  /** Two rings of far ridges, coloured each frame from the fog so they read as layers of haze. */
  private buildRidges(r: ReturnType<typeof rng>) {
    const summit = this.site.shape === 'summit';
    [[2350, summit ? -260 : 60, summit ? 220 : 230, 0.42], [3150, summit ? -160 : 140, summit ? 260 : 320, 0.22]].forEach(([R, base, amp, k], li) => {
      const N = 160; const pos: number[] = []; const idx: number[] = []; const off = r.next() * 100;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2; const nx = Math.cos(a), nz = Math.sin(a);
        const top = base + amp * Math.pow(this.noise.fbm(Math.cos(a) * 2.2 + off + li * 7, Math.sin(a) * 2.2 + off, 5), 1.6) * 1.8;
        pos.push(nx * R, -700, nz * R, nx * R, top, nz * R);
        if (i < N) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: 0x8090a0, fog: false, side: THREE.DoubleSide }); const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = -5;
      this.ridges.push({ mat, k }); this.group.add(mesh);
    });
  }

  private buildTown(r: ReturnType<typeof rng>, kind: SiteSpec['settlement']['kind']) {
    const T = this.town, TR = this.townR;
    const bGeo = new THREE.BoxGeometry(1, 1, 1); bGeo.translate(0, 0.5, 0);
    const NB = kind === 'city' ? 420 : kind === 'siding' ? 46 : 220; const buildings = new THREE.InstancedMesh(bGeo, new THREE.MeshStandardMaterial({ color: 0x6a6660, roughness: 0.9 }), NB);
    const wGeo = new THREE.PlaneGeometry(2.0, 2.4); const NW = 2600; this.windows = new THREE.InstancedMesh(wGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false, toneMapped: false }), NW);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(); let nb = 0, nw = 0; const col = new THREE.Color();
    const wm = new THREE.Matrix4(); const rail = this.site.rail;
    for (let i = 0; i < NB * 3 && nb < NB; i++) {
      let x: number, z: number, d: number;
      if (kind === 'siding' && rail !== undefined) { x = T.x + (r.next() - 0.5) * TR * 2; z = rail + (r.next() < 0.5 ? -1 : 1) * (14 + r.next() * 50); d = Math.abs(x - T.x); }
      else { const a = r.next() * 6.28; d = Math.sqrt(r.next()) * (TR - 30); x = T.x + Math.cos(a) * d; z = T.z + Math.sin(a) * d; }
      const y = this.heightAt(x, z);
      const tall = kind === 'city' ? (d < TR * 0.4 ? 60 : 24) : d < 80 ? 26 : 10;
      const w = 8 + r.next() * 14, dep = 8 + r.next() * 14, hgt = 6 + r.next() * tall;
      p.set(x, y - 0.5, z); q.setFromAxisAngle(UP, r.int(4) * Math.PI / 2 + (r.next() - 0.5) * 0.2); s.set(w, hgt, dep); m.compose(p, q, s); buildings.setMatrixAt(nb, m);
      col.setHSL(0.08 + r.next() * 0.05, 0.1 + r.next() * 0.15, 0.3 + r.next() * 0.25); buildings.setColorAt(nb, col); nb++;
      const floors = Math.floor(hgt / 3.2); const cols = Math.floor(w / 3);
      for (let f = 0; f < floors && nw < NW; f++) for (let c = 0; c < cols && nw < NW; c++) {
        if (r.next() < 0.35) continue;
        const lx = -w / 2 + 1.5 + c * 3, ly = 1.6 + f * 3.2; const side = r.next() < 0.5 ? 1 : -1;
        const local = new THREE.Vector3(lx, ly, side * (dep / 2 + 0.05)); local.applyQuaternion(q); local.add(new THREE.Vector3(x, y - 0.5, z));
        wm.compose(local, q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, side > 0 ? 0 : Math.PI)), s.set(1, 1, 1)); this.windows.setMatrixAt(nw, wm); this.windows.setColorAt(nw, this.dark); nw++;
      }
    }
    buildings.count = nb; this.windows.count = nw; this.windowN = nw; this.windowOrder = Array.from({ length: nw }, (_, i) => i);
    for (let i = nw - 1; i > 0; i--) { const j = r.int(i + 1); [this.windowOrder[i], this.windowOrder[j]] = [this.windowOrder[j], this.windowOrder[i]]; }
    const NS = kind === 'siding' ? 40 : 160; const sGeo = new THREE.SphereGeometry(2.2, 6, 4); this.streetLights = new THREE.InstancedMesh(sGeo, new THREE.MeshBasicMaterial({ color: 0x0a0a0a, fog: false, toneMapped: false }), NS);
    for (let i = 0; i < NS; i++) {
      let x: number, z: number;
      if (kind === 'siding' && rail !== undefined) { x = T.x + (i / NS - 0.5) * TR * 2.4; z = rail + (i % 2 ? 9 : -9); } else { const a = r.next() * 6.28, d = Math.sqrt(r.next()) * TR; x = T.x + Math.cos(a) * d; z = T.z + Math.sin(a) * d; }
      m.compose(p.set(x, this.heightAt(x, z) + 6, z), q.identity(), s.set(1, 1, 1)); this.streetLights.setMatrixAt(i, m); this.streetLights.setColorAt(i, this.dark);
    }
    this.group.add(buildings, this.windows, this.streetLights);
    this.applyLit(0);
  }

  /** Per frame: trees sway with the wind, the lake and far ridges take the sky's colour. */
  update(dt: number, wind: number, windDir: THREE.Vector3, fog: THREE.Color, night: number) {
    this.sway.uTime.value += dt; this.sway.uWind.value = wind; this.sway.uWindDir.value.set(windDir.x, windDir.z).normalize();
    if (this.lake) (this.lake.material as THREE.MeshStandardMaterial).color.copy(this.deep).lerp(fog, 0.45 * (1 - night * 0.6));
    const shade = tmpC.setRGB(0.16, 0.19, 0.24).multiplyScalar(1 - night * 0.8);
    for (const r of this.ridges) r.mat.color.copy(fog).lerp(shade, r.k);
  }
  setVisible(v: boolean) { this.group.visible = v; }
  /** Is there a tree crown over this point? */
  treeAt(x: number, z: number): boolean {
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cell = this.treeGrid.get((cx + i) * 4096 + cz + j); if (!cell) continue;
      for (let k = 0; k < cell.length; k += 3) { const dx = x - cell[k], dz = z - cell[k + 1]; if (dx * dx + dz * dz < cell[k + 2] * cell[k + 2]) return true; }
    }
    return false;
  }
  /** Set fraction (0..1) of town lights on. */
  applyLit(f: number) {
    f = clamp(f, 0, 1); if (Math.abs(f - this.litApplied) < 0.002 && f !== 0 && f !== 1) return; this.litApplied = f;
    const nOn = Math.floor(f * this.windowN);
    for (let i = 0; i < this.windowN; i++) { const idx = this.windowOrder[i]; if (i < nOn) { this.warm.setHSL(0.09 + ((idx * 37) % 13) * 0.006, 0.7, 0.55 + ((idx * 11) % 7) * 0.04); this.windows.setColorAt(idx, this.warm); } else this.windows.setColorAt(idx, this.dark); }
    if (this.windows.instanceColor) this.windows.instanceColor.needsUpdate = true;
    if (this.streetLights) { const ns = Math.floor(f * this.streetLights.count); for (let i = 0; i < this.streetLights.count; i++) this.streetLights.setColorAt(i, i < ns ? this.warm.setRGB(1.0, 0.75, 0.4) : this.dark); if (this.streetLights.instanceColor) this.streetLights.instanceColor.needsUpdate = true; }
  }
}
const tmpC = new THREE.Color();
