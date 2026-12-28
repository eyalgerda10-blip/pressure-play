// לוגיקה בלי תצוגה: מיקומים לאורך זמן. x,y מנורמלים 0..1 כמו בקבצי התרחישים.
export const W = 68, L = 105;

// טעינה עקשנית: קובץ אחד שנתקע ברשת סלולרית לא מפיל את כל המסך. run מקבל סיומת לכתובת, שמהניסיון השני עוקפת עותק פגום בדפדפן
export const loading = { done: 0, tick: null };
export async function persist(file, run, tries = 4) {
  for (let i = 0; ; i++) {
    let timer;
    try {
      const got = await Promise.race([run(i ? `?r=${Date.now()}` : ''), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), 20000 + i * 10000); })]);
      loading.tick?.(++loading.done); return got;
    } catch (e) {
      if (i >= tries - 1) throw Object.assign(new Error(`${file} ${e?.message || 'network'}`), { file });
      await new Promise(ok => setTimeout(ok, 400 * 2 ** i));
    } finally { clearTimeout(timer); }
  }
}
export const meters = (a, b) => Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * L);

export function at(track, t) {
  if (t <= track[0][0]) return [track[0][1], track[0][2]];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0] || 1);
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    }
  }
  const e = track[track.length - 1];
  return [e[1], e[2]];
}

// השוער שלהם תמיד בשער שלו: עומד בין הכדור לאמצע השער, מטר עד שניים וחצי מהקו, וזז איתו קצת באיחור כמו בן אדם
const calm = ball => { let x = 0, y = 0; for (const u of [-60, -140, -220, -300]) { const g = guard(ball(u)); x += g[0] / 4; y += g[1] / 4; } return [x, y]; };
export function guard(ball) {
  const x = (ball[0] - .5) * W, y = Math.max(.1, ball[1] * L), D = Math.hypot(x, y), out = 1 + Math.min(1.4, D * .04);
  return [.5 + Math.max(-2.6, Math.min(2.6, x / D * out * 1.25)) / W, Math.max(.6, y / D * out) / L];
}

