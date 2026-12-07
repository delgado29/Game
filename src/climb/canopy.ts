import * as THREE from 'three';

const CELLS = 9, SPAN = 6.2, CHORD = 2.3, THICK = 0.34, ARC = 0.55, HEIGHT = 5.2;

/**
 * A ram-air canopy: nine cells on a gentle arc, suspension lines to the risers at the shoulders and
 * brake lines to the toggles in the climber's hands. Lives in world space; `place` puts it over the harness.
 */
export class Canopy {
  group = new THREE.Group();
  private wing = new THREE.Group(); private cells: THREE.Mesh[] = [];
  private lines: THREE.LineSegments; private linePos: Float32Array;
  /** Where the lines leave the bottom of the canopy, in canopy space. */
  private anchors: THREE.Vector3[] = [];
  private tmp = new THREE.Vector3(); private time = 0;
  constructor(scene: THREE.Scene) {
    const colors = [0xd9661f, 0xf2ede4, 0xd9661f, 0x2c6fb0, 0xf2ede4, 0x2c6fb0, 0xd9661f, 0xf2ede4, 0xd9661f];
    for (let i = 0; i < CELLS; i++) {
      const u = (i + 0.5) / CELLS - 0.5; const a = u * ARC * 2;
      const cell = new THREE.Mesh(new THREE.BoxGeometry(SPAN / CELLS * 1.02, THICK, CHORD), new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.75, side: THREE.DoubleSide, emissive: new THREE.Color(colors[i]).multiplyScalar(0.32) }) /* sunlit fabric glows through from above */);
      cell.position.set(Math.sin(a) * SPAN * 0.52, Math.cos(a) * 0.9 - 0.9, 0); cell.rotation.z = -a; this.wing.add(cell); this.cells.push(cell);
      // two lines per cell edge, front and back of the chord
      for (const z of [-CHORD * 0.38, CHORD * 0.3]) this.anchors.push(new THREE.Vector3(cell.position.x, cell.position.y - THICK / 2, z));
    }
    this.wing.position.y = HEIGHT; this.group.add(this.wing);
    // suspension lines (all anchors to the two risers) plus two brake lines to the hands
    this.linePos = new Float32Array((this.anchors.length + 4) * 6);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xf4f4f4, transparent: true, opacity: 0.9 })); this.lines.frustumCulled = false;
    scene.add(this.group, this.lines); this.setVisible(false);
  }
  setVisible(v: boolean) { this.group.visible = v; this.lines.visible = v; }
  /**
   * Puts the canopy over the harness at `body` (the climber's shoulders), heading `heading` (radians, game yaw),
   * `open` 0..1 while it inflates, brakes 0..1 per side, `bank` the turn in radians. `handL`/`handR` are the toggles.
   */
  place(dt: number, body: THREE.Vector3, heading: number, open: number, brakeL: number, brakeR: number, bank: number, handL: THREE.Vector3, handR: THREE.Vector3) {
    this.time += dt;
    const g = this.group; g.position.copy(body); g.rotation.set(0, heading, 0); g.rotateZ(bank);
    // inflating: starts as a narrow bundle and spreads out with some flutter
    const f = open * open * (3 - 2 * open); const flutter = (1 - f) * Math.sin(this.time * 40) * 0.08;
    this.wing.scale.set(0.15 + 0.85 * f + flutter, 0.4 + 0.6 * f, 0.5 + 0.5 * f); this.wing.position.y = HEIGHT * (0.55 + 0.45 * f);
    // brakes pull the trailing edge of each half down
    this.cells.forEach((c, i) => { const u = (i + 0.5) / CELLS - 0.5; const b = u < 0 ? brakeL : brakeR; c.rotation.x = -0.12 - b * Math.abs(u) * 0.9 - (brakeL + brakeR) * 0.08; });
    g.updateMatrixWorld(true);
    const p = this.linePos; let o = 0;
    const riser = (side: number) => this.tmp.set(side * 0.22, 0.35, 0).applyMatrix4(g.matrixWorld).clone();
    const rl = riser(-1), rr = riser(1);
    for (const a of this.anchors) {
      const w = this.tmp.copy(a); this.wing.localToWorld(w);
      const r = a.x < 0 ? rl : rr; p[o++] = w.x; p[o++] = w.y; p[o++] = w.z; p[o++] = r.x; p[o++] = r.y; p[o++] = r.z;
    }
    // brake lines from the trailing edge tips to the hands
    for (const [side, hand] of [[-1, handL], [1, handR]] as const) {
      const tip = this.wing.localToWorld(this.tmp.set(side * SPAN * 0.42, -0.9 - THICK / 2, CHORD * 0.45)).clone();
      p[o++] = tip.x; p[o++] = tip.y; p[o++] = tip.z; p[o++] = hand.x; p[o++] = hand.y; p[o++] = hand.z;
      const r = side < 0 ? rl : rr; p[o++] = r.x; p[o++] = r.y; p[o++] = r.z; p[o++] = hand.x; p[o++] = hand.y; p[o++] = hand.z;
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose(scene: THREE.Scene) { scene.remove(this.group, this.lines); }
}
