import * as THREE from 'three';
import { gloveTexture } from './textures';

/** The work van: the game's home. Parked at the tower base facing it, with an open cargo bay behind twin rear doors. */
export interface Van { group: THREE.Group; /** 0 closed .. 1 fully open. */ setDoors(f: number): void; }
export function makeVan(): Van {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.45, metalness: 0.3 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.8, metalness: 0.2, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.5, metalness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b3a4a, roughness: 0.15, metalness: 0.8 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd9661f, roughness: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.7, roughness: 0.4 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); parent.add(o); return o; };
  // cargo body as a shell: floor, roof, sides and a bulkhead, open at the rear (local -z)
  const Z0 = -2.55, Z1 = 1.45, ZC = (Z0 + Z1) / 2, L = Z1 - Z0;
  box(2.0, 0.06, L, paint, 0, 0.6, ZC); box(1.88, 0.02, L - 0.1, new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.9, metalness: 0.4 }), 0, 0.64, ZC);
  box(2.0, 0.06, L, paint, 0, 2.1, ZC);
  for (const s of [-1, 1]) { box(0.05, 1.5, L, paint, s * 0.975, 1.35, ZC); box(0.01, 1.44, L - 0.1, inner, s * 0.945, 1.35, ZC); box(0.06, 0.22, L + 0.02, orange, s * 1.0, 1.25, ZC); }
  box(2.0, 1.5, 0.05, paint, 0, 1.35, Z1 - 0.02); box(1.88, 1.44, 0.01, inner, 0, 1.35, Z1 - 0.06);
  for (const s of [-1, 1]) box(0.08, 1.56, 0.08, dark, s * 0.96, 1.35, Z0 + 0.02); // rear frame
  box(2.0, 0.1, 0.08, dark, 0, 2.08, Z0 + 0.02); box(2.0, 0.12, 0.2, dark, 0, 0.52, Z0 - 0.06); // header and step bumper
  // ceiling light strip and warm interior lights
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 2.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.9, 1.5) })); strip.position.set(0, 2.06, ZC); g.add(strip);
  const l1 = new THREE.PointLight(0xffd6a0, 6, 5, 1.6); l1.position.set(0, 1.95, -1.6); const l2 = new THREE.PointLight(0xffc98a, 5, 5, 1.6); l2.position.set(0, 1.95, 0.4); g.add(l1, l2);
  // cab
  const cab = box(2.0, 1.1, 1.5, paint, 0, 1.1, 2.15); void cab; box(1.9, 0.4, 1.4, paint, 0, 0.85, 2.2);
  const wind = box(1.8, 0.7, 0.1, glass, 0, 1.7, 1.42); wind.rotation.x = -0.35;
  for (const s of [-1, 1]) { box(0.05, 0.5, 1.0, glass, s * 1.0, 1.65, 1.9); const mirror = box(0.06, 0.2, 0.14, dark, s * 1.12, 1.55, 2.6); void mirror; }
  box(2.0, 0.25, 0.2, dark, 0, 0.5, 2.95);
  for (const [x, z] of [[-0.95, 1.6], [0.95, 1.6], [-0.95, -1.5], [0.95, -1.5]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 14), dark); w.rotation.z = Math.PI / 2; w.position.set(x, 0.4, z); g.add(w); const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 10), steel); hub.rotation.z = Math.PI / 2; hub.position.set(x, 0.4, z); g.add(hub); }
  // roof rack + ladder, amber beacon
  box(1.8, 0.08, 3.2, dark, 0, 2.2, -0.5);
  for (const x of [-0.25, 0.25]) box(0.05, 0.05, 3.0, steel, x, 2.3, -0.5);
  for (let i = 0; i < 9; i++) box(0.5, 0.04, 0.04, steel, 0, 2.3, -1.9 + i * 0.35);
  box(0.5, 0.08, 0.14, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.1, 0.2) }), 0, 2.21, 1.35);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6), dark); antenna.position.set(-0.8, 2.9, 0.6); g.add(antenna);
  // headlights (emissive + spots), tail lights on the rear frame
  const hl = new THREE.MeshBasicMaterial({ color: 0xfff1c0 });
  for (const s of [-1, 1]) {
    box(0.4, 0.18, 0.08, hl, s * 0.65, 0.95, 2.96);
    const sp = new THREE.SpotLight(0xffe9b8, 40, 40, 0.5, 0.5, 1.2); sp.position.set(s * 0.65, 0.95, 2.9); sp.target.position.set(s * 0.8, 0.2, 14); g.add(sp, sp.target);
    box(0.12, 0.3, 0.06, new THREE.MeshBasicMaterial({ color: 0xff3020 }), s * 0.96, 1.15, Z0 - 0.04);
  }
  // sliding side door, parked open along the right flank
  box(0.06, 1.3, 1.3, paint, 1.06, 1.35, -1.9);
  // "UNIT 4" decal on both flanks
  const decal = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d')!; x.fillStyle = '#1c2026'; x.font = 'bold 34px system-ui, sans-serif'; x.fillText('SIGNAL · UNIT 4', 8, 44); return c; })()); decal.colorSpace = THREE.SRGBColorSpace;
  for (const s of [-1, 1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.42), new THREE.MeshBasicMaterial({ map: decal, transparent: true })); d.position.set(s * 1.003, 1.62, -0.7); d.rotation.y = s * Math.PI / 2; g.add(d); }
  // rear doors: each leaf hinges on the outer frame and swings back along the flank
  const leaf = (side: number) => {
    const pivot = new THREE.Group(); pivot.position.set(side * 1.0, 0, Z0 - 0.01); g.add(pivot);
    const door = box(0.99, 1.46, 0.05, paint, -side * 0.5, 1.35, 0, pivot);
    box(0.99, 0.22, 0.06, orange, -side * 0.5, 1.25, 0, pivot);
    const win = box(0.55, 0.38, 0.06, glass, -side * 0.5, 1.75, -0.003, pivot); void win; void door;
    box(0.04, 0.2, 0.06, dark, -side * 0.9, 1.25, -0.04, pivot); // handle
    box(0.96, 1.4, 0.01, inner, -side * 0.5, 1.35, 0.03, pivot);
    return pivot;
  };
  const L1 = leaf(-1), R1 = leaf(1);
  const setDoors = (f: number) => { const e = f * f * (3 - 2 * f); L1.rotation.y = e * 1.95; R1.rotation.y = -e * 1.95; };
  setDoors(0);
  return { group: g, setDoors };
}