export class Play {
  constructor(sc) {
    this.sc = sc;
    this.T = sc.freezeAtMs;
    this.ents = Object.fromEntries(sc.entities.map(e => [e.id, e]));
    this.home = sc.entities.filter(e => e.team === 'home' || e.team === 'gk').map(e => e.id);
    this.away = sc.entities.filter(e => e.team === 'away').map(e => e.id);
    // "על מי לשמור": אין מי שלוחץ עליך, כולם ממשיכים לרוץ והזמן קבוע
    this.marking = sc.type === 'marking';
    if (this.marking) { this.presser = null; this.pressMs = 2600; return; }
    // הלוחץ: היריב שרץ לסגור אם לא מחליטים; אם אין כזה, הקרוב ביותר. לכל שחקן יש מסלול, אבל הרוב רק זזים קצת
    const me = at(this.ents.me.track, this.T);
    const tr = sc.timeoutOutcome?.tracks || {};
    const near = ids => [...ids].sort((a, b) => meters(at(this.ents[a].track, this.T), me) - meters(at(this.ents[b].track, this.T), me))[0];
    const runs = id => tr[id]?.[1] && meters(tr[id][0].slice(1), tr[id][1].slice(1)) / Math.max(.1, (tr[id][1][0] - tr[id][0][0]) / 1000) > 2.2;
    const run = this.away.filter(runs), toBall = id => meters(tr[id][1].slice(1), at(tr.ball, tr[id][1][0]));
    const got = tr.ball && run.filter(id => toBall(id) < 2).sort((a, b) => toBall(a) - toBall(b))[0];   // מי שהגיע לכדור
    this.presser = got || near(run) || near(this.away.filter(id => tr[id])) || near(this.away);
    const from = at(this.ents[this.presser].track, this.T);
    this.pressTo = tr[this.presser]?.[1] ? tr[this.presser][1].slice(1) : [me[0], me[1] - .01];
    this.pressMs = Math.min(2600, Math.max(1100, meters(from, this.pressTo) / 5.2 * 1000));
  }
  // לפני החלטה: t במילישניות מתחילת התרחיש, ממשיך גם אחרי רגע העצירה
  // המקום לפי התרחיש, ועליו התנועה בלי כדור (runs)
  live(id, t) {
    if (id === 'gkA') return calm(u => this.live('ball', t + u));
    const p = this.pure(id, t); if (!this.runs) return p;
    const o = this.off(id, t); return [p[0] + o[0], p[1] + o[1]];
  }
  pure(id, t) {
    const e = this.ents[id], p = at(e.track, t);
    if (t <= this.T || (id === 'ball' && !this.marking)) return p;
    const dt = t - this.T;
    if (id === this.presser) {
      const k = Math.min(1, dt / this.pressMs);
      return [p[0] + (this.pressTo[0] - p[0]) * k, p[1] + (this.pressTo[1] - p[1]) * k];
    }
    if (id === 'me') return p;
    const q = at(e.track, this.T - 100), glide = 5 * (1 - Math.exp(-dt / 500));
    return [p[0] + (p[0] - q[0]) * glide, p[1] + (p[1] - q[1]) * glide];
  }
  // אחרי החלטה: d = רגע ההחלטה, s = זמן מאז. מתחיל מהמקום שבו השחקן באמת היה.
  after(id, d, s, outcome, isTimeout) {
    const p = this.move(id, d, s, outcome, isTimeout), f = this.flow(id, d, s, outcome, isTimeout); return f ? [p[0] + f[0], p[1] + f[1]] : p;
  }
  // אחרי מסירה טובה שתי הקבוצות זזות עם הכדור: שלנו עולים, שלהם חוזרים לשער. ככה המהלך ממשיך ולא רק מי שקיבל
  flow(id, d, s, out, isTimeout) {
    if (s <= 0 || isTimeout || this.marking || out.kind !== 'good' || (out.goal && !out.flow) || out.shot || out.beat || out.tracks[id] || !out.tracks.ball || ['me', 'ball', 'gk', 'gkA'].includes(id)) return null;
    if (this.wave?.d !== d || this.wave.out !== out) {
      const H = .04, tr = this.ballTrack(d, out), b0 = tr[0].slice(1), P = [[0, 0]]; let v = [0, 0], q = [0, 0];
      for (let j = 1; j < 260; j++) { const b = at(tr, j * H * 1000 - 200), want = [Math.max(-4, Math.min(4, (b[0] - b0[0]) * W * .3)), Math.max(-24, Math.min(0, (b[1] - b0[1]) * L * .75))]; let g = want.map((x, i) => (x - q[i]) * 1.3); const n = Math.hypot(...g), c = n > 4 ? 4 / n : 1; v = v.map((x, i) => x + (g[i] * c - x) * H / .45); q = q.map((x, i) => x + v[i] * H); P.push(q); }
      this.wave = { d, out, P, H };
    }
    const { P, H } = this.wave, mine = this.home.includes(id), k = Math.min(258.999, s / 1000 / H), a = Math.floor(k), o = [0, 1].map(i => (P[a][i] + (P[a + 1][i] - P[a][i]) * (k - a)));
    const part = mine ? .62 + (id.charCodeAt(0) + id.length * 3) % 5 * .06 : 1, y = this.live(id, d)[1] * L, low = mine ? 16 : 10, dy = o[1] * part;
    return [o[0] * part / W, (dy < 0 ? Math.max(dy, Math.min(0, low - y)) : dy) / L];
  }
  move(id, d, s, outcome, isTimeout) {
    if (id === 'gkA' && !outcome.tracks.gkA) { const e = Math.min(s, outcome.goal ? outcome.goal.from : Infinity); return calm(x => e + x < 0 ? this.live('ball', d + e + x) : this.move('ball', d, e + x, outcome, isTimeout)); }
    const h = this.keep(d, outcome, isTimeout);
    if (h && s > h.at) {
      const u = (s - h.at) / 1000;
      if (id === h.id) return h.pos(u);
      if (id === 'ball') return h.ball(u);
    }
    if (h.id && id === 'ball' && s > h.at - 250) {
      const b = this.script(id, d, Math.min(s, h.rest), outcome, isTimeout), p = this.script(h.id, d, s, outcome, isTimeout), gap = meters(b, p);
      return gap < .5 ? [p[0] + h.side[0] / W, p[1] + h.side[1] / L] : b;
    }
    if (h.id && id === 'ball' && s > h.rest) return this.script(id, d, h.rest, outcome, isTimeout);
    let end = outcome.tracks[id] && id !== 'ball' && !this.marking ? outcome.tracks[id].at(-1)[0] - this.skip(outcome, isTimeout) : Infinity;
    if (end < Infinity) { this.script(id, d, 0, outcome, isTimeout); end = Math.max(end, this.capped?.t[id]?.end || 0); }
    if (s <= end || (h && id === h.id)) return this.script(id, d, s, outcome, isTimeout);
    return this.onward(id, d, s, Math.max(0, end), h, outcome, isTimeout);
  }
  // מתי המהלך נגמר: שנייה אחרי שמישהו השתלט על הכדור ואין לו למי למסור. בלי שניות שבהן רק מובילים כדור
  ends(d, out, isTimeout) { if (out.goal) return Math.min(out.durationMs, out.goal.to + 850); const h = this.keep(d, out, isTimeout); return h.id ? Math.min(out.durationMs, Math.max(h.at, h.rest) + 1000) : out.durationMs; }
  skip(outcome, isTimeout) { return isTimeout ? (outcome.tracks[this.presser]?.[1]?.[0] || 0) : 0; }
  // המסלול הכתוב נגמר: מי שצמוד לבעל הכדור ממשיך איתו, והשאר מאטים בהדרגה ולא קופאים
  onward(id, d, s, end, h, out, isTimeout) {
    const c = (h.on ||= {})[id] ||= (() => {
      const p = this.script(id, d, end, out, isTimeout), q = this.script(id, d, Math.max(0, end - 100), out, isTimeout), v = [(p[0] - q[0]) * W * 10, (p[1] - q[1]) * L * 10], n = Math.hypot(...v), f = n > 5 ? 5 / n : 1;
      const k = h.id && id !== h.id && end >= h.at ? h.pos((end - h.at) / 1000) : null;
      return { p, v: end > 50 ? v.map(x => x * f) : [0, 0], k: k && meters(k, p) < 4 ? k : null };
    })();
    const g = .6 * (1 - Math.exp(-(s - end) / 600)), now = this.script(id, d, s, out, isTimeout);
    if (c.k) { const e = h.pos((s - h.at) / 1000), w = .85 * soft((s - end) / 400); return [now[0] + (e[0] - c.k[0]) * w, now[1] + (e[1] - c.k[1]) * w]; }
    return [now[0] + c.v[0] * g / W, now[1] + c.v[1] * g / L];
  }
  // מי שהכדור נשאר אצלו: עוצר, מסתובב, מאיץ ומוביל אותו בנגיעות עד סוף המהלך. הכיוון לפי התרחיש, המהירות של שחקן אמיתי
  keep(d, out, isTimeout) {
    const c = this.held; if (c && c.d === d && c.out === out) return c;
    const r = this.held = { d, out, id: null, at: Infinity }, tr = this.ballTrack(d, out, isTimeout), skip = this.skip(out, isTimeout);
    if (this.marking || !tr || tr.length < 2 || out.shot || out.goal || out.loose) return r;
    const all = [...this.home, ...this.away], time = i => Math.max(0, tr[i][0] - skip), spot = (id, t) => this.script(id, d, t, out, isTimeout);
    const who = i => { const n = all.map(id => [meters(this.plain(id, d, time(i), out, isTimeout), tr[i].slice(1)), id]).sort((a, b) => a[0] - b[0])[0]; return n[0] < 2.7 ? n[1] : null; }, has = (id, i) => meters(this.plain(id, d, time(i), out, isTimeout), tr[i].slice(1)) < 2.7;
    let i = out.node || tr.length - 1; let id = out.rec || who(i);
    if (!id && out.kind === 'good' && i > 1) {     // כדור ארוך לאזור: החבר הקרוב רץ אליו
      const to = tr[i].slice(1), [q, near] = this.home.filter(x => x !== 'me' && x !== 'gk').map(x => [meters(this.live(x, d + time(i)), to), x]).sort((a, b) => a[0] - b[0])[0];
      if (q < 14) { const e = this.live(near, d + time(i)); id = near; this.fetch = { d, out, id, from: Math.max(0, Math.min(time(i - 1), time(i) - q * 260)), to: time(i), add: [to[0] - e[0], to[1] - e[1]] }; }
    } if (!id || id === 'me' || tr[i][2] > .985) return r;
    while (i > (out.node || 1) && has(id, i - 1)) i--;
    let at = time(i); while (at < 6000 && meters(spot(id, at), tr[i].slice(1)) > Math.max(1.3, meters(this.plain(id, d, time(i), out, isTimeout), tr[i].slice(1)) + .1)) at += 20;   // הכדור מחכה למי שעוד בדרך
    const m = p => [p[0] * W, p[1] * L], p0 = m(spot(id, at)), b0 = m(spot('ball', time(i))), before = m(spot(id, Math.max(0, at - 100))), end = m(tr.at(-1).slice(1)), mine = this.home.includes(id), foes = (mine ? this.away : this.home).filter(x => x !== 'gkA' && x !== 'gk');
    const v0 = [(p0[0] - before[0]) * 10, (p0[1] - before[1]) * 10], n0 = Math.hypot(...v0), cap = n0 > 5.5 ? 5.5 / n0 : 1; let vx = v0[0] * cap, vy = v0[1] * cap;
    const far = Math.hypot(end[0] - b0[0], end[1] - b0[1]), secs = (tr.at(-1)[0] - tr[i][0]) / 1000, keeper = id === 'gk' || id === 'gkA', held = mine && out.kind === 'bad';
    const foe = foes.map(x => m(spot(x, at))).sort((a, b) => Math.hypot(a[0] - p0[0], a[1] - p0[1]) - Math.hypot(b[0] - p0[0], b[1] - p0[1]))[0];
    let dir;
    if (far > 1.5) dir = [end[0] - b0[0], end[1] - b0[1]];
    else { const ax = foe ? p0[0] - foe[0] : 0, ay = foe ? p0[1] - foe[1] : 0, a = Math.hypot(ax, ay) || 1, g = held ? .2 : 1; dir = [ax / a * .9, ay / a * .9 + (mine ? -g : g)]; }
    const dn = Math.hypot(...dir) || 1; dir = dir.map(x => x / dn);
    const top = held ? 3 : keeper ? 2.6 : far > 1.5 ? Math.max(3.8, Math.min(6, far / Math.max(.3, secs))) : 4.6, H = .02, P = [p0], N = Math.ceil((Math.max(out.durationMs, at) + 2600 - at) / 1000 / H), near = foes.map(x => [x, 0, 0]);
    const from = m(this.live('me', d)), A = [Math.atan2(from[1] - p0[1], from[0] - p0[0])]; let [x, y] = p0;
    for (let j = 1; j <= N; j++) {
      const t = j * H; let wx = dir[0], wy = dir[1];
      if (!held && !(j % 5 - 1)) for (const f of near) { const o = this.flow(f[0], d, at + t * 1000, out, isTimeout), q = spot(f[0], at + t * 1000); [f[1], f[2]] = m(o ? [q[0] + o[0], q[1] + o[1]] : q); }
      if (!held) for (const f of near) {       // עוקף יריב שעומד בדרך
        const fx = x - f[1], fy = y - f[2], q = Math.hypot(fx, fy); if (q > 4 || fx * dir[0] + fy * dir[1] > 1) continue;
        const side = Math.sign(fx * -dir[1] + fy * dir[0]) || 1, k = (4 - q) / 4 * 1.6; wx += -dir[1] * side * k; wy += dir[0] * side * k;
      }
      if ((x < 3 && wx < 0) || (x > W - 3 && wx > 0)) wx *= Math.max(0, Math.min(x, W - x) - 1) / 2;
      const room = Math.max(0, Math.min(1, (Math.min(y, L - y) - 5) / 8)); if ((y < 13 && wy < 0) || (y > L - 13 && wy > 0)) wy *= room;
      const n = Math.max(1, Math.hypot(wx, wy)), v = top * (t < .3 ? .4 : .4 + .6 * soft((t - .3) / .9)); wx *= v / n; wy *= v / n;
      const ex = (wx - vx) / .22, ey = (wy - vy) / .22, e = Math.hypot(ex, ey), lim = e > 7 ? 7 / e : 1;
      vx += ex * lim * H; vy += ey * lim * H; x += vx * H; y += vy * H; P.push([x, y]);
      const sp = Math.hypot(vx, vy), c = A[j - 1], ga = angleDiff(sp > 1 ? Math.atan2(vy, vx) : Math.atan2(dir[1], dir[0]), c); A.push(c + Math.max(-6, Math.min(6, ga * 7)) * H * soft(t / .3));
    }
    const pos = u => { const k = Math.max(0, Math.min(N - 1e-6, u / H)), a = Math.floor(k), f = k - a; return [P[a][0] + (P[a + 1][0] - P[a][0]) * f, P[a][1] + (P[a + 1][1] - P[a][1]) * f]; };
    // הכדור: נבלם על הרגל ומתגלגל ממנה קצת (cushion), נשאר ליד הרגל בסיבוב, ואז נגיעה קדימה כל שני צעדים
    // הכדור נעצר על הרגל שיצאה אליו, חצי מטר מהגוף בצד שממנו הוא בא, ולא נכנס לתוך הגוף
    const c0 = m(tr[i - 1].slice(1)), cd = Math.hypot(c0[0] - p0[0], c0[1] - p0[1]) || 1, side = [(c0[0] - p0[0]) / cd * .5, (c0[1] - p0[1]) / cd * .5];
    const back = Math.hypot(b0[0] - p0[0], b0[1] - p0[1]) < .5 ? side : [b0[0] - p0[0], b0[1] - p0[1]];
    const ball = u => {
      const p = pos(u), q = pos(u + .04), sp = Math.hypot(q[0] - p[0], q[1] - p[1]) / .04, k = Math.max(0, Math.min(N - 1e-6, u / H)), a = A[Math.floor(k)] + (A[Math.floor(k) + 1] - A[Math.floor(k)]) * (k % 1);
      const beat = ((u - .5) / .62 % 1 + 1) % 1, cushion = u < .6 ? .3 * Math.sin(u / .6 * Math.PI) : 0, push = u > .5 ? Math.sin(beat * Math.PI) * Math.min(1, (u - .5) / .4) * Math.max(0, sp - 1) * .15 : 0, g = .5 + push + cushion, w = 1 - soft(u / .3);
      return [(p[0] + Math.cos(a) * g * (1 - w) + back[0] * w) / W, (p[1] + Math.sin(a) * g * (1 - w) + back[1] * w) / L];
    };
    return Object.assign(r, { id, at, rest: time(i), node: i, side, pos: u => { const p = pos(u); return [p[0] / W, p[1] / L]; }, ball });
  }
  // המסלול הכתוב, בלי לרוץ מהר יותר מבן אדם: קטע שכתוב מהר מדי נפרס על יותר זמן
  script(id, d, s, out, isTimeout) {
    const tr = out.tracks[id]; if (id === 'ball' || !tr || this.marking) return this.plain(id, d, s, out, isTimeout);
    if (this.capped?.d !== d || this.capped.out !== out) this.capped = { d, out, t: {} };
    const c = this.capped.t[id] ??= (() => {
      if (!tr.some((n, i) => i && meters(n.slice(1), tr[i - 1].slice(1)) > (n[0] - tr[i - 1][0]) * .0078)) return 0;
      const P = [this.plain(id, d, 0, out, isTimeout)]; let [x, y] = P[0];
      for (let j = 1; j <= 350; j++) { const q = this.plain(id, d, j * 20, out, isTimeout), g = meters([x, y], q), k = g > .156 ? .156 / g : 1; x += (q[0] - x) * k; y += (q[1] - y) * k; P.push([x, y]); }
      P.end = P.findIndex(p => meters(p, P[350]) < .05) * 20; return P;
    })();
    if (!c) return this.plain(id, d, s, out, isTimeout);
    const k = Math.max(0, Math.min(349.999, s / 20)), a = Math.floor(k), f = k - a; return [c[a][0] + (c[a + 1][0] - c[a][0]) * f, c[a][1] + (c[a + 1][1] - c[a][1]) * f];
  }
  plain(id, d, s, outcome, isTimeout) {
    const tr = id === 'ball' ? this.ballTrack(d, outcome, isTimeout) : outcome.tracks[id];
    const f = this.fetch;
    if (f && f.id === id && f.d === d && f.out === outcome) { const p = this.live(id, d + s), k = soft((s - f.from) / (f.to - f.from)); return [p[0] + f.add[0] * k, p[1] + f.add[1] * k]; }
    if (!tr) return this.live(id, id === this.presser ? d : d + s);
    const skip = isTimeout ? (outcome.tracks[this.presser]?.[1]?.[0] || 0) : 0, own = this.runs && !outcome.abs;
    const base = own ? this.pure(id, d) : this.live(id, d);
    const p = at(tr, s + skip), z = at(tr, skip), k = Math.max(0, 1 - s / 500), q = [p[0] + (base[0] - z[0]) * k, p[1] + (base[1] - z[1]) * k];
    if (!own || id === 'ball') return q;
    const o = this.carry(id, d, s, outcome, isTimeout); return [q[0] + o[0], q[1] + o[1]];
  }
  // מי שרץ בלי כדור כשמסרו: מקבל המסירה ממשיך בריצה והכדור מגיע אליו, והשאר חוזרים בהדרגה למסלול הכתוב
  pass(d, out, isTimeout) {
    const c = this.last; if (c && c.d === d && c.out === out) return c;
    const tr = out.tracks.ball, A = tr?.[1]?.[0] || 0, r = { d, out, A, own: null, shift: [0, 0], with: new Set() }; this.last = r;
    if (isTimeout || !A) return r;
    const pt = tr[1].slice(1), was = id => out.tracks[id] ? at(out.tracks[id], A) : this.pure(id, d + A), dist = id => meters(was(id), pt);
    const near = [...this.home, ...this.away].sort((a, b) => dist(a) - dist(b))[0];
    if (dist(near) > 2.6 || near === 'me') return r;
    r.own = near;
    if (this.home.includes(near)) r.shift = this.off(near, d + A);
    else if (out.to) { const me = this.pure('me', d), k = Math.min(1, meters(me, pt) / Math.max(1, meters(me, this.pure(out.to, d)))), o = this.off(out.to, d + A); r.shift = [o[0] * k, o[1] * k]; }
    for (const id in out.tracks) if (id !== 'ball' && id !== near && this.away.includes(id) && dist(id) < 3.5) r.with.add(id);
    if (this.away.includes(near)) r.with.add(near);
    return r;
  }
  carry(id, d, s, out, isTimeout) {
    const r = this.pass(d, out, isTimeout), A = Math.max(r.A, 500), back = 1 - soft((s - r.A) / 900);
    if (r.own === id && !r.with.has(id)) { const o = s < r.A ? this.off(id, d + s) : r.shift; return [o[0] * back, o[1] * back]; }
    const o = this.off(id, d + s), w = 1 - soft(s / (r.with.has(id) ? A : Math.max(A, 1600))), g = r.with.has(id) ? soft(s / Math.max(1, r.A)) * back : 0;
    return [o[0] * w + r.shift[0] * g, o[1] * w + r.shift[1] * g];
  }
  ballTrack(d, out, isTimeout) {
    const tr = out.tracks.ball; if (!tr || !this.runs || out.abs) return tr;
    const r = this.pass(d, out, isTimeout); if (r.ball) return r.ball;
    const last = tr.length - 1;
    return r.ball = tr.map(([ms, x, y], i) => {
      if (!i || (i === last && (out.shot || out.goal))) return [ms, x, y];
      const k = i === 1 ? 1 : 1 - soft((ms - r.A) / 900); return [ms, x + r.shift[0] * k, y + r.shift[1] * k];
    });
  }

