import * as THREE from './lib/three-lite.min.js';
import { W, L } from './logic.js?v=24';
import { CROWD_COLS } from './players.js?v=24';

const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
function tex(c, renderer) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; }

// מסלול סביב המגרש: מלבן עם פינות מעוגלות. מחזיר נקודות עם כיוון החוצה ואורך מצטבר
function ringPath(hx, hz, r) {
  const pts = [], add = (x, z, nx, nz) => pts.push({ x, z, nx, nz });
  const line = (x0, z0, x1, z1, nx, nz) => { for (let i = 0; i < 16; i++) add(x0 + (x1 - x0) * i / 16, z0 + (z1 - z0) * i / 16, nx, nz); };
  const arc = (cx, cz, a0) => { for (let i = 0; i < 12; i++) { const a = a0 + i / 12 * Math.PI / 2; add(cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.cos(a), Math.sin(a)); } };
  line(hx, -(hz - r), hx, hz - r, 1, 0); arc(hx - r, hz - r, 0);
  line(hx - r, hz, -(hx - r), hz, 0, 1); arc(-(hx - r), hz - r, Math.PI / 2);
  line(-hx, hz - r, -hx, -(hz - r), -1, 0); arc(-(hx - r), -(hz - r), Math.PI);
  line(-(hx - r), -hz, hx - r, -hz, 0, -1); arc(hx - r, -(hz - r), Math.PI * 1.5);
  pts.push({ ...pts[0] }); let s = 0;
  pts.forEach((p, i) => { if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); p.s = s; });
  return pts;
}
// רצועה בין שתי נקודות בחתך (מרחק החוצה, גובה) לאורך המסלול
function ribbon(path, [d0, y0], [d1, y1], uLen = 1) {
  const pos = [], uv = [], idx = [];
  path.forEach((p, i) => {
    pos.push(p.x + p.nx * d0, y0, p.z + p.nz * d0, p.x + p.nx * d1, y1, p.z + p.nz * d1);
    uv.push(p.s / uLen, 0, p.s / uLen, 1);
    if (i) { const a = i * 2 - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

// רעש חלק שחוזר על עצמו, וטקסטורה של עלי דשא: שורשים כהים, קצוות בהירים
function noiseTex() {
  const c = canvas(128, 128, g => { const d = g.createImageData(128, 128); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.random() * 256; d.data[i + 1] = Math.random() * 256; d.data[i + 2] = Math.random() * 256; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// הדשא והקווים מחושבים לכל פיקסל ולא מצוירים בתמונה, לכן הם חדים מכל מרחק
const GRASS = `
  vec2 fp = fwidth(vP) + 1e-4, q = abs(vP); float e = ${(L / 2).toFixed(1)} - q.y;
  vec3 n1 = texture2D(uNoise, vP/900.).rgb, n2 = texture2D(uNoise, vP.yx/210. + .37).rgb, n3 = texture2D(uNoise, vP/47. + .11).rgb;
  float dist = length(vViewPosition), near = 1. - smoothstep(9., 42., dist);
  vec3 pA = texture2D(uTurf, vP/uTile).rgb, pB = texture2D(uTurf, mat2(.76,.65,-.65,.76)*vP/(uTile*1.43) + .31).rgb;
  vec3 photo = mix(pA, pB, .25 + .5*smoothstep(.35, .65, n3.b));
  float g1 = dot(photo, vec3(.35,.55,.1)), g2 = dot(pB, vec3(.35,.55,.1));
  // פסי כיסוח: העלים שוכבים פעם לכאן ופעם לשם, ולכן הפס מתבהר או מתכהה לפי הכיוון שממנו מסתכלים
  float sy = (vP.y + ${(L / 2).toFixed(1)})/5.25 + (n3.r - .5)*.022, st = abs(fract(sy*.5) - .5)*2. - .5, sw = max(.035, fp.y/5.25);
  float lean = smoothstep(-sw, sw, st)*2. - 1.;
  float cx = abs(fract((vP.x + ${(W / 2).toFixed(1)})/17.) - .5)*2. - .5, cw = max(.03, fp.x/8.5); lean *= mix(1., smoothstep(-cw, cw, cx)*2. - 1., uCheck);
  vec3 toCam = normalize(cameraPosition - vec3(vP.x, 0., vP.y));
  float stripe = lean*(.12 + .045*toCam.z);
  float blade = mix(.5, clamp(g1*3.6, 0., 1.), near);
  vec3 real = pow(photo/vec3(.076,.116,.029), vec3(.72));
  vec3 grass = mix(vec3(.042,.092,.019), vec3(.064,.114,.026), clamp(n2.g*.55 + n3.g*.45, 0., 1.))*mix(vec3(1.), real, .4 + .6*near)*(1. + stripe)*(.92 + (n2.r*.55 + n1.r*.45)*.2)*uTone;
  // שחיקה ליד השערים, בנקודות הפנדל ובאמצע
  float worn = max(max(exp(-dot(vec2(q.x*.24, max(0., e - .6)*.42), vec2(q.x*.24, max(0., e - .6)*.42))), exp(-pow(length(vec2(q.x, e - 11.))*.9, 2.))*.8), exp(-dot(vP, vP)*.12)*.55);
  worn = max(worn, smoothstep(.56, .72, texture2D(uNoise, vP/1500. + .2).g*.6 + n1.b*.4)*uPatches*1.15);
  worn *= smoothstep(.3, .8, n3.b*.6 + g2*2.6);
  grass = mix(grass, vec3(.125,.112,.045)*(.65 + blade*.7), worn*.5);
  // קווים: x קווי אורך, y קווי רוחב
  float hw = .06, ln = 0.;
  #define COV(d, w, f) (clamp(.5 + (max(w, .42*(f)) - (d))/(f), 0., 1.) - clamp(.5 - (max(w, .42*(f)) + (d))/(f), 0., 1.))
  #define SEG(d, f, inside) ln = max(ln, COV(abs(d), hw, f)*step(0., inside))
  SEG(q.x - ${(W / 2).toFixed(1)}, fp.x, e + hw); SEG(e, fp.y, ${(W / 2).toFixed(1)} + hw - q.x); SEG(vP.y, fp.y, ${(W / 2).toFixed(1)} - q.x);
  SEG(q.x - 20.16, fp.x, min(16.5 + hw - e, e)); SEG(e - 16.5, fp.y, 20.16 + hw - q.x);
  SEG(q.x - 9.16, fp.x, min(5.5 + hw - e, e)); SEG(e - 5.5, fp.y, 9.16 + hw - q.x);
  float r0 = length(vP), rD = length(vec2(q.x, e - 11.)), rC = length(vec2(${(W / 2).toFixed(1)} - q.x, e));
  #define FR(c, r) max(1e-4, dot(abs(c)/max(r, .01), fp))
  SEG(r0 - 9.15, FR(vP, r0), 1.); SEG(rD - 9.15, FR(vec2(q.x, e - 11.), rD), e - 16.5); SEG(rC - 1., FR(vec2(${(W / 2).toFixed(1)} - q.x, e), rC), min(${(W / 2).toFixed(1)} - q.x, e));
  ln = max(ln, max(COV(r0, .16, max(fp.x, fp.y)), COV(rD, .13, max(fp.x, fp.y))));
  grass = mix(grass, vec3(.62,.64,.58)*(.72 + blade*.5), ln*(.9 - worn*.35));
  grass *= 1.08 - .3*smoothstep(.45, 1.35, length(vP/vec2(${(W / 2 + 6).toFixed(1)}, ${(L / 2 + 6).toFixed(1)})));
  diffuseColor.rgb = grass;`;
const TILE = .95;
function pitch(scene, turf, club) {
  const M = 9, mat = new THREE.MeshLambertMaterial({ color: 0xffffff }), noise = noiseTex(); mat.userData.blades = turf;
  mat.onBeforeCompile = s => {
    s.uniforms.uNoise = { value: noise }; s.uniforms.uTurf = { value: turf }; s.uniforms.uTile = { value: TILE };
    s.uniforms.uTone = { value: new THREE.Vector3(...club.grass.tone) }; s.uniforms.uPatches = { value: club.grass.patches }; s.uniforms.uCheck = { value: club.grass.check };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = vec2(position.x, -position.y);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise,uTurf; uniform float uTile,uPatches,uCheck; uniform vec3 uTone; varying vec2 vP;').replace('#include <map_fragment>', GRASS);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W + 2 * M, L + 2 * M), mat); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(260, 300), new THREE.MeshLambertMaterial({ color: club.around })); track.rotation.x = -Math.PI / 2; track.position.y = -.05; scene.add(track);
}
// מגע עם הדשא: כתם רך מתחת לכל שחקן, וצללים חלשים מעוד שלושה עמודי תאורה. הכול בציור אחד
export function groundShadows(scene, max = 26) {
  const geo = new THREE.InstancedBufferGeometry(), at = new THREE.InstancedBufferAttribute(new Float32Array(max * 12), 4); at.setUsage(THREE.DynamicDrawUsage);
  geo.setIndex([0, 1, 2, 2, 1, 3]); geo.setAttribute('position', new THREE.Float32BufferAttribute([-2.4, 0, 2.4, 2.4, 0, 2.4, -2.4, 0, -2.4, 2.4, 0, -2.4], 3)); geo.setAttribute('aAt', at); geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'attribute vec4 aAt; varying vec2 vQ; varying float vF; void main(){ vQ = position.xz; vF = aAt.w; gl_Position = projectionMatrix*viewMatrix*vec4(position.x*aAt.z + aAt.x, .018, position.z*aAt.z + aAt.y, 1.); }',
    fragmentShader: `varying vec2 vQ; varying float vF;
      float leg(vec2 d){ float t = dot(vQ, d), k = clamp(t/2.2, 0., 1.), w = .15 + .17*k, a = dot(vQ, vec2(-d.y, d.x))/w; return exp(-a*a)*smoothstep(-.12, .1, t)*(1. - smoothstep(.55, 1., k))*(1. - .5*k); }
      void main(){ if (vF > 0.) { float r = dot(vQ, vQ); gl_FragColor = vec4(.003,.009,.003, vF*exp(-r*1.5)*(1. - smoothstep(3., 5.7, r))); return; }   // מתחת לכל נעל, נעלם כשהרגל עולה
        float a = .36*exp(-dot(vQ, vQ)*7.) + .17*(leg(vec2(-.82,.57)) + leg(vec2(.5,.87)) + leg(vec2(-.6,-.8))); gl_FragColor = vec4(.004,.012,.004, min(a, .62)); }` });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = -1; scene.add(m);
  // [x, z, גודל] לשחקן, [x, z, גודל, חוזק] לנעל
  return { mesh: m, set(list) { let n = 0; for (const p of list) if (n < max * 3) at.setXYZW(n++, p[0], p[1], p[2], p[3] || 0); geo.instanceCount = n; at.needsUpdate = true; } };
}

// הרשת מתנפחת איפה שהכדור פוגע
let bulge = null;
function shake(x, y) { if (bulge) { bulge.t = 0; bulge.x = -x; bulge.y = y - 1.25; } }
function ripple(now) {
  if (!bulge || bulge.t === null) return; const dt = Math.min(.1, now - (bulge.last ?? now)); bulge.last = now; bulge.t += dt; const e = bulge.t > 1.6 ? 0 : Math.exp(-bulge.t * 2.6) * (.75 + .25 * Math.cos(bulge.t * 17)) * Math.min(1, bulge.t / .05), a = bulge.geo.attributes.position;
  for (let i = 0; i < a.count; i++) { const d = (a.getX(i) - bulge.x) ** 2 + (a.getY(i) - bulge.y) ** 2; a.setZ(i, .55 * e * Math.exp(-d / .9)); }
  a.needsUpdate = true; if (!e) { bulge.t = null; bulge.last = undefined; }
}
function goals(scene) {
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x333333 });
  const net = (w, h, a = 1, b = 1) => { const t = new THREE.CanvasTexture(canvas(64, 64, g => { g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 4; g.strokeRect(0, 0, 64, 64); })); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / .16, h / .16); t.anisotropy = 8; return new THREE.Mesh(new THREE.PlaneGeometry(w, h, a, b), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xcfd6dc })); };
  for (const s of [-1, 1]) {
    const g = new THREE.Group(), D = 2;
    const bar = (a, b, r = .06) => { const v = new THREE.Vector3().subVectors(b, a), c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, v.length(), 10), white); c.position.copy(a).addScaledVector(v, .5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); c.castShadow = r > .05; g.add(c); };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    bar(V(-3.72, 0, 0), V(-3.72, 2.5, 0)); bar(V(3.72, 0, 0), V(3.72, 2.5, 0)); bar(V(-3.78, 2.5, 0), V(3.78, 2.5, 0));
    for (const x of [-3.72, 3.72]) { bar(V(x, 2.5, 0), V(x, 2.5, D), .025); bar(V(x, 0, D), V(x, 2.5, D), .03); const n = net(D, 2.5); n.position.set(x, 1.25, D / 2); n.rotation.y = Math.PI / 2; g.add(n); }
    const back = net(7.44, 2.5, s < 0 ? 30 : 1, s < 0 ? 10 : 1); if (s < 0) bulge = { geo: back.geometry, t: null }; back.position.set(0, 1.25, D); const top = net(7.44, D); top.position.set(0, 2.5, D / 2); top.rotation.x = Math.PI / 2; g.add(back, top);
    g.position.z = s * L / 2; if (s < 0) g.rotation.y = Math.PI; scene.add(g);
  }
  const flag = new THREE.MeshLambertMaterial({ color: 0xffd23f, side: THREE.DoubleSide });
  for (const x of [-W / 2, W / 2]) for (const z of [-L / 2, L / 2]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 1.5, 6), white); p.position.set(x, .75, z);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(.4, .28), flag); f.position.set(x + .2, 1.36, z); scene.add(p, f);
  }
}

