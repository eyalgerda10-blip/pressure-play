// ה-v בכתובות: מעלים אותו בכל פרסום, בכל הקבצים יחד, כדי שהדפדפן לא יישאר עם גרסה ישנה
import * as THREE from './lib/three-lite.min.js';
import { W, L, Play, Scan, bearing, angleDiff, meters, passOutcome, mirror, swapLR, memoryTargets, aimShot, ballEvents, realPace, persist, loading, moveOutcome, optionOutcome, isMove } from './logic.js?v=24';
import { loadPlayers, loadCrowd, loadTurf, dress, lit, Player, CONTACT, BALL } from './players.js?v=24';
import { buildStadium, groundShadows, effects } from './stadium.js?v=24';
import { league } from './club.js?v=24';

const $ = id => document.getElementById(id);
const stage = $('stage'), msg = $('msg'), tags = $('tags'), press = $('press');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
// מצלמה מגוף שלישי, מאחורי השחקן ומעליו (בקשה של אייל, כמו ב-DLS). במטרים, tall = טלפון זקוף, menu = מסך הפתיחה
const RIG = { tall: { back: 8, up: 8.5, ahead: 11, fov: 62 }, wide: { back: 8.5, up: 5.6, ahead: 10, fov: 50 }, menu: { back: 6.6, up: 2.9, ahead: -1.7 }, menuWide: { back: 6.6, up: 2.6, ahead: 4 } };
const X = p => (p[0] - .5) * W, Z = p => (p[1] - .5) * L;

/* ---------- סצנה ---------- */
// דפדפן שמצייר בלי כרטיס מסך: מתחילים ישר מהרמה הקלה ביותר
const weak = !document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !weak, powerPreference: 'high-performance' });
// כמה פיקסלים מציירים בכל רמה. במחשב החלון גדול פי כמה מטלפון, לכן מגבילים את הסך הכול ולא רק את הצפיפות
const PIXELS = [2.1e6, 1.2e6, .7e6, .4e6, .2e6, .2e6];   // רמה 5: גם בלי קהל
let level = weak ? 5 : 0;
const scene = new THREE.Scene();
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const cam = new THREE.PerspectiveCamera(50, 2, .1, 400);
cam.rotation.order = 'YXZ';
// אורות איצטדיון: אור רך מכל הצדדים ואלומה אחת שמטילה צל סביב השחקן
const club = league(); dress(club);                    // המדים והאצטדיון של הליגה שהשחקן נמצא בה
scene.add(new THREE.HemisphereLight(club.light.sky, club.light.ground, club.light.amb));
const sun = new THREE.DirectionalLight(club.light.sun, club.light.power);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 120 });
const fill = new THREE.DirectionalLight(0xd4e2ff, 1.05); fill.position.set(40, 40, -30);
const rim = new THREE.DirectionalLight(0xc4dcff, 1.5); rim.position.set(-26, 16, -60);   // אור מאחור שמצייר קו בהיר סביב השחקנים
scene.add(sun, sun.target, fill, rim);
const feet = groundShadows(scene), fx = effects(scene);
let jolt = 0;                                          // כמה המצלמה רועדת אחרי בעיטה חזקה או גול
const thud = v => { if (!reduced) jolt = Math.max(jolt, v); };
// דשא ניתז מהמקום שבו הרגל פוגשת את הכדור
const turf = (a, power) => { if (!reduced) fx.burst(ballMesh.position.x, ballMesh.position.z, a, power); };
let stadium = null, joy = 0, joyTo = 0;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- שחקנים ---------- */
const blobMat = new THREE.MeshBasicMaterial({ color: 0x06180a, transparent: true, opacity: .3, depthWrite: false });
const DISC = { home: club.kit.c, away: 0xf08a4b, gk: club.keeper, me: 0xffd23f }, discGeo = new THREE.CircleGeometry(1.25, 28);
let discs = {};
// הכדור כבר ברגליים: הגוף מסתובב לאט לכיוון המבט, כדי שבנגיעה לא יצטרך להסתובב בבת אחת
let facing = null;
function faceLook(dt) { facing ??= players.me.head; facing += Math.max(-3.2 * dt, Math.min(3.2 * dt, angleDiff(yaw, facing) * 5 * dt)); return facing; }
// לאן הגוף פונה. כשהכדור ליד הרגליים הכיוון אליו מתהפך כל רגע, והשחקן היה מסתובב סביב עצמו:
// אז נשארים בכיוון שבו היינו, ומי שעומד לבעוט מסתובב מראש, פעם אחת, למי שהוא מוסר אליו
function toBall(id, p, ballP) {
  const q = players[id], e = mode === 'after' && events.find(e => e.id === id && e.do === 'kick' && (e.to || e.look) && e.at - s < 650), d = meters(p, ballP);
  return d > 2 ? bearing(p, ballP) : e ? bearing(p, e.to || e.look) : q.last ? q.aim ?? (q.speed > 1.1 ? Math.atan2(q.vx, -q.vz) : q.head) : bearing(p, ballP);
}
function pose(id, p, dt, ballP) {
  // מי שמחוץ למבט לא מצויר ולא מונפש, כדי ש־22 שחקנים ירוצו חלק בטלפון
  const dx = X(p) - cam.position.x, dz = Z(p) - cam.position.z, far = Math.hypot(dx, dz), top = mode === 'replay' || mode === 'board';
  const seen = top || far < 6 || Math.abs(angleDiff(Math.atan2(dx, -dz), yaw)) < halfFov + .2;
  // השוער שלנו זז על הקו לפי הכדור. השוער שלהם: guard ב-logic.js
  let x = X(p) + (id === 'gk' ? Math.max(-1.6, Math.min(1.6, (ballP[0] - p[0]) * W * .1)) : 0);
  let z = Z(p); const m = players.me;
  if (id !== 'me' && mode === 'after' && m) {            // אף אחד לא עובר דרך הגוף שלך: עוקפים אותו
    const ax = x - m.px, az = z - m.pz, d = Math.hypot(ax, az), q = players[id];
    if (d < .95) { let bx = q.px - m.px, bz = q.pz - m.pz; const n = Math.hypot(bx, bz) || 1, k = d / .95; bx = ax / .95 + bx / n * (1 - k); bz = az / .95 + bz / n * (1 - k); const e = Math.hypot(bx, bz) || 1; x = m.px + bx / e * .95; z = m.pz + bz / e * .95; }
  }
  players[id].update(x, z, dt, id === 'me' && mode === 'live' && t > play.T - 300 && (game === 'pass' || game === 'first') ? faceLook(dt) : toBall(id, p, ballP), seen, top || far < 30, id === 'me' && mode === 'live' ? yaw : null);
  players[id].g.scale.setScalar(top ? 1 : 1 + Math.max(0, Math.min(.4, (far - 16) / 55)));   // רחוקים מוגדלים מעט, כדי שיראו אותם בטלפון
  discs[id].position.set(X(p), 2.4, Z(p));
}

const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(.12, 32, 22), lit(new THREE.MeshLambertMaterial({
  // כדור קלאסי: 12 מחומשים שחורים ותפרים ביניהם
  map: canvasTex(512, 256, (g, w, h) => {
    const F = (1 + Math.sqrt(5)) / 2, n = Math.hypot(1, F), V = []; for (const a of [-1, 1]) for (const b of [-F, F]) V.push([0, a / n, b / n], [a / n, b / n, 0], [b / n, 0, a / n]);
    const d = g.createImageData(w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const th = (y + .5) / h * Math.PI, ph = (x + .5) / w * 2 * Math.PI, p = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; let a = 0, b = 0;
      for (const v of V) { const k = p[0] * v[0] + p[1] * v[1] + p[2] * v[2]; if (k > a) { b = a; a = k; } else if (k > b) b = k; }
      const e = Math.min(1, Math.abs(a - .93) / .006), m = Math.min(1, (a - b) / .016), dirt = 1 - .07 * Math.max(0, Math.sin(p[0] * 9 + p[1] * 5) * Math.sin(p[2] * 7)), c = (a > .93 ? 24 : 232 * (.62 + .38 * m)) * (.7 + .3 * e) * dirt; d.data[i] = d.data[i + 1] = d.data[i + 2] = c; d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
  })
})));
const ballBlob = new THREE.Mesh(new THREE.CircleGeometry(.17, 16), blobMat); ballBlob.rotation.x = -Math.PI / 2;
ballMesh.castShadow = true;
scene.add(ballMesh, ballBlob);
const ringMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
const ring = (r, c) => { const o = new THREE.Mesh(new THREE.RingGeometry(r - .14, r, 36), ringMat(c)); o.rotation.x = -Math.PI / 2; o.position.y = .03; o.visible = false; scene.add(o); return o; };
// חרוט הראייה בשידור החוזר: לאן הסתכלת בכל רגע
const cone = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false }));
cone.position.y = .05; cone.visible = false; scene.add(cone);