  /* ---------- תנועה בלי כדור ---------- */
  // כמה השחקן זז מהמסלול הכתוב. ברגע T אף אחד לא זז ממנו כמעט, כך שהתמונה שעליה מחליטים היא התמונה של התרחיש
  off(id, t) {
    const R = this.runs[id]; if (!R) return [0, 0];
    let g = 0; const u = t - this.T - (R.lag || 0);
    if (R.D) {
      if (u >= 0) { const x = u * R.v / R.D; g = R.D * (R.pre ? 1 - Math.exp(-x) : 1 - Math.exp(-x) * (1 + x)); }
      else if (R.pre) {
        const w = R.S * .7, x = (u + R.S) / w;
        if (x >= 1) g = R.v * u;
        else if (x > 0) g = -R.v * (R.S - w) - R.v * w * (.5 - (x ** 3 - x ** 4 / 2));
        else g = -R.v * (R.S - w) - R.v * w * .5 + R.back * (1 - soft((u + R.S + 1200) / 1200));   // קודם צעד לכיוון הכדור, ואז פריצה
      }
    }
    const live = soft((t - (R.from ?? -1e9)) / 600), n = R.n;   // תזוזות קטנות במקום, כמו שחקן ערני
    const wx = .3 * Math.sin(t / 780 + n * 2.1) + .12 * Math.sin(t / 410 + n), wy = .3 * Math.sin(t / 890 + n * 1.3) + .12 * Math.cos(t / 370 + n * 3);
    return [(R.dx * g + wx * live) / W, (R.dy * g + wy * live) / L];
  }
  // בוחר לכל חבר ריצה. ריצה נכנסת רק אם התשובה הנכונה נשארת פנויה, ואף מסירה חסומה לא נפתחת בגללה
  addRuns(right, giver, go) {
    if (this.marking) return this;
    const T = this.T, times = [0, .25, .5, .75, 1].map(k => T + k * this.pressMs), mates = this.home.filter(id => id !== 'me' && id !== 'gk');
    const state = (id, d) => moveState(this, id, d).state, free = {}, moves = this.sc.moves || []; this.runs = null;
    for (const id of [...this.home, ...moves]) if (id !== 'me') free[id] = times.map(d => state(id, d) === 'free');
    const runs = this.runs = {}, m = id => { const p = this.pure(id, T); return [(p[0] - .5) * W, p[1] * L]; }, me = m('me');
    [...mates, ...this.away].forEach((id, n) => { if (id !== this.presser && id !== 'gkA') runs[id] = { n, D: 0, dx: 0, dy: 0, from: id === giver ? go : undefined }; });
    for (const id in free) times.forEach((d, i) => { const f = state(id, d) === 'free'; free[id][i] = id === right ? free[id][i] && f : free[id][i] || f; });
    const moved = id => { let s = 0; const k = this.ents[id].track; for (let i = 1; i < k.length; i++) s += k[i][0] <= T + 1 ? meters(k[i].slice(1), k[i - 1].slice(1)) : 0; return s; };
    const ok = who => {
      for (const d of times) {
        const y = this.away.filter(i => i !== 'gkA').map(i => this.live(i, d)[1]).sort((a, b) => a - b), line = y[1] === undefined ? 0 : Math.min(y[0], .5);
        for (const id of who) { const p = this.live(id, d); if (p[0] < .02 || p[0] > .98 || p[1] < .06 || p[1] > .97) return false; if (this.home.includes(id) && p[1] < line - .004) return false; }
      }
      for (const t of [-2600, -1200, 0, T / 2, ...times]) for (const id of who) { const p = this.live(id, t); if (p[0] < .01 || p[0] > .99) return false; for (const o of [...this.home, ...this.away]) if (o !== id && meters(p, this.live(o, t)) < 1.1 && meters(this.pure(id, t), this.pure(o, t)) > 1.1) return false; }
      for (const id in free) for (let i = 0; i < times.length; i++) if (id === right ? free[id][i] && state(id, times[i]) !== 'free' : !free[id][i] && state(id, times[i]) === 'free') return false;
      return true;
    };
    const deep = id => m(id)[1] < me[1] - 5, order = [...mates].sort((a, b) => (a === right) - (b === right) || m(a)[1] - m(b)[1]);
    for (const id of order) {
      const far = deep(id), own = moved(id) > 2.4, R = runs[id], wing = Math.abs(m(id)[0]) > 18, inside = -Math.sign(m(id)[0] || 1);
      const taken = new Set(Object.values(runs).filter(r => r.of).map(r => r.id));
      // השומרים שצמודים אליו הולכים איתו, קצת באיחור
      const marks = this.away.filter(o => runs[o] && !taken.has(o) && meters(this.pure(o, T), this.pure(id, T)) < 7.5);
      const keep = marks.map(o => ({ ...runs[o] })), dists = id === right ? [3, 2, 1.2] : far ? [6, 4.5, 3, 1.8] : [2.6, 1.8, 1];
      const turns = far ? (wing ? [0, .35, .8, -.3, 1.3] : [.3, -.3, .8, -.8, 1.4, -1.4]) : [1.9, -1.9, 2.8, 1.2, -1.2, 0]; let good = false;
      search: for (const D of dists) for (const a of turns) {
        const dx = Math.sin(a) * inside, dy = -Math.cos(a), v = (far ? 3 + D * .32 : 2) / 1000, S = far ? 1250 + (R.n * 230) % 600 : 700;
        Object.assign(R, { D, dx, dy, v, S, back: far ? 1.5 : .4, pre: !own && id !== giver });
        marks.forEach(o => Object.assign(runs[o], { D: D * .92, dx, dy, v: v * .92, S, back: R.back, pre: R.pre, lag: 0, of: id, id: o }));
        if (ok([id, ...marks])) { good = true; break search; }
      }
      if (!good) { R.D = 0; marks.forEach((o, i) => { runs[o] = keep[i]; }); }
    }
    return this;
  }
}
const soft = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
// 0 = לכיוון השער של היריב, חיובי = ימינה
export const bearing = (from, to) => Math.atan2((to[0] - from[0]) * W, -(to[1] - from[1]) * L);

