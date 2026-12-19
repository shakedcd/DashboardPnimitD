// Run with: node tests/schedule.test.js
// The scheduling engine (schedule.js) on the invented ward (demo.js):
//   - under the default rules every on-call of every month is filled and no hard rule is broken;
//   - under rules too tight to hold the month, slots are left open and explained, and still no rule is broken;
//   - the second reading of the rules (check) catches each kind of mistake when one is planted;
//   - a published month is written into the sheet layout and read back by the app's own parser.
const assert = require('assert');
const R = require('../parse.js');
const H = require('../holidays.js');
const D = require('../demo.js');
const S = require('../schedule.js');

const pad = (n) => String(n).padStart(2, '0');
const back = (ym, k) => { let [y, m] = ym.split('-').map(Number); m -= k; while (m < 1) { m += 12; y--; } return `${y}-${pad(m)}`; };
const next = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
const read = (ym, now, plans) => R.parseMonth(R.gvizToRows(D.table(ym, now, plans)), ym).days;

/** Everything the engine is given for one month: what the app reads from the sheet, and what the residents asked. */
function inputFor(ym, rules, seed) {
  const now = back(ym, 1), past = [];
  for (let k = 12; k >= 1; k--) past.push(...read(back(ym, k), now));
  const roster = R.buildRoster(past, []), req = D.requests(ym);
  const pick = (k) => Object.fromEntries(D.RESIDENTS.map((p) => [p, req[p][k]]));
  return {
    days: D.needs(ym), people: D.RESIDENTS, leave: D.leave(ym), cant: pick('cant'), avoid: pick('avoid'), want: pick('want'),
    before: S.before(past, roster, D.RESIDENTS, ym, R, (date) => H.rest(date)), rules: rules || {}, seed: seed || ym,
  };
}
const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09'];

// ---- what the engine is given is what the ward's sheet and residents say ----
{
  const ym = '2027-01', input = inputFor(ym);
  assert.strictEqual(input.days.length, 31);
  for (const d of input.days) {
    const wd = new Date(`${d.date}T00:00:00Z`).getUTCDay();
    assert.strictEqual(d.rest, H.rest(d.date), `${d.date}: rest days follow the calendar`);
    assert.strictEqual(d.ward, d.rest ? 1 : 2);
    assert.strictEqual(d.er, [0, 2, 4, 6].includes(wd) ? 1 : 0);
  }
  // history: the latest on-call before the month and the on-calls of the past year, against the generator's own plan
  for (const p of D.RESIDENTS) {
    let last = null, year = 0;
    for (let iso = '2026-01-01'; iso < '2027-01-01'; iso = next(iso)) {
      const plan = D.day(iso);
      if (plan.ward.includes(p) || plan.er.includes(p)) { year++; last = iso; }
    }
    const daysBack = Math.round((Date.parse(last) - Date.parse('2027-01-01')) / 864e5);
    assert.strictEqual(input.before[p].year, year, `${p}: on-calls in the year before`);
    assert.strictEqual(input.before[p].last, daysBack >= -14 ? daysBack : null, `${p}: latest on-call before the month`);
    assert.ok(input.before[p].run >= 0 && input.before[p].run <= 6, `${p}: working days in a row before the month`);
  }
  // requests: inside the month, never on a day of leave, and no day in two lists
  const req = D.requests(ym);
  assert.strictEqual(Object.keys(req).length, D.RESIDENTS.length);
  assert.strictEqual(Object.values(req).filter((r) => r.sent).length, 9, 'nine of twelve residents have answered at the start');
  for (const [p, r] of Object.entries(req)) {
    const all = [...r.cant, ...r.avoid, ...r.want];
    assert.strictEqual(new Set(all).size, all.length, `${p}: a day is marked once`);
    assert.ok(all.every((iso) => iso.startsWith(ym) && !(input.leave[p] || []).includes(iso)), `${p}: requests are inside the month and outside the leave`);
    assert.ok(r.cant.length <= 4, `${p}: at most four "cannot" days`);
  }
  assert.deepStrictEqual(D.requests(ym), req, 'the same requests every time');
}

