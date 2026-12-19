/* The invented ward: a rota built on the device, in the grid layout of a ward's Google Sheet.
   Nobody in it is a real person, and nothing is read from or sent to the network.
     RotaDemo.table('2026-12')      one month tab, in the shape Google returns it
     RotaDemo.day('2026-12-19')     the schedule that tab was written from (the tests compare the two)
     RotaDemo.needs('2027-01')      the on-calls every day of a month needs
     RotaDemo.leave('2027-01')      the approved leave of each resident in that month
     RotaDemo.requests('2027-01')   what each resident asked for (invented, like the residents)
   A month that the scheduling area published is passed in as `plans` ({ '2027-01': assign }) and takes the
   place of the generator's own on-calls for that month.
   Works in the browser (window.RotaDemo) and in Node. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./holidays.js') : root.Holidays, node ? require('./parse.js') : root.Rota);
  if (node) module.exports = api;
  else root.RotaDemo = api;
})(typeof self !== 'undefined' ? self : this, function (H, R) {
  'use strict';

  // The staff. Seniors are written by surname and residents by first name, as wards usually do.
  const SENIORS = ['לביא', 'שגיא', 'הראל', 'ארבל', 'גלבוע']; // the head of the ward comes first
  const HEAD = SENIORS[0];
  const RESIDENTS = ['אביגיל', 'אופיר', 'בועז', 'דפנה', 'הילה', 'זיו', 'חגי', 'טליה', 'יונתן', 'ליאת', 'נגה', 'רותם'];
  const ALL = [...SENIORS, ...RESIDENTS];
  // The same names in Latin letters, for the English view of the scheduling area.
  const EN = { 'לביא': 'Lavi', 'שגיא': 'Sagi', 'הראל': 'Harel', 'ארבל': 'Arbel', 'גלבוע': 'Gilboa', 'אביגיל': 'Avigail', 'אופיר': 'Ofir', 'בועז': 'Boaz', 'דפנה': 'Dafna', 'הילה': 'Hila', 'זיו': 'Ziv', 'חגי': 'Hagai', 'טליה': 'Talia', 'יונתן': 'Yonatan', 'ליאת': 'Liat', 'נגה': 'Noga', 'רותם': 'Rotem' };
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const WORD = { vacation: 'חופש', sick: 'מחלה', reserve: 'מילואים', away: 'כנס' };
  const PLACES = ['טיפול נמרץ', 'קרדיולוגיה', 'המטולוגיה']; // a month in another department
  const CLINIC = { 'שגיא': 1, 'הראל': 2, 'ארבל': 3, 'גלבוע': 4 }; // each senior's weekly clinic day
  const TEACHERS = ['הראל', 'גלבוע', 'אביגיל', 'בועז', 'דפנה', 'חגי', 'ליאת', 'רותם'];
  const TEACH_MONTHS = new Set([11, 12, 1, 3, 4, 5, 6]); // medical students come during the academic year
  const ER_DAYS = new Set([0, 2, 4, 6]); // the ward staffs the emergency room on these weekdays
  const FIRST = '2025-01'; // the first month tab of the demo sheet
  const AHEAD = 0; // the sheet is written up to the current month; the next month is what the scheduling area works on

  /* ---------- dates and chance ---------- */
  const MS = 864e5;
  const EPOCH = Date.UTC(2024, 11, 1); // the days are built in order from here, a month before the first tab
  const pad = (n) => String(n).padStart(2, '0');
  const num = (iso) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - EPOCH) / MS);
  const isoOf = (n) => new Date(EPOCH + n * MS).toISOString().slice(0, 10);
  const wdOf = (n) => new Date(EPOCH + n * MS).getUTCDay();
  const sunday = (n) => n - wdOf(n);
  const monthsOf = (iso) => +iso.slice(0, 4) * 12 + +iso.slice(5, 7) - 1;

  /** A number in [0, 1) that depends only on its key: the same key gives the same number on every device. */
  function rnd(...key) {
    let h = 2166136261;
    for (const ch of key.join('|')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const int = (below, ...key) => Math.floor(rnd(...key) * below);
  const shuffled = (list, ...key) => list.map((x) => [rnd(...key, x), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);

  /* ---------- absences ---------- */
  // Planned per person and year from the keys alone, so a month looks the same whichever month is asked for first.
  const plans = new Map();
  function plan(person, year) {
    const key = `${person}|${year}`;
    if (plans.has(key)) return plans.get(key);
    const out = []; // [first day, last day, kind], the most binding kind first
    const jan1 = num(`${year}-01-01`);
    const senior = SENIORS.includes(person);
    const group = senior ? SENIORS : RESIDENTS;
    if (!senior && shuffled(RESIDENTS, 'reserve', year).indexOf(person) < 2) { // two residents serve in the reserves
      const from = jan1 + 20 + int(300, 'reserve-from', person, year);
      out.push([from, from + 13 + int(10, 'reserve-days', person, year), 'reserve']);
    }
    // One long vacation each, spread over the year so the ward is never emptied.
    const turn = shuffled(group, 'vacation', year).indexOf(person);
    const week = Math.floor(((turn + rnd('vacation-shift', year)) * 52) / group.length) % 52;
    const from = sunday(jan1 + week * 7 + 6);
    out.push([from, from + (rnd('vacation-weeks', person, year) < 0.45 ? 11 : 4), 'vacation']); // Sunday to Thursday, one week or two
    if (senior) {
      const conf = sunday(jan1 + ((week + 20 + int(12, 'away', person, year)) % 52) * 7 + 6) + 1 + int(2, 'away-day', person, year);
      out.push([conf, conf + 1 + int(2, 'away-days', person, year), 'away']); // a conference
    } else {
      const again = sunday(jan1 + ((week + 24 + int(5, 'short', person, year)) % 52) * 7 + 6) + int(3, 'short-day', person, year);
      out.push([again, again + 1 + int(2, 'short-days', person, year), 'vacation']); // and a short break half a year later
    }
    const times = senior ? 1 : 1 + int(3, 'sick-times', person, year);
    for (let i = 0; i < times; i++) {
      const day = jan1 + int(360, 'sick', person, year, i);
      out.push([day, day + (rnd('sick-days', person, year, i) < 0.35 ? 1 : 0), 'sick']);
    }
    plans.set(key, out);
    return out;
  }
  /** Why a person is away on a day ('vacation', 'sick', 'reserve', 'away'), or null. */
  function awayOn(person, n) {
    const year = +isoOf(n).slice(0, 4);
    for (const y of [year, year - 1]) { // a vacation that starts in the last week of December runs into January
      for (const [a, b, kind] of plan(person, y)) if (n >= a && n <= b) return kind;
    }
    return null;
  }

  /** One resident at a time spends a month in another department: { person, place } or null. */
  function rotation(n) {
    const m = monthsOf(isoOf(n));
    if (m % 3 === 2) return null;
    return { person: RESIDENTS[(m * 5 + 3) % RESIDENTS.length], place: PLACES[(m + Math.floor(m / 3)) % PLACES.length] };
  }

  /** Who belongs to the blue team and who to the orange one. Every two months half of each team changes sides. */
  const CIRCLE = shuffled(RESIDENTS, 'circle'); // a fixed order; the blue team is a window that moves along it
  const periods = new Map();
  function sides(n) {
    const period = Math.floor(monthsOf(isoOf(n)) / 2);
    if (!periods.has(period)) {
      const half = RESIDENTS.length / 2;
      const turn = (list, by, take) => list.map((_, i) => list[(i + by) % list.length]).slice(0, take);
      const seniors = SENIORS.slice(1);
      const team = { blue: [...turn(seniors, period, 2)], orange: [] };
      team.orange = seniors.filter((p) => !team.blue.includes(p));
      team.blue.push(...turn(CIRCLE, period * (half / 2), half));
      team.orange.push(...CIRCLE.filter((p) => !team.blue.includes(p)));
      team[period % 2 ? 'blue' : 'orange'].unshift(HEAD);
      periods.set(period, team);
    }
    return periods.get(period);
  }

  /* ---------- the days, one after another ---------- */
  // On-calls are handed out by who waited longest, so each day depends on the days before it. That is why the
  // days are always built in order from the same first day, and kept. A published plan changes the days of its
  // month and everything after them, so each set of plans has a series of days ("world") of its own.
  const worlds = new Map();
  function world(plans) {
    const months = Object.keys(plans || {}).filter((ym) => plans[ym]).sort();
    const key = months.length ? JSON.stringify(months.map((ym) => [ym, plans[ym]])) : '';
    if (!worlds.has(key)) {
      if (worlds.size > 6) worlds.delete([...worlds.keys()].find((k) => k !== '')); // the plain world is always kept
      const given = new Map(); // day number -> the on-calls a published plan set for it
      for (const ym of months) for (const iso of Object.keys(plans[ym])) given.set(num(iso), plans[ym][iso]);
      worlds.set(key, { built: [], last: { call: {}, weekend: {}, backup: {}, teach: {} }, given, months: new Set(months) });
    }
    return worlds.get(key);
  }
  const since = (map, p, n) => n - (map[p] === undefined ? -60 : map[p]);
  const restDay = (n) => { const hol = H ? H.of(isoOf(n)) : null; return wdOf(n) >= 5 || !!(hol && hol.off); };

  // The "כונן" column is typed by hand and not always the same way. parse.js lists who is written how
  // (BACKUP_PEOPLE), and the invented sheet repeats it: one senior appears by surname, by first name, by both,
  // or by first name and initial; another is sometimes misspelled.
  function typed(senior, n) {
    const e = ((R && R.BACKUP_PEOPLE) || []).find((x) => x.person === senior);
    if (!e) return senior;
    const r = rnd('typed', n, senior);
    if (e.full) return r < 0.5 ? senior : r < 0.8 ? e.also[0] : r < 0.92 ? e.full : `${e.also[0]} ${senior[0]}.`;
    return r < 0.8 ? senior : e.also[int(e.also.length, 'typo', n, senior)];
  }

  function makeDay(n, w) {
    const { built, last } = w;
    const iso = isoOf(n), wd = wdOf(n);
    const off = restDay(n); // Friday, Saturday and holidays: only the on-call doctors come in
    const given = w.given.get(n) || (w.months.has(iso.slice(0, 7)) ? { ward: [], er: [] } : null);
    const away = new Map();
    for (const p of ALL) {
      const kind = awayOn(p, n);
      if (kind && !(given && kind === 'sick')) away.set(p, kind); // nobody knows a month ahead who will be sick
    }
    const prev = built[n - 1];
    const post = prev ? [...prev.ward, ...prev.er] : []; // on call yesterday, so home today
    const rot = rotation(n);

    // The longest wait goes first; a little chance keeps the order from repeating week after week.
    const queue = (taken, key) => RESIDENTS
      .filter((p) => !away.has(p) && !post.includes(p) && !taken.includes(p) && !awayOn(p, n + 1))
      .map((p) => [rnd(key, n, p) * 3 - Math.min(since(last.call, p, n), 12) + (off && since(last.weekend, p, n) < 21 ? 6 : 0), p])
      .sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const ward = given ? (given.ward || []).slice() : queue([], 'ward').slice(0, off ? 1 : 2);
    const er = given ? (given.er || []).slice() : ER_DAYS.has(wd) ? queue(ward, 'er').slice(0, 1) : [];
    for (const p of [...ward, ...er]) { last.call[p] = n; if (off) last.weekend[p] = n; }

    // The senior on call. Whoever takes Friday keeps the weekend.
    let backup = prev && wd === 6 && !away.has(prev.backup) ? prev.backup : null;
    if (!backup) {
      const pool = SENIORS.filter((p) => !away.has(p));
      backup = (pool.length ? pool : SENIORS)
        .map((p) => [rnd('backup', n, p) * 2.5 - Math.min(since(last.backup, p, n), 10) + (p === HEAD ? 2.5 : 0), p])
        .sort((a, b) => a[0] - b[0])[0][1];
    }
    last.backup[backup] = n;

    const day = { date: iso, wd, off, blue: [], orange: [], ward, er, backup, notes: [], away: Object.fromEntries(away) };
    if (off) return day;

    const here = (p) => !away.has(p) && !post.includes(p) && !(rot && rot.person === p);
    const team = sides(n);
    const today = { blue: team.blue.filter(here), orange: team.orange.filter(here) };
    // A team left much shorter than the other borrows a resident for the day.
    const residents = (side) => today[side].filter((p) => RESIDENTS.includes(p));
    for (;;) {
      const [more, less] = residents('blue').length >= residents('orange').length ? ['blue', 'orange'] : ['orange', 'blue'];
      if (residents(more).length - residents(less).length < 3) break;
      const lent = residents(more).pop();
      today[more] = today[more].filter((p) => p !== lent);
      today[less].push(lent);
    }
    for (const side of ['blue', 'orange']) {
      day[side] = today[side].map((p) => {
        const r = SENIORS.includes(p) ? 1 : rnd('hours', n, p);
        return { name: p, note: r < 0.02 ? 'עד 13:00' : r < 0.035 ? 'עד 14:00' : r < 0.045 ? 'מ-10:00' : '' };
      });
    }

    // Remarks, in the wording the real sheet uses.
    const rested = prev ? prev.ward.filter((p) => !away.has(p)) : [];
    if (rested.length) day.notes.push(`${rested.join(' ו')} - א.ת.`); // "א.ת." = the morning after an on-call
    for (const p of prev ? prev.er : []) if (!away.has(p)) day.notes.push(`${p} - א.ת.`);
    for (const p of ALL) if (away.has(p)) day.notes.push(`${p} - ${WORD[away.get(p)]}`);
    if (rot && !away.has(rot.person) && !post.includes(rot.person)) day.notes.push(`${rot.person} - ${rot.place}`);
    for (const p of SENIORS) {
      if (!here(p)) continue;
      if (p === HEAD ? wd === 0 : CLINIC[p] === wd) day.notes.push(`${p} - ${p === HEAD ? 'הנהלה' : 'מרפאה'}`);
    }
    if (TEACH_MONTHS.has(+iso.slice(5, 7)) && (wd === 0 || wd === 3)) { // one teacher from each team
      for (const side of ['blue', 'orange']) {
        const pick = day[side].map((m) => m.name).filter((p) => TEACHERS.includes(p))
          .map((p) => [rnd('teach', n, p) * 2 - Math.min(since(last.teach, p, n), 20), p]).sort((a, b) => a[0] - b[0])[0];
        if (pick) { last.teach[pick[1]] = n; day.notes.push(`${pick[1]} - סטודנטים`); }
      }
    }
    return day;
  }
  function build(w, upTo) {
    for (let n = w.built.length; n <= upTo; n++) w.built.push(makeDay(n, w));
  }

  /* ---------- the sheet ---------- */
  const COLS = { date: 0, day: 2, blue: 3, orange: 4, ward: 5, er: 6, backup: 7, notes: 8, width: 9 };
  const text = (v) => (v == null ? null : { v });
  const member = (m) => (m.note ? `${m.name} (${m.note})` : m.name);

  /** The rows of one day. A working day takes six rows, a rest day four. */
  function block(day, quirks) {
    const rows = Array.from({ length: day.off ? 4 : 6 }, () => Array(COLS.width).fill(null));
    const [blue, orange] = quirks.swapped ? [COLS.orange, COLS.blue] : [COLS.blue, COLS.orange];
    rows[0][blue] = day.blue.map(member).join(', ') || null;
    rows[0][orange] = day.orange.map(member).join(', ') || null;
    day.ward.forEach((p, i) => { rows[i][COLS.ward] = p; });
    rows[0][COLS.er] = day.er[0] || null;
    rows[0][COLS.backup] = typed(day.backup, num(day.date));
    // One remark per row; a busy day shares a cell between several, with commas.
    const per = Math.ceil(day.notes.length / 4);
    for (let i = 0; i * per < day.notes.length; i++) rows[i][COLS.notes] = day.notes.slice(i * per, (i + 1) * per).join(', ');
    const [y, m, d] = day.date.split('-').map(Number);
    rows[quirks.dateRow][COLS.date] = quirks.typed ? `${pad(d)}/${pad(m)}/${y}` : `Date(${y},${m - 1},${d})`;
    rows[quirks.dateRow][COLS.day] = DAYS[day.wd];
    return rows;
  }

  const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  /** Does the invented sheet have a tab for this month? It is written up to the current month; a later month
      gets its tab when the scheduling area publishes it. */
  function published(ym, now, plans) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym < FIRST) return false;
    return monthsOf(`${ym}-01`) <= monthsOf(`${now || thisMonth()}-01`) + AHEAD || !!(plans && plans[ym]);
  }

  /** The grid of one month tab: a header row, then a block of rows per day. `now` ("2026-12") is for the tests. */
  function grid(ym, now, plans) {
    const [y, m] = ym.split('-').map(Number);
    // The quirks of the real sheet are kept on purpose, because reading them is part of what the app does:
    //   - January's tab has the two team columns the other way round, and its dates typed as text;
    //   - in the block of the 31st the date is written lower than the block's first row;
    //   - the header has stray spaces.
    const swapped = m === 1;
    const header = Array(COLS.width).fill(null);
    Object.assign(header, { [COLS.day]: 'יום ', [COLS.ward]: 'תורן  מחלקה', [COLS.er]: 'תורן מיון', [COLS.backup]: 'כונן', [COLS.notes]: 'הערות' });
    header[swapped ? COLS.orange : COLS.blue] = 'צד כחול';
    header[swapped ? COLS.blue : COLS.orange] = 'צד כתום';
    const rows = [header];
    if (!published(ym, now, plans)) return rows; // no such tab yet
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const first = num(`${ym}-01`);
    const w = world(plans);
    build(w, first + count - 1);
    for (let i = 0; i < count; i++) {
      rows.push(...block(w.built[first + i], { swapped, typed: m === 1, dateRow: i + 1 === 31 ? (m === 1 ? 1 : 2) : 0 }));
    }
    return rows;
  }

  /** One month tab in the shape of Google's answer (the "table" of a gviz response). */
  function table(ym, now, plans) {
    return { cols: [], rows: grid(ym, now, plans).map((r) => ({ c: r.map(text) })) };
  }

  /** The same tab as text to paste into a spreadsheet: a tab between cells, and every date as 2026-12-05.
      Google Sheets reads that form as the same date in every language setting; 05/01 is May in one and January in another. */
  function tsv(ym, now, plans) {
    const date = (v) => {
      const sent = /^Date\((\d+),(\d+),(\d+)\)$/.exec(v), typed = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
      return sent ? `${sent[1]}-${pad(+sent[2] + 1)}-${pad(sent[3])}` : typed ? `${typed[3]}-${typed[2]}-${typed[1]}` : v;
    };
    return grid(ym, now, plans).map((r) => r.map((v, i) => (v == null ? '' : i === COLS.date ? date(v) : v)).join('\t')).join('\n');
  }

  /** The schedule of one day as it was planned, before it was written into the grid. */
  function day(iso, plans) {
    const n = num(iso);
    if (n < 0) return null;
    const w = world(plans);
    build(w, n);
    return JSON.parse(JSON.stringify(w.built[n]));
  }

  /* ---------- next month: what the scheduling area starts from ---------- */
  const daysOf = (ym) => { const first = num(`${ym}-01`), count = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate(); return Array.from({ length: count }, (_, i) => first + i); };

  /** The on-calls each day of a month needs: two in the ward on a working day, one on a rest day,
      and one in the emergency room on the weekdays the ward staffs it. */
  function needs(ym) {
    return daysOf(ym).map((n) => ({ date: isoOf(n), rest: restDay(n), ward: restDay(n) ? 1 : 2, er: ER_DAYS.has(wdOf(n)) ? 1 : 0 }));
  }

  /** Approved leave of each resident in a month (vacation and reserve duty), with the day after the month
      so that "no on-call on the eve of a leave" can see a leave that starts on the 1st. */
  function leave(ym) {
    const all = daysOf(ym), range = [...all, all[all.length - 1] + 1], out = {};
    for (const p of RESIDENTS) {
      const mine = range.filter((n) => ['vacation', 'reserve'].includes(awayOn(p, n))).map(isoOf);
      if (mine.length) out[p] = mine;
    }
    return out;
  }

  /** What each resident asked for in a month: days they cannot be on call, days they would rather not, days they
      would like. Invented, and the same on every device. `sent` says who has already answered; the rest answer
      when the coordinator reminds them. */
  function requests(ym) {
    const all = daysOf(ym), off = leave(ym), out = {};
    const early = shuffled(RESIDENTS, 'answered', ym).slice(0, 9);
    for (const p of RESIDENTS) {
      const gone = new Set(off[p] || []);
      const open = all.filter((n) => !gone.has(isoOf(n)));
      const used = new Set();
      const take = (list) => list.filter((n) => open.includes(n) && !used.has(n)).map((n) => { used.add(n); return isoOf(n); });
      const some = (key, pool) => (pool.length ? pool[int(pool.length, key, p, ym)] : null);
      // cannot: a family event of a day or two, and now and then one more day
      const cant = [];
      if (rnd('cant', p, ym) < 0.7) { const a = some('cant-day', open); if (a !== null) cant.push(...take(rnd('cant-two', p, ym) < 0.4 ? [a, a + 1] : [a])); }
      if (rnd('cant-more', p, ym) < 0.35) { const a = some('cant-day2', open); if (a !== null) cant.push(...take([a])); }
      // rather not: usually a whole weekend
      const avoid = [];
      if (rnd('avoid', p, ym) < 0.6) { const a = some('avoid-fri', open.filter((n) => wdOf(n) === 5)); if (a !== null) avoid.push(...take([a, a + 1])); }
      if (rnd('avoid-more', p, ym) < 0.3) { const a = some('avoid-day', open); if (a !== null) avoid.push(...take([a])); }
      // would like: one day that suits
      const want = [];
      if (rnd('want', p, ym) < 0.5) { const a = some('want-day', open.filter((n) => !gone.has(isoOf(n + 1)))); if (a !== null) want.push(...take([a])); }
      out[p] = { cant: cant.sort(), avoid: avoid.sort(), want, sent: early.includes(p) };
    }
    return out;
  }

  return { SENIORS, RESIDENTS, EN, FIRST, AHEAD, published, grid, table, tsv, day, needs, leave, requests };
});