// מבט מסביב = השחקן הזיז את המבט הצידה מהכדור ועצר להסתכל, או הציץ וחזר. כל כיוון חדש הוא מבט נוסף.
// סופרים רק תזוזה של השחקן עצמו: אם הכדור זז והמבט נשאר במקום, זה לא מבט
export class Scan {
  constructor() { this.count = 0; this.seen = {}; this.prev = null; this.home(); }
  home() { this.away = false; this.peak = this.still = this.moved = 0; this.last = null; }
  look(yaw) { this.count++; this.last = yaw; this.moved = 0; }
  fresh(yaw) { return this.away && this.moved > .5 && (this.last === null || Math.abs(angleDiff(yaw, this.last)) > .6); }
  tick(yaw, me, ball, others, halfFov, dt) {
    const off = Math.abs(angleDiff(yaw, bearing(me, ball))), turn = this.prev === null ? 0 : Math.abs(angleDiff(yaw, this.prev));
    this.prev = yaw; this.moved += turn;
    this.still = turn < .00025 * dt ? this.still + dt : 0;          // פחות מ־15 מעלות בשנייה: המבט עצר
    if (off > .6) {
      this.away = true; this.peak = Math.max(this.peak, off);
      if (this.still >= 90 && this.fresh(yaw)) this.look(yaw);
    } else if (this.away && off < .45) {
      if (this.last === null && this.peak > .8 && this.moved > .5) this.count++;   // הצצה מהירה בלי לעצור
      this.home();
    }
    for (const [id, p, shown] of others)
      if (shown ?? Math.abs(angleDiff(yaw, bearing(me, p))) < halfFov * .92) this.seen[id] = (this.seen[id] || 0) + dt;
  }
  // בחרו באמצע תנועה: גם המבט האחרון נספר
  end() { if (this.prev !== null && this.fresh(this.prev)) this.look(this.prev); }
  saw(id) { return (this.seen[id] || 0) >= 120; }
}

