import * as THREE from './lib/three.min.js';
import { W, L, Play, Scan, bearing, angleDiff, meters, passOutcome } from './logic.js';
import { loadPlayers, Player, crowdAtlas } from './players.js';
import { buildStadium } from './stadium.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), msg = $('msg'), tags = $('tags'), press = $('press');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PRE = 2600;                       // זמן להסתכל מסביב לפני שהמהלך מתחיל
const EYE = 1.68;
const X = p => (p[0] - .5) * W, Z = p => (p[1] - .5) * L;

/* ---------- סצנה ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const cam = new THREE.PerspectiveCamera(50, 2, .1, 400);
cam.rotation.order = 'YXZ';
// אורות איצטדיון: אור רך מכל הצדדים ואלומה אחת שמטילה צל סביב השחקן
scene.add(new THREE.HemisphereLight(0xe6eeff, 0x4a6b48, 2.3));
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 120 });
const fill = new THREE.DirectionalLight(0xdfe8ff, 1.1); fill.position.set(40, 40, -30);
scene.add(sun, sun.target, fill);
let stadium = null, joy = 0, joyTo = 0;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- שחקנים ---------- */
const blobMat = new THREE.MeshBasicMaterial({ color: 0x06180a, transparent: true, opacity: .3, depthWrite: false });
const DISC = { home: 0xf4f1e6, away: 0xd8322f, gk: 0x38a3c9, me: 0xffd23f }, discGeo = new THREE.CircleGeometry(1.25, 28);
let discs = {};
function pose(id, p, dt, ballP) {
  players[id].update(X(p), Z(p), dt, bearing(p, ballP));
  discs[id].position.set(X(p), 2.4, Z(p));
}

const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(.12, 24, 16), new THREE.MeshLambertMaterial({
  map: canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1b1b';
    for (let i = 0; i < 4; i++) for (const y of [16, 48]) { g.beginPath(); g.arc(i * 32 + (y > 20 ? 16 : 0) + 8, y, 7, 0, 7); g.fill(); }
  })
}));
const ballBlob = new THREE.Mesh(new THREE.CircleGeometry(.17, 16), blobMat); ballBlob.rotation.x = -Math.PI / 2;
ballMesh.castShadow = true;
scene.add(ballMesh, ballBlob);
const ringMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
const ring = (r, c) => { const o = new THREE.Mesh(new THREE.RingGeometry(r - .14, r, 36), ringMat(c)); o.rotation.x = -Math.PI / 2; o.position.y = .03; o.visible = false; scene.add(o); return o; };
// חרוט הראייה בשידור החוזר: לאן הסתכלת בכל רגע
const cone = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false }));
cone.position.y = .05; cone.visible = false; scene.add(cone);

/* ---------- מסך: בטלפון שמוחזק לאורך מסובבים את הבמה לרוחב ---------- */
let SW = 1, SH = 1, turned = false, halfFov = .75;
function layout() {
  const w = innerWidth, h = innerHeight;
  turned = h > w && w < 700;
  SW = turned ? h : w; SH = turned ? w : h;
  stage.style.width = SW + 'px'; stage.style.height = SH + 'px';
  stage.style.transform = turned ? `translateX(${w}px) rotate(90deg)` : '';
  renderer.setSize(SW, SH);
  cam.aspect = SW / SH;
  const half = Math.tan(37.5 * Math.PI / 180);
  cam.fov = Math.min(68, 2 * Math.atan(half / cam.aspect) * 180 / Math.PI);
  halfFov = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect);
  cam.updateProjectionMatrix();
  const g = new THREE.CircleGeometry(26, 24, Math.PI / 2 - halfFov, halfFov * 2);
  g.rotateX(-Math.PI / 2); cone.geometry.dispose(); cone.geometry = g;
}
addEventListener('resize', layout);

