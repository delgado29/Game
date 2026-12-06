import * as THREE from 'three';
import css from './ui/styles.css';
import { Input } from './core/input';
import { audio } from './core/audio';
import { persist, resetSave, save, type Checkpoint } from './core/save';
import { pick, setLang, t } from './core/i18n';
import { clamp, damp, fmtTime, rng } from './core/math';
import { AutoScaler, resolveQuality, type Quality } from './core/quality';
import { Sky } from './world/sky';
import { Weather } from './world/weather';
import { Terrain } from './world/terrain';
import { Tower, type WorkPoint } from './world/tower';
import { Post } from './world/post';
import { Birds, makeVan, castShadows, type Van } from './world/props';
import { VanBay } from './world/vanGear';
import { Climber, type ClimbEvent } from './climb/climber';
import { TOWERS, towerById } from './game/towers';
import { GEAR, buildPerks, gearById, stock } from './game/gear';
import { B } from './game/balance';
import { Radio } from './game/story';
import { Tutorial } from './game/tutorial';
import { Ledger, MEDALS, foundOn, gearAtRank, rankName, rankOf, type MedalId } from './game/career';
import { KINDS, applyContract, contractDone, contractSteps, dailyContracts, markDone, setDay, type Contract } from './game/contracts';
import { matchGoal, type PhotoCtx } from './game/photos';
import type { RadioLine, TowerSpec } from './game/types';
import { Hud } from './ui/hud';
import { Touch } from './ui/touch';
import { Menus, jobName, type Job, type Screen } from './ui/menus';
import { Toasts } from './ui/toast';
import { checkCounters, feat, unlockName, type Unlock } from './game/achievements';

const VAN_POS = new THREE.Vector3(7, 0, 13);
const VAN_YAW = Math.PI + 0.35;
/** Dispatch reacts to a jump on any job. */
const JUMP_LINES: RadioLine[] = [
  { at: 'jump', who: 'dispatch', en: 'Did you just— okay. Okay. Pull early, unit four.', es: '¿Acabas de...? Vale. Vale. Abre pronto, unidad cuatro.' },
  { at: 'chuteLand', who: 'dispatch', en: 'I saw that from the camera on the mast. The van is where you left it.', es: 'Lo vi desde la cámara del mástil. La furgoneta está donde la dejaste.' },
];
const FRAGMENT_IDS = TOWERS.flatMap((tw) => tw.collectibles.filter((c) => c.kind === 'fragment').map((c) => c.id));

/** State of the climb in progress. */
interface Run { job: Job; base: TowerSpec; ledger: Ledger; xpBefore: number; inspectTotal: number; inspected: number[]; /** Cut-cable ranges entered on the ladder this climb. */ inCut: Set<number>; stormJump: boolean; }

