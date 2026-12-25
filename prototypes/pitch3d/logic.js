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
  live(id, t) {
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
    const base = this.live(id, d), tr = outcome.tracks[id];
    if (!tr) return this.live(id, id === this.presser ? d : d + s);
    const skip = isTimeout ? (outcome.tracks[this.presser]?.[1]?.[0] || 0) : 0;
    const p = at(tr, s + skip), z = at(tr, skip), k = Math.max(0, 1 - s / 500);
    return [p[0] + (base[0] - z[0]) * k, p[1] + (base[1] - z[1]) * k];
  }
}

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
  const me = play.live('me', d), to = play.live(target, d), D = meters(me, to), lofted = D > 30;
  const v = lofted ? 19 : 16, arrive = D / v, dx = (to[0] - me[0]) * W / D, dy = (to[1] - me[1]) * L / D;
  let cut = null, near = null;
  for (const id of play.away) {
    const p = play.live(id, d), px = (p[0] - me[0]) * W, py = (p[1] - me[1]) * L;
    const s = px * dx + py * dy, h = Math.abs(px * dy - py * dx);
    if (!lofted && s > 1 && s < D && h < .9 + Math.max(0, s / v - .3) * 5 && (!cut || s < cut.s)) cut = { id, s };
    const gap = meters(p, to) - Math.max(0, arrive - .4) * 5;
    if (!near || gap < near.gap) near = { id, gap };
  }
  if (lofted && near.gap < 0) cut = { id: near.id, s: D };
  const ms = x => Math.round(x * 1000), lerp = k => [me[0] + (to[0] - me[0]) * k, me[1] + (to[1] - me[1]) * k];
  if (cut) {
    const t = ms(cut.s / v), q = lerp(cut.s / D), on = [q[0], q[1] + 5 / L];
    return { kind: 'bad', state: 'cut', durationMs: t + 900, tracks: { ball: [[0, ...me], [t, ...q], [t + 900, ...on]], [cut.id]: [[0, ...play.live(cut.id, d)], [t, ...q], [t + 900, ...on]] } };
  }
  const t = ms(arrive), tight = near.gap < 3.5, p = play.live(near.id, d);
  const tracks = { ball: [[0, ...me], [t, ...to]], [target]: [[0, ...to]] };
  if (tight) { const k = Math.max(0, 1 - 1.4 / Math.max(1.4, meters(p, to))); tracks[near.id] = [[0, ...p], [t + 300, p[0] + (to[0] - p[0]) * k, p[1] + (to[1] - p[1]) * k]]; }
  return { kind: tight ? 'bad' : 'neutral', state: tight ? 'tight' : 'free', durationMs: t + 700, tracks };
}

// אותו תרחיש בצד ההפוך, כולל הטקסטים
const LR = { 'ימני': 'שמאלי', 'שמאלי': 'ימני', 'ימינה': 'שמאלה', 'שמאלה': 'ימינה', 'ימין': 'שמאל', 'שמאל': 'ימין' };
export const swapLR = s => String(s).replace(/(^|[\s(\u05BE"'\u05F4])([הלבמו]?)(ימני|שמאלי|ימינה|שמאלה|ימין|שמאל)(?=[\s.,:;!?)\u05BE"'\u05F4]|$)/g, (_, a, pre, w) => a + pre + LR[w]);
export function mirror(sc) {
  const m = structuredClone(sc), flip = tr => tr.forEach(p => { p[1] = 1 - p[1]; });
  const all = o => Object.values(o?.tracks || {}).forEach(flip);
  m.entities.forEach(e => flip(e.track)); m.options.forEach(o => all(o.outcome)); all(m.timeoutOutcome);
  m.mirrored = true; return m;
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
  const tr = out.tracks.ball || [], skip = isTimeout ? (out.tracks[play.presser]?.[1]?.[0] || 0) : 0, ids = [...play.home, ...play.away], ev = [];
  const who = tr.map(([ms, x, y]) => {           // מי הכי קרוב לכדור בכל נקודה
    const near = ids.map(id => [meters(play.after(id, d, Math.max(0, ms - skip), out, isTimeout), [x, y]), id]).sort((a, b) => a[0] - b[0])[0];
    return y < .985 && near?.[0] < 2.6 ? near[1] : null;
  });
  for (let i = 1; i < tr.length; i++) {
    const id = who[i], s = Math.max(0, tr[i][0] - skip), n = tr[i + 1], last = ev.at(-1); if (!id) continue;
    const far = n ? meters(tr[i].slice(1), n.slice(1)) : 0;
    if (far > 9 && who[i + 1] !== id) { ev.push({ at: Math.max(0, s - 130), id, do: 'kick' }); continue; }
    if (last?.id === id) continue;               // ממשיך לרוץ עם הכדור
    const v = meters(play.after(id, d, Math.max(0, s - 300), out, isTimeout), play.after(id, d, s, out, isTimeout)) / .3;
    ev.push({ at: Math.max(0, s - 200), id, do: play.away.includes(id) && v > 3.2 && far < 3 ? 'tackle' : 'trap' });
  }
  return ev;
}
