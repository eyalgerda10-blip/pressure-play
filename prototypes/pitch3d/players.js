// דמויות השחקנים. מקור: Microsoft Rocketbox (MIT), המדים נצבעים מחדש לפי קבוצה.
import * as THREE from './lib/three-lite.min.js';
import { angleDiff, persist } from './logic.js?v=24';

const KITS = {
  home: { shirt: 0xf4f1e6, shorts: 0x14523a, socks: 0xf4f1e6, num: 0x14523a },
  away: { shirt: 0xe8702a, shorts: 0x17171b, socks: 0xe8702a, num: 0x17171b },
  gk: { shirt: 0x1f8fc4, shorts: 0x0e3550, socks: 0x1f8fc4, num: 0xffffff },
  gk2: { shirt: 0x7a45b8, shorts: 0x2a1840, socks: 0x7a45b8, num: 0xffffff }
};
KITS.me = KITS.home;
// המדים של הליגה. היריב תמיד כתום, כמו באפליקציה
const PATTERN = ['plain', 'stripes', 'sash', 'halves', 'shoulders'];
export function dress({ kit, keeper }) {
  Object.assign(KITS.home, { shirt: kit.c, shorts: kit.shorts, socks: kit.socks, num: kit.num, second: kit.d, plate: kit.plate, pattern: PATTERN.indexOf(kit.p) });
  Object.assign(KITS.gk, { shirt: keeper, socks: keeper });
}
const SKINS = [0xffffff, 0xd9b395, 0xf3dcc8, 0xa87a5c];
// מהירות טבעית של כל תנועה, במטרים לשנייה
// איפה בכל תנועה רגל שמאל באמצע הדריכה. בלי זה הליכה וריצה היו בחצי צעד הפוך, והרגליים ביטלו אחת את השנייה במעבר
const STEP = { sprint: .962, run: .5, jog: .987, walk: .537, idle: 0 };
const GAITS = [['walk', 1.4], ['jog', 2.41], ['run', 3.07], ['sprint', 5.84]];
// ראשים נוספים על אותו גוף. skin: גוון הידיים והרגליים לפי הצוואר של אותו ראש
const HEADS = { h12: [.16, .13, .11], h16: [1.1, 1.22, 1.28], h20: [.77, .82, .89], h04: [.5, .45, .36], h07: [.77, .72, .58], h10: [.76, .74, .46] };
const LOOKS = ['h12', 'p1', 'h07', 'h16', 'p2', 'h20', 'h04', 'h10'];
const UPPER = /Spine|Clavicle|Arm|Forearm|Hand|Neck|Head/;
let models, numbers, heads, extra, real = null;

function numberAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 118px "Arial Narrow",Arial,sans-serif';
  for (let i = 0; i < 32; i++) { g.save(); g.translate((i % 8) * 128 + 64, (i >> 3) * 128 + 68); g.scale(i > 8 ? .82 : 1, 1); g.fillText(i + 1, 0, 0); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

// האור על השחקן: צל עצמי במקומות סגורים (בית השחי, מתחת לחולצה), עור רך וחמים במעבר לצל,
// וברק לפי החומר: בד כמעט מט, עור עם ברק עדין ונעל מבריקה. בסוף אור שמחליק על קצה הגוף, כמו מזרקורים של איצטדיון
const RIM = `vec3 V = normalize(vViewPosition); float rough = ROUGH, rim = pow(1. - clamp(dot(normal, V), 0., 1.), 3.);
  float open = OPEN; vec3 direct = reflectedLight.directDiffuse, around = reflectedLight.indirectDiffuse;
  outgoingLight = direct*mix(1., open, .55) + around*open;
  #if NUM_DIR_LIGHTS > 0
    vec3 Ld = directionalLights[0].direction, H = normalize(Ld + V); float nl = dot(normal, Ld), nh = clamp(dot(normal, H), 0., 1.), lh = clamp(dot(Ld, H), .32, 1.), a2 = rough*rough*rough*rough, d = nh*nh*(a2 - 1.) + 1.;
    float sunny = smoothstep(.12, .5, direct.g/(diffuseColor.g*directionalLights[0].color.g*max(nl, .15)*.318 + .002));   // בצל אין ברק
    outgoingLight += directionalLights[0].color*clamp(nl, 0., 1.)*sunny*open*min(3., a2/(d*d*lh*lh*(rough*4. + 2.)))*SHINE;
    outgoingLight += diffuseColor.rgb*vec3(.2,.055,.025)*SKIN*smoothstep(-.35, .1, nl)*(1. - smoothstep(.1, .55, nl))*open;
  #endif
  outgoingLight += (diffuseColor.rgb*.8 + .022)*vec3(.86,.94,1.)*rim*(.45 + .55*normal.y)*open;
  #include <opaque_fragment>`;
const finish = (rough, shine, skin, open) => RIM.replace('ROUGH', rough).replace('SHINE', shine).replace('SKIN', skin).replace('OPEN', open);
export const lit = (mat, hair) => { mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', hair ? finish('.6', '.03', '0.', '1.') : finish('.6', '.018', '1.', '1.')); }; mat.customProgramCacheKey = () => hair ? 'hair' : 'skin'; return mat; };

function kitMaterial(m, kit, skin, number) {
  const mat = new THREE.MeshLambertMaterial({ map: m.body, normalMap: m.normal, normalScale: new THREE.Vector2(1.5, 1.5) });
  const u = {
    uMask: { value: m.mask }, uNum: { value: numbers }, uSkin: { value: new THREE.Color(skin) },
    uShirt: { value: new THREE.Color(kit.shirt) }, uShorts: { value: new THREE.Color(kit.shorts) }, uSocks: { value: new THREE.Color(kit.socks) }, uNumCol: { value: new THREE.Color(kit.num) },
    uGk: { value: kit === KITS.gk || kit === KITS.gk2 ? 1 : 0 },
    uSecond: { value: new THREE.Color(kit.second ?? kit.shirt) }, uPlate: { value: new THREE.Color(kit.plate ?? kit.shirt) }, uPattern: { value: new THREE.Vector2(kit.pattern ?? 0, kit.plate === undefined ? 0 : 1) },
    uCell: { value: new THREE.Vector2((number - 1) % 8, 3 - ((number - 1) >> 3)) }
  };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    // שוער: כפפות (מעט עבות מהיד) ושרוול ארוך
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aGk,aReal; varying vec2 vGk; varying vec3 vReal,vBind; uniform float uGk;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vReal = vec3(aReal, (modelMatrix*vec4(transformed, 1.)).y);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vBind = position; vGk = aGk*uGk; transformed += objectNormal*(vGk.x*1.3 + vGk.y*.35);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vGk; varying vec3 vReal,vBind; uniform sampler2D uMask,uNum; uniform vec3 uSkin,uShirt,uShorts,uSocks,uNumCol,uSecond,uPlate; uniform vec2 uCell,uPattern;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 k = texture2D(uMask, vMapUv).rgb; float cloth = clamp(k.r+k.g+k.b, 0., 1.);
      // דוגמת החולצה לפי המקום על הגוף, בסנטימטרים: x הצידה, z למעלה
      float px = vBind.x, up = vBind.z, body = 1. - smoothstep(17., 18.5, abs(px)), on = 0., aa = fwidth(px) + .15;
      if (uPattern.x > 3.5) on = smoothstep(140., 141., up + abs(px)*.16);
      else if (uPattern.x > 2.5) on = smoothstep(-aa, aa, -px);
      else if (uPattern.x > 1.5) { float d = abs(px*.8 - (up - 108.)*.62); on = (1. - smoothstep(4.6, 4.6 + aa, d))*body; }
      else if (uPattern.x > .5) on = (1. - smoothstep(2.1, 2.1 + aa, abs(mod(px + 4.2, 8.4) - 4.2)))*body;
      vec3 shirt = mix(uShirt, uSecond, on);
      vec3 kit = (shirt*k.r + uShorts*k.g + uSocks*k.b) / max(.001, k.r+k.g+k.b);
      vec2 n = -(vMapUv - vec2(.5, .715)) / vec2(.19, .19) + .5;   // המספר על הגב, הפוך בטקסטורה
      vec2 pl = abs(n - .5); if (uPattern.y > .5) kit = mix(kit, uPlate, (1. - smoothstep(.36, .38, pl.x))*(1. - smoothstep(.4, .42, pl.y))*k.r);
      if (n.x>0. && n.x<1. && n.y>0. && n.y<1.) kit = mix(kit, uNumCol, texture2D(uNum, (n + uCell)/vec2(8.,4.)).a * k.r);
      diffuseColor.rgb = mix(diffuseColor.rgb*uSkin, kit*.93, cloth);
      diffuseColor.rgb = mix(diffuseColor.rgb, uShirt*.9, smoothstep(.4,.6,vGk.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93,.95,.9), smoothstep(.45,.55,vGk.x));
      float fabric = max(cloth, smoothstep(.4,.6,vGk.y)), boot = smoothstep(.35,.65,vReal.y)*(1. - cloth);`)
      .replace('#include <opaque_fragment>', finish('mix(mix(.52, .82, fabric), .34, boot)', 'mix(.035, .05, boot)', '(1. - fabric)*(1. - boot)', 'mix(.3, 1., vReal.x)*mix(.62, 1., smoothstep(-.02, .3, vReal.z))'));
  };
  mat.customProgramCacheKey = () => 'kit';
  return mat;
}

// הקבצים שנגמרים ב־s- דחוסים (tools/pack.mjs)
export async function loadPlayers() {
  const gl = new THREE.GLTFLoader().setMeshoptDecoder(THREE.MeshoptDecoder), tl = new THREE.TextureLoader(), A = './assets/';
  const tex = async (f, srgb) => { const t = await persist(f, x => tl.loadAsync(A + f + x)); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const glb = (f, tries) => persist(f, x => gl.loadAsync(A + f + x), tries);
  numbers = numberAtlas();
  const realFile = persist('real.json', async x => { const r = await fetch(A + 'real.json' + x); if (!r.ok) throw new Error(r.status); return r.json(); }, 2).catch(e => { console.warn(e); return null; });   // תוספת: בלעדיה הבעיטה המחושבת
  models = await Promise.all(['p1', 'p2'].map(async p => {
    const [g, body, mask, normal, head, hair] = await Promise.all([glb(p + '-s.glb'), tex(p + '_body.webp', 1), tex(p + '_mask.webp'), tex(p + '_normal.webp'), tex(p + '_head.webp', 1), p === 'p2' ? tex('p2_hair.webp', 1) : null]);
    return { scene: g.scene, clips: g.animations, body, mask, normal, head, hair };
  }));
  models[1].clips = models[0].clips; readReal(await realFile);
  models.forEach((m, i) => m.scene.traverse(o => { if (o.isSkinnedMesh && o.name === 'body') markArms(o, real?.ao[i]); }));
  // הראשים הנוספים והמחוות הם תוספת: אם הם לא הגיעו משחקים בלעדיהם
  heads = {}; extra = {};
  const ids = Object.keys(HEADS), hg = await glb('heads-s.glb', 2).catch(e => { console.warn(e); return null; });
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
// real.json: בעיטות מוקלטות של שחקן אמיתי (assets/MOTION-LICENSE.md), וכמה כל נקודה בגוף חשופה לאור
const b64 = (s, T) => new T(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);
function readReal(r) {
  if (!r) return;
  real = { ao: r.ao.map(s => b64(s, Uint8Array)), bones: r.bones, fps: r.fps, clips: {} };
  for (const n in r.clips) { const c = r.clips[n]; real.clips[n] = { at: c.at, n: c.n, pos: c.pos, q: Float32Array.from(b64(c.q, Int16Array), v => v / 32767) }; }
}
function markArms(o, ao) {
  const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, out = new Float32Array(si.count * 2), names = o.skeleton.bones.map(b => b.name);
  for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) { const n = names[si.getComponent(i, j)] || '', w = sw.getComponent(i, j); if (/Hand/.test(n)) out[i * 2] += w; else if (/Forearm|UpperArm/.test(n)) out[i * 2 + 1] += w; }
  g.setAttribute('aGk', new THREE.BufferAttribute(out, 2));
  const mat = new Float32Array(si.count * 2).fill(1);             // כמה הנקודה פתוחה לאור, והאם היא נעל
  for (let i = 0; i < si.count; i++) { if (ao?.length === si.count) mat[i * 2] = ao[i] / 255; let w = 0; for (let j = 0; j < 4; j++) if (/Foot|Toe/.test(names[si.getComponent(i, j)] || '')) w += sw.getComponent(i, j); mat[i * 2 + 1] = w; }
  g.setAttribute('aReal', new THREE.BufferAttribute(mat, 2));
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
        o.geometry = alt.head; o.material = lit(new THREE.MeshLambertMaterial({ map: alt.map }));
        if (alt.hair) hair = [o, new THREE.SkinnedMesh(alt.hair, lit(new THREE.MeshLambertMaterial({ map: alt.hairMap, alphaTest: .35, alphaToCoverage: true, side: THREE.DoubleSide }), true))];
      } else if (o.name === 'head') o.material = lit(new THREE.MeshLambertMaterial({ map: m.head, color: skin }));
      else o.material = lit(new THREE.MeshLambertMaterial({ map: m.hair, alphaTest: .35, alphaToCoverage: true, side: THREE.DoubleSide }), true);
    });
    if (hair) { const [o, h] = hair; h.name = 'hair'; h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale); h.frustumCulled = false; o.parent.add(h); h.updateMatrixWorld(true); h.bind(o.skeleton, o.bindMatrix); }
    this.g.add(this.rig);
    this.mixer = new THREE.AnimationMixer(this.rig); this.act = {};
    for (const c of m.clips.length ? m.clips : models[0].clips) { const a = this.act[c.name] = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); }
    this.phase = (i * .37) % 1; this.idle = i * .61; this.speed = 0; this.head = 0; this.look = 0; this.kick = 0; this.last = null;
    this.over = null; this.move = null; this.shift = 0;
    this.n = i; this.root = this.rig.getObjectByName('Bip01'); this.keeper = team.startsWith('gk'); this.still();
  }
  still() { this.vx = this.vz = this.ax = this.az = this.legs = this.turned = this.lean = this.side = 0; this.back = false; this.kt = -1; this.aim = null; this.feet = null; this.low = .04; this.hold = 1; this.mix = 0; this.ox = this.oz = 0; this.clip = this.base = null; }
  // call = יד מורמת, cheer = שתי ידיים למעלה
  quiet() { if (this.over) this.over.secs = Math.min(this.over.secs, this.over.t + .3); }   // מוריד את היד שביקשה כדור
  gesture(name, secs) { this.over = { name, t: 0, secs }; }
  // trap = עצירת כדור (spot = הכדור עצמו), tackle = תיקול בהחלקה, dive = זינוק של שוער לכיוון dir (פלוס או מינוס בציר x של המגרש)
  // kick = בעיטה, dir = כמה שניות ממנה כבר עברו. הרגל פוגשת את הכדור אחרי CONTACT שניות
  // spot = איפה הכדור על הדשא, far = מסירה ארוכה
  start(kind, dir = 0, spot = null, far = false) { if (kind === 'kick') { this.kt = dir; this.spotAt = spot; this.clip = real && this.speed < 2.4 && !this.keeper ? real.clips[far ? 'long' : 'soft'] : null; this.from = [this.ox, this.oz, dir]; if (this.move?.kind === 'trap') this.move = null; } else this.move = { kind, t: 0, dir, ball: kind === 'trap' ? spot : null }; }
  // הטעיה בגוף: נשען לצד אחד ויוצא לשני. dir = הצד של ההטעיה (1 = ימינה שלו), wait = בעוד כמה שניות
  // bite = זה המגן שנפל בהטעיה: נשען לצד הלא נכון ונתקע רגע. אחרת הרגל גם עוברת מעל הכדור (step)
  // face = לאן הגוף פונה בזמן מעבר שחקן: לכיוון הריצה הבא, ולא לכדור או ליריב
  sway(dir, wait = 0, bite = false) { this.fake = { dir, t: -wait, bite }; }
  calm() { this.fake = this.face = null; this.still(); this.over = this.move = null; this.shift = 0; this.rig.position.y = 0; this.rig.quaternion.setFromAxisAngle(UP, Math.PI); }
  // x,z במטרים; ball כיוון הכדור ברדיאנים
  update(x, z, dt, ball, seen = true, shadow = true, gaze = null) {   // gaze = לאן הראש מסתכל, אם לא לכדור
    if (this.last && dt > 0) this.follow(x, z, Math.min(dt, .1), ball);
    else { this.px = x; this.pz = z; this.speed = 0; this.head = ball; this.still(); }
    this.last = [x, z];
    if (this.kt < 0 && (this.ox || this.oz)) { const o = Math.hypot(this.ox, this.oz), k = Math.max(0, 1 - dt * (.25 + this.speed * .5) / o); this.ox *= k; this.oz *= k; }   // חוזר למקום בצעדים קטנים
    this.g.position.set(this.px + this.shift + this.ox, 0, this.pz + this.oz); this.g.rotation.y = -this.head;
    this.rig.visible = seen;
    if (shadow !== this.shadow) { this.shadow = shadow; this.rig.traverse(o => { if (o.isSkinnedMesh) o.castShadow = shadow; }); }
    if (!this.g.visible) return;
    if (!seen) {                                       // הזמן של התנועות ממשיך גם כשלא מסתכלים
      if (this.over) this.over.t += dt; if (this.move) this.move.t += dt; if (this.kt >= 0 && (this.kt += dt) > KICKED) { this.kt = -1; this.aim = this.clip = null; } this.feet = null; return;
    }
    const w = {}, s = this.speed; let stride = 1.4; const slow = !this.move && s < 1.15;
    const dur = n => this.act[n].getClip().duration;
    const go = ease2((s - .7) / .5); this.mix += Math.max(-dt / .2, Math.min(dt / .14, go - this.mix));
    if (s < 1.4) { const k = this.mix; w.idle = 1 - k; w.walk = k; stride = 1.4 * dur('walk'); }
    else {
      let j = 1; while (j < GAITS.length - 1 && s > GAITS[j][1]) j++;
      const [a, va] = GAITS[j - 1], [b, vb] = GAITS[j], k = Math.min(1, (s - va) / (vb - va));
      w[a] = 1 - k; w[b] = k; stride = va * dur(a) * (1 - k) + vb * dur(b) * k;
    }
    if (s >= 1.4 && this.mix < 1) { for (const n in w) w[n] *= this.mix; w.idle = 1 - this.mix; }
    this.phase = (this.phase + dt * (s + Math.abs(this.turned) * .15) / stride * (this.back ? -1 : 1) + 1) % 1; this.idle += dt;
    for (const n in this.act) {
      const a = this.act[n]; a.setEffectiveWeight(w[n] || 0);
      a.time = n === 'idle' ? this.idle % dur(n) : (this.phase + STEP[n]) % 1 * dur(n);
    }
    if (this.base) { for (const [b, q] of this.base) b.quaternion.copy(q); this.base = null; }
    this.mixer.update(0);
    if (this.over) {
      const o = this.over, tracks = extra[o.name]?.tracks || []; o.t += dt; o.e = 0;
      const e = Math.min(1, o.t / .25, (o.secs - o.t) / .3);
      if (e <= 0 && o.t > .1) this.over = null;
      else { o.e = Math.max(0, e); for (const [n, I] of tracks) this.bones[n]?.quaternion.slerp(Q1.fromArray(I.evaluate(Math.min(2.7, o.t + .25))), o.e); }
    }
    if (this.move) this.tilt(dt);
    if (!this.move || this.move.kind === 'trap') {          // הגוף נשען לכיוון ההאצה, ונשען אחורה כשבולמים
      this.rig.position.y = 0; this.rig.quaternion.setFromAxisAngle(UP, Math.PI).premultiply(Q2.setFromAxisAngle(FWD, -this.side - this.dodge(dt))).premultiply(Q2.setFromAxisAngle(RIGHT, -this.lean));
    }
    this.g.updateMatrixWorld(true);
    const far = !shadow, free = !this.move || this.move.kind === 'trap';
    if (free) this.stance(dt, slow, far, ball);
    if (free && this.fake && !this.fake.bite && this.fake.t > 0 && this.kt < 0) this.step(this.fake);
    if (this.move?.kind === 'trap') this.trap(this.move); else if (this.move) this.limbs();
    if (this.over?.name === 'cheer') {   // שתי ידיים למעלה, עם קפיצות קטנות של האגרופים
      const f = new THREE.Vector3(Math.sin(this.head), 0, -Math.cos(this.head)), a = this.over.e * (2.45 + Math.sin(this.over.t * 13) * .16);
      this.turn('Bip01_L_UpperArm', f, a); this.turn('Bip01_R_UpperArm', f, -a);
    }
    if (this.move && this.move.kind !== 'trap') return;
    // הראש עוקב אחרי הכדור
    const to = Math.max(-1.15, Math.min(1.15, angleDiff(this.face ?? gaze ?? ball, this.head)));
    this.look += (to - this.look) * Math.min(1, dt * 6);
    this.turn('Bip01_Neck', UP, -this.look * .4); this.turn('Bip01_Head', UP, -this.look * .5);
    if (this.kt >= 0) this.swing(dt);
  }
  dodge(dt) {
    const f = this.fake; if (!f) return 0; f.t += dt; if (f.t > .8) { this.fake = null; return 0; } if (f.t < 0) return 0; if (f.bite) return Math.sin(Math.min(1, f.t / .8) * Math.PI) * .2 * f.dir;
    const a = f.t < .32 ? Math.sin(f.t / .32 * Math.PI) * .13 : -Math.sin((f.t - .32) / .48 * Math.PI) * .05; f.now = a * f.dir; return f.now;
  }
  // מספרת: הרגל מקיפה את הכדור מבפנים החוצה, הכתף יורדת לאותו צד, נוחתים עליה ודוחפים את הכדור עם הרגל השנייה לצד ההפוך
  step(f) {
    const t = f.t, e = ease2(t / .09) * (1 - ease2((t - .4) / .16)); if (e <= 0) return;
    const c = Math.cos(this.head), s = Math.sin(this.head), right = new THREE.Vector3(c, 0, s), fwd = new THREE.Vector3(s, 0, -c), y = .1 * this.rig.scale.y * 100;
    const a = f.dir > 0 ? 'R' : 'L', b = a === 'R' ? 'L' : 'R', at = (K, u) => { let i = 1; while (i < K.length - 1 && u > K[i][0]) i++; const p = K[i - 1], q = K[i], k = ease2((u - p[0]) / (q[0] - p[0])); return p.slice(1).map((v, j) => v + (q[j + 1] - v) * k); };
    const spot = ([z, x, h]) => new THREE.Vector3(this.g.position.x + right.x * x * f.dir + fwd.x * z, y + h, this.g.position.z + right.z * x * f.dir + fwd.z * z);
    this.rig.position.y -= .07 * e; this.g.updateMatrixWorld(true);
    const lean = t < .34 ? Math.sin(t / .34 * Math.PI / 2) : Math.cos(Math.min(1, (t - .34) / .3) * Math.PI);
    this.turn('Bip01_Spine', UP, -f.dir * lean * .28 * e); this.turn('Bip01_Spine1', fwd, f.dir * lean * .16 * e); this.turn('Bip01_Spine1', right, -.16 * e);
    this.turn('Bip01_L_UpperArm', fwd, -.55 * e); this.turn('Bip01_R_UpperArm', fwd, .55 * e);
    for (const [n, K] of [[a, STEPOVER], [b, PUSH]]) {
      const F = this.bones[`Bip01_${n}_Foot`]; F.getWorldPosition(A3); F.getWorldQuaternion(Q3); let goal = spot(at(K, t));
      // רגל שעל הדשא לא מחליקה
      const down = n === a ? t > .34 : t < .32; if (down) { const k = 'on' + n; f[k] ??= goal.clone(); goal = f[k].clone(); }
      this.reach(n, goal.lerp(A3.clone(), 1 - e), Q3.clone());
    }
  }
  // הגוף עוקב אחרי המסלול בקפיץ: מאיץ, בולם ומסתובב לאט כמו גוף עם משקל, ולא מחליף מהירות בבת אחת
  follow(x, z, dt, ball) {
    const tx = (x - this.last[0]) / dt, tz = (z - this.last[1]) / dt, gap = Math.hypot(x - this.px, z - this.pz);
    const n = Math.max(1, Math.ceil(dt / .017)), h = dt / n, O = 6.5; let ax = 0, az = 0;
    if (gap > 4) { this.px = x; this.pz = z; this.vx = tx; this.vz = tz; this.feet = null; }
    const wx = Math.abs(tx) > 14 ? 0 : tx, wz = Math.abs(tz) > 14 ? 0 : tz;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / n, gx = this.last[0] + (x - this.last[0]) * k, gz = this.last[1] + (z - this.last[1]) * k;
      ax = O * O * (gx - this.px) + 2 * O * (wx - this.vx); az = O * O * (gz - this.pz) + 2 * O * (wz - this.vz);
      this.vx += ax * h; this.vz += az * h; this.px += this.vx * h; this.pz += this.vz * h;
    }
    const v = Math.hypot(this.vx, this.vz), q = 1 - Math.exp(-dt * 7); this.speed = Math.min(v, 9);
    this.ax += (ax - this.ax) * q; this.az += (az - this.az) * q;
    // לאט: הפנים לכדור והרגליים הולכות הצידה או אחורה. מהר: מסתובבים לכיוון הריצה
    const dir = Math.atan2(this.vx, -this.vz), off = angleDiff(dir, ball), go = v > (this.fast ? 1.4 : Math.abs(off) > 1.4 ? 3.6 : 2.7) || (v > 1.1 && Math.abs(off) < .7);
    this.wait = go === this.fast ? 0 : (this.wait || 0) + dt; if (this.wait > .22 || this.fast === undefined) { this.fast = go; this.wait = 0; } const run = this.fast;   // לא מחליפים כיוון בגלל רגע אחד
    const want = this.aim !== null && this.kt >= 0 ? this.aim : this.face ?? (run ? dir : ball), d = angleDiff(want, this.head);
    const rate = (this.kt >= 0 ? Math.max(-7.5, Math.min(7.5, d * 14)) : Math.max(-4.6, Math.min(4.6, d * 6))); this.turned += (rate - this.turned) * (1 - Math.exp(-dt * 14)); if (this.move?.kind === 'dive') this.turned = 0; if (this.fake?.bite && this.fake.t > 0 && this.fake.t < .5) this.turned = Math.max(-.8, Math.min(.8, this.turned)); this.head += this.turned * dt;
    const rel = v > .3 ? angleDiff(dir, this.head) : 0; this.back = v > .3 && Math.abs(rel) > (this.back ? 1.45 : 1.75);
    const to = Math.max(-1.35, Math.min(1.35, this.back ? angleDiff(rel, Math.PI) : rel)); this.legs += (to - this.legs) * (1 - Math.exp(-dt * 9));
    const SIDE = this.face == null ? .2 : .1;   // בחיתוך אחרי מעבר הגוף נשאר מאוזן
    const c = Math.cos(this.head), s = Math.sin(this.head), fa = this.ax * s - this.az * c, sa = this.ax * c + this.az * s, e = 1 - Math.exp(-dt * 8);
    this.lean += (Math.max(-.2, Math.min(.26, fa * .022 + (this.back ? 0 : v * .012))) - this.lean) * e; this.side += (Math.max(-SIDE, Math.min(SIDE, sa * .02)) - this.side) * e;
  }
  // עמידה ערנית: ברכיים כפופות, גוף קצת קדימה, ידיים מוכנות. כף רגל שעל הדשא נשארת במקום, וצעד קטן כשצריך
  stance(dt, slow, far, ball) {
    const s = this.speed, walk = this.mix, still = 1 - walk;
    const right = V1.set(Math.cos(this.head), 0, Math.sin(this.head)), fwd = V2.set(Math.sin(this.head), 0, -Math.cos(this.head));
    if (walk > .02 && Math.abs(this.legs) > .02) { this.turn('Bip01_Spine', UP, -this.legs * walk); this.turn('Bip01_Spine1', UP, this.legs * walk * .9); }
    const want = this.keeper ? .1 : .042 + (this.n % 3) * .01; this.low += (want * still - this.low) * Math.min(1, dt * 7);
    const drop = this.low + Math.sin(this.idle * 4.3) * .006 * still;
    this.turn('Bip01_Spine1', right, -drop * 2.6);
    for (const [n, k] of SIDES) {
      this.turn(`Bip01_${n}_UpperArm`, fwd, k * ((this.keeper ? .05 : -.14) + drop * 1.2) * still); this.turn(`Bip01_${n}_UpperArm`, right, -.12 * still); this.turn(`Bip01_${n}_Forearm`, right, (this.keeper ? .95 : .5 + (this.n % 4) * .1) * still);
    }
    if (this.clip && this.kt >= 0 && this.kt < CONTACT + .5) return;                      // הרגליים של ההקלטה
    if (far || still < .02) { this.feet = null; return; }
    // רגליים: הירך יורדת, וכפות הרגליים נשארות על הדשא
    const scale = this.rig.scale.y * 100, top = this.kt >= 0;
    this.feet ??= SIDES.map(([, k]) => { const [x, z] = this.spot(k); return { x, z, h: this.head, t: 1, x0: x, z0: z, h0: this.head }; });
    SIDES.forEach(([n, k], i) => {
      const f = this.feet[i], o = this.feet[1 - i], [x, z] = this.spot(k);
      if (f.t >= 1) {
        const away = Math.hypot(x - f.x, z - f.z), twist = Math.abs(angleDiff(this.head, f.h)), mine = away + twist * .22, other = o.t < 1 ? 9 : 0;
        if (mine > .13 && !other) { f.t = 0; f.x0 = f.x; f.z0 = f.z; f.h0 = f.h; }
        if (away > .7) { f.x = x; f.z = z; f.h = this.head; }
      }
      if (f.t < 1) { f.t = Math.min(1, f.t + dt / .24); const e = ease2(f.t), px = x + this.vx * .1, pz = z + this.vz * .1; f.x = f.x0 + (px - f.x0) * e; f.z = f.z0 + (pz - f.z0) * e; f.h = f.h0 + angleDiff(this.head, f.h0) * e; }
      const foot = this.bones[`Bip01_${n}_Foot`]; foot.getWorldPosition(A3); foot.getWorldQuaternion(Q3);
      f.goal = (f.goal || new THREE.Vector3()).set(f.x + this.shift, .1 * scale + Math.sin(f.t * Math.PI) * .07, f.z).lerp(A3, walk); f.q = (f.q || new THREE.Quaternion()).setFromAxisAngle(UP, -angleDiff(f.h, this.head) * still).multiply(Q3);
    });
    this.rig.position.y = -drop; this.g.updateMatrixWorld(true);
    SIDES.forEach(([n], i) => { if (!(top && n === 'R')) this.reach(n, this.feet[i].goal, this.feet[i].q); });
  }
  spot(k) { const w = this.keeper ? .19 : .135, c = Math.cos(this.head), s = Math.sin(this.head), f = -k * .05 * (this.n % 2 ? 1 : -1) - .02; return [this.px + this.ox - c * k * w + s * f, this.pz + this.oz - s * k * w - c * f]; }   // k: שמאל פלוס
  // מניח כף רגל בנקודה: מכופף את הברך לפי המרחק ומכוון את הירך
  reach(n, goal, q) {
    const T = this.bones[`Bip01_${n}_Thigh`], C = this.bones[`Bip01_${n}_Calf`], F = this.bones[`Bip01_${n}_Foot`];
    T.getWorldPosition(A1); C.getWorldPosition(A2); F.getWorldPosition(A3); A2.sub(A1); A3.sub(A1).sub(A2);
    const a = A2.length(), b = A3.length(), d = Math.max(Math.abs(a - b) + .01, Math.min((a + b) * .999, A4.copy(goal).sub(A1).length()));
    const now = A2.angleTo(A3), bend = Math.acos(Math.max(-1, Math.min(1, (d * d - a * a - b * b) / (2 * a * b))));
    A5.crossVectors(A2, A3); if (now < .06) A5.set(-Math.cos(this.head), 0, -Math.sin(this.head)); A5.normalize();
    this.spin(C, Q2.setFromAxisAngle(A5, bend - now)); F.getWorldPosition(A3).sub(A1).normalize(); A4.normalize();
    this.spin(T, Q2.setFromUnitVectors(A3, A4)); F.parent.getWorldQuaternion(Q1); F.quaternion.copy(Q1.invert().multiply(q)); F.updateMatrixWorld(true);
  }
  spin(b, q) { b.parent.getWorldQuaternion(Q1); b.quaternion.premultiply(Q4.copy(Q1).invert().multiply(q).multiply(Q1)); b.updateMatrixWorld(true); }
  // בעיטה: הנפה לאחור עם ברך כפופה, פגיעה, והמשך תנועה. היד הנגדית נפתחת לאיזון
  swing(dt) {
    if (this.clip) return this.real(dt);
    this.kt += dt; const t = this.kt; if (t > .75) { this.kt = -1; this.aim = null; return; }
    const right = V1.set(Math.cos(this.head), 0, Math.sin(this.head)), fwd = V2.set(Math.sin(this.head), 0, -Math.cos(this.head));
    const [hip, knee, body, arm, twist] = KICK.at(t), k = Math.min(1, dt ? this.hold + dt / .06 : 1); this.hold = this.kt - dt < .02 ? .3 : k; const e = this.hold;
    this.turn('Bip01_Spine', UP, twist * e); this.turn('Bip01_Spine1', UP, -twist * 1.5 * e); this.turn('Bip01_Spine1', right, body * e); this.turn('Bip01_Spine1', fwd, -.14 * arm * e);
    if (this.feet && this.speed < 1.2) this.reach('L', this.feet[0].goal, this.feet[0].q);
    this.turn('Bip01_R_Thigh', right, hip * e); this.turn('Bip01_R_Calf', right, knee * e);
    this.turn('Bip01_L_UpperArm', fwd, .75 * arm * e); this.turn('Bip01_L_UpperArm', UP, -hip * .5 * e); this.turn('Bip01_R_UpperArm', fwd, -.4 * arm * e); this.turn('Bip01_R_UpperArm', right, -hip * .5 * e);
  }
  // בעיטה מוקלטת: כל הגוף מההקלטה, והאגן זז איתה כך שהרגל המייצבת לא מחליקה והרגל הבועטת פוגשת את הכדור
  real(dt) {
    this.kt += dt; const t = this.kt, c = this.clip, out = t - CONTACT - .5;
    if (t > KICKED) { this.kt = -1; this.aim = this.clip = null; return; }
    const f = Math.max(0, Math.min(c.n - 1.001, (c.at + (t - CONTACT) * (t < CONTACT ? 1.3 : 1)) * real.fps)), i = f | 0, k = f - i, e = ease2((t - this.from[2] + .02) / .13) * (1 - ease2(out / .3)), N = real.bones.length;
    const s = Math.sin(this.head), h = Math.cos(this.head), P = j => (c.pos[i * 3 + j] + (c.pos[i * 3 + 3 + j] - c.pos[i * 3 + j]) * k) * this.rig.scale.y;
    if (t < CONTACT || !this.hit) this.hit = this.spotAt || [this.px + s * BALL[0] + h * BALL[1], this.pz - h * BALL[0] + s * BALL[1]];
    if (out < 0) {                                       // P: ימינה/שמאלה, גובה, קדימה ביחס לכדור
      let x = this.hit[0] - h * P(0) + s * P(2) - this.px, z = this.hit[1] - s * P(0) - h * P(2) - this.pz; const m = Math.max(1, Math.hypot(x, z) / .8); x /= m; z /= m;
      this.ox = this.from[0] + (x - this.from[0]) * e; this.oz = this.from[1] + (z - this.from[1]) * e; this.g.position.x = this.px + this.ox; this.g.position.z = this.pz + this.oz;
    }
    this.base = real.bones.map(n => [this.bones[n], this.bones[n].quaternion.clone()]);
    for (let j = 0; j < N; j++) { const a = (i * N + j) * 4, n = real.bones[j]; Q1.fromArray(c.q, a).slerp(Q2.fromArray(c.q, a + N * 4), k); this.bones[n].quaternion.slerp(Q1, /Neck|Head/.test(n) ? e * .5 : e); }
    this.g.updateMatrixWorld(true); this.bones.Bip01_Pelvis.getWorldPosition(A1); this.rig.position.y += (P(1) / this.g.scale.y - A1.y / this.g.scale.y) * e; this.g.updateMatrixWorld(true);
    if (out < 0) this.feet = SIDES.map(([n]) => { this.bones[`Bip01_${n}_Foot`].getWorldPosition(A3); return { x: A3.x, z: A3.z, h: this.head, t: 1, x0: A3.x, z0: A3.z, h0: this.head }; });
  }
  // עצירת כדור: הרגל שבצד של הכדור יוצאת אליו עם פנים כף הרגל, נוגעת, ונסוגה איתו כדי לרכך. הגוף יורד קצת והידיים נפתחות לאיזון
  trap(m) {
    const b = m.ball, dx = b.x - this.g.position.x, dz = b.z - this.g.position.z, d = Math.hypot(dx, dz) || 1, c = Math.cos(this.head), s = Math.sin(this.head), right = new THREE.Vector3(c, 0, s), fwd = new THREE.Vector3(s, 0, -c);
    const run = Math.max(0, 1 - Math.max(0, this.speed - 2.2) / 2.6), e = ease2(m.t / .17) * (1 - ease2((m.t - .36) / .34)) * (.3 + .7 * run); if (e <= 0) return;
    m.foot ??= dx * c + dz * s >= -.04 ? 'R' : 'L'; const k = m.foot === 'R' ? 1 : -1, soft = ease2((m.t - .18) / .2) * .12, h = this.rig.scale.y * 100;
    // עד שהכדור מגיע הרגל מחכה בכיוון שלו, ואף פעם לא רחוק מהגוף
    const far = Math.min(.62, Math.max(.2, d - .16)) - soft, goal = new THREE.Vector3(this.g.position.x + dx / d * far, .1 * h + .05 * (1 - ease2((m.t - .3) / .2)), this.g.position.z + dz / d * far);
    this.rig.position.y -= .05 * e; this.g.updateMatrixWorld(true);
    this.turn('Bip01_Spine1', right, -.13 * e); this.turn('Bip01_Spine1', fwd, k * .07 * e);
    this.turn('Bip01_L_UpperArm', fwd, -.42 * e); this.turn('Bip01_R_UpperArm', fwd, .42 * e); this.turn('Bip01_L_Forearm', right, .25 * e); this.turn('Bip01_R_Forearm', right, .25 * e);
    const F = this.bones[`Bip01_${m.foot}_Foot`]; F.getWorldPosition(A3); F.getWorldQuaternion(Q3);
    this.reach(m.foot, goal.lerp(A3.clone(), 1 - e), Q3.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(UP, -k * .75 * e)));
  }
  tilt(dt) {
    const m = this.move; m.t += dt; const T = m.kind === 'dive' ? 99 : m.kind === 'tackle' ? .95 : .72;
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
    if (m.kind === 'tackle') { this.turn('Bip01_R_Thigh', right, e * .25); this.turn('Bip01_L_Thigh', right, e * .75); this.turn('Bip01_L_Calf', right, -e * 1.5); this.turn('Bip01_L_UpperArm', right, -e * .9); this.turn('Bip01_R_UpperArm', fwd, -e * .8); }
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
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), FWD = new THREE.Vector3(0, 0, 1), ease = k => 1 - (1 - k) ** 2, ease2 = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), A1 = new THREE.Vector3(), A2 = new THREE.Vector3(), A3 = new THREE.Vector3(), A4 = new THREE.Vector3(), A5 = new THREE.Vector3(), Q3 = new THREE.Quaternion(), Q4 = new THREE.Quaternion();
const SIDES = [['L', 1], ['R', -1]];
export const CONTACT = .3, BALL = [.55, .12];   // הרגל פוגשת את הכדור אחרי CONTACT שניות. BALL: איפה הכדור ברגליים, קדימה וימינה
const KICKED = CONTACT + .8;
// שנייה, קדימה, הצידה (פלוס = לצד ההטעיה), גובה
const STEPOVER = [[0, .1, .14, .03], [.09, .34, -.08, .12], [.18, .6, .06, .15], [.27, .5, .38, .1], [.34, .34, .46, 0], [.8, .34, .46, 0]], PUSH = [[0, .22, -.12, 0], [.32, .22, -.12, 0], [.4, .3, -.1, .08], [.5, .62, -.34, .05], [.62, .3, -.3, .05], [.8, .2, -.14, 0]];
// שנייה, ירך, ברך, גב, ידיים, סיבוב אגן
const KICK = { keys: [[0, 0, 0, 0, 0, 0], [.2, -.6, -1.35, -.05, .8, .3], [CONTACT, .3, -.3, -.12, 1, -.1], [.44, .95, -.12, -.1, .8, -.35], [.62, .45, -.45, -.03, .35, -.12], [.75, 0, 0, 0, 0, 0]],
  at(t) { const K = this.keys; let i = 1; while (i < K.length - 1 && t > K[i][0]) i++; const a = K[i - 1], b = K[i], k = ease2((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k); } };

// הקהל: תמונה מוכנה של אותן דמויות (tools/crowd.js)
export const CROWD_COLS = 16;
export const loadTurf = () => persist('turf.webp', async x => { const t = await new THREE.TextureLoader().loadAsync('./assets/turf.webp' + x); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; });
export const loadCrowd = () => persist('crowd.webp', async x => { const t = await new THREE.TextureLoader().loadAsync('./assets/crowd.webp' + x); t.colorSpace = THREE.SRGBColorSpace; return t; });