// ---- default rules: every month is filled, and nothing is broken ----
let filledAll = 0;
for (const ym of MONTHS) {
  const input = inputFor(ym);
  const { assign, report } = S.solve(input);
  assert.strictEqual(report.problems.length, 0, `${ym}: no hard rule is broken`);
  assert.strictEqual(report.filled, report.slots, `${ym}: every on-call is filled`);
  assert.deepStrictEqual(S.check(input, assign), { problems: [], open: [] }, `${ym}: the second reading agrees`);
  filledAll += report.filled;
  // the same rules once more, spelled out here in the plainest way
  const rules = Object.assign({}, S.DEFAULTS), dates = new Map(D.RESIDENTS.map((p) => [p, []]));
  for (const d of input.days) {
    const a = assign[d.date];
    assert.strictEqual(a.ward.length, d.ward, `${d.date}: ward on-calls`);
    assert.strictEqual(a.er.length, d.er, `${d.date}: emergency-room on-call`);
    const names = [...a.ward, ...a.er];
    assert.strictEqual(new Set(names).size, names.length, `${d.date}: nobody twice`);
    for (const p of names) {
      assert.ok(D.RESIDENTS.includes(p));
      assert.ok(!(input.leave[p] || []).includes(d.date), `${d.date}: ${p} is on leave`);
      assert.ok(!(input.cant[p] || []).includes(d.date), `${d.date}: ${p} cannot`);
      assert.ok(!(input.leave[p] || []).includes(next(d.date)), `${d.date}: ${p} starts a leave tomorrow`);
      dates.get(p).push(d.date);
    }
  }
  for (const [p, list] of dates) {
    assert.ok(list.length <= rules.perMonth, `${ym} ${p}: at most ${rules.perMonth} on-calls`);
    assert.ok(list.filter((iso) => H.rest(iso)).length <= rules.perWeekend, `${ym} ${p}: rest-day on-calls`);
    for (let i = 1; i < list.length; i++) assert.ok((Date.parse(list[i]) - Date.parse(list[i - 1])) / 864e5 > rules.rest, `${ym} ${p}: ${rules.rest} free days between on-calls`);
    const lastBefore = input.before[p].last;
    if (list.length && lastBefore !== null) assert.ok((Date.parse(list[0]) - Date.parse(`${ym}-01`)) / 864e5 - lastBefore > rules.rest, `${ym} ${p}: rest after last month's on-call`);
    assert.deepStrictEqual(report.people[p].dates, list);
  }
  // fair: residents who are in the ward all month are within two on-calls of each other
  const whole = D.RESIDENTS.filter((p) => !(input.leave[p] || []).some((iso) => iso.startsWith(ym)));
  const counts = whole.map((p) => report.people[p].total);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 2, `${ym}: on-calls are shared evenly (${counts.join(',')})`);
  // wishes: "cannot" always, "rather not" nearly always
  assert.ok(report.wishes.avoid.kept >= report.wishes.avoid.asked - 2, `${ym}: "rather not" is kept (${report.wishes.avoid.kept}/${report.wishes.avoid.asked})`);
  assert.ok(report.wishes.want.kept * 2 >= report.wishes.want.asked, `${ym}: most "would like" days are given`);
  // the same input, the same month
  assert.deepStrictEqual(S.solve(inputFor(ym)).assign, assign, `${ym}: the same schedule every time`);
}
assert.ok(filledAll > 600, 'nine months of on-calls were checked');