// מסירה לשחקן שאין לו תשובה כתובה בתרחיש: מחשבים אם מישהו מיירט, ואם מי שקיבל נמצא בלחץ.
// זה חישוב פיזי בלבד, לא תוכן שהפאנל אישר, ולכן אף פעם לא "הכי טוב".
export function passOutcome(play, target, d) {
  const me = play.live('me', d), from = play.live(target, d), lofted = meters(me, from) > 30, v = lofted ? 19 : 16;
  // מי שבריצה מקבל את הכדור לפניו
  const lead = play.runs ? meters(me, play.live(target, d + meters(me, from) / v * 1000)) / v * 1000 : 0, to = play.runs ? play.live(target, d + lead) : from, D = meters(me, to), abs = !!play.runs;
  const arrive = D / v, dx = (to[0] - me[0]) * W / D, dy = (to[1] - me[1]) * L / D;
  let cut = null, near = null;
  for (const id of play.away) {
    const p = play.live(id, d + lead * .5), px = (p[0] - me[0]) * W, py = (p[1] - me[1]) * L;
    const s = px * dx + py * dy, h = Math.abs(px * dy - py * dx);
    if (!lofted && s > 1 && s < D && h < .9 + Math.max(0, s / v - .3) * 5 && (!cut || s < cut.s)) cut = { id, s };
    const gap = meters(abs ? play.live(id, d + lead) : p, to) - Math.max(0, arrive - .4) * 5;
    if (!near || gap < near.gap) near = { id, gap };
  }
  if (lofted && near.gap < 0) cut = { id: near.id, s: D };
  const ms = x => Math.round(x * 1000), lerp = k => [me[0] + (to[0] - me[0]) * k, me[1] + (to[1] - me[1]) * k];
  if (cut) {
    const t = ms(cut.s / v), q = lerp(cut.s / D), on = [q[0], q[1] + 5 / L];
    return { kind: 'bad', state: 'cut', abs, durationMs: t + 900, tracks: { ball: [[0, ...me], [t, ...q], [t + 900, ...on]], [cut.id]: [[0, ...play.live(cut.id, d)], [t, ...q], [t + 900, ...on]] } };
  }
  const t = ms(arrive), tight = near.gap < 3.5, p = play.live(near.id, d);
  const tracks = { ball: [[0, ...me], [t, ...to]], [target]: abs ? [0, .25, .5, .75, 1].map(k => [ms(arrive * k), ...play.live(target, d + arrive * k * 1000)]) : [[0, ...to]] };
  if (tight) { const k = Math.max(0, 1 - 1.4 / Math.max(1.4, meters(p, to))); tracks[near.id] = [[0, ...p], [t + 300, p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k]]; }
  return { rec: target, kind: tight ? 'bad' : 'neutral', state: tight ? 'tight' : 'free', abs, durationMs: t + 700, tracks };
}

/* ---------- בעיטה לשער ומעבר שחקן ---------- */
// sc.moves אומר מה מותר במהלך: goal = בעיטה, beatL / beatR = לעבור את מי שלוחץ משמאלו או מימינו (מהעיניים של השחקן).
// free = מצליח. כמו במסירות, הכול מחושב מהמקום שבו כולם נמצאים ברגע הנגיעה
export const MOVES = ['goal', 'beatL', 'beatR'];
export const isMove = id => MOVES.includes(id);
const mt = p => [p[0] * W, p[1] * L], un = p => [p[0] / W, p[1] / L], POST = 3.3, SHOT = 26;
export function moveState(play, id, d) { return id === 'goal' ? shotPlan(play, d) : isMove(id) ? beatPlan(play, id, d) : passOutcome(play, id, d); }
export function moveOutcome(play, id, d) { return id === 'goal' ? shoot(play, d) : isMove(id) ? beat(play, id, d) : passOutcome(play, id, d); }

