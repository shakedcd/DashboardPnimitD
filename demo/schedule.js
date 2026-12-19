/* The scheduling engine: hands out one month's on-calls among the residents.

   Hard rules are never broken. A slot that cannot be filled inside them stays open and is reported with the reason.
   Wishes ("rather not", "would like to") and fairness are weighed against each other and improved by search.
   The same input always gives the same schedule: the search is driven by a seed, not by the clock.

     solve(input)            -> { assign, report }
     check(input, assign)    -> every broken rule, found by a second, separate reading of the rules
     before(days, ...)       -> what the engine must know about the days before the month
     capacity(input)         -> a quick count: can the rules hold this month at all?

   No screen code and no network. Works in the browser (window.RotaSchedule) and in Node.

   input = {
     days:   [{ date: '2027-01-01', rest: true, ward: 1, er: 0 }, ...]  every day of the month, in order, and the on-calls it needs
     people: ['אביגיל', ...]                                            the residents
     leave:  { name: ['2027-01-10', ...] }   approved leave (may run past the end of the month)
     cant:   { name: [...] }                 "cannot be on call that day"
     avoid:  { name: [...] }                 "rather not"
     want:   { name: [...] }                 "would like to"
     before: { name: { last: -2, run: 3, year: 61 } }
               last: the latest on-call before the month, in days back from its first day (-1 = the day before), or null
               run:  working days in a row that end on the day before the month
               year: on-calls in the twelve months before
     rules:  { perMonth, perWeekend, rest, run, eve, year }   see RULES
     seed:   'any text'
   } */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RotaSchedule = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The rules a coordinator can set. `def` is the value the form starts with.
  const RULES = [
    { key: 'perMonth', def: 7, min: 4, max: 10 },   // most on-calls for one resident in the month
    { key: 'perWeekend', def: 2, min: 1, max: 4 },  // most on-calls on rest days (Friday, Saturday, holidays)
    { key: 'rest', def: 2, min: 1, max: 5 },        // free days between two on-calls of the same resident
    { key: 'run', def: 6, min: 5, max: 7 },         // most working days in a row; the day after an on-call is a day of rest
    { key: 'eve', def: true },                      // no on-call on the day before a leave starts
    { key: 'year', def: true },                     // lean towards residents who did fewer on-calls in the past twelve months
  ];
  const DEFAULTS = Object.fromEntries(RULES.map((r) => [r.key, r.def]));
  const ROLES = ['ward', 'er'];
  // How much each soft goal weighs. One broken "rather not" costs about as much as one on-call too many.
  // An on-call left open outweighs them all, and most of all when it leaves a day with nobody in that role (`bare`).
  const W = { open: 100000, bare: 150000, fair: 30, weekend: 25, er: 8, year: 2, avoid: 60, want: 45, near: 6 };
  const STEPS = 60000; // moves tried in one search; a fixed number, so every device reaches the same result
  const STARTS = 3;    // the search runs this many times from different first drafts, and the best month is kept

  const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const between = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);

  /** A number in [0, 1) from a seed: the same seed gives the same series. */
  function chance(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The input as arrays over the days of the month. */
  function prepare(input) {
    const days = input.days, N = days.length;
    const rules = Object.assign({}, DEFAULTS, input.rules || {});
    const first = days[0].date;
    const marks = (lists, name) => { // one cell per day, and one more for the day after the month
      const a = new Uint8Array(N + 1);
      for (const iso of (lists && lists[name]) || []) { const i = between(first, iso); if (i >= 0 && i <= N) a[i] = 1; }
      return a;
    };
    const slots = [];
    days.forEach((d, i) => {
      for (let k = 0; k < (d.ward || 0); k++) slots.push({ d: i, role: 0 });
      for (let k = 0; k < (d.er || 0); k++) slots.push({ d: i, role: 1 });
    });
    const people = input.people.map((name) => {
      const leave = marks(input.leave, name), cant = marks(input.cant, name);
      const b = (input.before && input.before[name]) || {};
      const free = new Uint8Array(N), base = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        free[i] = !leave[i] && !cant[i] && !(rules.eve && leave[i + 1]) ? 1 : 0;
        base[i] = !days[i].rest && !leave[i] ? 1 : 0; // an ordinary working day in the ward
      }
      return {
        name, leave, cant, free, base, avoid: marks(input.avoid, name), want: marks(input.want, name),
        last: typeof b.last === 'number' && b.last < 0 ? b.last : null, run0: b.run || 0, year: b.year || 0,
        on: new Int8Array(N).fill(-1), // the role held on each day: 0 ward, 1 emergency room, -1 none
      };
    });
    // A fair share is in proportion to the days a resident can be on call at all: two weeks of leave mean fewer on-calls.
    const share = (pick, need) => {
      const open = people.map((p) => { let n = 0; for (let i = 0; i < N; i++) if (p.free[i] && pick(i)) n++; return n; });
      const all = open.reduce((a, b) => a + b, 0) || 1;
      return open.map((n) => (need * n) / all);
    };
    const total = share(() => true, slots.length);
    const weekend = share((i) => days[i].rest, slots.filter((s) => days[s.d].rest).length);
    const erDays = share((i) => days[i].er > 0, slots.filter((s) => s.role === 1).length);
    const years = people.map((p) => p.year), low = Math.min(...years);
    people.forEach((p, i) => {
      p.target = total[i]; p.weekendTarget = weekend[i]; p.erTarget = erDays[i];
      p.yearOver = Math.min(p.year - low, 12); // on-calls more than the resident who did the fewest, capped so one long leave cannot swamp the month
    });
    const yearMean = people.reduce((a, p) => a + p.yearOver, 0) / (people.length || 1) + slots.length / (people.length || 1);
    return { days, N, rules, slots, people, yearMean, who: new Int16Array(slots.length).fill(-1) };
  }

  /** Do this resident's on-calls keep every hard rule? Returns the name of the first broken rule, or ''. */
  function broken(c, p) {
    const { N, rules, days } = c;
    let count = 0, weekend = 0, prev = p.last === null ? -1000 : p.last;
    let run = p.run0, withCall = false;
    for (let i = 0; i < N; i++) {
      const on = p.on[i] >= 0;
      if (on) {
        if (!p.free[i]) return p.leave[i] ? 'leave' : p.cant[i] ? 'cant' : 'eve';
        if (i - prev <= rules.rest) return 'rest';
        prev = i;
        if (++count > rules.perMonth) return 'perMonth';
        if (days[i].rest && ++weekend > rules.perWeekend) return 'perWeekend';
      }
      // The day after an on-call is a day of rest, and so is a day of leave or a weekend without an on-call.
      const after = i > 0 ? p.on[i - 1] >= 0 : p.last === -1;
      if ((p.base[i] || on) && !after) { run++; if (on) withCall = true; if (withCall && run > rules.run) return 'run'; }
      else { run = 0; withCall = false; }
    }
    return '';
  }

  /** How far this resident's month is from the soft goals. Lower is better. */
  function price(c, p) {
    const { N, days, rules } = c;
    let count = 0, weekend = 0, er = 0, cost = 0, prev = p.last === null ? -1000 : p.last;
    for (let i = 0; i < N; i++) {
      if (p.on[i] < 0) continue;
      count++;
      if (days[i].rest) weekend++;
      if (p.on[i] === 1) er++;
      if (p.avoid[i]) cost += W.avoid;
      if (p.want[i]) cost -= W.want;
      if (i - prev < 5) cost += W.near * (5 - (i - prev)); // on-calls close together are tiring even when the rule allows them
      prev = i;
    }
    cost += W.fair * (count - p.target) ** 2 + W.weekend * (weekend - p.weekendTarget) ** 2 + W.er * (er - p.erTarget) ** 2;
    if (rules.year) cost += W.year * (p.yearOver + count - c.yearMean) ** 2;
    return cost;
  }

  /** Builds the month: a first pass that fills the hardest slots first, then a search that keeps improving it.
      Done a few times over, each from a different first draft; the month with the lowest total cost is the answer. */
  function solve(input) {
    let best = null, tried = 0, kept = 0;
    for (let t = 0; t < (input.starts || STARTS); t++) {
      const one = search(input, t);
      tried += one.tried; kept += one.kept;
      if (!best || one.total < best.total - 1e-9) best = one;
    }
    return { assign: best.assign, report: report(input, best.assign, { tried, kept, starts: input.starts || STARTS }) };
  }

  function search(input, turn) {
    const c = prepare(input);
    const { slots, people, who, days } = c;
    const rnd = chance(`${input.seed || ''}|${days[0].date}|${turn}`);
    const P = people.length, S = slots.length;
    const costs = people.map((p) => price(c, p));
    const have = days.map(() => [0, 0]); // residents on call per day and role
    let open = S, bare = days.reduce((n, d) => n + (d.ward > 0) + (d.er > 0), 0); // roles of a day that have nobody yet
    const gap = () => W.open * open + W.bare * bare;

    // put resident q into slot s (q = -1 empties it); the caller checks the rules
    const place = (s, q) => {
      const a = who[s], d = slots[s].d, r = slots[s].role;
      if (a >= 0) { people[a].on[d] = -1; open++; if (--have[d][r] === 0) bare++; }
      if (q >= 0) { people[q].on[d] = r; open--; if (have[d][r]++ === 0) bare--; }
      who[s] = q;
    };

    // 1. The hardest slots first: rest days, then the days on which the fewest residents are free.
    const freeOn = (d) => people.filter((p) => p.free[d]).length;
    const order = slots.map((_, s) => s).sort((a, b) =>
      (days[slots[b].d].rest - days[slots[a].d].rest) || (freeOn(slots[a].d) - freeOn(slots[b].d)) || (a - b));
    for (const s of order) {
      const d = slots[s].d;
      let best = -1, bestCost = Infinity;
      for (let q = 0; q < P; q++) {
        const p = people[q];
        if (p.on[d] >= 0 || !p.free[d]) continue;
        p.on[d] = slots[s].role;
        if (!broken(c, p)) {
          const delta = price(c, p) - costs[q] + rnd() * (turn ? 20 : 0.01); // later turns start from a rougher draft
          if (delta < bestCost) { bestCost = delta; best = q; }
        }
        p.on[d] = -1;
      }
      if (best >= 0) { place(s, best); costs[best] = price(c, people[best]); }
    }

    // 2. Search. Each step moves one on-call to another resident, swaps two on-calls, or moves an on-call into an
    //    open slot. A step that breaks a hard rule is undone at once. A step that makes the month worse is sometimes kept early on, so the search can
    //    climb out of a dead end; later only improvements are kept.
    const total = () => costs.reduce((a, b) => a + b, 0) + gap();
    let now = total(), bestTotal = now, bestWho = who.slice(), tried = 0, kept = 0;
    const settle = (touched, before, was, T) => {
      // `touched` residents were changed; keep the change if it is legal and good enough, else say no
      for (const q of touched) if (broken(c, people[q])) return false;
      const fresh = touched.map((q) => price(c, people[q]));
      let delta = gap() - was;
      touched.forEach((q, i) => { delta += fresh[i] - before[i]; });
      // while the search is warm (T > 0) an equal or slightly worse month may be kept; in the last pass only a better one
      if (T > 0 ? delta > 0 && rnd() >= Math.exp(-delta / T) : delta > -1e-9) return false;
      touched.forEach((q, i) => { costs[q] = fresh[i]; });
      now += delta;
      return true;
    };
    const move = (s, q, T) => { // slot s goes to resident q
      const a = who[s], d = slots[s].d;
      if (a === q || people[q].on[d] >= 0 || !people[q].free[d]) return false;
      const touched = a >= 0 ? [a, q] : [q], before = touched.map((x) => costs[x]), was = gap();
      place(s, q);
      if (settle(touched, before, was, T)) return true;
      place(s, a);
      return false;
    };
    const swap = (s1, s2, T) => { // the residents of two slots change places; when one of the slots is open, the on-call moves into it
      const a = who[s1], b = who[s2], d1 = slots[s1].d, d2 = slots[s2].d;
      if (a === b) return false;
      if (a < 0 || b < 0) { // so a month that cannot be fully staffed still chooses which on-calls stay open
        const from = a < 0 ? s2 : s1, to = a < 0 ? s1 : s2, q = a < 0 ? b : a, d = slots[to].d;
        if (!people[q].free[d] || (d !== slots[from].d && people[q].on[d] >= 0)) return false;
        const before = [costs[q]], was = gap();
        place(from, -1); place(to, q);
        if (settle([q], before, was, T)) return true;
        place(to, -1); place(from, q);
        return false;
      }
      if (d1 !== d2 && (people[b].on[d1] >= 0 || people[a].on[d2] >= 0)) return false;
      if (!people[b].free[d1] || !people[a].free[d2]) return false;
      const before = [costs[a], costs[b]], was = gap();
      place(s1, -1); place(s2, -1); place(s1, b); place(s2, a);
      if (settle([a, b], before, was, T)) return true;
      place(s1, -1); place(s2, -1); place(s1, a); place(s2, b);
      return false;
    };
    const remember = () => { if (now < bestTotal - 1e-9) { bestTotal = now; bestWho = who.slice(); } };
    if (S && P > 1) {
      const hot = 40, cold = 0.3;
      const steps = input.steps || STEPS;
      for (let k = 0; k < steps; k++) {
        const T = hot * (cold / hot) ** (k / steps);
        tried++;
        const ok = rnd() < 0.6 ? move(Math.floor(rnd() * S), Math.floor(rnd() * P), T) : swap(Math.floor(rnd() * S), Math.floor(rnd() * S), T);
        if (ok) { kept++; remember(); }
      }
      // back to the best month the search saw
      for (let s = 0; s < S; s++) if (who[s] !== bestWho[s]) place(s, -1);
      for (let s = 0; s < S; s++) if (who[s] !== bestWho[s]) place(s, bestWho[s]);
      people.forEach((p, q) => { costs[q] = price(c, p); });
      now = total();
      // 3. Last passes in a fixed order: every single move and swap that still helps is taken, until none is left.
      //    Filling an open slot always helps, so afterwards an open slot is one that no resident may take.
      for (let again = true, pass = 0; again && pass < 60; pass++) {
        again = false;
        for (let s = 0; s < S; s++) for (let q = 0; q < P; q++) { tried++; if (move(s, q, 0)) { again = true; kept++; } }
        for (let s1 = 0; s1 < S; s1++) for (let s2 = s1 + 1; s2 < S; s2++) { tried++; if (swap(s1, s2, 0)) { again = true; kept++; } }
      }
    }

    const assign = {};
    days.forEach((d) => { assign[d.date] = { ward: [], er: [] }; });
    slots.forEach((s, i) => { if (who[i] >= 0) assign[days[s.d].date][ROLES[s.role]].push(people[who[i]].name); });
    return { assign, total: total(), tried, kept };
  }

  /** A second reading of the rules, written apart from the search, straight from the dates.
      Returns { problems: [{ rule, who, date }], open: [{ date, role, missing }] }. */
  function check(input, assign) {
    const rules = Object.assign({}, DEFAULTS, input.rules || {});
    const first = input.days[0].date, problems = [], open = [];
    const restDay = new Map(input.days.map((d) => [d.date, !!d.rest]));
    const has = (lists, name, iso) => ((lists && lists[name]) || []).includes(iso);
    const next = (iso) => new Date(utc(iso) + 864e5).toISOString().slice(0, 10);
    const mine = new Map(input.people.map((n) => [n, []]));
    for (const d of input.days) {
      const a = assign[d.date] || { ward: [], er: [] };
      const names = [...(a.ward || []), ...(a.er || [])];
      for (const role of ROLES) {
        const got = (a[role] || []).length, need = d[role] || 0;
        if (got < need) open.push({ date: d.date, role, missing: need - got });
        if (got > need) problems.push({ rule: 'count', who: (a[role] || [])[need], date: d.date });
      }
      names.forEach((n, i) => {
        if (!mine.has(n)) { problems.push({ rule: 'unknown', who: n, date: d.date }); return; }
        if (names.indexOf(n) !== i) problems.push({ rule: 'double', who: n, date: d.date });
        else mine.get(n).push(d.date);
      });
    }
    for (const date of Object.keys(assign)) if (!restDay.has(date) && [...(assign[date].ward || []), ...(assign[date].er || [])].length) problems.push({ rule: 'count', who: '', date });
    for (const [name, dates] of mine) {
      const b = (input.before && input.before[name]) || {};
      const lastBefore = typeof b.last === 'number' && b.last < 0 ? b.last : null;
      let weekend = 0;
      dates.forEach((date, i) => {
        if (has(input.leave, name, date)) problems.push({ rule: 'leave', who: name, date });
        if (has(input.cant, name, date)) problems.push({ rule: 'cant', who: name, date });
        if (rules.eve && !has(input.leave, name, date) && has(input.leave, name, next(date))) problems.push({ rule: 'eve', who: name, date });
        const gap = i ? between(dates[i - 1], date) : lastBefore === null ? Infinity : between(first, date) - lastBefore;
        if (gap <= rules.rest) problems.push({ rule: 'rest', who: name, date });
        if (i + 1 > rules.perMonth) problems.push({ rule: 'perMonth', who: name, date });
        if (restDay.get(date) && ++weekend > rules.perWeekend) problems.push({ rule: 'perWeekend', who: name, date });
      });
      // working days in a row: an ordinary day in the ward or an on-call; the day after an on-call is rest
      const onCall = new Set(dates);
      let run = b.run || 0, withCall = false, prevOn = lastBefore === -1;
      for (const d of input.days) {
        const on = onCall.has(d.date), ordinary = !d.rest && !has(input.leave, name, d.date);
        if ((ordinary || on) && !prevOn) {
          run++; if (on) withCall = true;
          if (withCall && run > rules.run) { problems.push({ rule: 'run', who: name, date: d.date }); withCall = false; }
        } else { run = 0; withCall = false; }
        prevOn = on;
      }
    }
    return { problems, open };
  }

  /** What came out: the numbers a coordinator and a resident want to see, and the reason for every open slot. */
  function report(input, assign, search) {
    const { problems, open } = check(input, assign);
    const c = prepare(input);
    const index = new Map(c.people.map((p, i) => [p.name, i]));
    c.days.forEach((d, i) => { const a = assign[d.date] || {}; ROLES.forEach((role, r) => (a[role] || []).forEach((n) => { if (index.has(n)) c.people[index.get(n)].on[i] = r; })); });
    const per = {};
    const wishes = { leave: 0, cant: 0, avoid: { asked: 0, kept: 0 }, want: { asked: 0, kept: 0 } };
    for (const p of c.people) {
      const row = { total: 0, ward: 0, er: 0, weekend: 0, dates: [], avoidBroken: [], wantKept: [], year: p.year };
      for (let i = 0; i < c.N; i++) {
        const date = c.days[i].date, on = p.on[i] >= 0;
        if (p.leave[i]) wishes.leave++;
        if (p.cant[i]) wishes.cant++;
        if (p.avoid[i]) { wishes.avoid.asked++; if (on) row.avoidBroken.push(date); else wishes.avoid.kept++; }
        if (p.want[i]) { wishes.want.asked++; if (on) { wishes.want.kept++; row.wantKept.push(date); } }
        if (!on) continue;
        row.total++; row[ROLES[p.on[i]]]++; row.dates.push(date);
        if (c.days[i].rest) row.weekend++;
      }
      per[p.name] = row;
    }
    // why nobody could take an open slot: for each resident, the first rule that stands in the way
    const why = (date) => {
      const i = c.days.findIndex((d) => d.date === date), out = {};
      for (const p of c.people) {
        let r = p.on[i] >= 0 ? 'taken' : p.leave[i] ? 'leave' : p.cant[i] ? 'cant' : !p.free[i] ? 'eve' : '';
        if (!r) { p.on[i] = 0; r = broken(c, p) || 'free'; p.on[i] = -1; }
        out[r] = (out[r] || 0) + 1;
      }
      return out;
    };
    const totals = Object.values(per).map((r) => r.total), weekends = Object.values(per).map((r) => r.weekend);
    const slots = c.slots.length, missing = open.reduce((a, o) => a + o.missing, 0);
    return {
      slots, filled: slots - missing, open: open.map((o) => Object.assign({ why: why(o.date) }, o)), problems,
      people: per, wishes,
      spread: { min: Math.min(...totals), max: Math.max(...totals), weekendMin: Math.min(...weekends), weekendMax: Math.max(...weekends) },
      search: search || null,
    };
  }

  /** A quick count before any search: is there room for the month inside the rules? */
  function capacity(input) {
    const c = prepare(input);
    const weekendSlots = c.slots.filter((s) => c.days[s.d].rest).length;
    const room = c.people.reduce((a, p) => { let n = 0; for (let i = 0; i < c.N; i++) n += p.free[i]; return a + Math.min(c.rules.perMonth, Math.ceil(n / (c.rules.rest + 1))); }, 0);
    return {
      slots: c.slots.length, room, weekendSlots, weekendRoom: c.people.length * c.rules.perWeekend,
      perMonthNeeded: Math.ceil(c.slots.length / (c.people.length || 1)), perWeekendNeeded: Math.ceil(weekendSlots / (c.people.length || 1)),
      ok: room >= c.slots.length && c.people.length * c.rules.perWeekend >= weekendSlots,
    };
  }

  /** History for the engine, read from days the app already parsed (parse.js).
      `days` are parsed days before the month, `restOf(date)` says whether a date is a rest day. */
  function before(days, roster, people, ym, R, restOf) {
    const first = `${ym}-01`, out = {};
    const past = days.filter((d) => d.date < first).sort((a, b) => (a.date < b.date ? -1 : 1));
    const yearAgo = `${+ym.slice(0, 4) - 1}-${ym.slice(5, 7)}-01`;
    for (const name of people) {
      let last = null, run = 0, counting = true, year = 0;
      for (let i = past.length - 1; i >= 0; i--) {
        const d = past[i], back = between(first, d.date); // -1 for the day before the month
        const pd = R.personDay(d, name, roster);
        const on = pd.oncall.some((o) => o.type === 'ward' || o.type === 'er');
        if (on && d.date >= yearAgo) year++;
        if (on && last === null && back >= -14) last = back;
        if (counting) {
          // a working day: an ordinary day in the ward or an on-call, unless it is the morning after an on-call
          const away = pd.items.some((it) => ['vacation', 'sick', 'reserve'].includes(it.kind));
          const worked = (on || (!restOf(d.date) && !away)) && !(pd.postcall && !pd.side && !on);
          if (worked && back === -(run + 1)) run++; else counting = false;
        }
        if (!counting && d.date < yearAgo) break;
      }
      out[name] = { last, run, year };
    }
    return out;
  }

  return { RULES, DEFAULTS, ROLES, solve, check, report, capacity, before };
});
