// הליגה של השחקן: המדים והאצטדיון. האפליקציה שומרת את הליגה באותו מכשיר (prototypes/app, המפתח team).
// הצבעים זהים לאפליקציה (KITS שם). מדים ואצטדיונים מומצאים, בלי מועדונים אמיתיים
// c: חולצה, d: צבע שני, p: דוגמה, num: מספר, plate: רקע נקי מתחת למספר כדי שייקרא
const KIT = [
  { c: 0xf2efe6, d: 0x2e6b4f, p: 'plain', num: 0x1d4535, shorts: 0x2e6b4f, socks: 0xf2efe6 },
  { c: 0xf2efe6, d: 0x3d7bd9, p: 'stripes', num: 0x12305e, plate: 0xf2efe6, shorts: 0x3d7bd9, socks: 0xf2efe6 },
  { c: 0x1f3f8f, d: 0xf2efe6, p: 'sash', num: 0xf2efe6, plate: 0x1f3f8f, shorts: 0xf2efe6, socks: 0x1f3f8f },
  { c: 0xf2efe6, d: 0x23262e, p: 'halves', num: 0xc9a24a, plate: 0x23262e, shorts: 0x23262e, socks: 0xf2efe6 },
  { c: 0x2c66de, d: 0xf2efe6, p: 'shoulders', num: 0xf2efe6, shorts: 0xf2efe6, socks: 0x2c66de }
];
// השוער שלנו: צבע שלא מתבלבל עם החולצות שלנו ולא עם השוער שלהם, שתמיד סגול
const KEEPER = [0x1f8fc4, 0x2f9e62, 0x8fbf2f, 0x1f8fc4, 0x8fbf2f];
// tiers: יציעים, כל אחד [שפה קדמית, שפה אחורית, שורות], כשכל שפה היא [מרחק החוצה, גובה]. on: באילו קטעים סביב המגרש (ראו ringPath)
const SIDES = [[0, 16], [28, 44], [56, 72], [84, 100]], RING = [[0, 112]];
const STADIUM = [
  { tiers: [[[.6, .4], [4.6, 2.5], 5]], on: [[59, 68], [86, 98]], fill: .4, lum: 1.5, haze: 0x6f8577, sky: ['#5c8fa8', '#a9bfae', '#e8c48d'], trees: ['#36554a', '#46685a', 26, 11], fence: true, house: true, around: 0x56653a,
    grass: { tone: [1.55, 1.04, 1.15], patches: 1, check: 0 }, light: { sky: 0xdfeeff, ground: 0x5a5a34, amb: 1.75, sun: 0xffe9c4, power: 3.7 }, loud: .22 },
  { tiers: [[[.6, 1.1], [8.4, 5.6], 9]], on: SIDES, fill: .62, lum: 1.15, haze: 0x46566e, sky: ['#2b4568', '#6d6a78', '#c9825e'], trees: ['#1d2e33', '#26393d', 34, 13], ads: true, towers: true, around: 0x2b3230,
    grass: { tone: [1.08, .98, 1], patches: .3, check: 0 }, light: { sky: 0xd4dcf4, ground: 0x3a4f2c, amb: 1.35, sun: 0xffecd2, power: 3.8 }, loud: .45 },
  { tiers: [[[.6, 1.1], [14.6, 8.8], 16]], on: RING, fill: .93, lum: 1.15, haze: 0x42535f, sky: ['#0b1730', '#14233f', '#24406b'], roof: [16.5, 9.5, 15, 5], ads: true, towers: true, around: 0x23282c,
    grass: { tone: [1, 1, 1], patches: 0, check: 0 }, loud: .7 },
  { tiers: [[[.6, 1.1], [14.6, 8.8], 16], [[15.4, 12.2], [31.4, 24.2], 16]], on: RING, fill: .94, lum: 1.3, haze: 0x42535f, sky: ['#070d1f', '#0f1c3a', '#1b2f5c'], roof: [32, 24, 33, 11], ads: true, around: 0x23282c,
    grass: { tone: [.96, 1.02, 1], patches: 0, check: 1 }, loud: .9 },
  { tiers: [[[.6, 1.1], [10.2, 6.8], 11], [[11, 9.6], [19.2, 16.6], 9], [[20, 19.4], [28.6, 29], 9]], on: RING, fill: .98, mosaic: true, lum: 1.35, haze: 0x3e5070, sky: ['#050a1a', '#0c1730', '#16264f'], roof: [29.5, 29, 38, 7], ads: true, around: 0x23282c,
    grass: { tone: [.92, 1.05, 1], patches: 0, check: 1 }, light: { sky: 0xdbe6ff, ground: 0x35502f, amb: 1.4, sun: 0xfff6e8, power: 4.1 }, loud: 1 }
];
const LIGHT = { sky: 0xd9e6ff, ground: 0x3a4f2c, amb: 1.3, sun: 0xfff3e0, power: 3.9 };
export function league() {
  let n = 0; const asked = new URLSearchParams(location.search).get('lg');       // lg: לבדיקות
  try { n = asked ?? JSON.parse(localStorage.getItem('pressure.team'))?.n; } catch { /* אין שמירה */ }
  n = Math.max(0, Math.min(4, Math.floor(Number(n)) || 0));
  return { n, kit: KIT[n], keeper: KEEPER[n], light: LIGHT, ...STADIUM[n] };
}