// מה קורה בתשובה כתובה. כשמי שלוחץ עליך הוא גם זה שחוטף, מחשבים מהמקום שבו הוא נמצא עכשיו: במסלול הכתוב הוא היה רץ אחורה אל הכדור
export function optionOutcome(play, o, d) {
  if (isMove(o.target)) return moveOutcome(play, o.target, d);
  return play.sc.id.startsWith('p3-') && o.id !== play.sc.correctOptionId && o.outcome.tracks[play.presser] ? passOutcome(play, o.target, d) : o.outcome;
}

// שתי הפינות: מי חוסם בדרך, והאם השוער מגיע. מכוונים לנקודה על קו השער, ומשם הכדור ממשיך עד הרשת. נבחרת הפינה הטובה
function shotPlan(play, d, from = mt(play.live('me', d)), wait = 0) {
  const k = mt(guard(un(from)));
  let best = null;
  for (const side of [-1, 1]) {
    const gx = W / 2 + side * POST - from[0], g = Math.hypot(gx, from[1]), ux = gx / g, uy = -from[1] / g, deep = Math.min(1.7 / -uy, ux * side > 0 ? .3 / (ux * side) : 9), D = g + deep, to = [from[0] + ux * D, from[1] + uy * D], line = p => [(p[0] - from[0]) * ux + (p[1] - from[1]) * uy, Math.abs((p[0] - from[0]) * uy - (p[1] - from[1]) * ux)];
    let cut = null; for (const id of play.away) if (id !== 'gkA') { const p = mt(play.live(id, d + wait)), [s, h] = line(p); if (s > .6 && s < D && h < .7 + Math.max(0, s / SHOT - .25) * 4 && (!cut || s < cut.s)) cut = { id, s }; }
    const [ks, kh] = line(k), reach = .8 + Math.max(0, ks / SHOT - .25) * 4, room = kh - reach, state = cut ? 'block' : room > 0 && D < 27 ? 'free' : 'save', rank = { free: 2, save: 1, block: 0 }[state];
    if (!best || rank > best.rank || (rank === best.rank && room > best.room)) best = { state, rank, room, side, to, D, ux, uy, cut, ks, k, from };
  }
  return best;
}
const goalAt = (p, t0) => ({ from: Math.round(t0), to: Math.round(t0 + p.D / SHOT * 1000), dir: p.side });
function shoot(play, d) {
  const p = shotPlan(play, d), me = play.live('me', d), t = Math.round(p.D / SHOT * 1000), on = s => un([p.from[0] + p.ux * s, p.from[1] + p.uy * s]);
  if (p.state === 'free') return { kind: 'good', state: 'free', abs: true, goal: { ...goalAt(p, 0), seg: 1 }, durationMs: t + 1300, tracks: { ball: [[0, ...me], [t, ...un(p.to)]] }, events: [] };
  if (p.state === 'save') {
    const s = p.ks, q = on(s), ts = Math.round(s / SHOT * 1000), hand = [q[0] - p.side * 1.5 / W, q[1]], k = play.live('gkA', d);
    return { kind: 'bad', state: 'save', abs: true, goal: { from: 0, to: ts, dir: p.side, seg: 1, saved: true }, durationMs: ts + 1300, events: [],
      tracks: { ball: [[0, ...me], [ts, ...q], [ts + 900, q[0] + p.side * 6 / W, -.03]], gkA: [[0, ...k], [Math.max(120, ts - 250), hand[0], hand[1]]] } };
  }
  const ts = Math.max(120, Math.round((p.cut.s - .35) / SHOT * 1000)), q = on(p.cut.s - .35), b = un([p.from[0] + p.ux * p.cut.s * .5 + p.uy * 3.5, p.from[1] + p.uy * p.cut.s * .5 - p.ux * 3.5]);
  return { kind: 'bad', state: 'block', abs: true, durationMs: ts + 1500, events: [{ at: Math.max(0, ts - 220), id: p.cut.id, do: 'tackle' }], loose: true,
    tracks: { ball: [[0, ...me], [ts, ...q], [ts + 420, ...b], [ts + 1400, b[0], b[1] + 2 / L]], [p.cut.id]: [[0, ...play.live(p.cut.id, d)], [ts, ...on(p.cut.s)]] } };
}