// ---- rules too tight to hold the month: open slots with their reasons, never a broken rule ----
for (const rules of [{ perMonth: 5 }, { perMonth: 4 }, { rest: 4 }, { rest: 5 }, { perWeekend: 1 }, { run: 5 }, { perMonth: 6, rest: 3, run: 5 }]) {
  for (const ym of ['2027-01', '2027-03', '2027-08']) {
    const input = inputFor(ym, rules);
    const { assign, report } = S.solve(input);
    const label = `${ym} ${JSON.stringify(rules)}`;
    assert.strictEqual(report.problems.length, 0, `${label}: no hard rule is broken`);
    const missing = report.open.reduce((a, o) => a + o.missing, 0);
    assert.strictEqual(report.filled + missing, report.slots, `${label}: every on-call is either filled or reported open`);
    for (const o of report.open) {
      assert.ok(!o.why.free, `${label}: an open slot has nobody who could still take it`);
      assert.strictEqual(Object.values(o.why).reduce((a, b) => a + b, 0), D.RESIDENTS.length, `${label}: every resident has a reason`);
    }
    assert.deepStrictEqual(S.check(input, assign).problems, []);
  }
}
{
  const tight = inputFor('2027-01', { perMonth: 4 });
  const room = S.capacity(tight);
  assert.ok(!room.ok && room.room < room.slots && room.perMonthNeeded === 6, 'the quick count says before any search that four a month cannot hold 70 on-calls');
  assert.ok(S.solve(tight).report.open.length > 0);
  assert.ok(S.capacity(inputFor('2027-01')).ok);
  assert.ok(!S.capacity(inputFor('2027-01', { perWeekend: 1 })).ok, 'one rest-day on-call each cannot cover the weekends');
}

// ---- a month that cannot be fully staffed is thinned, not left without cover: with five on-calls each, the open
//      on-calls are second ward on-calls, every day keeps someone in each role, and the wishes are still honoured ----
{
  let want = 0, asked = 0;
  for (const ym of MONTHS) {
    const input = inputFor(ym, { perMonth: 5 }), { assign, report } = S.solve(input);
    assert.ok(report.filled < report.slots && report.problems.length === 0, `${ym}: five a month cannot hold the month, and no rule is broken`);
    for (const d of input.days) for (const role of S.ROLES) if (d[role] > 0) assert.ok(assign[d.date][role].length > 0, `${ym} ${d.date}: somebody is on ${role} on-call`);
    assert.strictEqual(report.wishes.avoid.kept, report.wishes.avoid.asked, `${ym}: "rather not" is kept in a thin month`);
    want += report.wishes.want.kept; asked += report.wishes.want.asked;
  }
  assert.ok(want >= asked - 2, `"would like" days are given in thin months too (${want}/${asked})`);
}

