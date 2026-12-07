import * as THREE from 'three';
import { damp } from '../core/math';

/** Where an item sits in the van. */
export type BayState = 'shelf' | 'pack' | 'shop' | 'locked';
export interface BayItemInfo { id: string; state: BayState; /** Price tag or stock count, shown on a little tag. */ tag?: string; }

interface Item {
  id: string; obj: THREE.Group; shelf: THREE.Vector3; shelfRot: number; state: BayState;
  pos: THREE.Vector3; target: THREE.Vector3; rot: number; targetRot: number; hop: number;
  mats: THREE.MeshStandardMaterial[]; tarp: THREE.Object3D; tag: THREE.Mesh; tagText: string;
}

const std = (color: number, rough = 0.7, metal = 0.1) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const boxG = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** One low-poly model per gear id, base on y = 0, front facing local -z, about 0.15 to 0.4 m across. */
function buildPiece(id: string): THREE.Group {
  const g = new THREE.Group(); const add = (...m: THREE.Object3D[]) => g.add(...m);
  const orange = std(0xd9661f, 0.8), black = std(0x1a1c20, 0.6), steel = std(0xb8bcc4, 0.35, 0.8), yellow = std(0xf2c230, 0.6);
  switch (id) {
    case 'harness': {
      for (const s of [-1, 1]) { const loop = mesh(new THREE.TorusGeometry(0.07, 0.016, 6, 16), orange, s * 0.08, 0.08, 0); loop.rotation.x = Math.PI / 2; add(loop); }
      add(mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 20, Math.PI), orange, 0, 0.1, 0), mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12), steel, 0, 0.21, -0.02));
      break;
    }
    case 'tools': {
      add(mesh(boxG(0.36, 0.16, 0.18), std(0xb3261e, 0.5, 0.3), 0, 0.08, 0), mesh(boxG(0.37, 0.02, 0.19), std(0x7a1a14, 0.5, 0.3), 0, 0.16, 0));
      const h = mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI), black, 0, 0.17, 0); add(h);
      add(mesh(boxG(0.05, 0.03, 0.01), steel, 0, 0.12, -0.095));
      break;
    }
    case 'gloves': {
      for (const s of [-1, 1]) {
        const hand = new THREE.Group(); hand.position.set(s * 0.06, 0.02, 0); hand.rotation.y = s * 0.25;
        hand.add(mesh(boxG(0.09, 0.03, 0.1), orange, 0, 0, 0), mesh(boxG(0.09, 0.03, 0.06), black, 0, 0, 0.08));
        for (let i = 0; i < 4; i++) hand.add(mesh(boxG(0.018, 0.022, 0.06), orange, -0.03 + i * 0.02, 0, -0.08));
        add(hand);
      }
      break;
    }
    case 'carabiner': {
      for (let i = 0; i < 4; i++) { const c = mesh(new THREE.TorusGeometry(0.11 - i * 0.004, 0.018, 6, 20), std(0xe0b84a, 0.8), 0, 0.12, i * 0.025 - 0.04); add(c); }
      const k = mesh(new THREE.TorusGeometry(0.04, 0.01, 6, 12), steel, 0.11, 0.05, -0.05); k.scale.y = 1.6; add(k);
      break;
    }
    case 'wradio': {
      add(mesh(boxG(0.09, 0.2, 0.05), std(0x2a2e34, 0.5), 0, 0.1, 0), mesh(boxG(0.07, 0.05, 0.01), std(0x99cc66, 0.4), 0, 0.15, -0.026));
      add(mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.16, 6), black, 0.03, 0.27, 0), mesh(boxG(0.092, 0.03, 0.052), yellow, 0, 0.03, 0));
      break;
    }
    case 'analyzer': {
      add(mesh(boxG(0.3, 0.2, 0.12), std(0x4a5560, 0.5, 0.4), 0, 0.1, 0));
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.6, 0.9) })); scr.position.set(-0.04, 0.12, -0.061); scr.rotation.y = Math.PI; add(scr);
      for (let i = 0; i < 3; i++) add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 8), black, 0.09, 0.06 + i * 0.05, -0.065));
      const h = mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 12, Math.PI), black, 0, 0.2, 0); add(h);
      break;
    }
    case 'camera': {
      add(mesh(boxG(0.16, 0.1, 0.08), std(0x22252a, 0.4, 0.3), 0, 0.05, 0));
      const lens = mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.07, 14), std(0x111111, 0.3, 0.5), 0.02, 0.05, -0.07); lens.rotation.x = Math.PI / 2; add(lens);
      add(mesh(boxG(0.04, 0.02, 0.03), steel, -0.05, 0.11, 0));
      break;
    }
    case 'battery': {
      add(mesh(boxG(0.34, 0.22, 0.2), std(0x2b2f36, 0.6, 0.3), 0, 0.11, 0), mesh(boxG(0.345, 0.05, 0.205), orange, 0, 0.15, 0));
      for (const s of [-1, 1]) add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8), s < 0 ? std(0xc03020) : black, s * 0.1, 0.24, 0));
      break;
    }
    case 'drone': {
      add(mesh(boxG(0.1, 0.05, 0.1), std(0xe8e8e8, 0.5), 0, 0.05, 0));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const arm = mesh(boxG(0.16, 0.015, 0.02), black, x * 0.07, 0.05, z * 0.07); arm.rotation.y = x * z > 0 ? -Math.PI / 4 : Math.PI / 4; add(arm);
        add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.006, 16), std(0x333a40, 0.4), x * 0.13, 0.07, z * 0.13));
      }
      break;
    }
    case 'rations': {
      for (let i = 0; i < 3; i++) { add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 10), std(0x3a7bd5, 0.3), -0.07 + i * 0.07, 0.09, 0), mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 8), black, -0.07 + i * 0.07, 0.195, 0)); }
      add(mesh(boxG(0.06, 0.01, 0.09), orange, 0.13, 0.005, -0.02));
      break;
    }
    case 'headlamp': {
      const band = mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 20), black, 0, 0.09, 0); band.rotation.x = Math.PI / 2; add(band);
      add(mesh(boxG(0.06, 0.04, 0.03), std(0xf2e53a, 0.5), 0, 0.09, -0.085));
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.6) })); lens.position.set(0, 0.09, -0.101); lens.rotation.y = Math.PI; add(lens);
      break;
    }
    case 'arrester': {
      add(mesh(boxG(0.08, 0.14, 0.05), steel, 0, 0.07, 0), mesh(boxG(0.05, 0.06, 0.06), std(0xd9661f, 0.4, 0.5), 0, 0.12, -0.03));
      const ring = mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 12), steel, 0, 0.02, 0); ring.rotation.x = Math.PI / 2; add(ring);
      break;
    }
    case 'chute': {
      add(mesh(boxG(0.3, 0.32, 0.14), std(0xb3261e, 0.85), 0, 0.16, 0), mesh(boxG(0.31, 0.04, 0.145), black, 0, 0.29, 0));
      const pull = mesh(new THREE.SphereGeometry(0.02, 8, 6), yellow, 0.1, 0.2, -0.08); add(pull);
      break;
    }
    case 'rig': {
      add(mesh(boxG(0.34, 0.4, 0.16), std(0x22262c, 0.85), 0, 0.2, 0), mesh(boxG(0.345, 0.12, 0.165), orange, 0, 0.3, 0));
      for (const s of [-1, 1]) add(mesh(boxG(0.03, 0.4, 0.02), std(0x3a3e44, 0.9), s * 0.11, 0.2, -0.085));
      add(mesh(new THREE.SphereGeometry(0.022, 8, 6), yellow, 0.12, 0.12, -0.09));
      break;
    }
    case 'pack': {
      add(mesh(boxG(0.42, 0.5, 0.26), std(0x3b4a5c, 0.9), 0, 0.25, 0), mesh(boxG(0.36, 0.2, 0.08), std(0x2e3a48, 0.9), 0, 0.2, -0.16));
      add(mesh(boxG(0.43, 0.05, 0.27), black, 0, 0.5, 0));
      for (const s of [-1, 1]) add(mesh(boxG(0.04, 0.45, 0.03), black, s * 0.12, 0.26, 0.14));
      break;
    }
    default: add(mesh(boxG(0.2, 0.15, 0.15), std(0x777777), 0, 0.075, 0));
  }
  return g;
}

