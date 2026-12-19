// Run with: node tests/demo.test.js
// The demo ward (demo.js): whatever the generator plans and writes into its sheet,
// the app's own parser (parse.js) must read back exactly, quirks of the layout included.
const assert = require('assert');
const R = require('../parse.js');
const H = require('../holidays.js');
const V = require('../review.js');
const D = require('../demo.js');

const NOW = '2027-12'; // "this month" for the tests, so the sheet has tabs from January 2025 to December 2027
const pad = (n) => String(n).padStart(2, '0');
const months = [];
for (let y = 2025; y <= 2027; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${pad(m)}`);
const staff = [...D.SENIORS, ...D.RESIDENTS];
const read = (ym, table) => R.parseMonth(R.gvizToRows(table || D.table(ym, NOW)), ym).days;

// ---- the invented names stand on their own ----
assert.strictEqual(new Set(staff).size, staff.length, 'no name is used twice');
// parse.js lists the seniors whom the "כונן" column writes in more than one way; here they are invented seniors
for (const e of R.BACKUP_PEOPLE) assert.ok(D.SENIORS.includes(e.person), `${e.person} is one of the invented seniors`);

// ---- every month is read back in full ----
const all = [];
for (const ym of months) {
  const days = read(ym);
  assert.strictEqual(days.length, new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate(), `${ym}: every day of the month is read`);
  all.push(...days);
}
const roster = R.buildRoster(all, []);
assert.deepStrictEqual(roster.names, [...staff].sort((a, b) => a.localeCompare(b, 'he')), 'the names the app offers are exactly the invented staff');

// ---- each day says what was planned for it ----
const names = (raw) => R.people(raw, roster).map((m) => m.person);
// The team a resident belongs to in a two-month period: where they are on most of its days.
const home = new Map();
for (const day of all) {
  const plan = D.day(day.date), period = `${day.date.slice(0, 4)}-${Math.floor((+day.date.slice(5, 7) - 1) / 2)}`;
  for (const side of ['blue', 'orange']) for (const m of plan[side]) {
    const k = `${period}|${m.name}`;
    home.set(k, (home.get(k) || 0) + (side === 'blue' ? 1 : -1));
  }
}
const homeBlue = (date, p) => home.get(`${date.slice(0, 4)}-${Math.floor((+date.slice(5, 7) - 1) / 2)}|${p}`) > 0;
const notes = (raw) => R.people(raw, roster).map((m) => m.note);
let prev = null, working = 0, lent = 0;
for (const day of all) {
  const plan = D.day(day.date), at = day.date;
  assert.strictEqual(day.label, R.DAYS[plan.wd], `${at}: weekday`);
  for (const side of ['blue', 'orange']) {
    assert.deepStrictEqual(names(day[side]), plan[side].map((m) => m.name), `${at}: ${side} team`);
    assert.deepStrictEqual(notes(day[side]), plan[side].map((m) => m.note), `${at}: hours written next to a name`);
  }
  assert.deepStrictEqual(day.ward, plan.ward, `${at}: ward on-call`);
  assert.deepStrictEqual(day.er, plan.er, `${at}: emergency-room on-call`);
  assert.deepStrictEqual(day.backup, [plan.backup], `${at}: senior on call`);
  assert.deepStrictEqual(R.dayItems(day, roster).map((i) => i.text), plan.notes, `${at}: remarks`);

  // the plan itself keeps the rules of a ward
  const oncall = [...plan.ward, ...plan.er];
  assert.ok(plan.ward.length === (plan.off ? 1 : 2) && D.SENIORS.includes(plan.backup), `${at}: on-call doctors and a senior every day`);
  assert.ok(oncall.every((p) => D.RESIDENTS.includes(p)) && new Set(oncall).size === oncall.length, `${at}: residents, each once`);
  const team = [...plan.blue, ...plan.orange].map((m) => m.name);
  assert.strictEqual(new Set(team).size, team.length, `${at}: nobody is on both teams`);
  for (const p of Object.keys(plan.away)) {
    assert.ok(!team.includes(p) && !oncall.includes(p) && plan.backup !== p, `${at}: ${p} is away and not on duty`);
    if (!plan.off) assert.ok(R.personDay(day, p, roster).items.length, `${at}: the sheet says why ${p} is away`);
  }
  if (plan.off) assert.strictEqual(team.length, 0, `${at}: no teams on a rest day`);
  else {
    working++;
    for (const side of ['blue', 'orange']) assert.ok(plan[side].filter((m) => D.RESIDENTS.includes(m.name)).length >= 2, `${at}: ${side} team is staffed`);
  }
  if (prev) {
    const before = [...prev.ward, ...prev.er];
    assert.ok(!before.some((p) => oncall.includes(p)), `${at}: nobody is on call two days running`);
    assert.ok(!before.some((p) => team.includes(p)), `${at}: yesterday's on-call doctors are not on a team`);
    if (!plan.off) {
      for (const p of before) {
        if (plan.away[p]) continue;
        const pd = R.personDay(day, p, roster);
        assert.ok(pd.postcall && pd.worked, `${at}: ${p} is read as "after an on-call", which counts as a working day`);
      }
    }
    if (plan.wd === 6 && !plan.away[prev.backup]) assert.strictEqual(plan.backup, prev.backup, `${at}: one senior covers the weekend`);
  }
  // a resident who helps the other team for a day is written on that team, and read there
  if (!plan.off) lent += D.RESIDENTS.filter((p) => team.includes(p) && !!plan.blue.find((m) => m.name === p) !== homeBlue(at, p)).length;
  prev = plan;
}
assert.ok(working > 700, 'three years of working days were checked');
assert.ok(lent > 20, 'some days a short team borrows a resident');