// הקו מתחיל אצלך, עובר לידו ונגמר איפה שהמהלך אומר (sc.beat). סגור = הוא עומד בצד הזה. מכוסה = יש אחריו עוד אחד שמגיע
function beatPlan(play, id, d) {
  const me = mt(play.live('me', d)), P = mt(play.live(play.presser, d)), G = Math.max(.6, Math.hypot(P[0] - me[0], P[1] - me[1])), u = [(P[0] - me[0]) / G, (P[1] - me[1]) / G], k = id === 'beatR' ? 1 : -1, r = [-u[1] * k, u[0] * k];
  const end = play.sc.beat?.[id], C = end ? mt(end) : [me[0] + u[0] * 7 + r[0] * 6, me[1] + u[1] * 7 + r[1] * 6], c = [C[0] - me[0], C[1] - me[1]], D = Math.hypot(...c);
  // כמה מהצד הזה פנוי: הזווית בינו לבין המקום שרצים אליו
  const open = Math.atan2(c[0] * r[0] + c[1] * r[1], c[0] * u[0] + c[1] * u[1]);
  const tm = Math.max(.62, Math.min(1.1, (G - 2.2) / 7.7)), go = Math.max(0, Math.min(2.9 * tm, G - 1.9)), F = [me[0] + u[0] * go - r[0] * .3, me[1] + u[1] * go - r[1] * .3];
  const near = Math.max(1.3, G - 4.5 * tm - .4), stand = [me[0] + u[0] * Math.max(near, go + 1), me[1] + u[1] * Math.max(near, go + 1)], B = [stand[0] + r[0] * 1.35, stand[1] + r[1] * 1.35];
  const tb = tm + Math.max(.3, Math.hypot(B[0] - F[0], B[1] - F[1]) / 5), te = tb + Math.max(.4, Math.hypot(C[0] - B[0], C[1] - B[1]) / 6.6);
  const plan = { me, P, u, r, k, C, F, B, stand, tm, tb, te, G, open };
  if (C[0] < .8 || C[0] > W - .8 || C[1] < 1.5 || D < 3 || open < .42) return { ...plan, state: 'shut' };
  let cut = null;
  for (let t = tb; t <= te + .01; t += .1) { const q = (t - tb) / (te - tb), x = B[0] + (C[0] - B[0]) * q, y = B[1] + (C[1] - B[1]) * q;
    for (const o of play.away) if (o !== play.presser && o !== 'gkA' && !cut) { const p = mt(play.live(o, d)); if (Math.hypot(p[0] - x, p[1] - y) < .8 + Math.max(0, t - .5) * 4.6) cut = { id: o, t, at: [x, y] }; } }
  return { ...plan, cut, state: cut ? 'cover' : 'free' };
}
function beat(play, id, d) {
  const p = beatPlan(play, id, d), then = p.state === 'free' && play.sc.after?.[id], ms = x => Math.round(x * 1000), rid = play.presser, ST = .06;
  // נקודות הדרך: התקרבות איטית עם הטעיה לצד השני, ואז האצה לידו
  const stopAt = p.state === 'shut' ? p.tm + .28 : p.cut ? p.cut.t : Infinity;
  const K = p.state === 'shut' ? [[0, p.me], [p.tm, p.F], [p.tm + .28, [p.stand[0] + p.r[0] * .5 - p.u[0] * .6, p.stand[1] + p.r[1] * .5 - p.u[1] * .6]]] : [[0, p.me], [p.tm, p.F], [p.tb, p.B], [p.te, p.C]];
  const last = K.at(-1), prev = K.at(-2), sp = Math.min(6.6, Math.hypot(last[1][0] - prev[1][0], last[1][1] - prev[1][1]) / (last[0] - prev[0])), dir = [(last[1][0] - prev[1][0]), (last[1][1] - prev[1][1])], dn = Math.hypot(...dir) || 1;
  const cd = [p.C[0] - p.B[0], p.C[1] - p.B[1]], cn = Math.hypot(...cd) || 1;   // עד ההטעיה רצים ישר אליו, ואז חיתוך חד אחד ומשם ישר. בלי עיקולים
  const tan = K.map((a, i) => i === 0 ? [p.u[0] * 2.6, p.u[1] * 2.6] : i === 1 ? [p.u[0] * 1.5, p.u[1] * 1.5] : i === 2 && K.length === 4 ? [cd[0] / cn * 5.6, cd[1] / cn * 5.6] : i === K.length - 1 ? [dir[0] / dn * sp, dir[1] / dn * sp] : [0, 1].map(j => (K[i + 1][1][j] - K[i - 1][1][j]) / (K[i + 1][0] - K[i - 1][0])));
  const pos = t => {
    if (t >= last[0]) { const e = (t - last[0]), far = sp * .55 * (1 - Math.exp(-e / .55)); return [last[1][0] + dir[0] / dn * far, last[1][1] + dir[1] / dn * far]; }
    let i = 1; while (t > K[i][0]) i++; const a = K[i - 1], b = K[i], h = b[0] - a[0], x = (t - a[0]) / h, x2 = x * x, x3 = x2 * x;
    return [0, 1].map(j => (2 * x3 - 3 * x2 + 1) * a[1][j] + (x3 - 2 * x2 + x) * h * tan[i - 1][j] + (3 * x2 - 2 * x3) * b[1][j] + (x3 - x2) * h * tan[i][j]);
  };
  // הכדור: נגיעות קטנות, ונגיעה אחת גדולה ברגע שעוברים אותו
  const ball = t => { const a = pos(Math.max(0, t - .03)), b = pos(t + .05), v = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(...v) || 1, q = pos(t), g = .6 + .4 * Math.sin(Math.max(0, t) * 5) ** 2 + 1.2 * Math.exp(-(((t - p.tb + .05) / .24) ** 2)), w = soft(t / .25); return [q[0] + (v[0] * g - v[1] * .34) / n * w, q[1] + (v[1] * g + v[0] * .34) / n * w]; };   // ליד רגל ימין, כדי שהגוף לא יסתיר אותו
  const far = p.state === 'free' ? then ? p.te : p.te + 1.9 : stopAt, tr = { ball: [], me: [] };
  for (let t = 0; t < far - ST / 2; t += ST) { tr.ball.push([ms(t), ...un(ball(t))]); }
  tr.ball[0] = [0, ...un(p.me)];
  const meEnd = p.state === 'free' ? p.te + 1.9 : stopAt + .5; for (let t = 0; t < meEnd; t += ST) tr.me.push([ms(t), ...un(pos(p.state === 'free' ? t : Math.min(t, stopAt + (1 - Math.exp(-(Math.max(0, t - stopAt)) / .25)) * .25)))]);
  // הוא נמשך להטעיה, נתקע רגע, ואז מסתובב ורודף
  const chase = [[0, ...un(p.P)]], start = p.stand.map((v, i) => v - p.r[i] * .75);
  if (p.state === 'shut') { const b = ball(stopAt), m = pos(stopAt), n = Math.hypot(b[0] - m[0], b[1] - m[1]) || 1; chase.push([ms(stopAt), ...un([b[0] + (b[0] - m[0]) / n * .55, b[1] + (b[1] - m[1]) / n * .55])]); }   // נעצר ליד הכדור ולא בתוך השחקן
  else { chase.push([ms(p.tm + .1), ...un(start)], [ms(p.tb + .15), ...un([start[0] - p.r[0] * .25, start[1] - p.r[1] * .25])]); const e = Math.min(meEnd, p.te + .5), q = pos(e), m = Math.hypot(q[0] - start[0], q[1] - start[1]), go = Math.min(1, 5 * (e - p.tb - .15) / m, Math.max(0, m - 2.2) / m); chase.push([ms(e), ...un([start[0] + (q[0] - start[0]) * go, start[1] + (q[1] - start[1]) * go])]); }
  tr[rid] = chase;
  const out = { kind: 'bad', state: p.state, abs: true, tracks: tr, beat: { dir: p.k, past: ms(p.tb), at: ms(Math.max(0, p.tm - .36)), end: ms(p.state === 'free' ? p.te : stopAt) }, events: [{ at: ms(Math.max(.05, p.tm)), id: 'me', do: 'touch' }] };
  if (p.state !== 'free') {
    const thief = p.cut?.id || rid, q = un(ball(stopAt)), t = ms(stopAt);
    tr.ball.push([t, ...q], [t + 900, q[0], q[1] + 5 / L]); out.node = tr.ball.length - 2; out.rec = thief;
    if (p.cut) tr[thief] = [[0, ...play.live(thief, d)], [ms(Math.max(0, stopAt - 1.6)), ...play.live(thief, d)], [t, ...q]].filter((k, i, a) => !i || k[0] > a[i - 1][0]);
    out.events.push({ at: Math.max(0, t - 260), id: thief, do: 'tackle' }); out.durationMs = t + 1100; return out;
  }
  out.kind = 'good'; out.events.push({ at: ms(p.tb - .1), id: 'me', do: 'touch' }); out.durationMs = ms(p.te) + 700;
  if (then) {                                          // מה עושים אחרי שעברנו: בועטים, או מוסרים לאחור למי שבא
    let t = p.te, at = ball(t); tr.ball.push([ms(t), ...un(at)]); out.events.push({ at: ms(t - .24), id: 'me', do: 'kick', to: null });
    if (then !== 'goal') {
      const to = mt(play.sc.arrive || play.live(then, d + ms(t))), D = Math.hypot(to[0] - at[0], to[1] - at[1]); out.events.at(-1).to = un(to); t += D / 15; const run = play.live(then, d);
      tr[then] = [[0, ...run], [ms(Math.max(.1, t - meters(run, un(to)) / 6)), ...run], [ms(t), ...un(to)]].filter((k, i, a) => !i || k[0] > a[i - 1][0]); tr.ball.push([ms(t), ...un([to[0], to[1] - .5])]); at = [to[0], to[1] - .5]; out.events.push({ at: ms(t - .24), id: then, do: 'kick' });
    }
    // בודקים מול השוער מהמקום שממנו בועטים
    const s = shotPlan(play, d, at, ms(t)); out.last = s.state; out.goal = { ...goalAt(s, ms(t)), seg: tr.ball.length }; tr.ball.push([out.goal.to, ...un(s.to)]); out.events.at(-1).to = un(s.to);
    out.durationMs = out.goal.to + 1100;
  }
  return out;
}

