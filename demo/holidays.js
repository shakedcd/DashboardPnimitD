/* Israeli holidays and rest days, computed on the phone from the Hebrew calendar (no network).
   Holidays.of('2026-09-12') -> { name, off, eve } or null.  Holidays.rest(iso) -> Friday, Saturday or a holiday off-day. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Holidays = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  let fmt = null;
  try { fmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch (e) { fmt = null; }

  const D = (iso) => new Date(iso + 'T12:00:00Z');
  const shift = (iso, n) => { const d = D(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = (iso) => D(iso).getUTCDay();
  const hebCache = new Map();
  function heb(iso) {
    if (hebCache.has(iso)) return hebCache.get(iso);
    let r = null;
    if (fmt) {
      const parts = fmt.formatToParts(D(iso));
      const m = (parts.find((p) => p.type === 'month') || {}).value || '';
      const d = +((parts.find((p) => p.type === 'day') || {}).value || 0);
      if (m && d) r = { m: m.replace('Tishrei', 'Tishri').replace('Tammuz', 'Tamuz'), d };
    }
    hebCache.set(iso, r);
    return r;
  }

  // [month, day, name, official day off, eve of a holiday]
  const FIXED = [
    ['Elul', 29, 'ערב ראש השנה', 0, 1],
    ['Tishri', 1, 'ראש השנה', 1], ['Tishri', 2, 'ראש השנה', 1],
    ['Tishri', 9, 'ערב יום כיפור', 0, 1], ['Tishri', 10, 'יום כיפור', 1],
    ['Tishri', 14, 'ערב סוכות', 0, 1], ['Tishri', 15, 'סוכות', 1],
    ['Tishri', 16, 'חול המועד סוכות'], ['Tishri', 17, 'חול המועד סוכות'], ['Tishri', 18, 'חול המועד סוכות'],
    ['Tishri', 19, 'חול המועד סוכות'], ['Tishri', 20, 'חול המועד סוכות'],
    ['Tishri', 21, 'הושענא רבה', 0, 1], ['Tishri', 22, 'שמחת תורה', 1],
    ['Shevat', 15, 'ט"ו בשבט'],
    ['Nisan', 14, 'ערב פסח', 0, 1], ['Nisan', 15, 'פסח', 1],
    ['Nisan', 16, 'חול המועד פסח'], ['Nisan', 17, 'חול המועד פסח'], ['Nisan', 18, 'חול המועד פסח'], ['Nisan', 19, 'חול המועד פסח'],
    ['Nisan', 20, 'ערב שביעי של פסח', 0, 1], ['Nisan', 21, 'שביעי של פסח', 1],
    ['Iyar', 18, 'ל"ג בעומר'], ['Iyar', 28, 'יום ירושלים'],
    ['Sivan', 5, 'ערב שבועות', 0, 1], ['Sivan', 6, 'שבועות', 1],
  ];
  const PURIM_MONTHS = ['Adar', 'Adar II'];

  const cache = new Map();
  function compute(iso) {
    const h = heb(iso);
    if (!h) return null;
    const { m, d } = h;
    const wd = dow(iso);
    const hit = FIXED.find((f) => f[0] === m && f[1] === d);
    if (hit) return { name: hit[2], off: !!hit[3], eve: !!hit[4] };
    if (PURIM_MONTHS.includes(m)) {
      if (d === 14) return { name: 'פורים', off: false, eve: false };
      if (d === 15) return { name: 'שושן פורים', off: false, eve: false };
    }
    // Hanukkah: eight days starting on 25 Kislev.
    for (let k = 0; k < 8; k++) {
      const b = heb(shift(iso, -k));
      if (b && b.m === 'Kislev' && b.d === 25) return { name: 'חנוכה', off: false, eve: false };
    }
    // Holocaust Remembrance Day: 27 Nisan, moved off Friday and Sunday.
    if (m === 'Nisan' && d >= 26 && d <= 28) {
      const w27 = (wd + (27 - d) + 14) % 7;
      const actual = w27 === 5 ? 26 : w27 === 0 ? 28 : 27;
      if (d === actual) return { name: 'יום השואה', off: false, eve: false };
    }
    // Memorial Day and Independence Day: 4-5 Iyar, moved so neither touches Shabbat.
    if (m === 'Iyar' && d >= 2 && d <= 6) {
      const w5 = (wd + (5 - d) + 14) % 7;
      const indep = w5 === 5 ? 4 : w5 === 6 ? 3 : w5 === 1 ? 6 : 5;
      if (d === indep) return { name: 'יום העצמאות', off: true, eve: false };
      if (d === indep - 1) return { name: 'יום הזיכרון', off: false, eve: true };
    }
    // Tisha B'Av: 9 Av, or the 10th when the 9th is Shabbat.
    if (m === 'Av' && ((d === 9 && wd !== 6) || (d === 10 && wd === 0))) return { name: 'תשעה באב', off: false, eve: false };
    return null;
  }

  function of(iso) {
    if (!cache.has(iso)) cache.set(iso, compute(iso));
    return cache.get(iso);
  }
  /** Friday, Saturday, or an official holiday off-day. */
  function rest(iso) {
    const wd = dow(iso);
    const h = of(iso);
    return wd >= 5 || !!(h && h.off);
  }
  return { of, rest };
});