class Game {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); menuCam = new THREE.PerspectiveCamera(50, 1, 0.1, 9000);
  quality: Quality; post: Post; private scaler = new AutoScaler();
  sky: Sky; weather: Weather; terrain!: Terrain; private terrains = new Map<string, Terrain>(); birds: Birds; van: Van; bay: VanBay;
  /** 0 orbiting the van .. 1 looking into the open cargo bay. */ private bayT = 0;
  /** The van is open in the middle of a job. */ bayField = false;
  private camFrom = new THREE.Vector3(); private camLook = new THREE.Vector3(); private tmpA = new THREE.Vector3(); private tmpB = new THREE.Vector3(); tower!: Tower; climber!: Climber;
  input: Input; hud: Hud; touch: Touch; menus: Menus; toasts: Toasts; radio: Radio; tutorial = new Tutorial();
  mode: 'menu' | 'climb' | 'debrief' = 'menu'; paused = false;
  /** The tower as it stands in the world right now (a contract may have changed its weather and light). */
  spec: TowerSpec = TOWERS[0];
  run: Run | null = null;
  private clock = new THREE.Clock(); private menuT = 0; private time = 0;
  private litAnim = -1; private photoRequested = false; private deadShown = false; private fadeT = 0;

  constructor() {
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
    const canvas = document.getElementById('gl') as HTMLCanvasElement; const ui = document.getElementById('ui')!;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    setLang(save.lang);
    this.input = new Input(canvas); if (this.input.isTouch) ui.classList.add('touch');
    this.quality = resolveQuality(save.quality, this.input.isTouch);
    this.post = new Post(this.renderer, this.scene, this.quality);
    this.sky = new Sky(this.scene); this.weather = new Weather(this.scene, this.sky); this.birds = new Birds(this.scene);
    this.applyShadows();
    this.van = makeVan(); castShadows(this.van.group, true); this.van.group.position.copy(VAN_POS); this.van.group.rotation.y = VAN_YAW; this.scene.add(this.van.group);
    this.bay = new VanBay(GEAR.map((g) => g.id)); this.van.group.add(this.bay.group);
    this.bindBay(canvas);
    this.hud = new Hud(ui); this.touch = new Touch(ui, this.input, canvas); this.toasts = new Toasts(ui);
    this.radio = new Radio(this.hud, () => this.weather.radioDead > 0);
    this.touch.bindDir(() => (this.climber ? this.climber.reachDir : 1), () => { if (this.climber && this.climber.reachDir !== 0) this.climber.reachDir = this.climber.reachDir > 0 ? -1 : 1; });
    this.menus = new Menus(ui, {
      onStart: (job) => this.startClimb(job), onResumeClimb: () => this.resumeClimb(),
      onSetting: () => this.applySettings(), onReset: () => { resetSave(); this.applySettings(); this.loadTower(TOWERS[0]); },
      onResume: () => this.resume(), onAbandon: () => this.endClimb(false),
      onRespawn: () => { this.climber.respawn(); this.deadShown = false; this.menus.show('none'); this.resume(); },
      onToVan: () => this.toMenu(), onCloseBay: () => this.closeBay(), onPurchase: () => this.payUnlocks(checkCounters()),
    });
    this.checkUnlocks();
    this.loadTower(this.nextTower());
    this.applySettings();
    this.input.lockChanged((locked) => { if (this.mode === 'climb' && !locked && !this.paused && !this.bayField && this.climber.state !== 'dead') this.pause(); });
    addEventListener('resize', () => this.resize()); this.resize();
    const unlock = () => audio.unlock(); addEventListener('pointerdown', unlock, { passive: true }); addEventListener('keydown', unlock);
    // a hidden tab must not keep climbing or making noise
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.mode === 'climb' && !this.paused && !this.bayField && this.climber.state !== 'dead') this.pause(); audio.suspend(); }
      else { audio.resume(); this.clock.getDelta(); }
    });
    this.weather.onStrike = (strike) => { if (this.mode === 'climb' && strike.dist < 450) this.payUnlocks([feat('nearStrike')]); };
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.post.setQuality(this.quality); this.resize(); });
    this.menus.show('van'); this.hud.show(false); audio.music(true, 0.8);
    this.renderer.setAnimationLoop(() => this.frame());
    if (this.input.isTouch) {
      const b = document.createElement('div'); b.className = 'tbtn sm'; b.textContent = '≡';
      b.style.cssText = 'top: max(14px, env(safe-area-inset-top)); left: 50%; margin-left: -32px; width: 64px; height: 44px; border-radius: 12px;';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.mode === 'climb' && !this.paused) this.pause(); }); this.touch.root.appendChild(b);
    }
  }
  private nextTower() { return TOWERS.find((tw) => save.unlocked.includes(tw.id) && !save.completed[tw.id]) ?? TOWERS.find((tw) => save.unlocked.includes(tw.id)) ?? TOWERS[0]; }
  resize() {
    const w = innerWidth, h = innerHeight; const dpr = Math.min(devicePixelRatio, this.quality.dpr) * (this.quality.auto ? this.scaler.scale : 1);
    this.post.setSize(w, h, dpr);
    this.menuCam.aspect = w / h; this.menuCam.updateProjectionMatrix();
    if (this.climber) { this.climber.camera.aspect = w / h; this.climber.camera.updateProjectionMatrix(); }
  }
  /** Sun shadows and cloud detail from the quality preset; materials recompile when shadows turn on or off. */
  applyShadows() {
    this.sky.setOctaves(this.quality.skyOctaves);
    const on = this.quality.shadows > 0; const changed = this.renderer.shadowMap.enabled !== on;
    this.renderer.shadowMap.enabled = on; this.sky.setShadows(this.quality.shadows);
    if (changed) this.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
  }
  /** Each tower has its own landscape, built the first time it is visited and kept for later. */
  private useSite(spec: TowerSpec) {
    let t = this.terrains.get(spec.id);
    if (!t) { t = new Terrain(this.scene, spec.site, this.quality); this.terrains.set(spec.id, t); }
    if (this.terrain && this.terrain !== t) this.terrain.setVisible(false);
    t.setVisible(true); this.terrain = t; this.litAnim = -1; t.lit = save.completed[spec.id] ? 1 : 0; t.applyLit(t.lit);
  }
  applySettings() {
    setLang(save.lang); audio.setEnabled(save.sound); this.hud.relabel(); this.touch.relabel();
    this.touch.setLefty(save.leftHanded); document.getElementById('ui')!.classList.toggle('lefty', save.leftHanded);
    const q = resolveQuality(save.quality, this.input.isTouch);
    if (q.level !== this.quality.level || q.auto !== this.quality.auto) { this.quality = q; this.scaler = new AutoScaler(); this.post.setQuality(q); this.applyShadows(); this.resize(); }
    if (this.climber) { this.climber.setComfort(save.fov, save.reduceMotion); this.climber.tapGrip = save.tapGrip; }
    if (this.menus.screen !== 'none') this.menus.show(this.menus.screen);
  }

  // ---------- jobs ----------
  loadTower(spec: TowerSpec) {
    if (this.tower) this.scene.remove(this.tower.group); if (this.climber) this.climber.dispose();
    this.useSite(spec);
    this.spec = spec; this.tower = new Tower(spec); castShadows(this.tower.group, true); this.scene.add(this.tower.group);
    this.climber = new Climber(this.scene, this.tower, this.weather, this.input, VAN_POS, VAN_YAW); this.climber.on((e, d) => this.onClimb(e, d));
    this.climber.groundAt = this.terrain.heightAt; this.climber.treeAt = (x, z) => this.terrain.treeAt(x, z); this.climber.reset();
    this.weather.setScript(spec.weather); this.sky.sunElev = spec.sunElev; this.sky.sunAzimuth = spec.sunAzimuth;
    if (save.completed[spec.id]) this.tower.setRepaired();
    this.birds.center.set(30, spec.height * 0.45, -70); this.resize();
  }
  startClimb(job: Job, resume: Checkpoint | null = null) {
    const base = towerById(job.towerId); const ct = job.contract; const spec = ct ? applyContract(ct) : base;
    this.loadTower(spec); this.tower.setRepaired(false);
    const c = this.climber; const T = this.tower;
    c.setPerks(buildPerks(save.loadout)); c.setComfort(save.fov, save.reduceMotion); c.tapGrip = save.tapGrip;
    c.reachDir = this.input.isTouch ? 1 : 0;
    c.txSteps = ct ? contractSteps(ct) : ['rOpen', base.requires.includes('battery') ? 'rBattery' : 'rFuse', 'rFeed', 'rTune'];
    const run: Run = this.run = { job, base, ledger: new Ledger(), xpBefore: save.xp, inspectTotal: 0, inspected: resume?.inspected.slice() ?? [], inCut: new Set(), stormJump: false };
    // things still to find on this tower
    const taken = new Set<string>();
    for (const col of base.collectibles) {
      taken.add(`${col.platform}:${col.corner}`);
      if (!(col.kind === 'page' ? save.pages : save.fragments).includes(col.id)) T.addPoint(col.id, col.kind, col.platform, col.corner);
    }
    if (ct?.kind === 'inspect') {
      const n = T.platforms.length; const idx = n <= 3 ? T.platforms.map((_, i) => i) : [Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1];
      const r = rng(ct.id.length * 7919 + ct.id.charCodeAt(ct.id.length - 1));
      idx.forEach((pi, i) => {
        let corner = r.int(4); for (let k = 0; k < 4 && taken.has(`${pi}:${corner}`); k++) corner = (corner + 1) % 4;
        const pt = T.addPoint(`inspect-${i}`, 'inspect', pi, corner); if (run.inspected.includes(i)) T.completePoint(pt);
      });
      run.inspectTotal = idx.length;
    }
    this.radio.reset([...spec.story, ...JUMP_LINES]); this.tutorial.stop();
    if (resume) {
      const pi = Math.min(resume.platform, T.platforms.length - 1); const py = T.platforms[pi].y;
      c.restoreAt(pi, resume);
      const heard = new Set(['start', 'clipped', 'firstPlatform']); const late = new Set(['stepOnTop', 'repaired', 'cut', 'strange']);
      this.radio.skip((l) => heard.has(l.at) || (l.at === 'alt' && (l.value ?? 0) <= py) || (resume.repaired && (late.has(l.at) || l.at === 'alt')));
      if (resume.repaired) { T.setRepaired(); this.weather.event('repaired'); this.weather.jump(); if (c.reachDir !== 0) c.reachDir = -1; }
    } else {
      this.radio.fire('start'); save.totalClimbs++; save.stats.climbs++;
      if (!ct && base.id === TOWERS[0].id) this.tutorial.start();
    }
    this.mode = 'climb'; this.paused = false; this.menus.show('none'); this.hud.show(true); this.touch.show(this.input.isTouch); this.hud.hideRadio();
    this.fadeT = 1; this.hud.fade(1); this.deadShown = false; this.litAnim = -1;
    audio.music(false); persist();
    if (!this.input.isTouch) this.input.requestLock();
  }
  // ---------- the van's cargo bay ----------
  private get bayOpen() { return this.bayField || (this.mode === 'menu' && this.menus.screen === 'loadout'); }
  /** Mouse and touch on the 3D gear. A tap (press and release without dragging) picks; hovering highlights. */
  private bindBay(canvas: HTMLCanvasElement) {
    let down: { x: number; y: number } | null = null;
    canvas.addEventListener('pointermove', (e) => { if (this.bayOpen && e.pointerType === 'mouse') this.bay.hovered = this.bay.pick(e.clientX, e.clientY, canvas.getBoundingClientRect(), this.menuCam); });
    canvas.addEventListener('pointerdown', (e) => { if (this.bayOpen) down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.bayOpen || !down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null; if (moved > 12) return;
      const id = this.bay.pick(e.clientX, e.clientY, canvas.getBoundingClientRect(), this.menuCam);
      if (id) { this.menus.bayClick(id); audio.grab(); }
    });
  }
  /** Open the van during a job: the climb waits while the player swaps gear. */
  openBay() {
    if (!this.run) return; this.bayField = true; this.menus.field = true; this.menus.job = this.run.job; this.menus.bayPick = null;
    this.input.releaseLock(); this.hud.show(false); this.touch.show(false); for (const h of this.climber.hands) h.mesh.visible = false;
    this.menus.show('loadout'); audio.clipIn();
  }
  closeBay() {
    if (!this.bayField) return; this.bayField = false; this.menus.field = false; this.menus.show('none');
    const c = this.climber; const stamina = c.stamina; c.setPerks(buildPerks(save.loadout)); c.stamina = Math.min(stamina, c.maxStamina);
    this.hud.show(true); this.touch.show(this.input.isTouch); persist(); audio.clipIn();
    if (!this.input.isTouch) this.input.requestLock();
  }
  /** Camera between the orbit around the van and the view into its open rear. */
  private menuCamera(dt: number) {
    this.menuT += dt; const open = this.bayOpen ? 1 : 0; this.bayT = damp(this.bayT, open, 2.6, dt); const e = this.bayT * this.bayT * (3 - 2 * this.bayT);
    this.van.setDoors(clamp(this.bayT * 1.4, 0, 1));
    const a = this.menuT * 0.08 + 0.6; const r = 10.5;
    const orbit = this.tmpA.set(VAN_POS.x + Math.cos(a) * r, 2.4 + Math.sin(this.menuT * 0.11) * 0.5, VAN_POS.z + Math.sin(a) * r);
    const portrait = this.menuCam.aspect < 1.1;
    const rear = this.tmpB.set(0, 1.75, portrait ? -6.6 : -5.4).applyAxisAngle(this.van.group.up, VAN_YAW).add(VAN_POS);
    this.camFrom.lerpVectors(orbit, rear, e);
    const lookRear = this.tmpA.set(0, 1.15, -0.7).applyAxisAngle(this.van.group.up, VAN_YAW).add(VAN_POS);
    this.camLook.set(VAN_POS.x - 3, 1.6, VAN_POS.z - 4).lerp(lookRear, e);
    this.menuCam.position.copy(this.camFrom); this.menuCam.lookAt(this.camLook);
    // on wide screens the side panel covers the right: shift the picture so the bay sits left of centre
    const w = innerWidth, h = innerHeight, shift = !portrait && this.bayT > 0.01 ? 0.36 * e : 0;
    if (shift > 0) this.menuCam.setViewOffset(w * (1 + shift), h, w * shift, 0, w, h); else if (this.menuCam.view) this.menuCam.clearViewOffset();
    if (this.bayT > 0.01) { this.bay.selected = this.menus.bayPick; this.bay.sync(this.menus.bayInfos(), save.loadout); this.bay.update(dt); }
    return this.menuCam;
  }
  resumeClimb() { const cp = save.checkpoint; if (cp && TOWERS.some((tw) => tw.id === cp.towerId)) this.startClimb({ towerId: cp.towerId, contract: (cp.contract as Contract | null) ?? null }, cp); }
  pause() { if (this.mode !== 'climb') return; this.paused = true; this.menus.show('pause'); this.input.releaseLock(); }
  resume() { this.paused = false; this.menus.show('none'); if (this.mode === 'climb' && !this.input.isTouch) this.input.requestLock(); }

  /** Pays out immediately and records the line for the debrief. */
  private award(en: string, es: string, xp: number, credits = 0) { this.run?.ledger.add(en, es, xp, credits); save.xp += xp; save.credits += credits; save.stats.earned += credits; }
  /** Pays achievements as they unlock: into the run's ledger when climbing, with a notice either way. */
  payUnlocks(list: (Unlock | null)[]) {
    for (const u of list) {
      if (!u) continue; const name = unlockName(u);
      this.award(`Achievement: ${name}`, `Logro: ${name}`, u.xp, u.credits);
      this.toasts.show(`◆ ${name}`, `+${u.credits} ¢ · +${u.xp} XP`); audio.powerUp();
    }
    // paying can itself cross a threshold (total credits earned)
    if (list.some(Boolean)) { const more = checkCounters(); if (more.length) this.payUnlocks(more); else persist(); }
  }
  /** Relay 71 appears once its signal has been pieced together. */
  private checkUnlocks(): string[] {
    const out: string[] = [];
    const relay = TOWERS.find((tw) => tw.id === 'relay71');
    if (relay && !save.unlocked.includes(relay.id) && save.completed['blackridge'] && FRAGMENT_IDS.every((id) => save.fragments.includes(id))) { save.unlocked.push(relay.id); out.push(`${t('newTower')}: ${relay.name}`); }
    return out;
  }
  endClimb(success: boolean) {
    const c = this.climber; const run = this.run!; const base = run.base; const ct = run.job.contract; const st = save.stats;
    st.falls += c.falls; st.clips += c.clips; st.seconds += Math.round(c.elapsed); st.meters += Math.round(c.maxAlt);
    const top = Math.min(Math.round(c.maxAlt), base.height); const prevTop = save.bestAlt[base.id] ?? 0;
    if (top > prevTop) { this.award('New height on this tower', 'Altura nueva en esta torre', (top - prevTop) * B.xp.metre); save.bestAlt[base.id] = top; }
    const medals: MedalId[] = []; const unlocks: string[] = []; let late = false;
    if (success) {
      const mine = (save.medals[base.id] ??= []); const give = (m: MedalId) => { if (!mine.includes(m)) { mine.push(m); medals.push(m); } };
      if (!ct) { this.award('Tower restored', 'Torre restaurada', B.xp.restore, base.reward); st.repairs++; give('restored'); }
      else {
        late = ct.timeLimit !== undefined && c.elapsed > ct.timeLimit; const k = KINDS[ct.kind];
        const pay = contractDone(ct) ? 0 : late ? Math.round(ct.reward * 0.4) : ct.reward;
        this.award(`${k.en}${late ? ' (late)' : ''}`, `${k.es}${late ? ' (tarde)' : ''}`, late ? Math.round(ct.xp * 0.5) : ct.xp, pay); markDone(ct); st.contracts++;
      }
      const jobPay = run.ledger.lines.at(-1)?.credits ?? 0;
      if (c.falls === 0) { this.award('No falls', 'Sin caídas', B.xp.clean, Math.round(jobPay * B.cash.clean)); give('clean'); }
      if (c.elapsed <= base.par) { this.award('Under par', 'Bajo par', B.xp.par, Math.round(jobPay * B.cash.par)); give('par'); }
      if (c.elapsed <= base.par / 2) this.payUnlocks([feat('quick')]);
      if (ct?.kind === 'night') this.payUnlocks([feat('nightShift')]);
      if (foundOn(base.id).all) give('found');
      for (const m of medals) { const md = MEDALS.find((x) => x.id === m)!; this.award(`Medal: ${md.en}`, `Medalla: ${md.es}`, B.xp.medal); }
      // the rank bonus multiplies everything this job paid so far (not the achievements that follow)
      const mult = B.rankBonus[rankOf(run.xpBefore)]; const earnedHere = run.ledger.lines.filter((l) => !l.en.startsWith('Achievement:')).reduce((s, l) => s + l.credits, 0);
      if (mult > 0 && earnedHere > 0) this.award(`Rank bonus +${Math.round(mult * 100)}%`, `Bono de rango +${Math.round(mult * 100)}%`, 0, Math.round(earnedHere * mult));
      const prev = save.completed[base.id]; save.completed[base.id] = { time: c.elapsed, falls: c.falls, best: prev ? Math.min(prev.best, c.elapsed) : c.elapsed };
      if (!ct && base.unlocks && !save.unlocked.includes(base.unlocks)) { save.unlocked.push(base.unlocks); unlocks.push(`${t('newTower')}: ${towerById(base.unlocks).name}`); }
      unlocks.push(...this.checkUnlocks());
      for (let r = rankOf(run.xpBefore) + 1; r <= rankOf(); r++) {
        for (const g of gearAtRank(r)) unlocks.push(`${pick('Now in the shop', 'Ya en la tienda')}: ${pick(g.en, g.es)}`);
        const kinds = (Object.keys(KINDS) as (keyof typeof KINDS)[]).filter((k) => KINDS[k].rank === r);
        for (const k of kinds) unlocks.push(`${pick('New contract type', 'Nuevo tipo de contrato')}: ${pick(KINDS[k].en, KINDS[k].es)}`);
      }
    }
    this.payUnlocks(checkCounters());
    save.checkpoint = null; persist();
    this.input.releaseLock(); this.paused = false; this.hud.show(false); this.touch.show(false); this.hud.hideRadio(); this.tutorial.stop();
    if (success) {
      this.mode = 'debrief'; audio.music(true, 0.6);
      this.menus.show('debrief', { job: run.job, time: c.elapsed, falls: c.falls, maxAlt: c.maxAlt, late, lines: run.ledger.lines, xpBefore: run.xpBefore, xpAfter: save.xp, medals, unlocks });
    } else this.toMenu();
    this.run = null;
  }
  toMenu() {
    this.mode = 'menu'; this.paused = false; this.menuT = 0; this.loadTower(this.nextTower());
    this.hud.show(false); this.touch.show(false); this.menus.show('van'); audio.music(true, 0.8);
  }

  // ---------- events ----------
  private onClimb(e: ClimbEvent, d?: unknown) {
    const c = this.climber; const run = this.run; if (!run) return;
    switch (e) {
      case 'clipped': this.radio.fire('clipped'); break;
      case 'firstPlatform': this.radio.fire('firstPlatform'); break;
      case 'stepOnTop': this.radio.fire('stepOnTop'); if (c.perks.weight >= 9.5) this.payUnlocks([feat('heavyTop')]); break;
      case 'caught': this.payUnlocks([feat('firstCatch')]); break;
      case 'cut': this.radio.fire('cut'); break;
      case 'ice': this.radio.fire('ice'); break;
      case 'platform':
        save.checkpoint = { towerId: run.base.id, contract: run.job.contract, platform: d as number, repaired: c.repaired, elapsed: c.elapsed, falls: c.falls, maxAlt: c.maxAlt, inspected: run.inspected.slice() };
        persist(); break;
      case 'point': this.onPoint(d as WorkPoint); break;
      case 'repaired':
        this.weather.event('repaired'); this.radio.fire('repaired');
        if (c.reachDir !== 0) { c.reachDir = -1; this.touch.refreshDir(); }
        if (!run.job.contract && this.terrain.lit < 1) this.litAnim = 0;
        if (save.checkpoint) { save.checkpoint.repaired = true; persist(); }
        break;
      case 'landed': this.radio.fire('landed'); break;
      case 'enterVan': this.endClimb(true); break;
      case 'openVan': this.openBay(); break;
      case 'jump':
        save.stats.jumps++;
        if (d === 'reserve') { save.consumables.chute = Math.max(0, stock('chute') - 1); if (!stock('chute')) save.loadout = save.loadout.filter((x) => x !== 'chute'); }
        c.perks.chute = buildPerks(save.loadout).chute; run.stormJump = this.weather.cur.storm > 0.5; persist(); this.radio.fire('jump'); this.payUnlocks(checkCounters()); break;
      case 'touchdown': {
        const td = d as { landing: string; dist: number }; if (td.landing === 'clean') save.stats.cleanLandings++;
        this.radio.fire('chuteLand');
        this.payUnlocks([run.stormJump ? feat('stormJump') : null, td.landing === 'clean' && td.dist < 6 ? feat('bullseye') : null, ...checkCounters()]);
        persist(); break;
      }
      case 'photo': this.photoRequested = true; break;
      default: break;
    }
  }
  private onPoint(pt: WorkPoint) {
    const run = this.run!; const c = this.climber; this.tower.completePoint(pt); audio.clipIn();
    if (pt.kind === 'inspect') {
      const i = Number(pt.id.split('-')[1]); if (!run.inspected.includes(i)) run.inspected.push(i);
      c.note(`✓ ${pick('Checked', 'Revisado')} ${run.inspected.length}/${run.inspectTotal}`, 2);
      if (save.checkpoint) save.checkpoint.inspected = run.inspected.slice();
      if (run.inspected.length >= run.inspectTotal) c.completeJob();
    } else {
      const col = run.base.collectibles.find((x) => x.id === pt.id); if (!col) return;
      if (col.kind === 'page') {
        if (!save.pages.includes(col.id)) save.pages.push(col.id);
        this.award('Logbook page', 'Página de bitácora', B.xp.page, B.cash.page);
        const text = pick(col.en ?? '', col.es ?? ''); this.hud.note(pick(col.titleEn ?? '', col.titleEs ?? ''), text, 5 + text.split(' ').length * 0.42);
      } else {
        if (!save.fragments.includes(col.id)) save.fragments.push(col.id);
        this.award('Signal fragment', 'Fragmento de señal', B.xp.fragment, B.cash.fragment);
        const have = FRAGMENT_IDS.filter((id) => save.fragments.includes(id)).length;
        c.note(`✓ ${pick('Fragment captured', 'Fragmento capturado')} ${have}/${FRAGMENT_IDS.length}`, 3);
        if (have === FRAGMENT_IDS.length) this.hud.note(pick('ANALYZER', 'ANALIZADOR'), pick('All four fragments fit together. The signal has a source: Relay 71.', 'Los cuatro fragmentos encajan. La señal tiene un origen: Relé 71.'), 8);
      }
    }
    this.payUnlocks(checkCounters()); persist();
  }
  private photoCtx(): PhotoCtx {
    const c = this.climber; const cam = c.camera; const p = cam.position; const fwd = cam.getWorldDirection(new THREE.Vector3());
    const dir = (x: number, y: number, z: number) => new THREE.Vector3(x - p.x, y - p.y, z - p.z).normalize();
    return {
      alt: c.altitude, towerHeight: this.spec.height, sunElev: this.sky.sunElev, fwd, sunDir: this.sky.sunDir,
      toTown: dir(this.terrain.town.x, this.terrain.town.y, this.terrain.town.z), townLit: this.terrain.lit,
      toVan: dir(VAN_POS.x, 1, VAN_POS.z), toBirds: dir(this.birds.center.x, this.birds.center.y, this.birds.center.z), birdsBelow: p.y > this.birds.center.y + 6,
      flash: this.weather.flash, resting: c.state === 'rest', inCut: c.onLadder && this.spec.cutAnchors.some(([a, b]) => c.chest > a - 1.5 && c.chest < b + 1.5), aboveClouds: false,
    };
  }
  private takePhoto() {
    const src = this.renderer.domElement; const w = 640, h = Math.round((640 * src.height) / src.width);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d')!; g.drawImage(src, 0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, h - 22, w, 22); g.fillStyle = '#7fe3ff'; g.font = 'bold 12px monospace';
    g.fillText(`${this.spec.name.toUpperCase()}  ALT ${this.climber.altitude.toFixed(0)} m  ${new Date().toISOString().slice(0, 10)}`, 8, h - 7);
    const goal = matchGoal(this.photoCtx(), save.photoGoals); let tag: string | undefined;
    if (goal) { save.photoGoals.push(goal.id); tag = pick(goal.en, goal.es); this.award(`Photo assignment: ${goal.en}`, `Encargo fotográfico: ${goal.es}`, B.xp.photo, B.photoReward); }
    try { save.photos.push({ src: cv.toDataURL('image/jpeg', 0.72), tag }); if (save.photos.length > B.maxPhotos) save.photos.shift(); } catch { /* canvas tainted */ }
    save.stats.photos++; this.payUnlocks(checkCounters()); persist();
    if (goal) this.climber.note(`✓ ${pick('Assignment', 'Encargo')}: ${tag}`, 3); else this.climber.say('photoSaved', 1.5);
    audio.click();
  }
  private objective(): string {
    const c = this.climber; const run = this.run; if (c.repaired) return t('objVan'); if (!run?.job.contract) return t('objTop');
    return run.job.contract.kind === 'inspect' ? `${t('objInspect')} ${run.inspected.length}/${run.inspectTotal}` : t('objService');
  }

  // ---------- frame ----------
  private frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1); if (document.hidden) return;
    const cam = this.update(dt); const c = this.climber; const climbing = this.mode === 'climb';
    this.post.render(cam, { rain: climbing ? this.weather.cur.rain : this.weather.cur.rain * 0.4, aberration: climbing ? clamp(c.shake * 0.8 + c.flashRed, 0, 1.5) * c.comfort.motion : 0, time: this.time });
    if (this.photoRequested) { this.photoRequested = false; this.takePhoto(); }
    this.input.endFrame();
    if (this.quality.auto && !this.paused && this.scaler.sample(dt)) this.resize();
  }
  /** Advances simulation time without rendering (headless tests). */
  sim(seconds: number, dt = 1 / 60) { for (let s = 0; s < seconds; s += dt) { this.update(dt); this.input.endFrame(); } }
  update(dt: number): THREE.Camera {
    this.input.update(); this.time += dt;
    const c = this.climber; let cam: THREE.Camera;
    if (this.mode === 'climb' && this.bayField) {
      if (this.input.pressed.has('menu')) this.closeBay();
      cam = this.menuCamera(dt);
    } else if (this.mode === 'climb' && !this.paused) {
      c.night = this.sky.night; c.update(dt, save.invertY, save.sens);
      this.sky.sunElev = this.spec.sunElev + this.spec.sunRate * c.elapsed;
      if (this.input.pressed.has('menu') && c.state !== 'dead') this.pause();
      if (!c.descending) this.radio.fire('alt', c.altitude); else this.radio.fire('descentAlt', c.altitude);
      if (this.spec.sabotaged && !this.run?.job.contract && c.altitude > this.spec.height * 0.83) this.radio.fire('strange');
      this.radio.update(dt);
      if (this.run && c.onLadder) this.spec.cutAnchors.forEach(([a, b], i) => {
        if (c.chest > a + 0.5 && c.chest < b) this.run!.inCut.add(i);
        else if (c.chest >= b && this.run!.inCut.has(i)) { this.run!.inCut.delete(i); this.payUnlocks([feat('cutCross')]); }
      });
      if (c.state === 'dead' && !this.deadShown && c.deadT > 1.4) { this.deadShown = true; this.menus.show('dead'); this.input.releaseLock(); }
      const limit = this.run?.job.contract?.timeLimit; const left = limit !== undefined ? limit - c.elapsed : 0;
      const airHint = c.airborne && save.stats.jumps <= 2 ? (c.state === 'freefall' ? t('tutJump') : t(this.input.isTouch ? 'tutSteerT' : 'tutSteerK')) : '';
      this.hud.update(dt, c, this.weather, this.objective(), airHint || this.tutorial.update(dt, c, this.input), limit !== undefined ? `${left < 0 ? '+' : ''}${fmtTime(Math.abs(left))}` : '', left < 0);
      this.fadeT = damp(this.fadeT, 0, 2, dt); this.hud.fade(c.state === 'dead' ? clamp(c.deadT / 1.2, 0, 0.85) : this.fadeT);
      cam = c.camera;
    } else if (this.mode === 'climb') cam = c.camera;
    else {
      cam = this.menuCamera(dt);
      this.sky.sunElev = this.spec.sunElev * 0.35; this.sky.sunAzimuth = this.spec.sunAzimuth;
    }
    const camPos = (cam as THREE.PerspectiveCamera).position; const climbing = this.mode === 'climb';
    this.weather.update(dt, camPos, climbing ? c.altitude : 0);
    if (climbing) this.sky.shadowFocus.copy(c.pos); else this.sky.shadowFocus.set(3.5, 0, 6.5);
    this.sky.update(dt, camPos, this.weather.cur.rain); this.tower.update(dt, this.weather.cur.rain);
    this.terrain.update(dt, this.weather.windSpeed, this.weather.windDir, this.sky.fog.color, this.sky.night); this.birds.update(dt);
    if (this.litAnim >= 0) {
      this.litAnim += dt / 9; this.terrain.lit = clamp(this.litAnim, 0, 1); this.terrain.applyLit(this.terrain.lit);
      if (this.litAnim >= 1) { this.litAnim = -1; audio.music(true, 0.5); }
    }
    const nearTx = climbing && c.repaired && c.pos.distanceTo(this.tower.transmitter) < 6 ? 1 : 0;
    let buzz = 0; if (climbing) for (let i = 0; i < this.tower.electrical.length; i++) buzz = Math.max(buzz, this.tower.arcPhase(i) * clamp(1 - Math.abs(c.chest - this.tower.electrical[i].y) / 6, 0, 1));
    audio.ambience(dt, this.weather.cur.wind, this.weather.gust, climbing ? c.altitude : 2, this.weather.cur.rain, nearTx, buzz, this.weather.radioDead > 0 && this.radio.staticOn ? 1 : 0, climbing && c.airborne ? clamp(c.air.length() / 40, 0, 1) : 0);
    return cam;
  }
}