// אותו תרחיש בצד ההפוך, כולל הטקסטים
const LR = { 'ימני': 'שמאלי', 'שמאלי': 'ימני', 'ימינה': 'שמאלה', 'שמאלה': 'ימינה', 'ימין': 'שמאל', 'שמאל': 'ימין' };
export const swapLR = s => String(s).replace(/(^|[\s(\u05BE"'\u05F4])([הלבמו]?)(ימני|שמאלי|ימינה|שמאלה|ימין|שמאל)(?=[\s.,:;!?)\u05BE"'\u05F4]|$)/g, (_, a, pre, w) => a + pre + LR[w]);
export function mirror(sc) {
  const m = structuredClone(sc), flip = tr => tr.forEach(p => { p[1] = 1 - p[1]; });
  const all = o => Object.values(o?.tracks || {}).forEach(flip);
  for (const o of m.options) for (const g of [o.outcome?.goal, o.outcome?.shot]) if (g) g.dir = -g.dir;   // השוער קופץ לצד של הבעיטה
  m.entities.forEach(e => flip(e.track)); m.options.forEach(o => all(o.outcome)); all(m.timeoutOutcome);
  // ימין ושמאל של מעבר שחקן מתחלפים, והמקומות שרצים אליהם מתהפכים
  const LRm = id => id === 'beatL' ? 'beatR' : id === 'beatR' ? 'beatL' : id, keys = o => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [LRm(k), v]));
  if (m.moves) { m.moves = m.moves.map(LRm); m.after = keys(m.after); m.beat = keys(m.beat); for (const k in m.beat) m.beat[k][0] = 1 - m.beat[k][0]; if (m.arrive) m.arrive[0] = 1 - m.arrive[0]; m.options.forEach(o => { o.id = LRm(o.id); o.target = LRm(o.target); }); m.correctOptionId = LRm(m.correctOptionId); }
  m.mirrored = true; return m;
}

// מהירות אמיתית לכדור. מסירה קצרה נוסעת בממוצע כ-13 מטר בשנייה, החלפת צד ארוכה כ-20, ובעיטה עד 26.
// קטע מהיר מזה נמתח, וכל השחקנים נמתחים איתו, כך שכולם מגיעים לאותם מקומות ביחד עם הכדור. hold = הזמן עד שהרגל פוגעת בכדור
export function realPace(out, hold = 0, shot = false) {
  const tr = out?.tracks?.ball; if (!tr || tr.length < 2) return out;
  const old = tr.map(n => n[0]), now = [old[0]];
  for (let i = 1; i < tr.length; i++) {
    const D = meters(tr[i - 1].slice(1), tr[i].slice(1)), kick = (shot && i === 1) || out.goal?.seg === i || (out.shot && out.shot.to === old[i]), v = kick ? SHOT : Math.min(20, 11 + D * .2);
    now.push(now[i - 1] + Math.max(old[i] - old[i - 1], Math.round((D < 3 && i > 1 ? 0 : D / v * 1000) + (i === 1 ? hold : 0))));
  }
  if (now.every((x, i) => x === old[i])) return out;
  const warp = x => { let i = 1; while (i < old.length - 1 && x > old[i]) i++; const a = old[i - 1], b = old[i]; return x >= b ? x - b + now[i] : Math.round(now[i - 1] + (x - a) * (now[i] - now[i - 1]) / (b - a || 1)); };
  const o = structuredClone(out); for (const id in o.tracks) o.tracks[id].forEach(n => { n[0] = warp(n[0]); });
  for (const g of [o.goal, o.shot]) if (g) { g.from = warp(g.from); g.to = warp(g.to); }
  o.events?.forEach(e => { e.at = warp(e.at); }); o.durationMs = warp(o.durationMs); return o;
}

// "תמונה בראש": על מי שואלים. שני חברים בכיוונים שונים, והיריב הכי קרוב אם ברור מי זה.
export function memoryTargets(play, names, rnd = Math.random) {
  const me = play.live('me', play.T), pos = id => play.live(id, play.T), dir = id => bearing(me, pos(id));
  const mates = play.home.filter(id => names[id] && id !== 'gk' && meters(pos(id), me) < 34).map(id => [rnd(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const near = [...play.away].sort((a, b) => meters(pos(a), me) - meters(pos(b), me));
  const clear = near.length > 1 && meters(pos(near[1]), me) - meters(pos(near[0]), me) > 1.5;
  const need = clear ? 2 : 3, out = [];
  for (const gap of [.6, .3, 0]) for (const id of mates) if (out.length < need && !out.includes(id) && [...out, ...(clear ? [near[0]] : [])].every(o => Math.abs(angleDiff(dir(id), dir(o))) >= gap)) out.push(id);
  return clear ? [...out, near[0]] : out;
}

// בעיטות לשער: הכדור הולך לפינה הרחוקה ונכנס לרשת, במקום לעבור דרך השוער. מחזיר מתי נבעט ולאן.
export function aimShot(out) {
  const tr = out?.tracks?.ball, e = tr?.at(-1), a = tr?.at(-2);
  if (!a || e[2] < .985 || Math.abs(e[1] - .5) > .06 || a[2] > .985) return null;
  if (!out.shot) { if (Math.abs(e[1] - .5) < .045) e[1] = .5 + (a[1] > .5 ? -1 : 1) * .041; e[2] = 1.013; out.shot = { from: a[0], to: e[0], dir: Math.sign(e[1] - .5) }; }
  return out.shot;
}
// מה השחקנים עושים עם הכדור אחרי ההחלטה: מי עוצר, מי בועט ומי מתקל, ומתי
export function ballEvents(play, d, out, isTimeout) {
  if (out.events) return out.events.map(e => ({ ...e })).sort((a, b) => a.at - b.at);
  const all = play.ballTrack(d, out, isTimeout) || [], held = play.keep(d, out, isTimeout), tr = held.id ? all.slice(0, held.node + 1) : all, skip = isTimeout ? (out.tracks[play.presser]?.[1]?.[0] || 0) : 0, ids = [...play.home, ...play.away], ev = [];
  const who = tr.map(([ms, x, y]) => {           // מי הכי קרוב לכדור בכל נקודה
    const near = ids.map(id => [meters(play.after(id, d, Math.max(0, ms - skip), out, isTimeout), [x, y]), id]).sort((a, b) => a[0] - b[0])[0];
    return y < .985 && y > .002 && near?.[0] < 2.6 ? near[1] : null;
  });
  if (held.id) who[held.node] = held.id;
  for (let i = 1; i < tr.length; i++) {
    const id = who[i], s = held.id && i === held.node ? held.at : Math.max(0, tr[i][0] - skip), n = tr[i + 1], last = ev.at(-1); if (!id) continue;
    const far = n ? meters(tr[i].slice(1), n.slice(1)) : 0;
    if (far > 9 && who[i + 1] !== id) { ev.push({ at: Math.max(0, s - 200), id, do: 'kick', look: n.slice(1) }); continue; }
    if (last?.id === id) continue;               // ממשיך לרוץ עם הכדור
    const v = meters(play.after(id, d, Math.max(0, s - 300), out, isTimeout), play.after(id, d, s, out, isTimeout)) / .3;
    ev.push({ at: Math.max(0, s - 200), id, do: play.away.includes(id) && v > 3.2 && far < 3 ? 'tackle' : 'trap' });
  }
  return ev;
}