/** A low-poly gloved hand: palm + fingers + thumb, used as the first-person hands. */
export function makeHand(left: boolean): THREE.Group {
  const g = new THREE.Group(); const mat = new THREE.MeshStandardMaterial({ map: gloveTexture(), roughness: 0.9 }); const s = left ? -1 : 1;
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.03, 0.09), mat); g.add(palm);
  for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.06), mat); f.position.set(-0.03 + i * 0.02, -0.02, 0.06); f.rotation.x = -1.3; g.add(f); }
  const th = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.05), mat); th.position.set(s * 0.05, -0.015, 0.02); th.rotation.x = -1.0; th.rotation.z = s * 0.6; g.add(th);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0xd9661f, roughness: 0.9 })); cuff.rotation.x = Math.PI / 2; cuff.position.set(0, 0.01, -0.09); g.add(cuff);
  return g;
}

/** Seated climber figure shown in rest/look-down mode. */
export function makeClimberFigure(): THREE.Group {
  const g = new THREE.Group(); const jacket = new THREE.MeshStandardMaterial({ color: 0xd9661f, roughness: 0.85 }); const pants = new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.9 }); const skin = new THREE.MeshStandardMaterial({ color: 0xc89070, roughness: 0.8 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.35, 4, 8), jacket); torso.position.set(0, 0.62, 0); g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), skin); head.position.set(0, 1.0, 0.02); g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf2e53a, roughness: 0.5 })); helmet.position.copy(head.position); g.add(helmet);
  for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 4, 8), pants); leg.position.set(s * 0.11, 0.3, 0.25); leg.rotation.x = Math.PI / 2 - 0.15; g.add(leg); const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 4, 8), pants); shin.position.set(s * 0.11, 0.05, 0.45); g.add(shin); const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.4, 4, 8), jacket); arm.position.set(s * 0.25, 0.55, 0.12); arm.rotation.x = 0.7; arm.rotation.z = s * -0.2; g.add(arm); const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd9661f })); hand.position.set(s * 0.28, 0.4, 0.35); g.add(hand); }
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.18), new THREE.MeshStandardMaterial({ color: 0x3b4a5c, roughness: 0.9 })); pack.position.set(0, 0.68, -0.2); g.add(pack);
  return g;
}

/** A small flock of birds circling below the climber. */
export class Birds {
  mesh: THREE.InstancedMesh; private n = 14; private t = 0; center = new THREE.Vector3(30, 40, -60);
  constructor(scene: THREE.Scene) {
    const geo = new THREE.ConeGeometry(0.25, 0.9, 3); geo.rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 1 }), this.n); this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  update(dt: number) {
    this.t += dt; const m = new THREE.Matrix4(); const p = new THREE.Vector3(); const q = new THREE.Quaternion(); const s = new THREE.Vector3(1, 1 + Math.sin(this.t * 9) * 0.6, 1);
    for (let i = 0; i < this.n; i++) { const a = this.t * 0.25 + i * 0.45; const r = 28 + (i % 5) * 4; p.set(this.center.x + Math.cos(a) * r, this.center.y + Math.sin(this.t * 0.7 + i) * 3, this.center.z + Math.sin(a) * r); const d = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)); q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d); m.compose(p, q, s); this.mesh.setMatrixAt(i, m); }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