// מה עוד אפשר לעשות חוץ ממסירה: חצים על הדשא משני הצדדים של מי שלוחץ, ומסגרת על השער
const yellow = o => new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
const arrows = Object.fromEntries([['beatL', -1], ['beatR', 1]].map(([id, k]) => {
  const V = [], N = 14, at = i => { const a = i / N; return [k * (.75 + Math.sin(a * Math.PI * .62) * .95), 1.5 - a * 3.4]; };   // מתעקל סביבו, קדימה זה מינוס z
  const quad = (a, b, c, d) => V.push(a[0], 0, a[1], b[0], 0, b[1], c[0], 0, c[1], b[0], 0, b[1], d[0], 0, d[1], c[0], 0, c[1]), edge = i => { const p = at(i), q = at(i + .1), dx = q[0] - p[0], dz = q[1] - p[1], n = Math.hypot(dx, dz) / .17; return [[p[0] - dz / n, p[1] + dx / n], [p[0] + dz / n, p[1] - dx / n]]; };
  for (let i = 0; i < N; i++) { const [a, b] = edge(i), [c, d] = edge(i + 1); quad(a, b, c, d); }
  const e = at(N), f = at(N + .1), dx = f[0] - e[0], dz = f[1] - e[1], n = Math.hypot(dx, dz), ux = dx / n, uz = dz / n; V.push(e[0] - uz * .5, 0, e[1] + ux * .5, e[0] + uz * .5, 0, e[1] - ux * .5, e[0] + ux * .95, 0, e[1] + uz * .95);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V), 3));
  const o = new THREE.Mesh(g, yellow(.9)); o.visible = false; o.renderOrder = 1; scene.add(o); return [id, o];
}));
const frame = new THREE.Group(); frame.visible = false; scene.add(frame);
for (const [w, h, x, y] of [[.16, 2.6, -3.74, 1.3], [.16, 2.6, 3.74, 1.3], [7.64, .16, 0, 2.52]]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), yellow(1)); o.position.set(x, y, -L / 2 + .1); frame.add(o); }
{ const o = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 2.44), yellow(.2)); o.position.set(0, 1.22, -L / 2 + .05); frame.add(o); }
const can = id => !!sc?.moves?.includes(id), GOAL = [.5, 0];
const spotOf = id => id === 'goal' ? { x: 0, y: 2.7, z: -L / 2 } : arrows[id] ? { x: arrows[id].position.x + arrows[id].tip[0], y: .2, z: arrows[id].position.z + arrows[id].tip[1] } : null;
// החצים מופיעים כשהוא קרוב, תמיד שניהם, כך שהם לא רמז לתשובה
function showMoves(on) {
  const p = play?.presser && players[play.presser], me = players.me, near = on && p && Math.hypot(p.px - me.px, p.pz - me.pz) < 13 && t > play.T - 900;
  for (const id in arrows) { const a = arrows[id]; a.visible = !!near && can(id); if (!a.visible) continue;
    const h = Math.atan2(p.px - me.px, -(p.pz - me.pz)), k = id === 'beatR' ? 1 : -1; a.position.set(p.px, .05, p.pz); a.rotation.y = -h; a.tip = [Math.cos(h) * k * 1.6, Math.sin(h) * k * 1.6]; a.material.opacity = queued ? queued === id ? 1 : .25 : .75 + Math.sin(performance.now() / 180) * .2; }
  frame.visible = on && can('goal') && (aimed === 'goal' || queued === 'goal');
}

// "תמונה בראש": קו לכל כיוון שהצבעת עליו
const guessLines = [0, 1, 2].map(() => {
  const g = new THREE.PlaneGeometry(.45, 18); g.translate(0, 9, 0); g.rotateX(-Math.PI / 2);
  const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .8, depthWrite: false, toneMapped: false }));
  o.position.y = .06; o.visible = false; scene.add(o); return o;
});

/* ---------- מסך: עובד בטלפון זקוף, בלי לסובב, וגם לרוחב ובמחשב ---------- */
let seenW = 0, seenH = 0;
let SW = 1, SH = 1, halfFov = .75;
function layout() {
  const w = seenW = innerWidth, h = seenH = innerHeight;
  stage.classList.toggle('tall', h > w);
  SW = w; SH = h;
  stage.style.width = SW + 'px'; stage.style.height = SH + 'px';
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 3, Math.sqrt(PIXELS[level] / (SW * SH)))); renderer.setSize(SW, SH);
  cam.aspect = SW / SH;
  const half = Math.tan(37.5 * Math.PI / 180);
  cam.fov = Math.min(SH > SW ? RIG.tall.fov : RIG.wide.fov, 2 * Math.atan(half / cam.aspect) * 180 / Math.PI);
  halfFov = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect);
  cam.updateProjectionMatrix();
  const g = new THREE.CircleGeometry(26, 24, Math.PI / 2 - halfFov, halfFov * 2);
  g.rotateX(-Math.PI / 2); cone.geometry.dispose(); cone.geometry = g;
}
// נבדק בכל תמונה ולא רק באירוע resize: באייפון הגודל הנכון מגיע לפעמים רק אחרי שהסיבוב נגמר
function fitScreen() {
  if (innerWidth === seenW && innerHeight === seenH) return;
  layout();
}

/* ---------- קול ---------- */
// הקלטות אמיתיות (מקורות ורישיון: assets/snd/SOUNDS-LICENSE.md)
let ac, crowdGain; const SND = ['crowd', 'groan', 'swell', 'kick', 'kick2', 'touch', 'slide'], raw = {}, buf = {};
// קולות של חברים: כשיהיו הקלטות, שמים ב-assets/snd קובץ בשם הזה ומוסיפים כאן, למשל { 'גב!': 'gav' }
const VOICE = {};
// נטענים אחרי המגרש, כדי לא לעכב אותו
const loadSounds = () => { for (const n of [...SND, ...Object.values(VOICE)]) raw[n] = fetch(`./assets/snd/${n}.mp3`).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null); };
function sound() {
  if (ac) { ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}   // נשמע גם כשהאייפון על שקט
  ac = new AC();
  for (const n in raw) raw[n].then(b => b && ac.decodeAudioData(b)).then(b => { if (b) { buf[n] = b; if (n === 'crowd') crowdSound(); } }).catch(() => {});
}
function hit(n, vol, pan = 0, rate = 1) {
  if (!ac || !buf[n] || vol < .01) return;
  const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner();
  s.buffer = buf[n]; s.playbackRate.value = rate; g.gain.value = Math.min(1, vol); p.pan.value = Math.max(-1, Math.min(1, pan));
  s.connect(g).connect(p).connect(ac.destination); s.start();
}
// צליל מהמקום שלו במגרש: חלש כשרחוק, ומהצד הנכון
function from(id, n, vol, rate = 1) {
  const g = players[id].g.position, dx = g.x - cam.position.x, dz = g.z - cam.position.z;
  hit(n, vol / (1 + Math.hypot(dx, dz) / 9), Math.sin(angleDiff(Math.atan2(dx, -dz), yaw)) * .8, rate);
}
function thump(freq, vol, pan = 0, len = .12) {
  if (!ac || vol < .005) return;
  const o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(), t = ac.currentTime;
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * .4, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  o.connect(g).connect(p).connect(ac.destination); o.start(t); o.stop(t + len);
}
let crowdWant = .5;
function crowdSound() {
  if (!ac || crowdGain || !buf.crowd) return;
  const s = ac.createBufferSource(); s.buffer = buf.crowd; s.loop = true; s.loopStart = .15; s.loopEnd = 15.65;   // הקובץ ממשיך חצי שנייה אחרי נקודת החיבור
  crowdGain = ac.createGain(); crowdGain.gain.value = 0; s.connect(crowdGain).connect(ac.destination); s.start(0, .15); crowdLevel(crowdWant, .5);
}
const crowdLevel = (v, t = .6) => { crowdWant = v; crowdGain?.gain.setTargetAtTime(v * club.loud, ac.currentTime, t); };

/* ---------- מצבים ---------- */
// רק מהלכים שהתשובה הנכונה בהם היא מסירה, והכדור בדרך אל השחקן
const PASSES = ['cb-01', 'fb-01', 'fb-02', 'dm-01', 'dm-02', 'dm-10'];   // ועוד המהלכים שב-plays.json
const GAMES = {
  pass: { name: 'יציאה מלחץ', flip: true, how: 'הכדור בדרך אליך. תסתכל מסביב ותיגע בחבר כדי למסור. ליד השער אפשר גם לגעת בשער כדי לבעוט, או בחץ כדי לעבור שחקן.', pool: PASSES, pre: 2600, look: 'תסתכל מסביב' },
  first: { name: 'נגיעה ראשונה', how: 'תבחר למי למסור לפני שהכדור מגיע אליך. אחרי שהוא הגיע, כבר מאוחר.', pool: PASSES, flip: true, pre: 2600, look: 'תבחר לפני שהכדור מגיע' },
  memory: { name: 'תמונה בראש', how: 'תסתכל מסביב ותזכור איפה כולם. ואז הם נעלמים, ואתה מראה איפה הם היו.', pool: ['cb-01', 'cb-02', 'cb-05', 'dm-01', 'dm-02', 'dm-03', 'fb-01'], flip: true, pre: 2600, look: 'תזכור איפה כולם' },
  mark: { name: 'על מי לשמור', how: 'הם מתקיפים. תסתכל מי רץ ותיגע ביריב שאתה לוקח.', pool: ['cb', 'dm', 'fb'].flatMap(p => [1, 2, 3, 4].map(i => `${p}-m${i}`)), flip: true, pre: 4600, look: 'על מי אתה שומר?' }
};
let events = [], calls = [];
let game = 'pass', runId = 0, late = false, queuedAt = 0, quiz = null;

