import * as THREE from './lib/three.min.js';
import { W, L } from './logic.js?v=12';
import { CROWD_COLS } from './players.js?v=12';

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

function pitch(scene, renderer) {
  const M = 9, S = 16;
  const map = tex(canvas((W + 2 * M) * S, (L + 2 * M) * S, (g, w, h) => {
    g.fillStyle = '#2c5f2a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 20; i++) { g.fillStyle = i % 2 ? '#2c5f2a' : '#366d31'; g.fillRect(0, (M + i * L / 20) * S, w, L / 20 * S + 1); }
    for (let i = 0; i < 900; i++) { const r = 20 + Math.random() * 70, x = Math.random() * w, y = Math.random() * h, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, Math.random() < .5 ? 'rgba(15,50,15,.07)' : 'rgba(170,190,90,.06)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.translate(M * S, M * S); g.scale(S, S); g.strokeStyle = g.fillStyle = 'rgba(248,248,240,.93)'; g.lineWidth = .13;
    g.strokeRect(0, 0, W, L); g.beginPath(); g.moveTo(0, L / 2); g.lineTo(W, L / 2); g.stroke();
    g.beginPath(); g.arc(W / 2, L / 2, 9.15, 0, 7); g.stroke(); g.beginPath(); g.arc(W / 2, L / 2, .2, 0, 7); g.fill();
    for (const s of [0, 1]) {
      g.save(); if (s) { g.translate(W, L); g.rotate(Math.PI); }
      g.strokeRect(W / 2 - 20.16, 0, 40.32, 16.5); g.strokeRect(W / 2 - 9.16, 0, 18.32, 5.5);
      g.beginPath(); g.arc(W / 2, 11, .2, 0, 7); g.fill(); g.beginPath(); g.arc(W / 2, 11, 9.15, .643, Math.PI - .643); g.stroke();
      for (const c of [0, W]) { g.beginPath(); g.arc(c, 0, 1, c ? Math.PI / 2 : 0, c ? Math.PI : Math.PI / 2); g.stroke(); }
      g.restore();
    }
  }), renderer);
  // עלי דשא מקרוב, נעלמים עם המרחק
  const blades = new THREE.CanvasTexture(canvas(512, 512, g => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26000; i++) { const v = 70 + Math.random() * 130 | 0, x = Math.random() * 512, y = Math.random() * 512, a = Math.random() * 6.3, l = 3 + Math.random() * 7; g.strokeStyle = `rgba(${v},${v},${v},.55)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  }));
  blades.wrapS = blades.wrapT = THREE.RepeatWrapping; blades.anisotropy = 8;
  const mat = new THREE.MeshLambertMaterial({ map }); mat.userData.blades = blades;
  mat.onBeforeCompile = s => {
    s.uniforms.uBlades = { value: blades };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uBlades;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      float gb = texture2D(uBlades, vMapUv*vec2(${((W + 2 * M) / 1.6).toFixed(1)},${((L + 2 * M) / 1.6).toFixed(1)})).r;
      float gb2 = texture2D(uBlades, vMapUv*vec2(11.,16.)).r;
      diffuseColor.rgb *= mix(1., .35+gb*1.3, 1.-smoothstep(4.,30.,length(vViewPosition))) * (.9+gb2*.2);`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W + 2 * M, L + 2 * M), mat); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(260, 300), new THREE.MeshLambertMaterial({ color: 0x23282c })); track.rotation.x = -Math.PI / 2; track.position.y = -.05; scene.add(track);
}

