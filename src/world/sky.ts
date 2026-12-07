import * as THREE from 'three';
import { clamp, lerp } from '../core/math';

const SHADOW_R = 30;
const UP = new THREE.Vector3(0, 1, 0); const tmpC = new THREE.Vector3(), tmpR = new THREE.Vector3(), tmpU = new THREE.Vector3();

/** Gradient sky dome with sun, haze, stars and overcast/lightning uniforms. Also owns the scene fog. */
export class Sky {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  sun = new THREE.DirectionalLight(0xffe0b0, 2.2);
  hemi = new THREE.HemisphereLight(0x9ec4ff, 0x3a4a30, 0.7);
  fog: THREE.FogExp2;
  sunAzimuth = 0.9; sunElev = 0.45; // radians
  overcast = 0; flash = 0; night = 0;
  /** Unit vector toward the sun. */ sunDir = new THREE.Vector3(0, 1, 0);
  /** Where the sun's shadow is centred (the player, or the van in the menu). */
  shadowFocus = new THREE.Vector3();
  private shadowSize = 0;
  /** Fair-weather cloud cover 0..1 (overcast adds on top). */
  cover = 0.1;
  /** 0..1 storm darkness. */
  storm = 0;
  /** Push the cloud layer along with the wind. */
  drift(dt: number, dir: THREE.Vector3, speed: number) { const u = this.mat.uniforms.drift.value as THREE.Vector2; u.x += dir.x * (0.004 + speed * 0.012) * dt; u.y += dir.z * (0.004 + speed * 0.012) * dt; }
  /** Direction (from the camera) of the last lightning strike: clouds around it light up most. */
  flashAt(x: number, y: number, z: number) { (this.mat.uniforms.flashDir.value as THREE.Vector3).set(x, y, z).normalize(); }
  /** Cloud detail from the quality preset. */
  setOctaves(n: number) { this.mat.uniforms.octaves.value = n; }
  constructor(scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: new THREE.Vector3(0, 1, 0) }, overcast: { value: 0 }, night: { value: 0 }, flash: { value: 0 }, time: { value: 0 },
        flashDir: { value: new THREE.Vector3(0, 1, 0) }, drift: { value: new THREE.Vector2() }, cover: { value: 0.1 }, octaves: { value: 4 }, storm: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `
        uniform vec3 sunDir, flashDir; uniform float overcast, night, flash, time, cover, storm; uniform vec2 drift; uniform int octaves; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+vec3(0.1,0.2,0.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h2(i), h2(i+vec2(1.0,0.0)), f.x), mix(h2(i+vec2(0.0,1.0)), h2(i+vec2(1.0,1.0)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0, n = 0.0; for (int i = 0; i < 6; i++) { if (i >= octaves) break; s += a*n2(p); n += a; p = p*2.03 + vec2(1.7, 9.2); a *= 0.5; } return s / n; }
        void main(){
          vec3 d = normalize(vDir); float e = d.y; float sunE = sunDir.y;
          float dusk = smoothstep(0.35, -0.05, sunE);
          vec3 zenithDay = vec3(0.22,0.45,0.85), horizDay = vec3(0.70,0.80,0.92);
          vec3 zenithDusk = vec3(0.12,0.10,0.30), horizDusk = vec3(0.95,0.48,0.28);
          vec3 zenithNight = vec3(0.008,0.012,0.035), horizNight = vec3(0.05,0.06,0.10);
          vec3 zen = mix(mix(zenithDay, zenithDusk, dusk), zenithNight, night);
          vec3 hor = mix(mix(horizDay, horizDusk, dusk), horizNight, night);
          float t = pow(clamp(1.0 - max(e,0.0), 0.0, 1.0), 2.5);
          vec3 col = mix(zen, hor, t);
          col = mix(col, hor*0.55, smoothstep(0.0, -0.25, e));
          float sd = max(dot(d, sunDir), 0.0);
          vec3 sunCol = mix(vec3(1.0,0.95,0.85), vec3(1.0,0.55,0.25), dusk);
          col += sunCol * pow(sd, 6.0) * 0.35 * (1.0-overcast*0.8) * (1.0-night);
          col += sunCol * smoothstep(0.9985, 0.9993, sd) * 2.0 * (1.0-overcast) * (1.0-night);
          col += horizDusk * dusk * pow(sd,2.0) * smoothstep(0.3,-0.05,e) * 0.5 * (1.0-night);
          float above = smoothstep(0.0, 0.15, e); float clear = (1.0 - overcast) * above;
          // night: the Milky Way band, twinkling stars, the moon and its halo
          vec3 bn = normalize(vec3(0.42, 0.35, 0.84)); float bd = dot(d, bn); float band = exp(-bd*bd*22.0);
          float dust = n2(vec2(atan(d.z, d.x)*5.0, d.y*9.0)) * 0.6 + n2(vec2(atan(d.z, d.x)*14.0, d.y*25.0)) * 0.4;
          col += vec3(0.52,0.58,0.85) * band * (0.35 + 0.65*dust) * smoothstep(0.25, 0.75, dust + band*0.3) * 0.16 * night * clear;
          vec3 sp = floor(d*240.0); float s = hash(sp); float thr = 0.9968 - band*0.0025;
          float star = step(thr, s) * (0.55 + 0.45*sin(time*(1.5 + s*4.0) + s*80.0)) * (0.5 + 0.5*step(0.9992, s));
          col += vec3(0.95,0.97,1.0) * star * clamp(night*1.4 + dusk*0.2, 0.0, 1.0) * clear;
          vec3 moonDir = normalize(vec3(-sunDir.x, 0.38 + abs(sunDir.y)*0.5, -sunDir.z + 0.25)); float md = max(dot(d, moonDir), 0.0);
          float disc = smoothstep(0.99962, 0.9998, md); float mare = n2(d.xz*900.0) * 0.25 + n2(d.xy*1700.0) * 0.15;
          col += vec3(0.92,0.94,1.0) * disc * (1.05 - mare) * 1.3 * night * (1.0 - overcast*0.85);
          col += vec3(0.4,0.46,0.62) * (pow(md, 900.0) * 0.5 + pow(md, 60.0) * 0.12) * night * (1.0 - overcast*0.6);
          // clouds on a curved layer, drifting with the wind
          vec3 grey = mix(vec3(0.55,0.58,0.62), vec3(0.28,0.30,0.34), clamp(e*1.5,0.0,1.0)) * (1.0-night*0.85) * (1.0 - dusk*0.35) * (1.0 - storm*0.5);
          if (e > -0.05) {
            vec2 uv = d.xz / (max(e, 0.0) + 0.1) * 0.9 + drift;
            float n = fbm(uv);
            float cov = clamp(cover + overcast*0.85, 0.0, 1.0);
            float dens = smoothstep(1.0 - cov, 1.0 - cov + 0.16, n + overcast*0.12);
            // self-shadowing costs a second fbm: only on the richer presets
            float ahead = octaves > 3 ? fbm(uv + sunDir.xz * 0.35) : n - 0.06 + (1.0 - n) * 0.1;
            float shade = clamp(0.55 + (n - ahead) * 3.0, 0.0, 1.0);
            vec3 lit = mix(mix(vec3(1.0,0.99,0.97), vec3(1.0,0.62,0.40), dusk), vec3(0.11,0.12,0.16), night);
            vec3 dark = mix(mix(vec3(0.62,0.67,0.76), vec3(0.40,0.28,0.38), dusk), vec3(0.025,0.03,0.045), night);
            lit += vec3(0.25,0.28,0.36) * pow(max(dot(d, moonDir), 0.0), 12.0) * night;
            vec3 cc = mix(dark, lit, shade);
            cc = mix(cc, grey * mix(1.05, 0.8, dens), overcast*0.8);
            cc += sunCol * pow(sd, 10.0) * 0.7 * (1.0-night) * (1.0-overcast) * (1.0 - dens*0.5);
            cc += vec3(0.75,0.8,1.0) * flash * (0.5 + 2.0*pow(max(dot(d, flashDir), 0.0), 10.0));
            float fade = smoothstep(-0.05, 0.14, e);
            col = mix(col, cc, clamp(dens*fade, 0.0, 1.0) * 0.97);
          }
          col = mix(col, grey, smoothstep(0.45, 1.0, overcast)*0.6);
          col += vec3(0.9,0.95,1.0) * flash * 0.6;
          col += (hash(d*1234.5 + time*0.01) - 0.5) * (1.0/128.0);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
    scene.add(this.mesh, this.sun, this.hemi);
    this.fog = new THREE.FogExp2(0xa0b0c0, 0.0012); scene.fog = this.fog;
    scene.background = null;
  }
  /**
   * Sun shadows over a ~60 m square that follows shadowFocus. size 0 turns them off (low quality).
   */
  setShadows(size: number) {
    this.shadowSize = size; const s = this.sun; s.castShadow = size > 0; if (!size) return;
    s.shadow.mapSize.set(size, size); s.shadow.map?.dispose(); (s.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    const c = s.shadow.camera; c.left = -SHADOW_R; c.right = SHADOW_R; c.top = SHADOW_R; c.bottom = -SHADOW_R; c.near = 1; c.far = 700; c.updateProjectionMatrix();
    s.shadow.bias = -0.0003; s.shadow.normalBias = 0.035; s.shadow.radius = 2;
  }
  update(dt: number, cameraPos: THREE.Vector3, rain: number) {
    this.mesh.position.copy(cameraPos);
    const dir = new THREE.Vector3(Math.cos(this.sunAzimuth) * Math.cos(this.sunElev), Math.sin(this.sunElev), Math.sin(this.sunAzimuth) * Math.cos(this.sunElev));
    this.sunDir.copy(dir); this.mat.uniforms.sunDir.value.copy(dir); this.mat.uniforms.overcast.value = this.overcast; this.mat.uniforms.cover.value = this.cover; this.mat.uniforms.storm.value = this.storm; this.mat.uniforms.flash.value = this.flash; this.mat.uniforms.time.value += dt;
    this.night = clamp(-this.sunElev / 0.25, 0, 1); this.mat.uniforms.night.value = this.night;
    // centre the shadow on the focus, snapped to whole shadow texels so it does not shimmer as the player moves
    const ctr = tmpC.copy(this.shadowFocus);
    if (this.shadowSize) {
      const right = tmpR.crossVectors(UP, dir); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize(); const up = tmpU.crossVectors(dir, right);
      const tex = (2 * SHADOW_R) / this.shadowSize; const u = ctr.dot(right), v = ctr.dot(up);
      ctr.addScaledVector(right, Math.round(u / tex) * tex - u).addScaledVector(up, Math.round(v / tex) * tex - v);
    }
    this.sun.position.copy(dir).multiplyScalar(320).add(ctr); this.sun.target.position.copy(ctr); this.sun.target.updateMatrixWorld();
    const dusk = clamp((0.35 - this.sunElev) / 0.4, 0, 1);
    const sunI = clamp(this.sunElev / 0.15, 0, 1) * (1 - this.overcast * 0.75) * 2.2;
    this.sun.intensity = sunI + this.flash * 3;
    this.sun.color.setRGB(1, lerp(0.92, 0.55, dusk), lerp(0.8, 0.3, dusk));
    const hemiI = lerp(0.75, 0.12, this.night) * (1 - this.overcast * 0.35) + this.flash * 2;
    this.hemi.intensity = hemiI;
    this.hemi.color.setRGB(lerp(0.62, 0.15, this.night) * (1 - this.overcast * 0.3), lerp(0.77, 0.18, this.night) * (1 - this.overcast * 0.2), lerp(1.0, 0.3, this.night));
    // fog colour tracks the horizon
    const horizDay = new THREE.Color(0.70, 0.80, 0.92), horizDusk = new THREE.Color(0.85, 0.5, 0.35), horizNight = new THREE.Color(0.05, 0.06, 0.10), grey = new THREE.Color(0.5, 0.53, 0.57).multiplyScalar(1 - this.storm * 0.5);
    const fc = horizDay.clone().lerp(horizDusk, dusk).lerp(horizNight, this.night).lerp(grey.multiplyScalar(1 - this.night * 0.85), this.overcast * 0.9);
    fc.r += this.flash * 0.5; fc.g += this.flash * 0.5; fc.b += this.flash * 0.5;
    this.fog.color.copy(fc);
    this.fog.density = 0.0008 + this.overcast * 0.0008 + rain * 0.0009;
  }
}