export function buildStadium(scene, renderer, crowdTex, turf, club) {
  scene.background = tex(canvas(4, 512, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h), day = club.trees ? .32 : 1; club.sky.forEach((c, i) => q.addColorStop([0, .6, 1][i] * day, c)); g.fillStyle = q; g.fillRect(0, 0, w, h); }), renderer);
  pitch(scene, turf, club); goals(scene);
  const path = ringPath(W / 2 + 8, L / 2 + 8.5, 13), len = path.at(-1).s;
  const mesh = (a, b, mat, u, part = path) => { const m = new THREE.Mesh(ribbon(part, a, b, u), mat); scene.add(m); return m; };
  const lam = (c, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e, side: THREE.DoubleSide });
  const parts = club.on.map(([a, b]) => path.slice(a, b + 1)), hex = c => '#' + c.toString(16).padStart(6, '0'), dark = '#' + new THREE.Color(club.kit.d === 0xf2efe6 ? club.kit.c : club.kit.d).multiplyScalar(.32).getHexString();
  const seat = tex(canvas(64, 64, g => { g.fillStyle = '#2c343b'; g.fillRect(0, 0, 64, 64); g.fillStyle = dark; g.fillRect(8, 16, 48, 30); }), renderer);
  seat.wrapS = seat.wrapT = THREE.RepeatWrapping;
  const conc = lam(0x59636b), wall = lam(0x2a3238);
  for (const part of parts) club.tiers.forEach(([a, b, rows], i) => {
    const t = seat.clone(); t.repeat.set(1, rows); mesh(a, b, new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }), .62, part);
    if (!i) mesh([a[0] - .2, 0], a, conc, 1, part);
    const up = club.tiers[i + 1]; mesh(b, up ? [b[0] + .3, b[1] + 1.4] : [b[0] + .4, b[1] + (club.roof ? 0 : 1.1)], wall, 1, part);
    if (!up && !club.roof) mesh([b[0] + .4, b[1] + 1.1], [b[0] + .5, 0], wall, 1, part);
    if (part.length < 100) for (const p of [part[0], part.at(-1)]) {              // קיר בקצה של יציע שלא מקיף את המגרש
      const v = [[a[0] - .2, 0], a, b, [b[0] + .4, b[1] + 1.1], [b[0] + .5, 0]].map(([d, y]) => [p.x + p.nx * d, y, p.z + p.nz * d]), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 0, 3, 4].flatMap(k => v[k]), 3)); g.computeVertexNormals(); scene.add(new THREE.Mesh(g, conc));
    }
  });
  if (club.roof) {                                                                 // [מרחק הקיר האחורי, מאיזה גובה, גובה הגג, כמה הוא נכנס פנימה]
    const [d, y, top, lip] = club.roof, edge = top - (d + 2 - lip) * .11;
    mesh([d, y], [d + 1, top], lam(0x1c242c)); mesh([d + 2, top], [lip, edge], lam(0x2f3942, 0x0b0e12)); mesh([lip, edge], [lip, edge + 1.2], lam(0xc8d2d8, 0x30363c));
  }
  if (club.trees) {
    const [c1, c2, d, high] = club.trees, t = tex(canvas(2048, 256, (g, w, h) => {
      const leaf = (x, y, r, c, l) => { g.fillStyle = '#' + new THREE.Color(c).multiplyScalar(l).getHexString(); for (const o of [0, -w, w]) { g.beginPath(); g.ellipse(x + o, y, r, r * .8, 0, 0, 7); g.fill(); } };
      for (const [c, base, n] of [[c2, .5, 46], [c1, .66, 60]]) {                  // כל עץ מהרבה כתמים קטנים, בהירים למעלה וכהים למטה
        g.fillStyle = '#' + new THREE.Color(c).multiplyScalar(.5).getHexString(); g.fillRect(0, h * (base + .08), w, h);
        for (let i = 0; i < n; i++) { const x = Math.random() * w, big = 22 + Math.random() * 34, y = h * base + 26 - big * .7; for (let k = 0; k < 90; k++) { const a = Math.random() * 6.283, q = Math.sqrt(Math.random()), v = Math.sin(a) * q; leaf(x + Math.cos(a) * q * big * .8, y + v * big, 3 + Math.random() * 6, c, .62 - v * .4 + Math.random() * .3); } }
      }
    }), renderer);
    t.wrapS = THREE.RepeatWrapping; mesh([d, -1], [d, high], new THREE.MeshBasicMaterial({ map: t, alphaTest: .5, side: THREE.DoubleSide }), 90);
  }
  if (club.fence) {
    const t = tex(canvas(512, 64, g => { g.strokeStyle = 'rgba(222,226,216,.75)'; g.lineWidth = 2; for (let x = -64; x < 512; x += 16) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 64, 0); g.moveTo(x + 64, 64); g.lineTo(x, 0); g.stroke(); } g.fillStyle = '#dfe2d8'; g.fillRect(0, 0, 512, 5); for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 5, 64);
      g.fillStyle = hex(club.kit.d); g.fillRect(150, 14, 200, 44); g.fillStyle = '#f2efe6'; g.font = '400 34px "Secular One",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PRESSURE', 250, 38); }), renderer);
    t.wrapS = THREE.RepeatWrapping; mesh([-1.6, 0], [-1.6, 1.25], new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, color: 0xd8d8cc }), 10);
  }
  if (club.house) {                                                                // המועדון: בית קטן מאחורי הפינה
    const box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(c)); m.position.set(x, y, z); scene.add(m); };
    box(15, 3.6, 7, 0xe6ddc8, 27, 1.8, -70); box(16, .5, 8, 0xa4553a, 27, 3.85, -70); for (const x of [22, 27, 32]) box(2, 1.4, .1, 0x35505c, x, 2, -66.45);
  }

  // שלטים סביב המגרש
  const ads = tex(canvas(2048, 64, (g, w) => {
    const items = [['PRESSURE', '#1D4535', '#FFD23F'], ['לראות. להחליט. למסור.', '#0d1b17', '#F2EFE6'], ['PRESSURE', '#10231c', '#F2EFE6'], ['חמש דקות ביום', '#1D4535', '#F2EFE6']];
    items.forEach(([t, b, f], i) => { g.fillStyle = b; g.fillRect(i * w / 4, 0, w / 4, 64); g.fillStyle = f; g.font = '400 42px "Secular One",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = i % 2 ? 'rtl' : 'ltr'; g.fillText(t, (i + .5) * w / 4, 34); });
  }), renderer); ads.wrapS = THREE.RepeatWrapping;
  const led = () => new THREE.MeshBasicMaterial({ map: ads, color: 0xb0b8b4, side: THREE.DoubleSide });
  if (club.ads) mesh([-2.6, .05], [-2.6, .95], led(), len / Math.round(len / 32));
  if (club.tiers.length > 1) for (const [, b] of club.tiers.slice(0, -1)) mesh([b[0] + .3, b[1] + 1.4], [b[0] + .3, b[1] + 2.8], led(), len / Math.round(len / 44));

  // תאורה על שפת הגג
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), glowT = tex(canvas(128, 128, g => { const q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,.9)'); q.addColorStop(.15, 'rgba(225,236,255,.35)'); q.addColorStop(1, 'rgba(200,220,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }), renderer);
  const glow = new THREE.SpriteMaterial({ map: glowT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const lampAt = (x, y, z, w, h, size) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, .3), lamp); b.position.set(x, y, z); b.lookAt(0, 12, 0); scene.add(b); const s = new THREE.Sprite(glow); s.position.copy(b.position); s.scale.setScalar(size); scene.add(s); };
  if (club.roof) { const [d, , top, lip] = club.roof, y = top - (d + 2 - lip) * .11 - .2; for (let i = 2; i < path.length - 1; i += 4) { const p = path[i]; lampAt(p.x + p.nx * (lip - .2), y, p.z + p.nz * (lip - .2), 2.6, .5, 9); } }
  if (club.towers) for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.25, .45, 24, 8), lam(0x3a444c)); m.position.set(x * (W / 2 + 12), 12, z * (L / 2 + 12)); scene.add(m);
    for (const y of [23.2, 24.6, 26]) lampAt(x * (W / 2 + 12), y, z * (L / 2 + 12), 5, .8, y === 24.6 ? 20 : 8);
  }

  // הקהל: דמות אחת לכל כיסא, מצוירת בבת אחת
  const at = s => { let i = 1; while (path[i].s < s) i++; const a = path[i - 1], b = path[i], k = (s - a.s) / (b.s - a.s); return [a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, a.nx + (b.nx - a.nx) * k, a.nz + (b.nz - a.nz) * k, Math.hypot(b.nx - a.nx, b.nz - a.nz) / (b.s - a.s)]; };
  const off = [], dir = [], cell = [], fan = [];
  for (const part of parts) for (const [tier, [a, b, rows]] of club.tiers.entries()) for (let r = 0; r < rows; r++) {
    const d = a[0] + (b[0] - a[0]) * (r + .35) / rows, y = a[1] + (b[1] - a[1]) * (r + .35) / rows;
    for (let s = part[0].s + .3, step; s < part.at(-1).s - .3; s += step) {
      const [x, z, nx, nz, bend] = at(s); step = .66 / (1 + bend * d);  // בפינות השורה ארוכה יותר, אז יש יותר כיסאות
      if (s % 26 < 1.3 / (1 + bend * d) || Math.random() > club.fill) continue; // מעברים וכיסאות ריקים
      const away = club.on.length === 1 && z < -30 && x < -10, show = club.mosaic && tier === 1, v = Math.random();     // פינת האורחים
      off.push(x + nx * d, y + (Math.random() - .5) * .12, z + nz * d); dir.push(nx, nz);
      cell.push(away ? 10 + Math.random() * 6 | 0 : Math.random() * 10 | 0, Math.random());
      fan.push(show ? 1 + (Math.floor(s / 10) + Math.floor(r / 5)) % 2 : away ? 3 : v > .62 ? 0 : v < .36 ? 1 : 2);   // 0 בגדים רגילים, 1 ו־2 בצבעי הקבוצה, 3 האורחים
    }
  }
  const geo = new THREE.InstancedBufferGeometry(); geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3));
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 3)); geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(dir), 2)); geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cell), 2));
  geo.setAttribute('aFan', new THREE.InstancedBufferAttribute(new Float32Array(fan), 1)); geo.instanceCount = cell.length / 2;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: crowdTex }, uT: { value: 0 }, uJoy: { value: 0 }, uC: { value: new THREE.Color(club.kit.c) }, uD: { value: new THREE.Color(club.kit.d) }, uHaze: { value: new THREE.Color(club.haze) }, uLum: { value: club.lum } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aOff; attribute vec2 aDir,aCell; attribute float aFan; uniform float uT,uJoy,uLum; varying vec2 vUv; varying float vL,vH,vF; varying vec3 vT;
      void main(){ float up = step(aCell.y, uJoy*.85+.03); float bob = up*abs(sin(uT*6.+aCell.y*40.))*.22 + sin(uT*1.3+aCell.y*60.)*.02;
      vec3 r = vec3(aDir.y,0.,-aDir.x); vec3 p = aOff + r*position.x*.98 + vec3(0.,position.y*1.5-.12+bob,0.);
      vUv = vec2((aCell.x+position.x+.5)/${CROWD_COLS}.,(up+position.y)*.5); vL = (.27+fract(aCell.y*17.)*.3)*(.62+.38*smoothstep(1.,9.,p.y))*(.45+.55*position.y)*uLum; vF = aFan; vT = vec3(fract(aCell.y*31.), fract(aCell.y*53.), fract(aCell.y*71.));
      vec4 mv = viewMatrix*vec4(p,1.); vH = smoothstep(20.,120.,length(mv.xyz))*.34; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uC,uD,uHaze; varying vec2 vUv; varying float vL,vH,vF; varying vec3 vT;
      void main(){ vec4 c = texture2D(uMap,vUv); if(c.a<.28) discard; vec3 k = c.rgb/max(c.a,.28); float hi = max(k.r, max(k.g, k.b)), lo = min(k.r, min(k.g, k.b)), pale = smoothstep(.35, .6, hi)*(1. - smoothstep(.1, .3, hi - lo)), shirt = max(pale, step(.035, hi)*step(k.r*1.25, max(k.g, k.b)));
      if (vF > 2.5) k = mix(k, vec3(.82,.17,.03)*hi*1.3, step(max(k.g, k.b)*4., k.r)*step(.1, hi)); else if (vF > .5) k = mix(k, (vF > 1.5 ? uD : uC)*mix(clamp(hi*2.2, .35, .9), hi, pale), shirt); else k *= mix(vec3(1.), mix(vec3(.3,.36,.5), vec3(.95,.86,.72), vT.y)*(.5 + .6*vT.z), smoothstep(.35, .6, hi)*(1. - smoothstep(.1, .3, hi - lo))*step(.35, vT.x)); gl_FragColor = vec4(mix(k*vL, uHaze, vH),1.);
      #include <colorspace_fragment>
      }`
  });
  const crowd = new THREE.Mesh(geo, mat); crowd.frustumCulled = false; scene.add(crowd);
  // מכשיר חלש: מרמה 3 בלי חידוד מרחק, שהוא החלק היקר בציור הדשא, וברמה 5 גם בלי קהל
  let flat = false;
  const plain = level => {
    crowd.visible = level < 5;
    if (flat === level > 2) return;
    flat = level > 2;
    scene.traverse(o => { for (const m of [o.material].flat()) for (const t of [m?.map, m?.userData.blades]) if (t && (t.anisotropy > 1 || t.userData.sharp)) { t.userData.sharp ??= t.anisotropy; t.anisotropy = flat ? 1 : t.userData.sharp; t.needsUpdate = true; } });
  };
  return { plain, count: geo.instanceCount, net: shake, update(t, joy) { ripple(t); mat.uniforms.uT.value = t; mat.uniforms.uJoy.value = joy; } };
}

// תחושת משחק: דשא שניתז מתחת לרגל, ושובל דק אחרי כדור מהיר
export function effects(scene) {
  const N = 36, at = new Float32Array(N * 3).fill(-5), tri = new Float32Array(N * 9).fill(-5), v = Array.from({ length: N }, () => [0, 0, 0]), geo = new THREE.BufferGeometry(), slot = new THREE.BufferAttribute(tri, 3); let next = 0;
  geo.setAttribute('position', slot);
  const grass = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x4f8636, side: THREE.DoubleSide })); grass.frustumCulled = false;
  const cone = new THREE.ConeGeometry(.1, 1, 10, 1, true); cone.translate(0, .5, 0);
  const trail = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); trail.visible = false;
  scene.add(grass, trail); const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), old = new THREE.Vector3();
  return {
    clear() { at.fill(-5); tri.fill(-5); slot.needsUpdate = true; trail.visible = false; },
    // a = לאן הכדור יצא, power = כמה חזק
    burst(x, z, a, power) { for (let i = 0; i < 5 + 7 * power; i++) { const j = next++ % N, w = a + (Math.random() - .5) * 1.5, q = (1 + Math.random() * 2) * power; at.set([x, .04, z], j * 3); v[j] = [Math.sin(w) * q, 1 + Math.random() * 2 * power, -Math.cos(w) * q]; } },
    update(ball, dt, on) {
      let live = false;
      for (let j = 0; j < N; j++) if (at[j * 3 + 1] > -4) { live = true; v[j][1] -= 9.8 * dt; for (let i = 0; i < 3; i++) at[j * 3 + i] += v[j][i] * dt; if (at[j * 3 + 1] < 0) at[j * 3 + 1] = -5; }
      if (live) { for (let j = 0; j < N; j++) for (let k = 0; k < 3; k++) { const a = j + k * 2.1, i = j * 3, o = (j * 3 + k) * 3; tri[o] = at[i] + Math.sin(a) * .045; tri[o + 1] = at[i + 1] + (k === 2 ? .09 : 0); tri[o + 2] = at[i + 2] + Math.cos(a) * .045; } slot.needsUpdate = true; }
      dir.copy(old).sub(ball); old.copy(ball); const m = dir.length(), sp = dt > 0 ? m / dt : 0, k = on && m < 2.5 ? Math.min(1, Math.max(0, (sp - 12) / 12)) : 0;
      trail.visible = k > .02; if (trail.visible) { trail.position.copy(ball); trail.quaternion.setFromUnitVectors(up, dir.divideScalar(m)); trail.scale.set(1, .5 + k * 1.7, 1); trail.material.opacity = .1 + k * .26; }
    }
  };
}