/* ---------- משחק ---------- */
let sc, play, T_, players = {}, rings = {}, pace = .62, mode = 'idle', t = 0, s = 0, yaw = 0, pitch = -.06, vel = 0;
let scan, log = [], decided = null, queued = null, decideAt = 0, lastStep = 0, kicked = false, wound = false, trapped = false, rep = null, tagEls = {};
const NAMES = { gk: 'השוער', rb: 'המגן הימני', lb: 'המגן השמאלי', dm: 'הקשר האחורי', am: 'הקשר ההתקפי', cb2: 'הבלם השני', cb1: 'הבלם השני', cm1: 'הקשר השמאלי', cm2: 'הקשר הימני', cbL: 'הבלם השמאלי', cbR: 'הבלם הימני', rw: 'הכנף הימני', lw: 'הכנף השמאלי', st: 'החלוץ שלנו', cm: 'הקשר המרכזי', goal: 'בעיטה לשער', beatL: 'לעבור משמאלו', beatR: 'לעבור מימינו' };
const side = s => sc?.mirrored ? swapLR(s) : s;
const txt = key => side(T_[key] || '');
const name = id => game === 'mark' ? txt(`${sc.id}.opt.${id}`) || 'היריב' : side(NAMES[id] || 'החבר שלך');
const STATES = {
  cut: ['יירטו לך את המסירה', 'היה יריב על הקו, והוא הגיע לכדור ראשון.'],
  tight: ['הוא קיבל עם שחקן צמוד', 'המסירה הגיעה, אבל לא נשאר לו זמן לעשות איתה משהו.'],
  free: ['הכדור נשאר אצלכם', 'הוא קיבל פנוי. מסירה בטוחה.']
};
// בעיטה ומעבר שחקן שנכשלו, כשלמהלך אין הסבר משלו
const FAILS = { block: ['חסמו לך את הבעיטה', 'היה שחקן שלהם בדרך לשער.'], save: ['השוער עצר', 'משם השוער מספיק להגיע לשתי הפינות.'], shut: ['הוא לקח לך את הכדור', 'הלכת בדיוק לצד שהוא סגר.'], cover: ['עברת אחד, והשני חיכה', 'היה עוד שחקן שלהם מאחוריו.'], free: ['עברת אותו', 'הצד הזה היה פתוח.'] };
const bestWay = () => { const r = right(), k = sc.id + '.best'; return T_[k] ? txt(k) : isMove(r.target) ? { goal: 'לבעוט', beatL: 'לעבור אותו משמאלו', beatR: 'לעבור אותו מימינו' }[r.target] : name(r.target); };
// מסירה לכל חבר: תשובה כתובה אם יש, ואם אין מחשבים מה היה קורה
function choice(id) {
  const o = sc.options.find(x => x.target === id);
  if (isMove(id)) {                    // מחושב מהרגע שבו נגעת. הטקסט של המהלך מתאים רק אם קרה מה שהוא מתאר
    const out = moveOutcome(play, id, Math.max(t, play.T)), ok = o && o.id === sc.correctOptionId, own = o && (ok ? out.kind === 'good' : out.state === o.state), F = FAILS[out.state];
    return { id: ok && out.kind !== 'good' ? 'late:' + id : o?.id || 'free:' + id, target: id, outcome: out, caption: own ? txt(o.outcome.captionKey) : F[0], why: own ? txt(o.explainKey) : `${F[1]} ${ok ? 'רגע קודם זה היה עובד.' : `הכי טוב היה ${bestWay()}.`}` };
  }
  if (o) {
    const out = game === 'mark' ? o.outcome : optionOutcome(play, o, Math.max(t, play.T));
    if (out === o.outcome || /קיבל|החזרת/.test(txt(o.outcome.captionKey)) === (out.state === 'tight')) return { id: o.id, target: id, outcome: out, caption: txt(o.outcome.captionKey), why: txt(o.explainKey) };
    if (out.state !== 'free') return { id: o.id, target: id, outcome: out, caption: STATES[out.state][0], why: `${STATES[out.state][1]} הכי טוב היה ${bestWay()}.` };
  }
  const out = passOutcome(play, id, Math.max(t, play.T)), [caption, why] = STATES[out.state];
  return { id: 'free:' + id, target: id, outcome: out, caption, why: `${why} הכי טוב היה ${bestWay()}.` };
}
const right = () => sc.options.find(o => o.id === sc.correctOptionId);

function say(text, kind = '') { msg.textContent = text; msg.className = kind; }
// מיד אחרי הבחירה: טובה או לא, בלי לחכות לסוף המהלך (בקשה של אייל). מה שקרה בפועל מתווסף מתחת
let verdict = null, told = false;
function judge(o) {
  const out = o?.outcome, best = o && o.id === sc.correctOptionId;
  verdict = !o ? ['✗ נגמר הזמן', 'bad'] : best && out.kind === 'good' ? ['✓ תשובה טובה', 'good'] : best || o.id.startsWith('late:') ? ['✗ רעיון טוב, אבל מאוחר מדי', 'bad'] : out.kind === 'bad' ? ['✗ תשובה לא טובה', 'bad'] : ['אפשרי, אבל היה טוב יותר', ''];
  say(...verdict);
}
function tell(text) { told = true; say('', verdict[1]); const b = document.createElement('b'); b.textContent = verdict[0]; msg.append(b, text); }
function shout(text, dir, small) {
  hit(VOICE[text], .9, Math.sin(dir) * .8);
  const e = document.createElement('div');
  e.className = 'shout ' + (small ? 'small ' : '') + (Math.abs(dir) < .5 ? 'c' : dir > 0 ? 'r' : 'l'); e.textContent = text;
  $('hud').append(e); setTimeout(() => e.remove(), 900);
}
function tag(id, text, cls = '') {
  if (!text) { tagEls[id]?.remove(); delete tagEls[id]; return; }
  const e = tagEls[id] || (tagEls[id] = tags.appendChild(document.createElement('div')));
  e.className = 'tag ' + cls; e.textContent = text;
}
const clearTags = () => Object.keys(tagEls).forEach(k => tag(k));
function topView(on) {
  for (const id in players) discs[id].visible = on;
  sun.castShadow = !on;
  ballMesh.scale.setScalar(on ? 5 : 1); ballMesh.renderOrder = on ? 2 : 0;
  for (const k in rings) rings[k].scale.setScalar(on ? 2.2 : 1);
}
function resetBodies() { events = []; for (const id in players) { players[id].last = null; players[id].calm(); } }

function clearBoard() {
  aim(null); clearTags(); resetBodies(); for (const k in rings) rings[k].visible = false;
  guessLines.forEach(o => { o.visible = false; });
  cone.visible = false; showMoves(false); showBodies(true); topView(false); press.style.opacity = 0;
}
function showBodies(on) { for (const id in players) if (id !== 'me') players[id].g.visible = on; ballMesh.visible = ballBlob.visible = on; }

// ספירת סיבובים לסיכום השימוש של האפליקציה (app/index.html, loadUse). נשארת בטלפון
function logRound() {
  const n = new Date(), day = `${n.getFullYear()}-${n.getMonth() + 1}-${n.getDate()}`, u = store('pressure.use') || { first: day, days: {} };
  const d = u.days[day] ||= {}; d.r = (d.r || 0) + 1; store('pressure.use', u);
}
function begin() {
  logRound(); sound(); crowdLevel(.5); joyTo = 0;
  $('start').hidden = $('result').hidden = true; $('quit').hidden = false;
  coach = !store(TAUGHT) && game === 'pass' ? { turned: 0, last: null } : null; $('hand').hidden = !coach;
  clearBoard(); const G = GAMES[game], run = ++runId;
  fx.clear(); jolt = 0; flew = false; slip = null; t = -G.pre; facing = null; turning = 0; drift = null; late = false; quiz = null; s = 0; vel = 0; pitch = -.06; decided = queued = null; kicked = wound = trapped = false; log = []; rep = null;
  scan = new Scan(); mode = 'live';
  yaw = bearing(play.live('me', 0), play.live('ball', 0));
  // שני חברים מבקשים כדור ביד מורמת. נבחרים באקראי מתוך האפשרויות, כך שזה לא רמז לתשובה
  calls = game === 'pass' || game === 'first' ? sc.options.filter(o => typeof o.target === 'string' && o.target !== 'gk' && players[o.target]).map(o => [Math.random(), o.target]).sort((a, b) => a[0] - b[0]).slice(0, 2).map(([, id], i) => ({ id, at: play.T * (.18 + i * .36) })) : [];
  say(game === 'memory' ? G.look : txt(sc.id + '.intro'));
  if (coach) say('תחליק כדי להסתכל מסביב');
  else if (game !== 'memory') setTimeout(() => { if (run === runId && mode === 'live' && !kicked && !queued) say(G.look); }, game === 'mark' ? 4200 : 1500);
}

let HOLD = .18, turning = 0, drift = null;   // הכדור יוצא כשהרגל פוגעת בו, ולא ברגע הנגיעה במסך. זמן ההחלטה נמדד מהנגיעה
function decide(target) {
  scan.end();
  const calc = isMove(target) && choice(target);
  if (target && !target.startsWith?.('beat') && game !== 'mark') {   // בעיטה לכיוון רחוק מהגוף לוקחת עוד רגע, כדי שהגוף יספיק להסתובב
    const to = target === 'goal' ? GOAL : play.live(target, t); HOLD = .18 + .12 * Math.max(0, Math.min(1, (Math.abs(angleDiff(bearing(play.live('me', t), to), players.me.head)) - .5) / 1.4)); }
  if (target === 'goal') { const to = calc.outcome.tracks.ball[1].slice(1); players.me.start('kick', CONTACT - HOLD, null, true); players.me.aim = bearing(play.live('me', t), calc.outcome.goal ? [.5 + calc.outcome.goal.dir * .045, -.01] : to); }
  else if (target && !isMove(target) && game !== 'mark') { players.me.start('kick', CONTACT - HOLD, null, meters(play.live('me', t), play.live(target, t)) > 24); players.me.aim = bearing(play.live('me', t), play.live(target, t)); }
  if (target) scan.seen[eyes(target)] = 1e3;   // מי שנגעת בו, ראית אותו
  decideAt = Math.max(t, play.T); decided = target ? calc || choice(target) : null; s = 0;
  if (decided && !decided.outcome.beat) decided = { ...decided, outcome: realPace(decided.outcome, game === 'mark' ? 0 : HOLD * 1000 * Math.max(pace, .8), target === 'goal') };
  else if (decided) decided = { ...decided, outcome: realPace(decided.outcome) }; mode = 'after'; press.style.opacity = 0;
  aim(null); showMoves(false); told = false; judge(decided);
  if (target?.startsWith('beat')) { drift = { x: 0, z: 0 }; const w = decided.outcome.beat.at / 1000 / Math.max(pace, .8); players.me.sway(-decided.outcome.beat.dir, w); if (decided.outcome.state !== 'shut') players[play.presser].sway(decided.outcome.beat.dir, w + .1, true); hit('touch', .8); }
  else if (target) game === 'mark' ? thump(420, .2, 0, .06) : setTimeout(() => hit(Math.random() < .5 ? 'kick' : 'kick2', .9, 0, .95 + Math.random() * .1), HOLD * 1000);
  const out = decided ? decided.outcome : sc.timeoutOutcome; events = ballEvents(play, decideAt, out, !decided); for (const id in players) players[id].quiet();
  if (!decided && play.presser) { players[play.presser].start('tackle'); from(play.presser, 'slide', .9); }
}
// סימון החבר שהכי קרוב לאמצע המבט, בלי לרמוז מי התשובה
let aimed = null;
const eyes = id => id?.startsWith('beat') ? play.presser : id;   // על מי צריך להסתכל כדי לבחור בזה
function aim(id) {
  if (aimed === id) return;
  if (aimed) { if (rings[aimed]) rings[aimed].visible = false; tag(aimed); }
  aimed = id;
  if (id) { if (rings[id]) rings[id].visible = true; if (game !== 'mark') tag(id, name(id)); }   // בשמירה השם היה מגלה את התשובה
}
function aimStep() {
  if (queued) return aim(queued);
  if (game === 'memory' || late) return aim(null);
  const me = play.live('me', t); let best = null, bd = .27;
  for (const id of game === 'mark' ? sc.candidates : play.home) { const d = Math.abs(angleDiff(bearing(me, play.live(id, t)), yaw)) + meters(me, play.live(id, t)) * .002 + (id === aimed ? -.03 : 0); if (d < bd) { bd = d; best = id; } }
  if (can('goal') && game === 'pass') { const d = Math.abs(angleDiff(bearing(me, GOAL), yaw)) + .02 + (aimed === 'goal' ? -.03 : 0); if (d < bd) best = 'goal'; }
  aim(best);
}

