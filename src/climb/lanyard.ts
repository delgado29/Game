import * as THREE from 'three';
import { damp } from '../core/math';

const N = 14; // rope points
const UP = new THREE.Vector3(0, 1, 0);
const ROPE = new THREE.Color(0x2f5fa8);
const WARN = new THREE.Color(0xffae1a);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion(); const m1 = new THREE.Matrix4(); const s1 = new THREE.Vector3();

export type LanyardMode = 'clip' | 'grab' | 'none';

/**
 * The climber's safety line, drawn in the world: a verlet rope from the harness to the anchor eye
 * (or to the rope grab riding the safety cable). It sags when slack, pulls straight near the limit
 * and turns amber when the climber is about to run out of line.
 */
export class Lanyard {
  readonly group = new THREE.Group();
  private pts: THREE.Vector3[] = []; private prev: THREE.Vector3[] = [];
  private rope: THREE.InstancedMesh; private mat: THREE.MeshStandardMaterial;
  private hook: THREE.Group; private grab: THREE.Group;
  private live = false; private warnT = 0; private grabY = 0;
  mode: LanyardMode = 'none';
  /** 0..1, how close the line is to its limit (for tests and sounds). */
  tension = 0;
  get amber() { return this.warnT > 0.5; }

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < N; i++) { this.pts.push(new THREE.Vector3()); this.prev.push(new THREE.Vector3()); }
    this.mat = new THREE.MeshStandardMaterial({ color: ROPE.clone(), roughness: 0.75, emissive: WARN.clone(), emissiveIntensity: 0 });
    this.rope = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 6, 1, true), this.mat, N - 1);
    this.rope.frustumCulled = false; this.group.add(this.rope);
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec6, roughness: 0.3, metalness: 0.85 });
    // carabiner: an oval ring with a gate, hanging from the anchor eye
    this.hook = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0065, 6, 16), steel); ring.scale.set(0.62, 1, 1); ring.position.y = -0.03; this.hook.add(ring);
    const gate = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.045, 5), new THREE.MeshStandardMaterial({ color: 0xd8a72c, roughness: 0.4, metalness: 0.6 })); gate.position.set(0.019, -0.03, 0); this.hook.add(gate);
    this.group.add(this.hook);
    // rope grab for the fall-arrest cable: a small yellow shuttle with a cam lever
    this.grab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.045), new THREE.MeshStandardMaterial({ color: 0xe0b21e, roughness: 0.45, metalness: 0.4 })); this.grab.add(body);
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.07, 0.02), steel); cam.position.set(0, -0.02, 0.03); cam.rotation.x = 0.4; this.grab.add(cam);
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.005, 5, 10), steel); eye.position.set(0, -0.07, 0.02); this.grab.add(eye);
    this.group.add(this.grab);
    this.group.visible = false; scene.add(this.group);
  }

  dispose(scene: THREE.Scene) { scene.remove(this.group); this.rope.geometry.dispose(); this.rope.dispose(); }

  /**
   * harness: the sternal ring; anchor: the anchor eye ('clip') or the cable point at chest height ('grab').
   * length: rope length; frac: leash use 0..1; wind: horizontal push in m/s².
   */
  update(dt: number, mode: LanyardMode, harness: THREE.Vector3, anchor: THREE.Vector3 | null, length: number, frac: number, wind: THREE.Vector3) {
    this.mode = anchor ? mode : 'none';
    if (this.mode === 'none') { this.group.visible = false; this.live = false; this.tension = 0; this.warnT = 0; return; }
    this.group.visible = true;
    const end = v3;
    if (this.mode === 'grab') {
      // the shuttle trails a little below the chest and slides up behind the climber
      if (!this.live) this.grabY = anchor!.y - 0.2;
      this.grabY = damp(this.grabY, anchor!.y - 0.2, 6, dt);
      this.grab.position.set(anchor!.x, this.grabY, anchor!.z); this.grab.visible = true; this.hook.visible = false;
      end.set(anchor!.x, this.grabY - 0.07, anchor!.z + 0.02);
    } else {
      this.grab.visible = false; this.hook.visible = true; end.copy(anchor!);
    }
    const P = this.pts, Q = this.prev; const seg = length / (N - 1);
    // fresh clip or a teleport: lay the rope out along the chord
    if (!this.live || P[0].distanceToSquared(harness) > 4 || P[N - 1].distanceToSquared(end) > 4) {
      for (let i = 0; i < N; i++) { const t = i / (N - 1); P[i].lerpVectors(harness, end, t); P[i].y -= Math.sin(t * Math.PI) * 0.2; Q[i].copy(P[i]); }
      this.live = true;
    }
    const steps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 60)))); const h = Math.min(dt, 0.1) / steps;
    for (let s = 0; s < steps; s++) {
      for (let i = 1; i < N - 1; i++) {
        const p = P[i]; v1.copy(p).sub(Q[i]).multiplyScalar(0.985); Q[i].copy(p);
        p.add(v1); p.x += wind.x * h * h; p.z += wind.z * h * h; p.y -= 9.81 * h * h;
      }
      P[0].copy(harness); P[N - 1].copy(end);
      for (let it = 0; it < 10; it++) {
        for (let i = 0; i < N - 1; i++) {
          const a = P[i], b = P[i + 1]; v2.subVectors(b, a); const d = v2.length() || 1e-6; const diff = (d - seg) / d;
          // only pull together (a rope does not push)
          if (diff <= 0) continue;
          const wa = i === 0 ? 0 : 0.5, wb = i + 1 === N - 1 ? 0 : 0.5; const w = wa + wb; if (!w) continue;
          a.addScaledVector(v2, diff * (wa / w)); b.addScaledVector(v2, -diff * (wb / w));
        }
      }
    }
    // tension from how straight the rope is
    const chord = harness.distanceTo(end);
    this.tension = Math.max(frac, Math.min(1, chord / length));
    this.warnT = damp(this.warnT, frac > 0.8 ? 1 : 0, 8, dt);
    this.mat.color.copy(ROPE).lerp(WARN, this.warnT); this.mat.emissiveIntensity = this.warnT * (0.35 + 0.25 * Math.sin(performance.now() / 90));
    for (let i = 0; i < N - 1; i++) {
      const a = P[i], b = P[i + 1]; v2.subVectors(b, a); const d = v2.length();
      q1.setFromUnitVectors(UP, d > 1e-6 ? v2.multiplyScalar(1 / d) : UP);
      m1.compose(v1.addVectors(a, b).multiplyScalar(0.5), q1, s1.set(1, d + 0.004, 1)); this.rope.setMatrixAt(i, m1);
    }
    this.rope.instanceMatrix.needsUpdate = true;
    if (this.mode === 'clip') {
      // hang the carabiner along the last stretch of rope
      v2.subVectors(P[N - 2], P[N - 1]).normalize(); this.hook.position.copy(end);
      this.hook.quaternion.setFromUnitVectors(v1.set(0, -1, 0), v2);
    }
  }
}
