// דמויות השחקנים. מקור: Microsoft Rocketbox (MIT), המדים נצבעים מחדש לפי קבוצה.
import * as THREE from './lib/three.min.js';
import { angleDiff, persist } from './logic.js?v=13';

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
// ראשים נוספים על אותו גוף. skin: גוון הידיים והרגליים לפי הצוואר של אותו ראש
const HEADS = { h12: [.16, .13, .11], h16: [1.1, 1.22, 1.28], h20: [.77, .82, .89], h04: [.5, .45, .36], h07: [.77, .72, .58], h10: [.76, .74, .46] };
const LOOKS = ['h12', 'p1', 'h07', 'h16', 'p2', 'h20', 'h04', 'h10'];
const UPPER = /Spine|Clavicle|Arm|Forearm|Hand|Neck|Head/;
let models, numbers, heads, extra;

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
    uGk: { value: kit === KITS.gk || kit === KITS.gk2 ? 1 : 0 },
    uCell: { value: new THREE.Vector2((number - 1) % 8, 3 - ((number - 1) >> 3)) }
  };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    // שוער: כפפות (מעט עבות מהיד) ושרוול ארוך
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aGk; varying vec2 vGk; uniform float uGk;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGk = aGk*uGk; transformed += objectNormal*(vGk.x*1.3 + vGk.y*.35);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vGk; uniform sampler2D uMask,uNum; uniform vec3 uSkin,uShirt,uShorts,uSocks,uNumCol; uniform vec2 uCell;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 k = texture2D(uMask, vMapUv).rgb; float cloth = clamp(k.r+k.g+k.b, 0., 1.);
      vec3 kit = (uShirt*k.r + uShorts*k.g + uSocks*k.b) / max(.001, k.r+k.g+k.b);
      vec2 n = -(vMapUv - vec2(.5, .715)) / vec2(.19, .19) + .5;   // המספר על הגב, הפוך בטקסטורה
      if (n.x>0. && n.x<1. && n.y>0. && n.y<1.) kit = mix(kit, uNumCol, texture2D(uNum, (n + uCell)/vec2(8.,4.)).a * k.r);
      diffuseColor.rgb = mix(diffuseColor.rgb*uSkin, kit*.93, cloth);
      diffuseColor.rgb = mix(diffuseColor.rgb, uShirt*.9, smoothstep(.4,.6,vGk.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93,.95,.9), smoothstep(.45,.55,vGk.x));`);
  };
  mat.customProgramCacheKey = () => 'kit';
  return mat;
}

export async function loadPlayers(renderer) {
  const gl = new THREE.GLTFLoader(), tl = new THREE.TextureLoader(), A = './assets/';
  const tex = async (f, srgb) => { const t = await persist(f, x => tl.loadAsync(A + f + x)); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const glb = (f, tries) => persist(f, x => gl.loadAsync(A + f + x), tries);
  numbers = numberAtlas();
  models = await Promise.all(['p1', 'p2'].map(async p => {
    const [g, body, mask, normal, head, hair] = await Promise.all([glb(p + '.glb'), tex(p + '_body.webp', 1), tex(p + '_mask.webp'), tex(p + '_normal.webp'), tex(p + '_head.webp', 1), p === 'p2' ? tex('p2_hair.webp', 1) : null]);
    return { scene: g.scene, clips: g.animations, body, mask, normal, head, hair };
  }));
  models[1].clips = models[0].clips;
  for (const m of models) m.scene.traverse(o => { if (o.isSkinnedMesh && o.name === 'body') markArms(o); });
  // הראשים הנוספים והמחוות הם תוספת: אם הם לא הגיעו משחקים בלעדיהם
  heads = {}; extra = {};
  const ids = Object.keys(HEADS), hg = await glb('heads.glb', 2).catch(e => { console.warn(e); return null; });
  if (!hg) return;
  await Promise.all(ids.map(async id => {
    const geo = n => { const o = hg.scene.getObjectByName(`${id}_${n}`); if (!o) return null; const g = o.geometry;
      g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(g.attributes._joint.array), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(Uint8Array.from(g.attributes._weight.array), 4, true));
      g.deleteAttribute('_joint'); g.deleteAttribute('_weight'); return g; };
    const head = geo('head'), hair = geo('hair');
    const [map, hairMap] = await Promise.all([tex(id + '_head.webp', 1), hair ? tex(id + '_hair.webp', 1) : null]);
    heads[id] = { head, hair, map, hairMap, skin: new THREE.Color().setRGB(...HEADS[id]) };
  }).map(p => p.catch(e => console.warn(e))));
  // תנועות פלג גוף עליון שמולבשות על הריצה או העמידה
  extra = Object.fromEntries(hg.animations.map(c => [c.name, { dur: c.duration, tracks: c.tracks.filter(t => UPPER.test(t.name)).map(t => [t.name.split('.')[0], t.createInterpolant()]) }]));
}
function markArms(o) {
  const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, out = new Float32Array(si.count * 2), names = o.skeleton.bones.map(b => b.name);
  for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) { const n = names[si.getComponent(i, j)] || '', w = sw.getComponent(i, j); if (/Hand/.test(n)) out[i * 2] += w; else if (/Forearm|UpperArm/.test(n)) out[i * 2 + 1] += w; }
  g.setAttribute('aGk', new THREE.BufferAttribute(out, 2));
}

export class Player {
  constructor(team, i, number, kit = KITS[team]) {
    const look = LOOKS[(i * 3 + (team === 'away' ? 1 : 0)) % LOOKS.length], alt = heads[look], m = models[look === 'p2' ? 1 : 0];
    const skin = alt ? alt.skin : look === 'p2' ? 0xffffff : SKINS[(i * 7) % 4];
    this.g = new THREE.Group();
    this.rig = THREE.cloneSkinned(m.scene);
    const tall = .01 * (.96 + (i * 37 % 7) * .013), wide = tall * (.96 + (i * 23 % 5) * .02); this.rig.scale.set(wide, tall, wide);
    this.rig.rotation.y = Math.PI;                     // המודל פונה ל־Z+, המשחק ל־Z-
    this.bones = {}; let hair = null;
    this.rig.traverse(o => {
      if (o.isBone) this.bones[o.name] = o;
      if (!o.isSkinnedMesh) return;
      o.castShadow = true; o.frustumCulled = false;
      if (o.name === 'body') o.material = kitMaterial(m, kit, skin, number);
      else if (o.name === 'head' && alt) {
        o.geometry = alt.head; o.material = new THREE.MeshLambertMaterial({ map: alt.map });
        if (alt.hair) hair = [o, new THREE.SkinnedMesh(alt.hair, new THREE.MeshLambertMaterial({ map: alt.hairMap, alphaTest: .35, side: THREE.DoubleSide }))];
      } else if (o.name === 'head') o.material = new THREE.MeshLambertMaterial({ map: m.head, color: skin });
      else o.material = new THREE.MeshLambertMaterial({ map: m.hair, alphaTest: .35, side: THREE.DoubleSide });
    });
    if (hair) { const [o, h] = hair; h.name = 'hair'; h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale); h.frustumCulled = false; o.parent.add(h); h.updateMatrixWorld(true); h.bind(o.skeleton, o.bindMatrix); }
    this.g.add(this.rig);
    this.mixer = new THREE.AnimationMixer(this.rig); this.act = {};
    for (const c of m.clips.length ? m.clips : models[0].clips) { const a = this.act[c.name] = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); }
    this.phase = (i * .37) % 1; this.idle = i * .61; this.speed = 0; this.head = 0; this.look = 0; this.kick = 0; this.last = null;
    this.over = null; this.move = null; this.shift = 0;
  }
  // call = יד מורמת, cheer = שתי ידיים למעלה
  gesture(name, secs) { this.over = { name, t: 0, secs }; }
  // trap = עצירת כדור, tackle = תיקול בהחלקה, dive = זינוק של שוער לכיוון dir (פלוס או מינוס בציר x של המגרש)
  start(kind, dir = 0) { if (kind === 'kick') this.kick = 1; else this.move = { kind, t: 0, dir }; }
  calm() { this.over = this.move = null; this.kick = 0; this.shift = 0; this.rig.position.y = 0; this.rig.quaternion.setFromAxisAngle(UP, Math.PI); }
  // x,z במטרים; ball כיוון הכדור ברדיאנים
  update(x, z, dt, ball, seen = true, shadow = true, gaze = null) {   // gaze = לאן הראש מסתכל, אם לא לכדור
    if (this.last && dt > 0) {
      const dx = x - this.last[0], dz = z - this.last[1], v = Math.hypot(dx, dz) / dt;
      this.speed += (Math.min(v, 9) - this.speed) * Math.min(1, dt * 8);
      const want = this.speed > .8 && v > .3 ? Math.atan2(dx, -dz) : ball;
      this.head += angleDiff(want, this.head) * Math.min(1, dt * 7);
    } else { this.speed = 0; this.head = ball; }
    this.last = [x, z];
    this.g.position.set(x + this.shift, 0, z); this.g.rotation.y = -this.head;
    this.rig.visible = seen;
    if (shadow !== this.shadow) { this.shadow = shadow; this.rig.traverse(o => { if (o.isSkinnedMesh) o.castShadow = shadow; }); }
    if (!this.g.visible) return;
    if (!seen) {                                       // הזמן של התנועות ממשיך גם כשלא מסתכלים
      if (this.over) this.over.t += dt; if (this.move) this.move.t += dt; this.kick = Math.max(0, this.kick - dt / .5); return;
    }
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
    if (this.over) {
      const o = this.over, tracks = extra[o.name]?.tracks || []; o.t += dt; o.e = 0;
      const e = Math.min(1, o.t / .25, (o.secs - o.t) / .3);
      if (e <= 0 && o.t > .1) this.over = null;
      else { o.e = Math.max(0, e); for (const [n, I] of tracks) this.bones[n]?.quaternion.slerp(Q1.fromArray(I.evaluate(Math.min(2.7, o.t + .25))), o.e); }
    }
    if (this.move) this.tilt(dt);
    this.g.updateMatrixWorld(true);
    if (this.move) this.limbs();
    if (this.over?.name === 'cheer') {   // שתי ידיים למעלה, עם קפיצות קטנות של האגרופים
      const f = new THREE.Vector3(Math.sin(this.head), 0, -Math.cos(this.head)), a = this.over.e * (2.45 + Math.sin(this.over.t * 13) * .16);
      this.turn('Bip01_L_UpperArm', f, a); this.turn('Bip01_R_UpperArm', f, -a);
    }
    if (this.move && this.move.kind !== 'trap') return;
    // הראש עוקב אחרי הכדור
    const to = Math.max(-1.15, Math.min(1.15, angleDiff(gaze ?? ball, this.head)));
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
  tilt(dt) {
    const m = this.move; m.t += dt; const T = m.kind === 'dive' ? 99 : m.kind === 'tackle' ? .95 : .6;
    if (m.t >= T) { const s = this.shift; this.calm(); this.shift = s; return; }
    m.e = m.kind === 'trap' ? Math.sin(m.t / T * Math.PI) : ease(Math.min(1, m.t / (m.kind === 'dive' ? .62 : .28))) * Math.min(1, (T - m.t) / .35);
    if (m.kind === 'trap') return;
    if (m.kind === 'tackle') { Q2.setFromAxisAngle(RIGHT, m.e * 1.12); this.rig.position.y = -m.e * .22; }
    else {                              // דחיפה מהרגל, גוף ישר באוויר, ונחיתה על הצד
      const a = Math.min(1, m.t / .7), side = Math.sign(m.dir * Math.cos(this.head)) || 1; m.side = side;
      Q2.setFromAxisAngle(FWD, -side * m.e * 1.42); this.rig.position.y = Math.sin(a * Math.PI) * .5 + m.e * .13; this.shift = m.dir * ease(a) * 1.15;
    }
    this.rig.quaternion.setFromAxisAngle(UP, Math.PI).premultiply(Q2);
  }
  limbs() {
    const m = this.move, e = m.e, h = new THREE.Quaternion().setFromAxisAngle(UP, -this.head);
    const right = RIGHT.clone().applyQuaternion(h), fwd = new THREE.Vector3(0, 0, -1);
    if (m.kind === 'dive') fwd.applyAxisAngle(FWD, -m.side * e * 1.42); fwd.applyQuaternion(h);
    if (m.kind === 'trap') { this.turn('Bip01_R_Thigh', right, e * .75); this.turn('Bip01_R_Calf', right, -e * .35); this.turn('Bip01_L_UpperArm', fwd, e * .5); this.turn('Bip01_R_UpperArm', fwd, -e * .5); }
    else if (m.kind === 'tackle') { this.turn('Bip01_R_Thigh', right, e * .25); this.turn('Bip01_L_Thigh', right, e * .75); this.turn('Bip01_L_Calf', right, -e * 1.5); this.turn('Bip01_L_UpperArm', right, -e * .9); this.turn('Bip01_R_UpperArm', fwd, -e * .8); }
    else { const k = Math.min(1, e * 1.4), top = m.side > 0 ? 'L' : 'R', low = top === 'L' ? 'R' : 'L';
      this.turn('Bip01_L_UpperArm', fwd, k * 2.95); this.turn('Bip01_R_UpperArm', fwd, -k * 2.95);
      this.turn(`Bip01_${top}_Thigh`, right, e * .7); this.turn(`Bip01_${top}_Calf`, right, -e * 1.1); this.turn(`Bip01_${low}_Calf`, right, -e * .35); }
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
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), FWD = new THREE.Vector3(0, 0, 1), ease = k => 1 - (1 - k) ** 2;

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