// ---- the second reading catches a planted mistake of every kind ----
{
  const ym = '2027-01', input = inputFor(ym), { assign } = S.solve(input);
  const copy = () => JSON.parse(JSON.stringify(assign));
  const rulesOf = (a, inp) => [...new Set(S.check(inp || input, a).problems.map((p) => p.rule))].sort();
  assert.deepStrictEqual(rulesOf(assign), []);
  const onLeave = Object.keys(input.leave)[0], leaveDay = input.leave[onLeave].find((iso) => iso.startsWith(ym));
  const swapIn = (a, date, who) => { a[date].ward[0] = who; return a; };
  assert.ok(rulesOf(swapIn(copy(), leaveDay, onLeave)).includes('leave'), 'an on-call during a leave');
  const eve = new Date(Date.parse(input.leave[onLeave][0]) - 864e5).toISOString().slice(0, 10);
  if (eve.startsWith(ym)) assert.ok(rulesOf(swapIn(copy(), eve, onLeave)).includes('eve'), 'an on-call on the eve of a leave');
  const [busy, cantDay] = Object.entries(input.cant).map(([p, l]) => [p, l[0]]).find(([, d]) => d);
  assert.ok(rulesOf(swapIn(copy(), cantDay, busy)).includes('cant'), 'an on-call on a "cannot" day');
  // two days running
  const d1 = `${ym}-12`, d2 = `${ym}-13`, twice = copy();
  twice[d2].ward[0] = twice[d1].ward[0];
  assert.ok(rulesOf(twice).includes('rest'), 'on-calls on two days running');
  // the same resident twice on one day, a stranger, one on-call too many
  const dbl = copy(); dbl[d1].ward[1] = dbl[d1].ward[0];
  assert.ok(rulesOf(dbl).includes('double'));
  const stranger = copy(); stranger[d1].ward[0] = 'פלוני';
  assert.ok(rulesOf(stranger).includes('unknown'));
  const extra = copy(); extra[d1].ward.push(D.RESIDENTS.find((p) => !extra[d1].ward.includes(p) && !extra[d1].er.includes(p)));
  assert.ok(rulesOf(extra).includes('count'));
  const hole = copy(); hole[d1].ward.pop();
  assert.deepStrictEqual(S.check(input, hole).open, [{ date: d1, role: 'ward', missing: 1 }], 'a missing on-call is reported as open');
  // too many in the month, too many on rest days: one resident takes every third day, and every weekend
  const greedy = {}, all = {};
  input.days.forEach((d, i) => { greedy[d.date] = { ward: i % 3 === 0 ? ['זיו'] : [], er: [] }; all[d.date] = { ward: d.rest ? ['זיו'] : [], er: [] }; });
  assert.ok(rulesOf(greedy).includes('perMonth'));
  assert.ok(rulesOf(all).includes('perWeekend'));
  // six working days in a row when the rule says five: Sunday to Thursday in the ward and then Friday's on-call
  const friday = input.days.find((d) => new Date(`${d.date}T00:00:00Z`).getUTCDay() === 5 && +d.date.slice(8) > 7).date;
  const week = { [friday]: { ward: ['בועז'], er: [] } };
  const quiet = Object.assign({}, input, { leave: {}, cant: {}, before: {}, rules: { run: 5 } });
  assert.deepStrictEqual(rulesOf(week, quiet), ['run']);
  assert.deepStrictEqual(rulesOf(week, Object.assign({}, quiet, { rules: { run: 6 } })), []);
  // ...unless an on-call earlier in the week gave a day of rest
  const tuesday = new Date(Date.parse(friday) - 3 * 864e5).toISOString().slice(0, 10);
  assert.deepStrictEqual(rulesOf(Object.assign({ [tuesday]: { ward: ['בועז'], er: [] } }, week), quiet), []);
}

// ---- wishes move the schedule ----
{
  const ym = '2027-03', base = inputFor(ym);
  const plain = Object.assign({}, base, { avoid: {}, want: {} });
  const a = S.solve(plain).assign;
  const who = 'הילה', has = Object.keys(a).filter((iso) => a[iso].ward.includes(who) || a[iso].er.includes(who));
  // a day she does not have and may take: not a "cannot" day, and clear of the on-call she did just before the month
  const may = (iso) => !has.includes(iso) && !(base.leave[who] || []).includes(iso) && !(base.cant[who] || []).includes(iso) && +iso.slice(8) > 3;
  const without = Object.keys(a).find((iso) => may(iso) && has.every((h) => Math.abs(Date.parse(h) - Date.parse(iso)) / 864e5 >= 2));
  const moved = S.solve(Object.assign({}, plain, { avoid: { [who]: has.slice(0, 2) }, want: { [who]: [without] } }));
  assert.strictEqual(moved.report.people[who].avoidBroken.length, 0, 'days she would rather not are left free');
  assert.deepStrictEqual(moved.report.people[who].wantKept, [without], 'the day she asked for is hers');
  assert.strictEqual(moved.report.problems.length + moved.report.open.length, 0);
  // asked for one at a time, nearly every day she may take is given to her (her other on-calls move to make room)
  const days = Object.keys(a).filter(may);
  const given = days.filter((iso) => S.solve(Object.assign({}, plain, { want: { [who]: [iso] } })).report.people[who].wantKept.length === 1);
  assert.ok(days.length >= 20 && given.length >= days.length - 3, `a day that is asked for is given (${given.length} of ${days.length})`);
  // a "cannot" day is a hard rule: mark every day of one resident and she gets nothing, with no rule broken
  const none = S.solve(Object.assign({}, plain, { cant: { [who]: base.days.map((d) => d.date) } }));
  assert.strictEqual(none.report.people[who].total, 0);
  assert.strictEqual(none.report.problems.length, 0);
  // another seed may choose differently, and is just as valid
  const other = S.solve(Object.assign({}, base, { seed: 'another' }));
  assert.strictEqual(other.report.problems.length + other.report.open.length, 0);
}