/** Shelf slots in van-local coordinates: two walls, two shelves, four bays each. Items face the rear doors. */
function shelfSlots() {
  const out: { p: THREE.Vector3; r: number }[] = [];
  for (const y of [1.45, 0.95]) for (const s of [-1, 1]) for (const z of [-1.9, -1.15, -0.4, 0.35]) out.push({ p: new THREE.Vector3(s * 0.7, y + 0.015, z), r: s * 0.75 });
  return out;
}
/** Floor slots around the backpack, just inside the doors. */
const packSlot = (i: number) => { const cols = [-0.72, -0.44, 0.44, 0.72]; return new THREE.Vector3(cols[i % 4], 0.65, -2.25 + Math.floor(i / 4) * 0.34); };

/** The cargo bay: shelving, a 3D piece for every item, and the player's backpack on the floor. */
export class VanBay {
  group = new THREE.Group();
  hovered: string | null = null; selected: string | null = null;
  private items = new Map<string, Item>(); private packObj: THREE.Group; private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private time = 0;
  constructor(ids: string[]) {
    const wood = std(0x6b5a44, 0.9), frame = std(0x2a2e34, 0.6, 0.5);
    for (const s of [-1, 1]) {
      for (const y of [0.95, 1.45, 1.92]) { const b = mesh(boxG(0.42, 0.03, 3.0), wood, s * 0.72, y, -0.75); this.group.add(b); }
      for (const z of [-2.25, 0.75]) this.group.add(mesh(boxG(0.03, 1.32, 0.03), frame, s * 0.92, 1.3, z));
      this.group.add(mesh(boxG(0.02, 0.06, 3.0), frame, s * 0.51, 1.47, -0.75), mesh(boxG(0.02, 0.06, 3.0), frame, s * 0.51, 0.97, -0.75)); // shelf lips
    }
    // pegboard on the bulkhead, with a coil of spare rope and a hard hat for flavour
    const peg = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; x.fillStyle = '#8a7656'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#4a3e2c'; for (let i = 6; i < 128; i += 12) for (let j = 6; j < 128; j += 12) { x.beginPath(); x.arc(i, j, 2, 0, 7); x.fill(); } return c; })());
    peg.wrapS = peg.wrapT = THREE.RepeatWrapping; peg.repeat.set(3, 2); peg.colorSpace = THREE.SRGBColorSpace;
    const pb = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.1), new THREE.MeshStandardMaterial({ map: peg, roughness: 0.9 })); pb.position.set(0, 1.45, 1.36); pb.rotation.y = Math.PI; this.group.add(pb);
    const coil = mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 20), std(0x2f6fb0, 0.8), -0.45, 1.5, 1.32); this.group.add(coil);
    const hat = mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(0xf2e53a, 0.5), 0.45, 1.45, 1.25); this.group.add(hat);
    // the backpack on the floor
    this.packObj = buildPiece('pack'); this.packObj.position.set(0, 0.65, -1.95); this.packObj.userData.gearId = 'pack'; this.group.add(this.packObj);
    const slots = shelfSlots();
    ids.forEach((id, i) => {
      const obj = buildPiece(id); obj.userData.gearId = id; const slot = slots[i % slots.length];
      const mats: THREE.MeshStandardMaterial[] = []; obj.traverse((o) => { const m = (o as THREE.Mesh).material; if (m instanceof THREE.MeshStandardMaterial) { const c = m.clone(); (o as THREE.Mesh).material = c; mats.push(c); } });
      // a tarp hides gear the player's rank cannot buy yet
      const tarp = new THREE.Group(); tarp.add(mesh(boxG(0.4, 0.3, 0.32), std(0x55605a, 1), 0, 0.15, 0), mesh(boxG(0.06, 0.07, 0.03), std(0xc8a040, 0.3, 0.8), 0, 0.18, -0.17)); tarp.visible = false; obj.add(tarp);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.08), new THREE.MeshBasicMaterial({ transparent: true })); tag.position.set(0, 0.03, -0.2); tag.rotation.y = Math.PI; tag.visible = false; obj.add(tag);
      obj.position.copy(slot.p); obj.rotation.y = slot.r; this.group.add(obj);
      this.items.set(id, { id, obj, shelf: slot.p.clone(), shelfRot: slot.r, state: 'shelf', pos: slot.p.clone(), target: slot.p.clone(), rot: slot.r, targetRot: slot.r, hop: 0, mats, tarp, tag, tagText: '' });
    });
  }
  /** Places every item for the current inventory. `packOrder` sets which floor slot each packed item takes. */
  sync(infos: BayItemInfo[], packOrder: string[]) {
    for (const info of infos) {
      const it = this.items.get(info.id); if (!it) continue;
      const was = it.state; it.state = info.state;
      if (info.state === 'pack') { const i = packOrder.indexOf(info.id); it.target = packSlot(Math.max(0, i)); it.targetRot = 0; }
      else { it.target = it.shelf; it.targetRot = it.shelfRot; }
      if (was !== it.state && (was === 'pack' || it.state === 'pack')) it.hop = 1;
      it.tarp.visible = info.state === 'locked';
      for (const m of it.mats) m.opacity = info.state === 'shop' ? 0.45 : 1, m.transparent = info.state === 'shop';
      const text = info.tag ?? ''; it.tag.visible = !!text && info.state !== 'locked';
      if (text && text !== it.tagText) { it.tagText = text; this.drawTag(it, text, info.state === 'shop'); }
    }
  }
  private drawTag(it: Item, text: string, price: boolean) {
    const c = document.createElement('canvas'); c.width = 160; c.height = 64; const x = c.getContext('2d')!;
    x.fillStyle = price ? '#ff7a2a' : '#7fe3ff'; x.beginPath(); x.roundRect(2, 2, 156, 60, 12); x.fill();
    x.fillStyle = '#10141c'; x.font = 'bold 34px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 80, 34);
    const m = it.tag.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.map = new THREE.CanvasTexture(c); m.map.colorSpace = THREE.SRGBColorSpace; m.needsUpdate = true;
  }
  /** Gear id under a canvas point (client pixels), or null. 'pack' is the backpack itself. */
  pick(x: number, y: number, rect: DOMRect, cam: THREE.Camera): string | null {
    this.ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, cam);
    const hits = this.ray.intersectObjects([this.packObj, ...[...this.items.values()].map((i) => i.obj)], true);
    for (const h of hits) { let o: THREE.Object3D | null = h.object; while (o && !o.userData.gearId) o = o.parent; if (o) return o.userData.gearId as string; }
    return null;
  }
  update(dt: number) {
    this.time += dt;
    for (const it of this.items.values()) {
      it.pos.x = damp(it.pos.x, it.target.x, 9, dt); it.pos.y = damp(it.pos.y, it.target.y, 9, dt); it.pos.z = damp(it.pos.z, it.target.z, 9, dt);
      it.rot = damp(it.rot, it.targetRot, 9, dt); it.hop = damp(it.hop, 0, 5, dt);
      it.obj.position.set(it.pos.x, it.pos.y + Math.sin(it.hop * Math.PI) * 0.25, it.pos.z); it.obj.rotation.y = it.rot;
      const sel = it.id === this.selected, hov = it.id === this.hovered;
      const glow = sel ? 0.1 + Math.sin(this.time * 5) * 0.05 : hov ? 0.07 : 0;
      for (const m of it.mats) m.emissive.setRGB(glow * 1.6, glow * 0.75, glow * 0.2);
    }
  }
}