function tapPlayer(px, py) {
  if (mode === 'quiz') return answer(px, py);
  if (mode !== 'live' || game === 'memory' || late || queued) return;   // אחרי שנגעת התשובה כבר מוצגת, ולכן אי אפשר להחליף
  let best = null, bd = 66; const v = new THREE.Vector3();
  for (const id of game === 'mark' ? play.away : play.home) {
    const g = players[id].g.position;
    let d = Infinity;
    for (const y of [.3, 1, 1.7]) {
      v.set(g.x, y, g.z).project(cam); if (v.z > 1) continue;
      d = Math.min(d, Math.hypot((v.x + 1) / 2 * SW - px, (1 - v.y) / 2 * SH - py));
    }
    d += Math.hypot(g.x - cam.position.x, g.z - cam.position.z) * .35;   // שניים באותו כיוון: הקרוב יותר
    if (d < bd) { bd = d; best = id; }
  }
  // חץ ליד מי שלוחץ, או השער עצמו. חבר שעומד באמצע השער קודם לשער רק אם נגעו ממש בו
  for (const id in arrows) if (arrows[id].visible) { const q = spotOf(id); v.set(q.x, q.y, q.z).project(cam); const d = v.z > 1 ? Infinity : Math.hypot((v.x + 1) / 2 * SW - px, (1 - v.y) / 2 * SH - py); if (d < Math.min(bd, 48)) { bd = d; best = id; } }
  if (can('goal') && bd > 26) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, front = true; for (const x of [-3.7, 3.7]) for (const y of [0, 2.5]) { v.set(x, y, -L / 2).project(cam); if (v.z > 1) front = false; const X = (v.x + 1) / 2 * SW, Y = (1 - v.y) / 2 * SH; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); } if (front && px > x0 - 14 && px < x1 + 14 && py > y0 - 26 && py < y1 + 12) best = 'goal'; }
  if (!best) return;
  if (game === 'mark') {
    if (!sc.candidates.includes(best)) return say('לא הוא. תחפש מי עוד מסוכן');
    if (t < play.T) { queued = best; queuedAt = t; judge(choice(best)); } else decide(best);
    return;
  }
  if (t < play.T) { queued = best; queuedAt = t; judge(choice(best)); } else decide(best);
}

// פעם ראשונה: המהלך מחכה עד שמחליקים ומסתכלים, ורק אז הכדור יוצא
const TAUGHT = 'pitch3d-taught'; let coach = null;
function coachStep() {
  if (coach.last !== null) coach.turned += Math.abs(angleDiff(yaw, coach.last)); coach.last = yaw;
  if (coach.turned < 1.2 || drag) return;
  coach = null; store(TAUGHT, 1); $('hand').hidden = true; say('יפה. עכשיו תיגע בחבר כדי למסור');
}
function liveStep(dt) {
  if (coach) { scanStep(dt, 0, play.live('me', 0), play.live('ball', 0)); coachStep(); return aimStep(); }
  t += dt * 1000 * pace; if (queued && t > play.T) t = play.T;   // בדיוק הרגע שלפיו כבר נאמר אם זה טוב
  const time = t, me = play.live('me', time), ball = play.live('ball', time);
  if (game === 'mark') {
    scanStep(dt, time, me, ball);
    if (t >= play.T) { if (queued) return decide(queued); if (t - play.T >= play.pressMs) return decide(null); }
    return aimStep();
  }
  if (game === 'memory') {
    scanStep(dt, time, me, ball);
    if (!kicked && t > play.T - 1300) { kicked = true; say('עוד רגע הם נעלמים'); }
    return t >= play.T ? startQuiz() : undefined;
  }
  const go = play.ents.ball.track.find(k => k[1] !== play.ents.ball.track[0][1] || k[2] !== play.ents.ball.track[0][2]) ? passAt() : 0;
  const giver = giverOf(play);
  if (!wound && t > go - CONTACT * 1000 * pace) { wound = true; const b = play.live('ball', go); players[giver].start('kick', 0, [X(b), Z(b)], meters(b, me) > 24); players[giver].aim = bearing(play.live(giver, t), me); }
  if (!trapped && !queued && t > play.T - 170 * pace) { trapped = true; players.me.start('trap', 0, ballMesh.position); }
  if (!kicked && t > go) {
    kicked = true; from(giver, 'kick', 1.1); if (!queued) say('');
  }
  while (calls.length && t > calls[0].at) { const c = calls.shift(); players[c.id].gesture('call', 1.6); shout('פה!', angleDiff(bearing(me, play.live(c.id, time)), yaw), true); }
  scanStep(dt, time, me, ball);
  const dir = bearing(me, play.live(play.presser, time)), rel = angleDiff(dir, yaw);
  const dist = meters(me, play.live(play.presser, time));
  press.style.opacity = Math.max(0, Math.min(.35, (11 - dist) / 14));
  if (dist < 22 && t - lastStep > 190) { lastStep = t; thump(70, Math.min(.5, 2.2 / dist), Math.sin(rel), .07); }
  if (t < lastStep) lastStep = t;
  if (t >= play.T) {
    if (queued) return decide(queued);
    if (!msg.dataset.arr) { msg.dataset.arr = 1; late = game === 'first'; say(late ? 'מאוחר. הכדור כבר אצלך' : 'הכדור אצלך'); }
    if (t - play.T >= play.pressMs) return decide(null);
  } else delete msg.dataset.arr;
  aimStep();
}
function scanStep(dt, time, me, ball) {
  const others = play.home.concat(play.away).map(id => [id, play.live(id, time), onScreen(id)]); if (can('goal')) others.push(['goal', GOAL, onScreen('goal')]);
  if (t < play.T || play.marking) scan.tick(yaw, me, ball, others, halfFov, dt * 1000);
  else scan.tick(yaw, me, bearingLock(me), others, halfFov, dt * 1000);
  log.push([t, yaw]);
}
// אחרי שהכדור הגיע הוא ברגליים, לכן כיוון הכדור נשאר הכיוון שממנו הגיע
// הרגע שבו הכדור יוצא: סוף הקטע הראשון אם הכדור עמד בו, אחרת תחילת המהלך
const passAt = (p = play) => { const k = p.ents.ball.track; return k.length > 2 && k[1][1] === k[0][1] && k[1][2] === k[0][2] ? k[1][0] : 0; };
const giverOf = p => { const b = p.pure('ball', 0); return [...p.home].sort((x, y) => meters(p.pure(x, 0), b) - meters(p.pure(y, 0), b))[0]; };
const bearingLock = () => play.live('ball', 0);

/* ---------- תמונה בראש ---------- */
function startQuiz() {
  mode = 'quiz'; aim(null); clearTags(); showBodies(false); vel = 0;
  quiz = { ids: memoryTargets(play, NAMES), i: 0, asked: performance.now(), hits: [], shown: 0 };
  ask();
}
const who = id => play.away.includes(id) ? 'היריב הכי קרוב אליך' : name(id);
function ask() { quiz.asked = performance.now(); say(`איפה היה ${who(quiz.ids[quiz.i])}? תיגע במקום`); }
function answer(px, py) {
  if (quiz.shown) return;
  const v = new THREE.Vector3(px / SW * 2 - 1, 1 - py / SH * 2, .5).unproject(cam).sub(cam.position), m = play.live('me', play.T);
  if (v.y < 0) v.multiplyScalar(-cam.position.y / v.y).add(cam.position).sub(new THREE.Vector3(X(m), 0, Z(m)));   // הנקודה על הדשא, ביחס לשחקן
  const id = quiz.ids[quiz.i], dir = Math.atan2(v.x, -v.z), off = Math.abs(angleDiff(dir, bearing(play.live('me', play.T), play.live(id, play.T)))) * 180 / Math.PI;
  const ok = off <= 12;
  quiz.hits.push({ id, dir, off, ok, ms: performance.now() - quiz.asked }); quiz.shown = .001; vel = 0;
  players[id].g.visible = true; rings[id].visible = true; tag(id, who(id), ok ? 'good' : 'miss');
  say(ok ? 'בדיוק שם' : off <= 25 ? 'קרוב' : 'הוא היה פה', ok ? 'good' : off <= 25 ? '' : 'bad');
  thump(ok ? 520 : 140, .3, 0, .1);
}
function quizStep(dt) {
  if (!quiz.shown) return;
  const id = quiz.ids[quiz.i], want = bearing(play.live('me', play.T), play.live(id, play.T));
  yaw += angleDiff(want, yaw) * Math.min(1, dt * 6); quiz.shown += dt;
  if (quiz.shown < 1.7) return;
  players[id].g.visible = false; rings[id].visible = false; tag(id); quiz.shown = 0;
  if (++quiz.i < quiz.ids.length) ask(); else finishQuiz();
}
function finishQuiz() {
  const h = quiz.hits, n = h.filter(x => x.ok).length, miss = h.filter(x => !x.ok);
  mode = 'board'; $('quit').hidden = true; say(''); showBodies(true); topView(true); players.me.g.visible = true; resetBodies(); crowdLevel(.35, .8); if (n === h.length) hit('swell', .7);
  joyTo = n === h.length ? 1 : 0;
  tag('me', 'אתה', 'me');
  const me = play.live('me', play.T);
  h.forEach((x, i) => { tag(x.id, who(x.id), x.ok ? 'good' : 'miss'); rings[x.id].visible = true; const l = guessLines[i]; l.visible = true; l.position.set(X(me), .06, Z(me)); l.rotation.y = -x.dir; });
  camFrom = { p: cam.position.clone(), q: cam.quaternion.clone(), k: reduced ? 1 : 0 };
  $('rTitle').textContent = n === h.length ? 'ראית את כולם' : n ? 'ראית חלק מהתמונה' : 'התמונה עוד לא שם';
  $('why').textContent = (miss.length ? `פספסת את ${miss.map(x => who(x.id)).join(' ואת ')}. ` : '') + 'הקווים הצהובים מראים לאן הצבעת.';
  stats((h.reduce((a, x) => a + x.ms, 0) / h.length / 1000).toFixed(1) + ' שנ׳', 'זמן לתשובה', `${n} מתוך ${h.length}`, 'מצאת');
  $('seen').textContent = scan.count ? '' : 'לא הסתכלת מסביב. ככה קשה לזכור.';
  $('solve').hidden = $('replay').hidden = true; $('result').hidden = false;
}
function stats(a, al, b, bl) { $('sTime').textContent = a; $('sTimeL').textContent = al; $('sScan').textContent = b; $('sScanL').textContent = bl; }