// ---- the layout quirks of the real sheet are there, and are read correctly ----
const dec = D.grid('2026-12', NOW);
const at31 = dec.findIndex((r) => r[0] === 'Date(2026,11,31)');
assert.ok(at31 > 0 && dec[at31 - 2][7] && !dec[at31][7] && !dec[at31 - 1][0], 'the block of the 31st starts two rows above its date');
const d30 = all.find((d) => d.date === '2026-12-30'), d31 = all.find((d) => d.date === '2026-12-31');
assert.deepStrictEqual([d30.backup, d31.backup], [[D.day('2026-12-30').backup], [D.day('2026-12-31').backup]], 'each of the two days keeps its own senior on call');
const jan = D.grid('2027-01', NOW);
assert.ok(jan[0].indexOf('צד כתום') < jan[0].indexOf('צד כחול'), "January's tab has the team columns the other way round");
assert.ok(jan.some((r) => r[0] === '31/01/2027') && !jan.some((r) => /^Date/.test(r[0] || '')), "January's dates are typed as text");
assert.ok(dec[0].includes('יום ') && dec[0].includes('תורן  מחלקה'), 'the header keeps its stray spaces');
const sat = dec.findIndex((r) => r[0] === 'Date(2026,11,5)'), sun = dec.findIndex((r) => r[0] === 'Date(2026,11,6)'), mon = dec.findIndex((r) => r[0] === 'Date(2026,11,7)');
assert.deepStrictEqual([sun - sat, mon - sun], [4, 6], 'a rest day takes four rows, a working day six');

// ---- the same month comes out the same, whatever was asked before it ----
const fresh = () => { delete require.cache[require.resolve('../demo.js')]; return require('../demo.js'); };
const one = fresh(), two = fresh();
const asked1st = JSON.stringify(one.table('2027-06', NOW));
two.table('2025-01', NOW); two.table('2026-03', NOW); two.day('2027-11-11');
assert.strictEqual(JSON.stringify(two.table('2027-06', NOW)), asked1st);
assert.strictEqual(JSON.stringify(D.table('2027-06', NOW)), asked1st);

// ---- the "כונן" column is typed in several ways, and every way is read as the same senior ----
{
  const cells = new Set();
  for (const ym of months) for (const row of D.grid(ym, NOW).slice(1)) if (row[7]) cells.add(row[7]);
  for (const typed of ['ארבל', 'אופיר', 'אופיר ארבל', 'אופיר א.', 'שגיא', 'שגיאא', 'סגיא']) assert.ok(cells.has(typed), `the column has "${typed}"`);
  assert.deepStrictEqual([...new Set(all.flatMap((d) => d.backup))].sort(), [...D.SENIORS].sort(), 'and the app reads five seniors, no more');
  assert.strictEqual(R.backupLabel('ארבל'), 'אופיר ארבל');
  // the resident with the same first name is somebody else: on-calls in the ward, never the senior's
  const s = V.stats(all, roster, 'אופיר', 2026, R, H);
  assert.ok(s.duty.ward > 30 && s.duty.backup === 0);
}

// ---- the sheet starts in January 2025 and is written up to the current month ----
assert.strictEqual(read('2024-12').length, 0);
assert.strictEqual(read('2027-12').length, 31);
assert.strictEqual(read('2028-01').length, 0, 'next month has no tab until the scheduling area publishes it');
assert.strictEqual(D.AHEAD, 0);
assert.ok(D.published(`${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}`), 'today always has a tab');
assert.strictEqual(read('2026-13').length + read('nonsense').length, 0);

// ---- pasted into a spreadsheet of one's own, the tab reads the same ----
// Google turns a pasted 2026-12-05 into a real date and answers with "Date(2026,11,5)".
for (const ym of ['2026-12', '2027-01', '2027-02']) {
  const table = { cols: [], rows: D.tsv(ym, NOW).split('\n').map((line) => ({ c: line.split('\t').map((v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    return v === '' ? null : { v: m ? `Date(${+m[1]},${+m[2] - 1},${+m[3]})` : v };
  }) })) };
  assert.deepStrictEqual(read(ym, table), read(ym), `${ym}: the pasted tab`);
}

// ---- a year in review works for every invented doctor ----
const y2026 = all.filter((d) => d.date.startsWith('2026'));
const titles = new Set();
for (const who of staff) {
  const s = V.stats(y2026, roster, who, 2026, R, H);
  const senior = D.SENIORS.includes(who);
  assert.ok(!s.empty && s.work > 150 && s.vacation >= 5, `${who}: a full year`);
  assert.ok(s.work >= s.blue + s.orange && s.blue > 0 && s.orange > 0, `${who}: days on both teams`);
  if (senior) assert.ok(s.duty.backup > 30 && s.duty.backup === s.dutyTotal && s.topPlaces.length, `${who}: a senior's year`);
  else assert.ok(s.duty.ward > 30 && s.duty.er > 5 && s.duty.backup === 0 && s.postcall > 30, `${who}: a resident's year`);
  const cards = V.slides(s, { mine: true, esc: String, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange: (a, b) => `${a}-${b}`, partial: false });
  assert.ok(cards.length >= 6 && !/undefined|NaN/.test(cards.map((c) => c.html).join('') + cards.share), `${who}: story cards`);
  titles.add(s.persona.title);
  // a senior's title is fixed: it does not depend on who else is in the ward
  if (senior) assert.strictEqual(s.persona.title, V.persona(who, []).title);
}
assert.strictEqual(titles.size, staff.length, 'everybody gets a title of their own');
assert.ok(/מלכ/.test(V.persona(D.SENIORS[0], roster.names).title), 'the head of the ward is the queen');
assert.ok(staff.filter((p) => V.stats(y2026, roster, p, 2026, R, H).students > 5).length >= 4, 'several doctors teach students');

console.log('demo tests passed');