function goals(scene) {
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x333333 });
  const net = (w, h) => { const t = new THREE.CanvasTexture(canvas(64, 64, g => { g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 4; g.strokeRect(0, 0, 64, 64); })); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / .16, h / .16); t.anisotropy = 8; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xcfd6dc })); };
  for (const s of [-1, 1]) {
    const g = new THREE.Group(), D = 2;
    const bar = (a, b, r = .06) => { const v = new THREE.Vector3().subVectors(b, a), c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, v.length(), 10), white); c.position.copy(a).addScaledVector(v, .5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); c.castShadow = r > .05; g.add(c); };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    bar(V(-3.72, 0, 0), V(-3.72, 2.5, 0)); bar(V(3.72, 0, 0), V(3.72, 2.5, 0)); bar(V(-3.78, 2.5, 0), V(3.78, 2.5, 0));
    for (const x of [-3.72, 3.72]) { bar(V(x, 2.5, 0), V(x, 2.5, D), .025); bar(V(x, 0, D), V(x, 2.5, D), .03); const n = net(D, 2.5); n.position.set(x, 1.25, D / 2); n.rotation.y = Math.PI / 2; g.add(n); }
    const back = net(7.44, 2.5); back.position.set(0, 1.25, D); const top = net(7.44, D); top.position.set(0, 2.5, D / 2); top.rotation.x = Math.PI / 2; g.add(back, top);
    g.position.z = s * L / 2; if (s < 0) g.rotation.y = Math.PI; scene.add(g);
  }
  const flag = new THREE.MeshLambertMaterial({ color: 0xffd23f, side: THREE.DoubleSide });
  for (const x of [-W / 2, W / 2]) for (const z of [-L / 2, L / 2]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 1.5, 6), white); p.position.set(x, .75, z);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(.4, .28), flag); f.position.set(x + .2, 1.36, z); scene.add(p, f);
  }
}