// מסך פתיחה: מבקש לסובב. נעלם לבד כשהמסך מסתובב, או בכפתור אם סיבוב המסך נעול
const rotate = $('rotate');
const needTurn = () => { if (!turned) rotate.hidden = true; };
addEventListener('resize', needTurn);
$('turned').onclick = () => { rotate.hidden = true; };
const toStage = e => turned ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY];

/* ---------- קול ---------- */
let ac;
function sound() {
  if (ac) { ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC();
}
function thump(freq, vol, pan = 0, len = .12) {
  if (!ac || vol < .005) return;
  const o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(), t = ac.currentTime;
  o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * .4, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  o.connect(g).connect(p).connect(ac.destination); o.start(t); o.stop(t + len);
}

let crowdGain;
function crowdSound() {
  if (!ac || crowdGain) return;
  const n = ac.sampleRate * 4, b = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let v = 0; for (let i = 0; i < n; i++) { v = v * .97 + (Math.random() * 2 - 1) * .03; const e = Math.min(1, i / 9000, (n - i) / 9000); d[i] = v * 5 * (.75 + .25 * Math.sin(i / n * 6.283 * 3 + c)) * (.4 + .6 * e); } }
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(); src.buffer = b; src.loop = true;
  f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = .5; crowdGain = ac.createGain(); crowdGain.gain.value = 0;
  src.connect(f).connect(crowdGain).connect(ac.destination); src.start();
}
const crowdLevel = (v, t = .6) => crowdGain?.gain.setTargetAtTime(v, ac.currentTime, t);

/* ---------- משחק ---------- */
let sc, play, T_, players = {}, rings = {}, pace = .62, mode = 'idle', t = 0, s = 0, yaw = 0, pitch = -.06, vel = 0;
let scan, log = [], decided = null, queued = null, decideAt = 0, shouted = false, lastStep = 0, kicked = false, rep = null, tagEls = {};
const NAMES = { gk: 'השוער', rb: 'המגן הימני', lb: 'המגן השמאלי', dm: 'הקשר האחורי', cb2: 'הבלם השני', cb1: 'הבלם השני', cm1: 'הקשר השמאלי', cm2: 'הקשר הימני' };
const name = id => NAMES[id] || 'החבר שלך';
const STATES = {
  cut: ['יירטו לך את המסירה', 'היה יריב על הקו, והוא הגיע לכדור ראשון.'],
  tight: ['הוא קיבל עם שחקן צמוד', 'המסירה הגיעה, אבל לא נשאר לו זמן לעשות איתה משהו.'],
  free: ['הכדור נשאר אצלכם', 'הוא קיבל פנוי. מסירה בטוחה.']
};
// מסירה לכל חבר: תשובה כתובה אם יש, ואם אין מחשבים מה היה קורה
function choice(id) {
  const o = sc.options.find(x => x.target === id);
  if (o) return { id: o.id, target: id, outcome: o.outcome, caption: T_[o.outcome.captionKey] || '', why: T_[o.explainKey] || '' };
  const out = passOutcome(play, id, Math.max(t, play.T)), [caption, why] = STATES[out.state];
  return { id: 'free:' + id, target: id, outcome: out, caption, why: `${why} הכי טוב היה ${name(right().target)}.` };
}
const right = () => sc.options.find(o => o.id === sc.correctOptionId);