// ---- a published month becomes a tab of the sheet, and the app reads it like any other ----
{
  const ym = '2027-01', now = '2026-12', input = inputFor(ym), { assign } = S.solve(input);
  assert.strictEqual(read(ym, now).length, 0, 'before publishing, next month has no tab');
  const plans = { [ym]: assign }, days = read(ym, now, plans);
  assert.strictEqual(days.length, 31, 'after publishing it has');
  const all = [...read('2026-11', now), ...read('2026-12', now), ...days];
  const roster = R.buildRoster(all, []);
  const names = (list) => list.flatMap((raw) => R.people(raw, roster).map((m) => m.person));
  let prev = read('2026-12', now, plans).pop();
  assert.deepStrictEqual(prev, read('2026-12', now).pop(), 'the months before a published month do not change');
  for (const day of days) {
    assert.deepStrictEqual(names(day.ward), assign[day.date].ward, `${day.date}: ward on-calls as scheduled`);
    assert.deepStrictEqual(names(day.er), assign[day.date].er, `${day.date}: emergency room as scheduled`);
    const before = [...names(prev.ward), ...names(prev.er)], team = [...names([day.blue]), ...names([day.orange])];
    assert.ok(!before.some((p) => team.includes(p)), `${day.date}: yesterday's on-call doctors are not on a team`);
    if (!H.rest(day.date)) for (const p of before) {
      if ((input.leave[p] || []).includes(day.date)) continue;
      assert.ok(R.personDay(day, p, roster).postcall, `${day.date}: ${p} is written as "after an on-call"`);
    }
    for (const p of D.RESIDENTS) if ((input.leave[p] || []).includes(day.date)) {
      assert.ok(!team.includes(p), `${day.date}: ${p} is on leave`);
      if (!H.rest(day.date)) assert.ok(R.personDay(day, p, roster).items.some((it) => ['vacation', 'reserve'].includes(it.kind)), `${day.date}: the sheet says ${p} is on leave`);
    }
    assert.strictEqual(day.backup.length, 1, `${day.date}: a senior on call`);
    prev = day;
  }
  // pasted into a real spreadsheet, the published tab reads the same
  const pasted = { cols: [], rows: D.tsv(ym, now, plans).split('\n').map((line) => ({ c: line.split('\t').map((v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return v === '' ? null : { v: m ? `Date(${+m[1]},${+m[2] - 1},${+m[3]})` : v };
  }) })) };
  assert.deepStrictEqual(R.parseMonth(R.gvizToRows(pasted), ym).days, days);
  // the month after it is written by the ward as before, and still keeps "never two days running" across the border
  const feb = read('2027-02', '2027-02', plans);
  assert.strictEqual(feb.length, 28);
  const lastJan = [...names(prev.ward), ...names(prev.er)], firstFeb = [...names(feb[0].ward), ...names(feb[0].er)];
  assert.ok(!lastJan.some((p) => firstFeb.includes(p)));
  // an open slot is published as an empty cell, not as a guess
  const holes = JSON.parse(JSON.stringify(assign)); holes[`${ym}-10`] = { ward: [], er: [] };
  assert.deepStrictEqual(read(ym, now, { [ym]: holes }).find((d) => d.date === `${ym}-10`).ward, []);
  // next year's history comes from the published month
  const after = S.before([...all], roster, D.RESIDENTS, '2027-02', R, (date) => H.rest(date));
  for (const p of D.RESIDENTS) {
    const mine = Object.keys(assign).filter((iso) => assign[iso].ward.includes(p) || assign[iso].er.includes(p)).sort();
    const lastOne = mine[mine.length - 1], daysBack = Math.round((Date.parse(lastOne) - Date.parse('2027-02-01')) / 864e5);
    assert.strictEqual(after[p].last, daysBack >= -14 ? daysBack : null, `${p}: February starts from the on-calls that were published`);
  }
}

console.log('schedule tests passed');