function finish() {
  mode = 'done'; $('quit').hidden = true; joyTo = 0; crowdLevel(.35, 1.2);
  const o = decided, good = o && o.id === sc.correctOptionId, out = o ? o.outcome : sc.timeoutOutcome;
  $('rTitle').textContent = o ? o.caption : txt(out.captionKey) || 'לא הפעם';
  $('why').textContent = o ? o.why : game === 'first' ? 'במצב הזה בוחרים כשהכדור עוד בדרך. תסתכל מסביב מוקדם יותר.' : game === 'mark' ? 'לקח לך יותר מדי זמן. ' + txt(right().explainKey) : 'לקח לך יותר מדי זמן. תחליט לפני שהכדור מגיע.';
  const ms = decideAt - play.T;
  const early = ((play.T - queuedAt) / 1000 / pace).toFixed(1) + ' שנ׳';
  // תמיד מספרים שנמדדו מהמשחק עצמו, גם כשבחרו לפני שהכדור הגיע וגם כשנגמר הזמן (בקשה של אייל)
  const when = game === 'mark' ? ['לפני העצירה', 'אחרי העצירה'] : ['לפני שהכדור הגיע', 'אחרי שהכדור הגיע'];
  if (o && queued) stats(early, 'זמן החלטה, ' + when[0], scan.count, 'מבטים מסביב');
  else stats((ms / 1000 / pace).toFixed(1) + ' שנ׳', o ? 'זמן החלטה, ' + when[1] : 'עברו בלי החלטה', scan.count, 'מבטים מסביב');
  const rt = right().target;
  const mv = isMove(rt), subj = rt === 'goal' ? 'השער' : mv ? 'מי שלחץ עליך' : name(rt);
  if (mv) $('seen').textContent = scan.saw(eyes(rt)) ? `${subj} היה במבט שלך${o ? ' לפני שהחלטת.' : ', אבל לא החלטת בזמן.'}` : rt === 'goal' ? 'לא הסתכלת לשער.' : 'לא הסתכלת על מי שלחץ עליך.';
  else $('seen').textContent = scan.saw(rt) ? o ? `${name(rt)} היה במבט שלך לפני שהחלטת.` : `${name(rt)} היה במבט שלך, אבל לא החלטת בזמן.` : game === 'mark' ? `לא הסתכלת על ${name(rt)}.` : `${name(rt)} היה פנוי, ולא הסתכלת לשם.`;
  $('solve').hidden = good; $('replay').hidden = false;
  $('result').hidden = false; say('');
  startReplay(o, out, false);
}

function startReplay(o, out, solution) {
  mode = 'replay'; topView(true); resetBodies(); clearTags(); s = 0;
  players.me.g.visible = true; cone.visible = !solution;
  rep = { o, out, solution, t: -1400, end: solution ? play.T : decideAt, hold: 0 };
  tag('me', 'אתה', 'me');
  const r = right().target;
  const seenR = solution || scan.saw(eyes(r)) ? 'good' : 'miss';
  if (r.startsWith('beat')) tag(play.presser, T_[sc.id + '.best'] ? txt(sc.id + '.best') : name(r), seenR); else tag(r, name(r), seenR);
  if (o && o.target !== r && players[o.target]) tag(o.target, name(o.target));
  for (const k in rings) rings[k].visible = k === eyes(r);
  frame.visible = r === 'goal';
  camFrom = { p: cam.position.clone(), q: cam.quaternion.clone(), k: reduced ? 1 : 0 };
}
let camFrom = null;

function topCamera(dt) {
  const v = sc.view || { top: 0, bottom: 1 }, cz = ((v.top + v.bottom) / 2 - .5) * L;
  const depth = (v.bottom - v.top) * L + 6, tall = SH > SW;
  const usable = tall ? 1 : 1 - Math.min(420, SW * .42) / SW, above = tall ? 1 - Math.min($('result').offsetHeight || 230, SH * .55) / SH : 1;   // כמה מהמסך נשאר מחוץ לפאנל
  const tan = Math.tan(cam.fov * Math.PI / 360);
  const h = Math.max(depth / 2 / (tan * above), (W + 6) / 2 / (tan * cam.aspect * usable));
  const shift = h * tan * cam.aspect * (1 - usable);       // הפאנל בצד ימין, אז המגרש זז שמאלה. במסך לאורך הפאנל למטה, אז הוא זז למעלה
  const pos = new THREE.Vector3(shift, h, cz + h * tan * (1 - above)), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  camFrom.k = Math.min(1, camFrom.k + dt / .9);
  const e = 1 - Math.pow(1 - camFrom.k, 4);
  cam.position.lerpVectors(camFrom.p, pos, e);
  cam.quaternion.slerpQuaternions(camFrom.q, q, e);
}