function say(text, kind = '') { msg.textContent = text; msg.className = kind; }
function shout(text, dir) {
  const e = document.createElement('div');
  e.className = 'shout ' + (Math.abs(dir) < .5 ? 'c' : dir > 0 ? 'r' : 'l'); e.textContent = text;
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
function resetBodies() { for (const id in players) players[id].last = null; }

function begin() {
  sound(); crowdSound(); crowdLevel(.16); joyTo = 0;
  $('start').hidden = $('result').hidden = true;
  clearTags(); resetBodies(); for (const k in rings) rings[k].visible = false;
  cone.visible = false; players.me.g.visible = false; topView(false);
  t = -PRE; s = 0; vel = 0; pitch = -.06; decided = queued = null; shouted = kicked = false; log = []; rep = null;
  scan = new Scan(); mode = 'live';
  yaw = bearing(play.live('me', 0), play.live('ball', 0));
  say(T_[sc.id + '.intro'] || '');
  setTimeout(() => { if (mode === 'live' && !kicked) say('תסתכל מסביב'); }, 1500);
}

function decide(target) {
  decideAt = Math.max(t, play.T); decided = target ? choice(target) : null; s = 0; mode = 'after'; press.style.opacity = 0;
  aim(null); say('');
  if (target) thump(150, .6);
}
// סימון החבר שהכי קרוב לאמצע המבט, בלי לרמוז מי התשובה
let aimed = null;
function aim(id) {
  if (aimed === id) return;
  if (aimed) { rings[aimed].visible = false; tag(aimed); }
  aimed = id;
  if (id) { rings[id].visible = true; tag(id, name(id)); }
}
function aimStep() {
  if (queued) return aim(queued);
  const me = play.live('me', Math.max(0, t)); let best = null, bd = .2;
  for (const id of play.home) { const d = Math.abs(angleDiff(bearing(me, play.live(id, Math.max(0, t))), yaw)) + (id === aimed ? -.03 : 0); if (d < bd) { bd = d; best = id; } }
  aim(best);
}

function tapPlayer(px, py) {
  if (mode !== 'live') return;
  let best = null, bd = 52; const v = new THREE.Vector3();
  for (const id of play.home) {
    const g = players[id].g.position;
    let d = Infinity;
    for (const y of [.3, 1, 1.7]) {
      v.set(g.x, y, g.z).project(cam); if (v.z > 1) continue;
      d = Math.min(d, Math.hypot((v.x + 1) / 2 * SW - px, (1 - v.y) / 2 * SH - py));
    }
    if (d < bd) { bd = d; best = id; }
  }
  if (!best) return;
  if (t < play.T) { queued = best; say('בנגיעה ראשונה: ' + name(best)); } else decide(best);
}

function liveStep(dt) {
  t += dt * 1000 * pace;
  const time = Math.max(0, t), me = play.live('me', time), ball = play.live('ball', time);
  if (!kicked && t > (play.ents.ball.track[1]?.[0] ?? 0)) { kicked = true; thump(120, .35); if (players.gk && meters(play.live('gk', 0), play.live('ball', 0)) < 3) players.gk.kick = 1; if (!queued) say(''); }
  scanStep(dt, time, me, ball);
  const dir = bearing(me, play.live(play.presser, time)), rel = angleDiff(dir, yaw);
  const dist = meters(me, play.live(play.presser, time));
  press.style.opacity = Math.max(0, Math.min(.85, (11 - dist) / 10));
  if (dist < 22 && t - lastStep > 190) { lastStep = t; thump(70, Math.min(.5, 2.2 / dist), Math.sin(rel), .07); }
  if (t < lastStep) lastStep = t;
  if (!shouted && dist < 11) { shouted = true; shout('לוחצים!', rel); }
  if (t >= play.T) {
    if (queued) return decide(queued);
    if (!msg.dataset.arr) { msg.dataset.arr = 1; say('הכדור אצלך'); }
    if (t - play.T >= play.pressMs) return decide(null);
  } else delete msg.dataset.arr;
  aimStep();
}
function scanStep(dt, time, me, ball) {
  const others = play.home.concat(play.away).map(id => [id, play.live(id, time)]);
  if (t < play.T) scan.tick(yaw, me, ball, others, halfFov, dt * 1000);
  else scan.tick(yaw, me, bearingLock(me), others, halfFov, dt * 1000);
  log.push([t, yaw]);
}
// אחרי שהכדור הגיע הוא ברגליים, לכן כיוון הכדור נשאר הכיוון שממנו הגיע
const bearingLock = () => play.live('ball', 0);

function finish() {
  mode = 'done'; joyTo = 0; crowdLevel(.12, 1.2);
  const o = decided, good = o && o.id === sc.correctOptionId, out = o ? o.outcome : sc.timeoutOutcome;
  $('rTitle').textContent = o ? o.caption : T_[out.captionKey] || 'לא הפעם';
  $('why').textContent = o ? o.why : 'לקח לך יותר מדי זמן. תחליט לפני שהכדור מגיע.';
  const ms = decideAt - play.T;
  $('sTime').textContent = !o ? 'נגמר' : queued ? 'נגיעה ראשונה' : (ms / 1000 / pace).toFixed(1) + ' שנ׳';
  $('sScan').textContent = scan.count;
  const rt = right().target;
  $('seen').textContent = scan.saw(rt) ? `${name(rt)} היה במבט שלך לפני שהחלטת.` : `${name(rt)} היה פנוי, ולא הסתכלת לשם.`;
  $('solve').hidden = good;
  $('result').hidden = false; say('');
  startReplay(o, out, false);
}

function startReplay(o, out, solution) {
  mode = 'replay'; topView(true); resetBodies(); clearTags(); s = 0;
  players.me.g.visible = true; cone.visible = !solution;
  rep = { o, out, solution, t: 0, end: solution ? play.T : decideAt, hold: 0 };
  tag('me', 'אתה', 'me');
  const r = right().target;
  tag(r, name(r), solution || scan.saw(r) ? 'good' : 'miss');
  if (o && o.target !== r) tag(o.target, name(o.target));
  for (const k in rings) rings[k].visible = k === r;
  camFrom = { p: cam.position.clone(), q: cam.quaternion.clone(), k: reduced ? 1 : 0 };
}
let camFrom = null;

function topCamera(dt) {
  const v = sc.view || { top: 0, bottom: 1 }, cz = ((v.top + v.bottom) / 2 - .5) * L;
  const depth = (v.bottom - v.top) * L + 6, usable = 1 - Math.min(420, SW * .42) / SW;
  const tan = Math.tan(cam.fov * Math.PI / 360);
  const h = Math.max(depth / 2 / tan, (W + 6) / 2 / (tan * cam.aspect * usable));
  const shift = h * tan * cam.aspect * (1 - usable);       // הפאנל בצד ימין, אז המגרש זז שמאלה
  const pos = new THREE.Vector3(shift, h, cz), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  camFrom.k = Math.min(1, camFrom.k + dt / .9);
  const e = 1 - Math.pow(1 - camFrom.k, 4);
  cam.position.lerpVectors(camFrom.p, pos, e);
  cam.quaternion.slerpQuaternions(camFrom.q, q, e);
}

function drawAll(get, dt, flight = 0) {
  const b = get('ball');
  for (const id in players) pose(id, get(id), dt, b);
  const x = X(b), z = Z(b), moved = Math.hypot(x - ballMesh.position.x, z - ballMesh.position.z);
  ballMesh.position.set(x, (mode === 'replay' ? 3 : .13) + flight, z); ballMesh.rotation.x -= moved * 4; ballBlob.position.set(x, .02, z);
  for (const k in rings) if (rings[k].visible) { const p = players[k].g.position; rings[k].position.set(p.x, .03, p.z); }
}
// מסירה ארוכה עולה באוויר
function flight(out, ms) {
  const tr = out.tracks.ball; if (!tr) return 0;
  for (let i = 1; i < tr.length; i++) if (ms <= tr[i][0]) {
    const d = meters(tr[i - 1].slice(1), tr[i].slice(1)), k = (ms - tr[i - 1][0]) / (tr[i][0] - tr[i - 1][0]);
    return d > 22 ? Math.sin(Math.max(0, k) * Math.PI) * d * .1 : 0;
  }
  return 0;
}

const pv = new THREE.Vector3();
function placeTags() {
  for (const id in tagEls) {
    const g = players[id].g.position, top = mode === 'replay';
    pv.set(g.x, top ? 0 : 2.05, g.z).project(cam);
    const off = pv.z > 1 || Math.abs(pv.x) > 1.05, e = tagEls[id];
    e.style.visibility = off ? 'hidden' : 'visible';
    e.style.transform = `translate(${(pv.x + 1) / 2 * SW}px,${(1 - pv.y) / 2 * SH - (top ? 16 : 4)}px) translate(-50%,-100%)`;
  }
}

function step(dt) {
  if (!sc) return;
  if (mode === 'live') {
    if (keys.size) vel = (keys.has('ArrowRight') ? 1 : 0) * 3.4 - (keys.has('ArrowLeft') ? 1 : 0) * 3.4;
    if (!drag) { yaw += vel * dt; vel *= Math.exp(-dt * 7); }
    liveStep(dt);
  }
  if (mode === 'live') {
    const time = Math.max(0, t), me = play.live('me', time);
    drawAll(id => play.live(id, time), dt);
    eye(me);
  } else if (mode === 'after') {
    s += dt * 1000 * Math.max(pace, .8);
    const out = decided ? decided.outcome : sc.timeoutOutcome, get = id => play.after(id, decideAt, s, out, !decided);
    drawAll(get, dt, flight(out, s));
    const want = bearing(get('me'), get('ball'));
    if (meters(get('me'), get('ball')) > 1.5) yaw += angleDiff(want, yaw) * Math.min(1, dt * 7);
    pitch += (-.04 - pitch) * dt * 4;
    eye(get('me'));
    if (s > 450 && !msg.textContent) {
      say(decided ? decided.caption : T_[out.captionKey] || '', out.kind === 'neutral' ? '' : out.kind);
      if (out.kind === 'good') { joyTo = 1; crowdLevel(.75, .15); } else if (out.kind === 'bad') crowdLevel(.42, .2);
    }
    if (s > out.durationMs + 700) finish();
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
    else if (s < r.out.durationMs + 1400) { s += dt * 1000 * .8; drawAll(id => play.after(id, r.end, s, r.out, !r.o), dt, flight(r.out, s)); }
    cone.position.set(players.me.g.position.x, .05, players.me.g.position.z);
    topCamera(dt);
  } else if (mode === 'idle') {
    drawAll(id => play.live(id, 0), dt);
    const me = play.live('me', 0), base = bearing(me, play.live('ball', 0));
    yaw = base + .45 + (reduced ? 0 : Math.sin(performance.now() / 4200) * .25);
    eye(me);
  }
  joy += (joyTo - joy) * Math.min(1, dt * 3); stadium.update(performance.now() / 1000, reduced ? 0 : joy);
  sun.target.position.set(cam.position.x + Math.sin(yaw) * 20, 0, cam.position.z - Math.cos(yaw) * 20);
  sun.position.copy(sun.target.position).add(SUN);
  placeTags();
  renderer.render(scene, cam);
  quality(dt);
}
const SUN = new THREE.Vector3(-26, 48, 18);
// טלפון חלש: אם לא מספיקים 40 תמונות בשנייה, מורידים חדות ואז צל
let slow = 0, frames = 0, level = 0;
function quality(dt) {
  if (++frames < 40 || document.hidden) return;
  slow = slow * .95 + dt * .05;
  if (slow > .026 && level < 3) { level++; frames = 0; slow = 0; if (level === 3) sun.shadow.mapSize.set(1024, 1024), sun.shadow.map?.dispose(), sun.shadow.map = null; else { renderer.setPixelRatio(level === 1 ? Math.min(devicePixelRatio, 1.5) : 1); layout(); } }
}
function eye(me) {
  cam.position.set(X(me), EYE, Z(me)); cam.rotation.set(pitch, -yaw, 0);
}

/* ---------- קלט ---------- */
let drag = null; const keys = new Set();
const gl = $('gl');
gl.addEventListener('pointerdown', e => {
  const [x, y] = toStage(e); vel = 0; drag = { id: e.pointerId, x, y, x0: x, y0: y, at: performance.now(), last: performance.now(), far: 0 };
  try { gl.setPointerCapture(e.pointerId); } catch {}
});
gl.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const [x, y] = toStage(e), now = performance.now(), dx = x - drag.x, k = 3.8 / Math.min(SW, 900);
  drag.far = Math.max(drag.far, Math.hypot(x - drag.x0, y - drag.y0));
  if (mode === 'live') {               // התמונה הולכת עם האצבע (בקשה של אייל אחרי ניסיון באייפון)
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
$('go').onclick = $('again').onclick = begin;
$('replay').onclick = () => startReplay(decided, decided ? decided.outcome : sc.timeoutOutcome, false);
$('solve').onclick = () => { $('rTitle').textContent = 'הפתרון: ' + name(right().target); $('why').textContent = T_[right().explainKey] || ''; startReplay(right(), right().outcome, true); };

/* ---------- טעינה ---------- */
async function load() {
  layout(); rotate.hidden = !turned;
  const id = (new URLSearchParams(location.search).get('s') || 'cb-01').replace(/[^\w-]/g, '');
  const get = async p => { const r = await fetch(p); if (!r.ok) throw new Error(p); return r.json(); };
  const [a, b] = await Promise.all([get(`../../content/scenarios/${id}.json`), get('../../content/i18n/he.json'), loadPlayers(), document.fonts.load('400 42px "Secular One"').catch(() => {})]);
  if (a.type !== 'decision') throw new Error('only decision scenarios');
  T_ = b; play = new Play(a);
  stadium = buildStadium(scene, renderer, crowdAtlas(renderer));
  const NUM = { gk: 1, rb: 2, lb: 3, cb2: 5, me: 4, dm: 6, cm1: 8, cm2: 10 }; let away = 2;
  a.entities.filter(e => e.id !== 'ball').forEach((e, i) => {
    const p = players[e.id] = new Player(e.team, i, NUM[e.id] || (e.team === 'away' ? [2, 9, 11, 6, 7, 17, 8, 10, 4, 3, 5, 14][away++ % 12] : 12 + i));
    scene.add(p.g);
    const d = discs[e.id] = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: DISC[e.team], toneMapped: false })); d.rotation.x = -Math.PI / 2; d.visible = false; scene.add(d);
    if (e.team === 'home' || e.team === 'gk') rings[e.id] = ring(.85, 0xffd23f);
  });
  players.me.g.visible = false; sc = a;
  $('title').textContent = b[id + '.title']; $('intro').textContent = b[id + '.intro']; $('go').disabled = false;
}
let prev = performance.now();
renderer.setAnimationLoop(() => { const n = performance.now(); step(Math.min(.05, (n - prev) / 1000)); prev = n; });
load().catch(err => { console.error(err); $('title').textContent = 'התרחיש לא נטען'; $('intro').textContent = 'תבדוק את החיבור ותרענן את העמוד.'; $('how').textContent = ''; });

// לבדיקות אוטומטיות
window.__p = { get mode() { return mode; }, get t() { return t; }, get yaw() { return yaw; }, set yaw(v) { yaw = v; }, get scan() { return scan; }, info: renderer.info, get crowd() { return stadium.count; }, get level() { return level; }, get queued() { return queued; }, get out() { return decided && decided.outcome.state; },
  screen(id) { pv.set(players[id].g.position.x, 1, players[id].g.position.z).project(cam); return { x: (pv.x + 1) / 2 * SW, y: (1 - pv.y) / 2 * SH, front: pv.z < 1 }; },
  toward(id) { return bearing(play.live('me', Math.max(0, t)), play.live(id, Math.max(0, t))); } };