const game = new Game();
// Debug / test API
(window as unknown as { SIGNAL: unknown }).SIGNAL = {
  game, save, TOWERS, persist, setDay, dailyContracts, rankOf, rankName, gearById,
  get climber() { return game.climber; }, get tower() { return game.tower; }, get weather() { return game.weather; },
  start: (id: string, contract: Contract | null = null) => game.startClimb({ towerId: id, contract }),
  cycle: (n = 1, up = true) => { let ok = 0; for (let i = 0; i < n; i++) if (game.climber.debugCycle(up)) ok++; return ok; },
  clip: () => game.climber.debugClip(), teleport: (y: number) => game.climber.debugTeleport(y),
  press: (a: string) => game.input.press(a as never), release: (a: string) => game.input.release(a as never),
  setWeather: (w: { cloud: number; rain: number; wind: number; storm: number }, over = 1) => game.weather.setTarget(w, over),
  screen: (s: Screen) => game.menus.show(s),
  sim: (seconds: number, dt?: number) => game.sim(seconds, dt),
  /** Deterministic probes: no wind, no gusts, no storm. */
  calm: () => { game.weather.setTarget({ cloud: 0.3, rain: 0, wind: 0, storm: 0 }, 1); game.weather.calm(); },
  jobName,
  bayClick: (id: string | null) => game.menus.bayClick(id), achievements: () => ({ ...save.achievements }), checkAch: () => game.payUnlocks(checkCounters()), openBay: () => game.openBay(), closeBay: () => game.closeBay(),
  /** Never ask for pointer lock (headless tests). */
  noLock: () => { game.input.lockEnabled = false; },
};