// 1 = הכדור צמוד לרגל שלך. במסלול הוא נעצר עד מטר וחצי מהגוף, ואז הבעיטה הייתה פוגעת באוויר
function atFeet() {
  if (game !== 'pass' && game !== 'first') return 0;
  const k = mode === 'live' ? (t - play.T + 380) / 380 : mode === 'after' ? 1 - (s - (decided?.outcome.beat ? 0 : decided ? HOLD * 1000 * Math.max(pace, .8) : 0)) / (decided?.outcome.beat ? 320 : 220) : 0, c = Math.max(0, Math.min(1, k));
  return c * c * (3 - 2 * c);
}
function drawAll(get, dt, flight = 0) {
  const b = get('ball');
  for (const id in players) pose(id, get(id), dt, b);
  if (mode === 'after') for (const id in players) if (id !== 'me') {      // ומי שבכל זאת הגיע ממש אליך מחליק מסביב לגוף
    const m = players.me, q = players[id], x = q.px - m.px, z = q.pz - m.pz, d = Math.hypot(x, z), a = Math.atan2(x, z);
    if (d < .55 && q.round !== undefined && dt > 0) {
      const to = q.round + Math.max(-9 * dt, Math.min(9 * dt, angleDiff(a, q.round))), ox = m.px + Math.sin(to) * .55 - q.px, oz = m.pz + Math.cos(to) * .55 - q.pz;
      q.px += ox; q.pz += oz; q.g.position.x += ox; q.g.position.z += oz; q.round = to;
    } else q.round = d < 3 ? a : undefined;
  }
  feet.mesh.visible = mode !== 'replay' && mode !== 'board';
  if (feet.mesh.visible) {
    const list = [], on = Object.values(players).filter(p => p.g.visible);
    for (const p of on) list.push([p.g.position.x, p.g.position.z, p.g.scale.x]);
    for (const p of on) if (p.rig.visible && Math.hypot(p.g.position.x - cam.position.x, p.g.position.z - cam.position.z) < 24) for (const n of ['Bip01_L_Foot', 'Bip01_R_Foot']) {
      const m = p.bones[n].matrixWorld.elements, k = p.head, up = Math.max(0, m[13] / p.g.scale.x - .1); if (up < .3) list.push([m[12] + Math.sin(k) * .07, m[14] - Math.cos(k) * .07, .085 + up * .2, .62 * Math.max(0, 1 - up / .3) ** 2]);
    }
    feet.set(list);
  }
  let x = X(b), z = Z(b);
  const top = mode === 'replay' || mode === 'board', mg = players.me.g.position, near = atFeet(), hs = Math.sin(players.me.head), hc = Math.cos(players.me.head);
  x += (players.me.px + hs * BALL[0] + hc * BALL[1] - x) * near; z += (players.me.pz + hs * BALL[1] - hc * BALL[0] - z) * near;   // הכדור לפני הרגליים ולא בתוך הגוף
  const run = mode === 'after' && drift && decided?.outcome.beat;
  if (run) {                                           // בכדרור הכדור יוצא מהרגל וחוזר אליה בקצב הצעדים, בצד הרחוק מהיריב
    if (s < run.end) { const q = dribble(run, dt), k = decided.outcome.state === 'shut' ? 1 - smooth((s - run.at - 400) / 240) : 1; drift.x = (q[0] - x) * k; drift.z = (q[1] - z) * k; x += drift.x; z += drift.z; }   // נסגר: הכדור מגיע לרגל שלו
    else { const w = 1 - smooth((s - run.end) / 380); x += drift.x * w; z += drift.z * w; }
  }
  if (mode === 'after') for (const id in players) if (id !== 'me' && id !== 'gkA' && flight < .3) {   // חבר שעצר כדור לרגע לפני שהוא מוסר הלאה: הכדור מחכה לפני הרגל, לא בתוך הגוף
    const q = players[id], d = Math.hypot(x - q.px, z - q.pz), a = Math.atan2(x - q.px, -(z - q.pz));
    // נכנס בצד שממנו הגיע, מתגלגל מסביב לרגל, ויוצא רק כשהוא כבר בצד הנכון. אף פעם לא קופץ מצד לצד
    // מי שהכדור נשאר אצלו (keep ב-logic.js): המסלול שלו כבר עוצר ליד הרגל, ורק דואגים שלא ייכנס לגוף
    if ((d >= .5 || play.held?.id === id) && (play.held?.id === id || q.hug === undefined || d > 1.1 || Math.abs(angleDiff(a, q.hug)) < .2)) { q.hug = undefined; if (d < 1.1 && d > .02) { const k = soften(d) / d; x = q.px + (x - q.px) * k; z = q.pz + (z - q.pz) * k; } continue; }
    q.hug ??= Math.atan2(ballMesh.position.x - q.px, -(ballMesh.position.z - q.pz));
    const turn = angleDiff(d < .5 ? q.head : a, q.hug), most = (d < .5 ? 5 : 9) * dt; q.hug += Math.max(-most, Math.min(most, turn * Math.min(1, dt * 8)));
    const far = soften(d); x = q.px + Math.sin(q.hug) * far; z = q.pz - Math.cos(q.hug) * far;
  }
  const net = mode === 'after' && decided?.outcome.goal; if (net && !net.saved && s > net.to) { const u = (s - net.to) / 1000; z -= .7 * (1 - Math.exp(-u / .05)) * Math.exp(-u / .3); }   // נכנס לרשת וחוזר ממנה
  if (!top) [x, z] = glide(x, z, X(b), Z(b), dt);
  mark.visible = meRing.visible = !top; mark.position.set(mg.x, 2.35 + (reduced ? 0 : Math.sin(performance.now() / 260) * .06), mg.z); meRing.position.set(mg.x, .035, mg.z);
  const moved = Math.hypot(x - ballMesh.position.x, z - ballMesh.position.z);
  ballMesh.position.set(x, (mode === 'replay' || mode === 'board' ? 3 : .13) + flight, z); ballMesh.rotation.x -= moved * 4; ballBlob.position.set(x, .02, z);
  const go = mode === 'after' && decided?.outcome.goal, leave = !top && moved > .13 && dt > 0 && moved / dt > 9;
  if (leave && !flew) { const hard = go && s >= go.from - 60; turf(Math.atan2(x - was.x, -(z - was.z)), hard ? 1 : .5); thud(hard ? .7 : mode === 'after' && s < 500 ? .25 : 0); } flew = leave; was = { x, z };
  fx.update(ballMesh.position, dt, !top && !reduced);
  for (const k in rings) if (rings[k].visible) { const p = players[k].g.position; rings[k].position.set(p.x, .03, p.z); }
}
let flew = false, was = { x: 0, z: 0 };
// הכדור לא מדלג: כשהמקום שלו מתחלף בבת אחת (מישהו עצר אותו, או התחיל כדרור) הוא מתגלגל לשם במהירות סבירה.
// בבעיטה ובמסירה המסלול עצמו מהיר, ולכן שם זה לא מאט אותו
let slip = null;
const soften = d => .5 + .1 * Math.log1p(Math.exp((d - .5) / .1));          // נבלם ברבע המטר האחרון ולא בבת אחת
function glide(x, z, rx, rz, dt) {
  const o = slip; if (!o || dt <= 0) { slip ??= { x, z, rx, rz, dx: 0, dz: 0, v: 0, mode }; return o ? [o.x, o.z] : [x, z]; }
  const own = o.mode === mode ? Math.hypot(rx - o.rx, rz - o.rz) : 0, k = Math.exp(-dt / .11), most = own * 1.1 + Math.min(4.5, Math.max(1.6, o.v + 32 * dt)) * dt;
  let dx = o.dx * k, dz = o.dz * k; const sx = x + dx - o.x, sz = z + dz - o.z, far = Math.hypot(sx, sz);
  if (far > most) { const c = most / far - 1; dx += sx * c; dz += sz * c; }
  slip = { x: x + dx, z: z + dz, rx, rz, dx, dz, v: Math.max(0, Math.min(far, most) - own) / dt, mode }; return [slip.x, slip.z];
}
const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
// הגוף פונה לאן שרצים עוד רגע, כדי שהחיתוך ייראה כמו פנייה ולא כמו מעידה הצידה
function faceRun() {
  const o = decided?.outcome, at = u => play.after('me', decideAt, u, o, false);
  players.me.face = o?.beat && s < o.beat.end ? bearing(at(Math.max(0, s - 40)), at(s + 160)) : null;
}
function dribble(b, dt) {
  const p = players.me, hs = Math.sin(p.head), hc = Math.cos(p.head), w = smooth(s / 260), k = ((p.phase - (b.dir > 0 ? .16 : .66)) % 1 + 1) % 1, v = Math.max(0, p.speed - .8);
  const past = Math.exp(-(((s - b.past) / 260) ** 2)) * .35, want = .5 + Math.min(.62, v * .13) * 4 * k * (1 - k) + past, side = .12 + (b.dir * .2 - .12) * w;
  // בזמן ההטעיה הכדור כמעט עומד בין הרגליים, ואז דחיפה אחת לצד שיוצאים אליו
  const u = (s - b.at) / 1000, still = smooth(u / .12) * (1 - smooth((u - .42) / .1)), out = u > .44 ? smooth((u - .44) / .1) * Math.exp(-Math.max(0, u - .54) / .28) : 0;
  drift.f = (drift.f ??= .55) + (want + (.46 - want) * still + out * .35 - drift.f) * Math.min(1, dt * 14);
  const sd = side + (0 - side) * still + b.dir * out * .3; drift.s = (drift.s ??= sd) + (sd - drift.s) * Math.min(1, dt * 16);
  return [p.px + hs * drift.f + hc * drift.s, p.pz + hs * drift.s - hc * drift.f];
}
// המצלמה מסתובבת כמו צלם: מתחילה ונעצרת לאט, ואף פעם לא קופצת
function pan(want, dt, quick = 4.6) {
  const n = Math.max(1, Math.ceil(dt / .017)), h = dt / n;
  for (let i = 0; i < n; i++) { turning += Math.max(-15, Math.min(15, quick * quick * angleDiff(want, yaw) - 2 * quick * turning)) * h; turning = Math.max(-2.3, Math.min(2.3, turning)); yaw += turning * h; }
}
const cheer = () => { hit('swell', .8); play.home.forEach((id, i) => { if (i % 2) players[id].gesture('cheer', 2.2); }); };
const tracksEnd = out => out.tracks.ball[out.goal.seg].slice(1);
const shotSkip = out => decided ? 0 : (out.tracks[play.presser]?.[1]?.[0] || 0);
// מסירה ארוכה עולה באוויר, ובעיטה לשער עולה עד גובה המותן
function flight(out, ms) {
  const tr = out.tracks.ball; if (!tr) return 0; const h = play.held; if (h?.id && h.out === out && ms - shotSkip(out) > h.at) return 0;
  for (let i = 1; i < tr.length; i++) if (ms <= tr[i][0]) {
    const d = meters(tr[i - 1].slice(1), tr[i].slice(1)), k = (ms - tr[i - 1][0]) / (tr[i][0] - tr[i - 1][0]);
    if (out.shot && i === tr.length - 1) return Math.max(0, k) * .95;
    if (out.goal && i === out.goal.seg) return Math.max(0, k) * (out.goal.saved ? .9 : 1.25);
    if (out.goal?.saved && i === out.goal.seg + 1) return .9 * (1 - k) ** 2;
    return d > 22 ? Math.sin(Math.max(0, k) * Math.PI) * d * .1 : 0;
  }
  if (out.goal && !out.goal.saved) return Math.max(0, 1.25 - ((ms - out.goal.to) / 1000) ** 2 * 5);   // נופל מהרשת לדשא
  return 0;
}

// הסימון של השחקן שלך
const meRing = ring(.62, 0xffd23f), mark = new THREE.Mesh(new THREE.ConeGeometry(.15, .26, 20), new THREE.MeshBasicMaterial({ color: 0xffd23f, toneMapped: false }));
mark.rotation.x = Math.PI; scene.add(mark);
const pv = new THREE.Vector3();
const onScreen = id => { const g = id === 'goal' ? { x: 0, z: -L / 2 } : players[id].g.position; pv.set(g.x, 1, g.z).project(cam); return pv.z < 1 && Math.abs(pv.x) < .97 && Math.abs(pv.y) < .97; };
function placeTags() {
  const placed = [];
  for (const id in tagEls) {
    const at = players[id] ? null : spotOf(id), g = at || players[id].g.position, top = mode === 'replay' || mode === 'board';
    pv.set(g.x, top ? 0 : at ? at.y : 2.05 * players[id].g.scale.y, g.z).project(cam);
    const off = pv.z > 1 || Math.abs(pv.x) > 1.05, e = tagEls[id];
    e.style.visibility = off ? 'hidden' : 'visible';
    const x = (pv.x + 1) / 2 * SW; let y = (1 - pv.y) / 2 * SH - (top ? 16 : 4);
    if (top && !off) {                  // שמות של שחקנים קרובים לא עולים אחד על השני
      const w = e.offsetWidth / 2 + 3; placed.sort((a, b) => b.y - a.y);
      for (const q of placed) if (Math.abs(q.x - x) < q.w + w && Math.abs(q.y - y) < 23) y = q.y - 23;
      placed.push({ x, y, w });
    }
    e.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
  }
}