export function buildStadium(scene, renderer, crowdTex) {
  scene.background = tex(canvas(4, 512, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#060b18'); q.addColorStop(.6, '#14233f'); q.addColorStop(1, '#30486b'); g.fillStyle = q; g.fillRect(0, 0, w, h); }), renderer);
  pitch(scene, renderer); goals(scene);
  const path = ringPath(W / 2 + 8, L / 2 + 8.5, 13), len = path.at(-1).s;
  const mesh = (a, b, mat, u) => { const m = new THREE.Mesh(ribbon(path, a, b, u), mat); scene.add(m); return m; };
  const lam = (c, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e, side: THREE.DoubleSide });
  const seat = tex(canvas(64, 64, g => { g.fillStyle = '#2c343b'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#1b5a40'; g.fillRect(6, 14, 52, 34); }), renderer);
  seat.wrapS = seat.wrapT = THREE.RepeatWrapping;
  const T1 = [[.6, 1.1], [14.6, 8.8], 16], T2 = [[15.4, 12.2], [31.4, 24.2], 18];
  for (const [a, b, rows] of [T1, T2]) { const t = seat.clone(); t.repeat.set(1, rows); mesh(a, b, new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }), .62); }
  const conc = lam(0x59636b); mesh([.4, 0], [.6, 1.4], conc);
  mesh([14.6, 8.8], [14.9, 10.2], lam(0x2a3238)); mesh([32, 24], [33, 33], lam(0x1c242c));
  mesh([34, 33], [11, 30.4], lam(0x2f3942, 0x0b0e12)); mesh([11, 30.4], [11, 31.6], lam(0xc8d2d8, 0x30363c));

  // שלטים סביב המגרש
  const ads = tex(canvas(2048, 64, (g, w) => {
    const items = [['PRESSURE', '#1D4535', '#FFD23F'], ['לראות. להחליט. למסור.', '#0d1b17', '#F2EFE6'], ['PRESSURE', '#10231c', '#F2EFE6'], ['חמש דקות ביום', '#1D4535', '#F2EFE6']];
    items.forEach(([t, b, f], i) => { g.fillStyle = b; g.fillRect(i * w / 4, 0, w / 4, 64); g.fillStyle = f; g.font = '400 42px "Secular One",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = i % 2 ? 'rtl' : 'ltr'; g.fillText(t, (i + .5) * w / 4, 34); });
  }), renderer); ads.wrapS = THREE.RepeatWrapping;
  const led = () => new THREE.MeshBasicMaterial({ map: ads, color: 0xb0b8b4, side: THREE.DoubleSide });
  mesh([-2.6, .05], [-2.6, .95], led(), len / Math.round(len / 32));
  mesh([14.9, 10.2], [14.9, 11.6], led(), len / Math.round(len / 44));

  // תאורה על שפת הגג
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), glowT = tex(canvas(128, 128, g => { const q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,.9)'); q.addColorStop(.15, 'rgba(225,236,255,.35)'); q.addColorStop(1, 'rgba(200,220,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }), renderer);
  const glow = new THREE.SpriteMaterial({ map: glowT, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  for (let i = 2; i < path.length - 1; i += 4) {
    const p = path[i], b = new THREE.Mesh(new THREE.BoxGeometry(2.6, .5, .3), lamp); b.position.set(p.x + p.nx * 10.8, 30.2, p.z + p.nz * 10.8); b.lookAt(0, 12, 0); scene.add(b);
    const s = new THREE.Sprite(glow); s.position.copy(b.position); s.scale.setScalar(9); scene.add(s);
  }

  // הקהל: דמות אחת לכל כיסא, מצוירת בבת אחת
  const at = s => { let i = 1; while (path[i].s < s) i++; const a = path[i - 1], b = path[i], k = (s - a.s) / (b.s - a.s); return [a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, a.nx + (b.nx - a.nx) * k, a.nz + (b.nz - a.nz) * k, Math.hypot(b.nx - a.nx, b.nz - a.nz) / (b.s - a.s)]; };
  const off = [], dir = [], cell = [];
  for (const [a, b, rows] of [T1, T2]) for (let r = 0; r < rows; r++) {
    const d = a[0] + (b[0] - a[0]) * (r + .35) / rows, y = a[1] + (b[1] - a[1]) * (r + .35) / rows;
    for (let s = .3, step; s < len; s += step) {
      const [x, z, nx, nz, bend] = at(s); step = .66 / (1 + bend * d);  // בפינות השורה ארוכה יותר, אז יש יותר כיסאות
      if (s % 26 < 1.3 / (1 + bend * d) || Math.random() < .06) continue; // מעברים וכיסאות ריקים
      const away = z < -30 && x < -10;     // פינת האורחים
      off.push(x + nx * d, y + (Math.random() - .5) * .12, z + nz * d); dir.push(nx, nz);
      cell.push(away ? 10 + Math.random() * 6 | 0 : Math.random() * 10 | 0, Math.random());
    }
  }
  const geo = new THREE.InstancedBufferGeometry(); geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3));
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 3)); geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(dir), 2)); geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cell), 2));
  geo.instanceCount = cell.length / 2;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: crowdTex }, uT: { value: 0 }, uJoy: { value: 0 } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aOff; attribute vec2 aDir,aCell; uniform float uT,uJoy; varying vec2 vUv; varying float vL;
      void main(){ float up = step(aCell.y, uJoy*.85+.03); float bob = up*abs(sin(uT*6.+aCell.y*40.))*.22 + sin(uT*1.3+aCell.y*60.)*.02;
      vec3 r = vec3(aDir.y,0.,-aDir.x); vec3 p = aOff + r*position.x*.98 + vec3(0.,position.y*1.5-.12+bob,0.);
      vUv = vec2((aCell.x+position.x+.5)/${CROWD_COLS}.,(up+position.y)*.5); vL = .34+fract(aCell.y*17.)*.26;
      gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying float vL;
      void main(){ vec4 c = texture2D(uMap,vUv); if(c.a<.28) discard; gl_FragColor = vec4(c.rgb/max(c.a,.28)*vL,1.);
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
  return { plain, count: geo.instanceCount, update(t, joy) { mat.uniforms.uT.value = t; mat.uniforms.uJoy.value = joy; } };
}
