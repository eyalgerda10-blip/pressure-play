// דמויות השחקנים. מקור: Microsoft Rocketbox (MIT), המדים נצבעים מחדש לפי קבוצה.
import * as THREE from './lib/three.min.js';
import { angleDiff } from './logic.js';

const KITS = {
  home: { shirt: 0xf4f1e6, shorts: 0x14523a, socks: 0xf4f1e6, num: 0x14523a },
  away: { shirt: 0xc4202a, shorts: 0x17171b, socks: 0xc4202a, num: 0xffffff },
  gk: { shirt: 0x1f8fc4, shorts: 0x0e3550, socks: 0x1f8fc4, num: 0xffffff },
  gk2: { shirt: 0xe88a1a, shorts: 0x2a1c08, socks: 0xe88a1a, num: 0x17171b }
};
KITS.me = KITS.home;
const SKINS = [0xffffff, 0xd9b395, 0xf3dcc8, 0xa87a5c];
// מהירות טבעית של כל תנועה, במטרים לשנייה
const GAITS = [['walk', 1.4], ['jog', 2.41], ['run', 3.07], ['sprint', 5.84]];
let models, numbers;

function numberAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 118px "Arial Narrow",Arial,sans-serif';
  for (let i = 0; i < 32; i++) { g.save(); g.translate((i % 8) * 128 + 64, (i >> 3) * 128 + 68); g.scale(i > 8 ? .82 : 1, 1); g.fillText(i + 1, 0, 0); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

function kitMaterial(m, kit, skin, number) {
  const mat = new THREE.MeshLambertMaterial({ map: m.body, normalMap: m.normal, normalScale: new THREE.Vector2(1.5, 1.5) });
  const u = {
    uMask: { value: m.mask }, uNum: { value: numbers }, uSkin: { value: new THREE.Color(skin) },
    uShirt: { value: new THREE.Color(kit.shirt) }, uShorts: { value: new THREE.Color(kit.shorts) }, uSocks: { value: new THREE.Color(kit.socks) }, uNumCol: { value: new THREE.Color(kit.num) },
    uCell: { value: new THREE.Vector2((number - 1) % 8, 3 - ((number - 1) >> 3)) }
  };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uMask,uNum; uniform vec3 uSkin,uShirt,uShorts,uSocks,uNumCol; uniform vec2 uCell;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 k = texture2D(uMask, vMapUv).rgb; float cloth = clamp(k.r+k.g+k.b, 0., 1.);
      vec3 kit = (uShirt*k.r + uShorts*k.g + uSocks*k.b) / max(.001, k.r+k.g+k.b);
      vec2 n = -(vMapUv - vec2(.5, .715)) / vec2(.19, .19) + .5;   // המספר על הגב, הפוך בטקסטורה
      if (n.x>0. && n.x<1. && n.y>0. && n.y<1.) kit = mix(kit, uNumCol, texture2D(uNum, (n + uCell)/vec2(8.,4.)).a * k.r);
      diffuseColor.rgb = mix(diffuseColor.rgb*uSkin, kit*.93, cloth);`);
  };
  mat.customProgramCacheKey = () => 'kit';
  return mat;
}

export async function loadPlayers(renderer) {
  const gl = new THREE.GLTFLoader(), tl = new THREE.TextureLoader(), A = './assets/';
  const tex = async (f, srgb) => { const t = await tl.loadAsync(A + f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  numbers = numberAtlas();
  models = await Promise.all(['p1', 'p2'].map(async p => {
    const [g, body, mask, normal, head, hair] = await Promise.all([gl.loadAsync(A + p + '.glb'), tex(p + '_body.webp', 1), tex(p + '_mask.webp'), tex(p + '_normal.webp'), tex(p + '_head.webp', 1), p === 'p2' ? tex('p2_hair.webp', 1) : null]);
    return { scene: g.scene, clips: g.animations, body, mask, normal, head, hair };
  }));
  models[1].clips = models[0].clips;
}

export class Player {
  constructor(team, i, number, kit = KITS[team]) {
    // רוב השחקנים בשיער קצר, מדי פעם ראסטות
    const m = models[i % 5 === 3 ? 1 : 0], skin = m === models[1] ? 0xffffff : SKINS[(i * 7) % 4];
    this.g = new THREE.Group();
    this.rig = THREE.cloneSkinned(m.scene);
    this.rig.scale.setScalar(.01 * (.97 + (i * 37 % 7) * .01));
    this.rig.rotation.y = Math.PI;                     // המודל פונה ל־Z+, המשחק ל־Z-
    this.bones = {};
    this.rig.traverse(o => {
      if (o.isBone) this.bones[o.name] = o;
      if (!o.isSkinnedMesh) return;
      o.castShadow = true; o.frustumCulled = false;
      if (o.name === 'body') o.material = kitMaterial(m, kit, skin, number);
      else if (o.name === 'head') o.material = new THREE.MeshLambertMaterial({ map: m.head, color: skin });
      else o.material = new THREE.MeshLambertMaterial({ map: m.hair, alphaTest: .35, side: THREE.DoubleSide });
    });
    this.g.add(this.rig);
    this.mixer = new THREE.AnimationMixer(this.rig); this.act = {};
    for (const c of m.clips.length ? m.clips : models[0].clips) { const a = this.act[c.name] = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); }
    this.phase = (i * .37) % 1; this.idle = i * .61; this.speed = 0; this.head = 0; this.look = 0; this.kick = 0; this.last = null;
  }
  // x,z במטרים; ball כיוון הכדור ברדיאנים
  update(x, z, dt, ball) {
    if (this.last && dt > 0) {
      const dx = x - this.last[0], dz = z - this.last[1], v = Math.hypot(dx, dz) / dt;
      this.speed += (Math.min(v, 9) - this.speed) * Math.min(1, dt * 8);
      const want = this.speed > .8 && v > .3 ? Math.atan2(dx, -dz) : ball;
      this.head += angleDiff(want, this.head) * Math.min(1, dt * 7);
    } else { this.speed = 0; this.head = ball; }
    this.last = [x, z];
    this.g.position.set(x, 0, z); this.g.rotation.y = -this.head;
    if (!this.g.visible) return;
    const w = {}, s = this.speed; let stride = 1.4;
    const dur = n => this.act[n].getClip().duration;
    if (s < 1.4) { w.idle = 1 - s / 1.4; w.walk = s / 1.4; stride = 1.4 * dur('walk'); }
    else {
      let j = 1; while (j < GAITS.length - 1 && s > GAITS[j][1]) j++;
      const [a, va] = GAITS[j - 1], [b, vb] = GAITS[j], k = Math.min(1, (s - va) / (vb - va));
      w[a] = 1 - k; w[b] = k; stride = va * dur(a) * (1 - k) + vb * dur(b) * k;
    }
    this.phase = (this.phase + dt * s / stride) % 1; this.idle += dt;
    for (const n in this.act) {
      const a = this.act[n]; a.setEffectiveWeight(w[n] || 0);
      a.time = n === 'idle' ? this.idle % dur(n) : this.phase * dur(n);
    }
    this.mixer.update(0);
    this.g.updateMatrixWorld(true);
    // הראש עוקב אחרי הכדור
    const to = Math.max(-1.15, Math.min(1.15, angleDiff(ball, this.head)));
    this.look += (to - this.look) * Math.min(1, dt * 6);
    this.turn('Bip01_Neck', UP, -this.look * .4); this.turn('Bip01_Head', UP, -this.look * .5);
    if (this.kick > 0) {
      this.kick = Math.max(0, this.kick - dt / .5);
      const t = 1 - this.kick, sw = t < .35 ? -t / .35 * .75 : t < .6 ? -.75 + (t - .35) / .25 * 1.95 : 1.2 * (1 - (t - .6) / .4);
      const right = new THREE.Vector3(Math.cos(this.head), 0, Math.sin(this.head));
      this.turn('Bip01_R_Thigh', right, sw); this.turn('Bip01_R_Calf', right, t < .5 ? -Math.max(0, -sw) * 1.4 : 0);
      this.turn('Bip01_L_UpperArm', right, sw * .6);
    }
  }
  turn(name, axis, angle) {
    const b = this.bones[name]; if (!b) return;
    b.parent.getWorldQuaternion(Q1); Q2.setFromAxisAngle(axis, angle);
    b.quaternion.premultiply(Q1.clone().invert().multiply(Q2).multiply(Q1)); b.updateMatrixWorld(true);
  }
  dispose() {
    this.g.removeFromParent(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.rig);
    this.rig.traverse(o => { if (o.isSkinnedMesh) { o.material.dispose(); o.skeleton.dispose(); } });
  }
}
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

// הקהל: מצלמים את אותן דמויות פעם אחת, בחולצות שונות, יושבות וחוגגות
export const CROWD_COLS = 16;
export function crowdAtlas(renderer) {
  const CW = 64, CH = 96, rt = new THREE.WebGLRenderTarget(CROWD_COLS * CW, 2 * CH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace });
  const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-.52, .52, .78, -.78, .1, 10);
  s.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 2.6)); const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(1, 2, 3); s.add(d);
  cam.position.set(0, 1.5, 4);
  const cols = [0xf4f1e6, 0x14523a, 0xf4f1e6, 0x2c3e57, 0x1d7a50, 0xe9e2cf, 0x3b3f46, 0xb9a45a, 0x14523a, 0x6c7683, 0xc4202a, 0xc4202a, 0xa31820, 0xe8e8e8, 0xc4202a, 0x24262b];
  const keep = renderer.getClearAlpha(), col = new THREE.Color(); renderer.getClearColor(col);
  renderer.setRenderTarget(rt); renderer.setClearColor(0x555a60, 0); renderer.clear(); renderer.autoClear = false;
  for (let i = 0; i < CROWD_COLS; i++) for (const up of [0, 1]) {
    const p = new Player('home', i * 3 + 1 + (i % 4 === 2 ? 1 : 0), 1, { shirt: cols[i], shorts: 0x22252b, socks: 0x22252b, num: cols[i] });
    p.head = Math.PI + (i % 3 - 1) * .3; p.last = [0, 0]; s.add(p.g); p.update(0, 0, 0, p.head);
    const f = new THREE.Vector3(0, 0, 1);
    for (const [n, k] of [['L', 1], ['R', -1]]) p.turn(`Bip01_${n}_UpperArm`, f, k * (up ? 2.35 + (i % 3) * .2 : .12));
    p.g.updateMatrixWorld(true);
    rt.viewport.set(i * CW, up * CH, CW, CH); rt.scissor.set(i * CW, up * CH, CW, CH); rt.scissorTest = true;
    renderer.setRenderTarget(rt); renderer.render(s, cam); p.dispose();
  }
  renderer.autoClear = true; renderer.setRenderTarget(null); renderer.setClearColor(col, keep);
  return rt.texture;
}