let ready = false;
function step(dt, real) {
  if (!ready) return;
  if (mode === 'live' || mode === 'quiz') {
    if (keys.size) vel = (keys.has('ArrowRight') ? 1 : 0) * 3.4 - (keys.has('ArrowLeft') ? 1 : 0) * 3.4;
    if (!drag) { yaw += vel * dt; vel *= Math.exp(-dt * 7); }
    mode === 'live' ? liveStep(dt) : quizStep(dt);
  }
  if (mode === 'live') {
    const time = t, me = play.live('me', time);
    drawAll(id => play.live(id, time), dt);
    eye(me); showMoves(!coach);
  } else if (mode === 'quiz') {
    drawAll(id => play.live(id, play.T), dt); eye(play.live('me', play.T));
  } else if (mode === 'board') {
    drawAll(id => play.live(id, play.T), dt); topCamera(dt);
  } else if (mode === 'after') {
    const out = decided ? decided.outcome : sc.timeoutOutcome;
    if (out.goal && !reduced) dt *= 1 - .5 * smooth((s - out.goal.from + 160) / 120) * (1 - smooth((s - out.goal.from - 160) / 160));   // הילוך איטי לרגע, בבעיטה לשער
    s += dt * 1000 * Math.max(pace, .8);
    faceRun();
    const A = decided ? play.ballTrack(decideAt, out)?.[1]?.[0] || 0 : 0, H = HOLD * 1000 * Math.max(pace, .8), sb = !decided || out.beat || game === 'mark' || A <= H || s >= A ? s : s < H ? 0 : (s - H) * A / (A - H), get = id => play.after(id, decideAt, id === 'ball' ? sb : s, out, !decided);
    while (events.length && s >= events[0].at) { const e = events.shift(); if (e.do !== 'touch') players[e.id].start(e.do, 0, e.do === 'trap' ? ballMesh.position : null, !!e.to); if (e.do === 'tackle') turf(players[e.id].head, 1); if (e.to || e.look) { const q = players[e.id], w = bearing(get(e.id), e.to || e.look), v = Math.atan2(q.vx, -q.vz); q.aim = q.speed > 2.4 ? v + Math.max(-.8, Math.min(.8, angleDiff(w, v))) : w; }   /* תוך כדי ריצה הגוף לא מסתובב לגמרי */ from(e.id, e.do === 'kick' ? 'kick' : e.do === 'tackle' ? 'slide' : 'touch', 1); }
    if (out.shot && players.gk && !players.gk.move && s + shotSkip(out) > Math.max(out.shot.from + 60, out.shot.to - 560)) { players.gk.start('dive', out.shot.dir); hit('groan', .6); }
    if (out.goal && !players.gkA.move && s > out.goal.to - (out.goal.saved ? 430 : 380)) players.gkA.start('dive', out.goal.dir);
    if (out.goal && s > out.goal.to && !out.goal.rung) { out.goal.rung = true; if (!out.goal.saved) { stadium.net?.(X(tracksEnd(out)), 1.2); thud(1); if (out.flow) { tell('גול!'); cheer(); } } }
    drawAll(get, dt, flight(out, sb + shotSkip(out)));
    // המצלמה עוברת מהכדור לשחקן שמוביל אותו, כדי שלא תקפוץ בכל נגיעה
    const h = play.keep(decideAt, out, !decided), bp = get('ball'), hp = h.id && s > h.at ? get(h.id) : bp, w = Math.min(1, Math.max(0, (s - h.at) / 500)), e = w * w * (3 - 2 * w), focus = [bp[0] + (hp[0] - bp[0]) * e, bp[1] + (hp[1] - bp[1]) * e];
    const want = bearing(get('me'), focus);
    if (out.beat && (!out.goal || s < out.beat.end)) { const a = get('me'), b = play.after('me', decideAt, s + 350, out, false); if (meters(a, b) > .5) { const d = bearing(a, b); pan(d + Math.max(-.75, Math.min(.75, angleDiff(bearing(a, GOAL), d) * .55)), dt, 3); } }   // בין כיוון הריצה לשער, כדי שרואים לאן ממשיכים
    else pan(meters(get('me'), focus) > 1.5 ? want : yaw, dt);
    pitch += (-.04 - pitch) * dt * 4;
    eye(get('me'), focus, dt);
    if (s > (out.goal && !out.flow ? out.goal.to + 80 : out.beat ? Math.min(out.durationMs - 500, 1200) : 450) && !told) {
      tell(decided ? decided.caption : txt(out.captionKey));
      if (out.kind === 'good') { joyTo = 1; crowdLevel(.9, .2); hit('swell', .8); if (out.shot || (out.goal && !out.flow)) cheer(); } else if (out.kind === 'bad' && !out.shot) hit('groan', .45);
    }
    if (s > play.ends(decideAt, out, !decided) + 450) finish();
  } else if (mode === 'replay') {
    const r = rep;
    if (r.t < r.end) {
      r.t += dt * 1000 * .8; const now = Math.min(r.t, r.end);
      drawAll(id => play.live(id, now), dt);
      if (!r.solution) {
        const l = log.findLast(x => x[0] <= now) || log[0];
        cone.rotation.y = -l[1];
      }
    } else if (r.hold < 600) { r.hold += dt * 1000; drawAll(id => play.live(id, r.end), dt); }
    else if (s < play.ends(r.end, r.out, !r.o) + 1100) { s += dt * 1000 * .8; drawAll(id => play.after(id, r.end, s, r.out, !r.o), dt, flight(r.out, s)); }
    cone.position.set(players.me.g.position.x, .05, players.me.g.position.z);
    topCamera(dt);
  } else if (mode === 'idle') {
    drawAll(id => play.live(id, id === 'me' || id === 'ball' ? 0 : -4000 - performance.now() % 6e5), dt);
    const me = play.live('me', 0), base = bearing(me, play.live('ball', 0));
    yaw = base + .45 + (reduced ? 0 : Math.sin(performance.now() / 4200) * .25);
    eye(me);
  }
  joy += (joyTo - joy) * Math.min(1, dt * 3); stadium.update(performance.now() / 1000, reduced ? 0 : joy);
  sun.target.position.set(cam.position.x + Math.sin(yaw) * 20, 0, cam.position.z - Math.cos(yaw) * 20);
  sun.position.copy(sun.target.position).add(SUN);
  placeTags();
  renderer.render(scene, cam);
  quality(real);
}
const SUN = new THREE.Vector3(-26, 48, 18);
// פעם בשנייה בודקים כמה זמן לוקחת תמונה רגילה (חציון של לפחות 6), ומורידים רמה לפי כמה שהמכשיר איטי.
// לרמה 3 ומעלה יורדים רק מתחת ל־22 תמונות בשנייה, ולרמה 5 רק אם גם רמה 4 לא הספיקה.
// שתי השניות הראשונות אחרי הטעינה לא נספרות: גם מחשב חזק נתקע בהן לרגע.
// אם רץ חלק 3 שניות ברצף, עולים רמה אחת. לרמה שכבר ירדנו ממנה חוזרים רק אחרי 10 שניות חלקות, ושלוש פעמים לכל היותר
let took = [], span = 0, warm = 2, good = 0, best = level, tries = 3;
function quality(dt) {
  if (document.hidden || dt > 2) { took = []; span = 0; return; }
  if (warm > 0) { warm -= Math.min(dt, .35); return; }
  took.push(dt); span += dt;
  if (span < 1 || took.length < 6) return;
  const mid = took.sort((a, b) => a - b)[took.length >> 1]; took = []; span = 0;
  let to = level;
  if (mid > .06 && level === 4) to = 5;
  else if (mid > .045 && level < 4) to = mid > .12 ? 4 : Math.min(4, level + (mid > .07 ? 2 : 1));
  else if (mid > .026 && level < 2) to = level + 1;
  good = mid < .019 ? good + 1 : 0;
  if (to > level) best = level + 1;
  else if (good >= 3 && level > best) to = level - 1;
  else if (good >= 10 && level && !weak && tries) { tries--; to = best = level - 1; }
  if (to !== level) { level = to; good = 0; lighten(); layout(); }
}
function lighten() {
  const size = level < 3 ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  stadium?.plain(level);
}
// מאחורי השחקן ומעליו. אחרי ההחלטה המצלמה נגררת עם הכדור
let follow = 0, shifted = 0;
function eye(me, ball, dt = 0) {
  follow = ball ? Math.min(1, follow + dt / 1.1) : 0;
  const near = decided?.outcome.goal?.seg === 1 && mode === 'after' ? .5 : .72, k = near * follow * follow * (3 - 2 * follow), fx = X(me) + (ball ? (X(ball) - X(me)) * k : 0), fz = Z(me) + (ball ? (Z(ball) - Z(me)) * k : 0);
  const tall = SH > SW, idle = mode === 'idle', R = idle ? tall ? RIG.menu : RIG.menuWide : tall ? RIG.tall : RIG.wide;
  const sx = Math.sin(yaw), sz = -Math.cos(yaw), lim = (v, m) => Math.max(-m, Math.min(m, v));
  cam.position.set(lim(fx - sx * R.back, W / 2 + 7), R.up * (1 + (-.06 - pitch) * .9), lim(fz - sz * R.back, L / 2 + 6));
  cam.lookAt(fx + sx * R.ahead, idle && !tall ? 1 : 0, fz + sz * R.ahead);
  if (jolt > .01) { jolt *= Math.exp(-dt * 6); const q = performance.now() / 1000; cam.position.x += sx * jolt * .5; cam.position.z += sz * jolt * .5; cam.position.y += Math.sin(q * 52) * .05 * jolt; cam.rotation.z += Math.sin(q * 41) * .004 * jolt; }
  const sh = idle && !tall ? Math.round($('start').offsetWidth / 2) : 0;       // הפאנל בצד ימין, אז השחקן זז שמאלה
  if (sh !== shifted) { shifted = sh; sh ? cam.setViewOffset(SW, SH, sh, 0, SW, SH) : cam.clearViewOffset(); }
}

/* ---------- קלט ---------- */
let drag = null; const keys = new Set();
const gl = $('gl');
gl.addEventListener('pointerdown', e => {
  const x = e.clientX, y = e.clientY; vel = 0; drag = { id: e.pointerId, x, y, x0: x, y0: y, at: performance.now(), last: performance.now(), far: 0 };
  try { gl.setPointerCapture(e.pointerId); } catch {}
});
gl.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const x = e.clientX, y = e.clientY, now = performance.now(), dx = x - drag.x, k = SH > SW ? 6 / Math.min(SW, 600) : 3.8 / Math.min(SW, 900);   // בטלפון זקוף חצי מסך מספיק כדי להסתכל אחורה
  drag.far = Math.max(drag.far, Math.hypot(x - drag.x0, y - drag.y0));
  if (mode === 'live' || (mode === 'quiz' && !quiz.shown)) { // התמונה הולכת עם האצבע (בקשה של אייל אחרי ניסיון באייפון)
    yaw -= dx * k; pitch = Math.max(-.7, Math.min(.25, pitch + (y - drag.y) * .002));
    vel = vel * .6 - dx * k / Math.max(.008, (now - drag.last) / 1000) * .4;
  }
  drag.x = x; drag.y = y; drag.last = now;
});
const up = e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (performance.now() - drag.last > 80) vel = 0;
  vel = Math.max(-7, Math.min(7, vel));
  if (e.type === 'pointerup' && drag.far < 10 && performance.now() - drag.at < 450) tapPlayer(drag.x, drag.y);
  drag = null;
};
gl.addEventListener('pointerup', up); gl.addEventListener('pointercancel', up);
addEventListener('keydown', e => { if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); } });
addEventListener('keyup', e => keys.delete(e.key));
addEventListener('blur', () => keys.clear());

const setPace = real => { pace = real ? 1 : .62; $('real').setAttribute('aria-pressed', real); $('calm').setAttribute('aria-pressed', !real); };
$('calm').onclick = () => setPace(false);
$('real').onclick = () => setPace(true);
$('go').onclick = next;
$('again').onclick = next;
$('quit').onclick = $('menu').onclick = () => { runId++; $('quit').hidden = $('hand').hidden = true; coach = null; mode = 'idle'; joyTo = 0; crowdLevel(.18); clearBoard(); say(''); pitch = -.06; $('result').hidden = true; $('start').hidden = false; };
function pick(g) {
  game = g; $('how').textContent = GAMES[g].how; $('again').textContent = 'עוד אחד';
  document.querySelectorAll('[data-game]').forEach(b => b.setAttribute('aria-pressed', b.dataset.game === g));
}
document.querySelectorAll('[data-game]').forEach(b => { b.textContent = GAMES[b.dataset.game].name; b.onclick = () => pick(b.dataset.game); });
$('replay').onclick = () => startReplay(decided, decided ? decided.outcome : sc.timeoutOutcome, false);
$('solve').onclick = () => { $('rTitle').textContent = 'הפתרון: ' + (T_[sc.id + '.best'] ? txt(sc.id + '.best') : name(right().target)); $('why').textContent = txt(right().explainKey); startReplay(right(), isMove(right().target) ? moveOutcome(play, right().target, play.T) : right().outcome, true); };

/* ---------- טעינה ---------- */
const files = {};
const get = p => persist(p.split('/').pop().split('?')[0], async x => { const r = await fetch(x && p.includes('?') ? p + x.replace('?', '&') : p + x); if (!r.ok) throw new Error(r.status); return r.json(); });
const file = id => files[id] ||= get(`../../content/scenarios/${id}.json`).catch(e => { delete files[id]; throw e; });
const only = (new URLSearchParams(location.search).get('s') || '').replace(/[^\w-]/g, '');
// שק מעורבב לכל מצב: אותו תרחיש לא חוזר עד שעברנו על כולם. נשמר במכשיר, כדי שגם אחרי רענון לא יתחילו מאותו מהלך
const store = (k, v) => { try { return v === undefined ? JSON.parse(localStorage.getItem(k)) : localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
const LAST = 'pitch3d-last', BAG = g => `pitch3d-bag-${g}-${GAMES[g].pool.length}`;   // האורך בשם: כשנוספים מהלכים השק מתחיל מחדש
function draw() {
  const pool = GAMES[game].pool;
  if (only && (pool.includes(only) || (pool === PASSES && !only.includes('-m')))) return only;
  const last = store(LAST), kept = store(BAG(game));
  let bag = (Array.isArray(kept) ? kept : []).filter(id => pool.includes(id) && id !== last);
  if (!bag.length) bag = pool.filter(id => id !== last).map(id => [Math.random(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const id = bag.pop(); store(BAG(game), bag); store(LAST, id);
  return id;
}
let busy = false;
async function next() {
  if (busy) return; busy = true; sound();
  try {
    const id = draw(), src = await file(id), flip = !!GAMES[game].flip && Math.random() < .5;
    if (src.id !== sc.id || !!sc.mirrored !== flip) setScenario(flip ? mirror(src) : src);
    begin();
  } catch (e) { console.error(e); $('start').hidden = false; $('result').hidden = true; $('how').textContent = 'התרחיש לא נטען. תבדוק את החיבור ותנסה שוב.'; }
  busy = false;
}
const NUM = { gk: 1, rb: 2, lb: 3, cb2: 5, cbL: 4, cbR: 5, me: 4, dm: 6, rw: 7, cm1: 8, st: 9, h_st: 9, cm2: 10, am: 10, cm: 8, cb: 5, lw: 11, gkA: 1 };
const MINE = { CB: 4, FB: 2, DM: 6, CM: 8, AM: 10, WG: 7, ST: 9 };
function setScenario(a) {
  if (!a.mirrored) a = structuredClone(a);
  for (const o of a.options) { aimShot(o.outcome); o.outcome = realPace(o.outcome); } aimShot(a.timeoutOutcome); a.timeoutOutcome = realPace(a.timeoutOutcome);
  const old = { players, discs, rings }; let away = 2;
  if (sc) { aim(null); clearTags(); }
  players = {}; discs = {}; rings = {}; play = new Play(a); a.options.forEach(o => { if (typeof o.target === 'string' && !isMove(o.target)) o.outcome.to = o.target; });
  if (!play.marking && game !== 'memory') play.addRuns(a.options.find(o => o.id === a.correctOptionId).target, giverOf(play), passAt(play));
  if (play.marking) a.options.forEach(o => { o.target = o.id; });
  a.entities.filter(e => e.id !== 'ball').forEach((e, i) => {
    const p = players[e.id] = new Player(e.id === 'gkA' ? 'gk2' : e.team, i, e.id === 'me' ? MINE[a.position] || 4 : e.team === 'home' && NUM[e.id] === MINE[a.position] ? 14 : NUM[e.id] || (e.team === 'away' ? [2, 9, 11, 6, 7, 17, 8, 10, 4, 3, 5, 14][away++ % 12] : 12 + i));
    scene.add(p.g);
    const d = discs[e.id] = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: e.id === 'gkA' ? 0x7a45b8 : DISC[e.team], toneMapped: false })); d.rotation.x = -Math.PI / 2; d.visible = false; scene.add(d);
    if (e.id !== 'me') rings[e.id] = ring(.85, 0xffd23f);
  });
  sc = a;
  // רק אחרי שהחדשים מוכנים מפנים את הישנים, כדי שהטלפון לא ייתקע
  for (const id in old.players) { old.players[id].dispose(); old.discs[id].removeFromParent(); old.discs[id].material.dispose(); }
  for (const id in old.rings) { old.rings[id].removeFromParent(); old.rings[id].geometry.dispose(); old.rings[id].material.dispose(); }
}
async function load() {
  layout(); loading.done = 0; loading.tick = n => { $('title').textContent = `טוען… ${Math.min(99, Math.round(n / 25 * 100))}%`; };
  const crowd = loadCrowd(), turf = loadTurf(); crowd.catch(() => {}); turf.catch(() => {});
  const [a, b] = await Promise.all([only.startsWith('p3-') ? null : file(only && !only.includes('-m') ? only : 'cb-01'), get('../../content/i18n/he.json'), loadPlayers(), Promise.race([document.fonts.load('400 42px "Secular One"').catch(() => {}), new Promise(ok => setTimeout(ok, 2500))]),
    // המהלכים שנכתבו לתלת ממד (נבנה ב-tools/build-plays.mjs). אם הקובץ לא הגיע, משחקים בששת הראשונים
    get('./plays.json?v=24').catch(e => { console.warn(e); return null; })]).then(([a, b, , , p]) => {
      p?.plays.forEach(x => { files[x.id] = Promise.resolve(x); if (!PASSES.includes(x.id)) PASSES.push(x.id); });
      return Promise.all([a || file(PASSES.includes(only) ? only : 'cb-01'), { ...b, ...p?.text.he }]);
    });
  if (a.type !== 'decision') throw new Error('only decision scenarios');
  T_ = b; stadium = buildStadium(scene, renderer, await crowd, await turf, club); setScenario(a); lighten();
  // הכרטיס הגרפי מכין את הכול ברקע לפני הציור הראשון, כדי שהמסך לא ייתקע
  await Promise.race([renderer.compileAsync(scene, cam).catch(() => {}), new Promise(ok => setTimeout(ok, 5000))]); ready = true; loadSounds();
  loading.tick = null; window.__ready = true; $('title').textContent = GAMES.pass.name; pick('pass'); $('go').disabled = false;
  PASSES.forEach(id => file(id).catch(() => {}));   // כל המהלכים מראש, כדי שבאמצע המשחק לא תלויים ברשת
}
let prev = performance.now();
renderer.setAnimationLoop(() => { const n = performance.now(); const d = (n - prev) / 1000; prev = n; fitScreen(); step(Math.min(.2, d), d); });
// תקלת רשת: "לנסות שוב" ממשיך מאיפה שנעצר. כל תקלה אחרת, או כישלון שני: טעינה של העמוד מחדש
let second = false;
const start = () => load().catch(err => { console.error(err); loading.tick = null; window.loadFailed(err.file ? 'החיבור נקטע באמצע הטעינה. תלחץ "לנסות שוב".' : 'משהו נתקע בדפדפן. תלחץ "לנסות שוב".', err.message, err.file && !second ? () => { second = true; start(); } : null); });
start();
// אייפון משחרר לפעמים את הזיכרון הגרפי כשעוברים לאפליקציה אחרת
gl.addEventListener('webglcontextlost', e => { e.preventDefault(); setTimeout(() => { if (renderer.getContext().isContextLost() && !document.hidden) window.loadFailed('המגרש נעצר. תלחץ "לנסות שוב".', 'context lost'); }, 4000); });
gl.addEventListener('webglcontextrestored', () => location.replace('?app=1'));

// לבדיקות אוטומטיות
window.__p = { ball: ballMesh, get players() { return players; }, cam, scene, renderer, get buf() { return buf; }, get quiz() { return quiz; }, get sc() { return sc; }, get play() { return play; }, get game() { return game; }, mem: () => ({ ...renderer.info.memory }), get mode() { return mode; }, get t() { return t; }, get yaw() { return yaw; }, set yaw(v) { yaw = v; }, get scan() { return scan; }, info: renderer.info, get crowd() { return stadium.count; }, get level() { return level; }, get queued() { return queued; }, get out() { return decided && decided.outcome.state; },
  screen(id) { pv.set(players[id].g.position.x, 1, players[id].g.position.z).project(cam); return { x: (pv.x + 1) / 2 * SW, y: (1 - pv.y) / 2 * SH, front: pv.z < 1 }; },
  step(dt) { step(dt, .016); }, tap: (x, y) => tapPlayer(x, y), spot(id) { const q = spotOf(id); pv.set(q.x, id === 'goal' ? 1.2 : q.y, q.z).project(cam); return { x: (pv.x + 1) / 2 * SW, y: (1 - pv.y) / 2 * SH, front: pv.z < 1 }; }, load: (a, m) => { setScenario(m ? mirror(a) : a); begin(); }, get s() { return s; }, get decided() { return decided; }, set pace(v) { pace = v; }, solve: () => $('solve').onclick(),
  toward(id) { return bearing(play.live('me', t), play.live(id, t)); } };
