// Run with: node tests/parse.test.js   (made-up names, same layout as the real sheet)
const assert = require('assert');
const R = require('../parse.js');

const d = (y, m, day) => ({ v: `Date(${y},${m - 1},${day})` });
const s = (v) => ({ v });
const table = { cols: [], rows: [{ c: [null, null, s('יום '), s('צד כחול'), s('צד כתום'), s('תורן  מחלקה'), s('תורן מיון'), s('כונן'), s('הערות')] }] };
for (let i = 1; i <= 4; i++) {
  table.rows.push({ c: [d(2026, 12, i), null, s('שני'), s('ענבל גיל (עד 13:30), יואב'), s('סתיו, עידו נגהגלית'), s('גיל'), null, s('כהן'), s('גלית - חופש, יואב וסתיו - א.ת.')] });
  table.rows.push({ c: [null, null, null, null, null, s('עידו'), null, null, s('ענבל - סטודנטים')] });
}
table.rows.push({ c: [d(2027, 1, 1), null, s('שישי'), s('ענבל'), null, null, null, null, null] });

const month = R.parseMonth(R.gvizToRows(table), '2026-12');
assert.strictEqual(month.days.length, 4, 'only days of the requested month are kept');
const day = month.days[0];
assert.deepStrictEqual(day.ward, ['גיל', 'עידו']);
assert.strictEqual(R.parseMonth(R.gvizToRows(table), '2026-11').days.length, 0, 'a wrong tab yields nothing');

const roster = R.buildRoster(month.days, ['גלית']);
const blue = R.people(day.blue, roster);
assert.deepStrictEqual(blue.map((m) => m.person), ['ענבל', 'גיל', 'יואב']);
assert.strictEqual(blue[1].note, 'עד 13:30');

const dana = R.personDay(day, 'ענבל', roster);
assert.strictEqual(dana.side, 'blue');
assert.deepStrictEqual(dana.items.map((i) => i.kind), ['students']);
assert.strictEqual(R.personDay(day, 'גיל', roster).oncall[0].type, 'ward');
assert.strictEqual(R.personDay(day, 'סתיו', roster).items[0].kind, 'postcall', '"יואב וסתיו" names both people');
assert.strictEqual(R.personDay(day, 'גלית', roster).items[0].kind, 'vacation');
// the morning after an on-call counts as a working day, whether or not the person is on a team
const michal = R.personDay(day, 'סתיו', roster);
assert.strictEqual(michal.postcall, true);
assert.strictEqual(michal.worked, true);
assert.strictEqual(R.personDay(day, 'גלית', roster).worked, false, 'a vacation day is not a working day');
assert.strictEqual(R.personDay(day, 'ענבל', roster).worked, true);

// year in review: working days include post-call days, and never fall below the team days
const V = require('../review.js');
const H = require('../holidays.js');
const st = V.stats(month.days, roster, 'סתיו', 2026, R, H);
assert.ok(st.work >= st.blue + st.orange);
assert.strictEqual(st.postcall, 4);
const cards = V.slides(st, { mine: true, esc: String, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange: (x, y) => `${x}-${y}`, partial: false });
assert.ok(cards.length >= 5 && typeof cards.share === 'string' && !/undefined|NaN/.test(cards.share));
assert.strictEqual(V.slides(V.stats(month.days, roster, 'אין כזה', 2026, R, H), { mine: false, esc: String, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange: () => '', partial: false }).length, 2, 'an unknown name gets a short story');

// ---- a day's block that starts above the row holding its date (the sheet's block for the 31st) ----
// Columns: date, -, day, blue, orange, ward, ER, backup, remarks. `row()` takes them in that order.
const row = (date, day, blue, orange, ward, er, backup, notes) => ({ c: [date, null, day, blue, orange, ward, er, backup, notes].map((v) => (typeof v === 'string' ? s(v) : v || null)) });
const sheet = (...rows) => ({ cols: [], rows: [table.rows[0], ...rows] });
const parse = (t, ym) => R.parseMonth(R.gvizToRows(t), ym).days;
const day30 = [
  row(d(2027, 3, 30), 'שלישי', 'ענבל, יואב', 'סתיו, עידו', 'גיל', 'גלית', 'כהן', 'ניר - חופש'),
  row(null, null, null, null, 'עידו', null, null, 'ענבל - סטודנטים'),
  row(null, null, null, null, null, null, null, 'יואב - א.ת.'),
  row(null, null, null, null, null, null, null, 'סתיו - כללית'),
];
const shifted = parse(sheet(
  ...day30,
  row(null, null, null, null, 'יואב', null, 'לוי', 'גלית - חופש'),          // first row of the 31st: its on-call line
  row(null, null, 'ענבל, גיל', 'סתיו', 'ניר', null, null, null),             // second row of the 31st
  row(d(2027, 3, 31), 'רביעי', 'גלית', 'עידו', null, null, null, 'גיל - א.ת.'), // the date comes only on the third row
  row(null, null, null, null, null, null, null, 'ענבל - כללית'),
), '2027-03');
assert.deepStrictEqual(shifted.map((x) => x.date), ['2027-03-30', '2027-03-31']);
assert.deepStrictEqual([shifted[0].ward, shifted[0].er, shifted[0].backup], [['גיל', 'עידו'], ['גלית'], ['כהן']], 'the 30th keeps only its own on-call');
assert.deepStrictEqual([shifted[1].ward, shifted[1].backup], [['יואב', 'ניר'], ['לוי']], 'the rows above the date belong to the 31st');
assert.strictEqual(shifted[0].blue, 'ענבל, יואב');
assert.strictEqual(shifted[1].blue, 'ענבל, גיל, גלית');
assert.strictEqual(shifted[1].orange, 'סתיו, עידו');
assert.strictEqual(shifted[1].label, 'רביעי');
assert.deepStrictEqual(shifted[0].notes, ['ניר - חופש', 'ענבל - סטודנטים', 'יואב - א.ת.', 'סתיו - כללית']);
assert.deepStrictEqual(shifted[1].notes, ['גלית - חופש', 'גיל - א.ת.', 'ענבל - כללית']);

// the 31st's "כונן" is not filled in yet: its ward on-calls are still a second on-call line
const noBackupYet = parse(sheet(
  ...day30,
  row(null, null, null, null, 'יואב', null, null, null),
  row(null, null, null, null, 'ניר', null, null, null),
  row(d(2027, 3, 31), 'רביעי', null, null, null, null, null, null),
), '2027-03');
assert.deepStrictEqual([noBackupYet[0].ward, noBackupYet[1].ward], [['גיל', 'עידו'], ['יואב', 'ניר']]);

// late rows that do belong to the day above stay there
const late = parse(sheet(
  ...day30,
  row(null, null, null, null, 'סטודנט/ית - חן', null, null, null),            // a student joining the on-call
  row(null, null, null, null, 'גיבוי - ענבל מ16', null, null, null),            // a stand-by
  row(d(2027, 3, 31), 'רביעי', 'גלית', 'עידו', null, null, null, null),       // a day with no on-call written yet
  row(null, null, null, null, null, null, null, null),
), '2027-03');
assert.deepStrictEqual(late[0].ward, ['גיל', 'עידו', 'סטודנט/ית - חן', 'גיבוי - ענבל מ16']);
assert.deepStrictEqual(late[1].ward, []);
const ownOncall = parse(sheet(
  ...day30,
  row(null, null, null, null, 'ניר', null, null, null),                       // a third ward on-call, written after the remarks
  row(d(2027, 3, 31), 'רביעי', 'גלית', 'עידו', 'יואב', null, 'לוי', null),    // the next day has its own on-call line
), '2027-03');
assert.deepStrictEqual([ownOncall[0].ward, ownOncall[1].ward], [['גיל', 'עידו', 'ניר'], ['יואב']]);
const lowWard = parse(sheet(
  row(d(2027, 3, 30), 'שלישי', 'ענבל', 'סתיו', null, null, 'כהן', null),      // ward on-calls written lower in the block
  row(null, null, null, null, null, null, null, 'יואב - א.ת.'),
  row(null, null, null, null, 'גיל', null, null, null),
  row(null, null, null, null, 'עידו', null, null, null),
  row(d(2027, 3, 31), 'רביעי', 'גלית', 'עידו', null, null, null, null),
), '2027-03');
assert.deepStrictEqual([lowWard[0].ward, lowWard[1].ward], [['גיל', 'עידו'], []], 'a first group of ward on-calls is not a new block');
const backupBelow = parse(sheet(                                               // "כונן" on the second row, as some months have it
  row(d(2027, 3, 30), 'שלישי', 'ענבל', 'סתיו', 'גיל', null, null, null),
  row(null, null, null, null, 'עידו', null, 'כהן', null),
  row(null, null, null, null, null, null, null, 'יואב - א.ת.'),
  row(d(2027, 3, 31), 'רביעי', 'גלית', 'עידו', 'יואב', null, null, null),
  row(null, null, null, null, 'ניר', null, 'לוי', null),
), '2027-03');
assert.deepStrictEqual([backupBelow[0].backup, backupBelow[1].backup, backupBelow[1].ward], [['כהן'], ['לוי'], ['יואב', 'ניר']]);

// a typo in the year of a typed date does not hide the day
const typed = parse(sheet(
  row(s('14/01/2027'), 'חמישי', 'ענבל', 'סתיו', 'גיל', null, 'כהן', null),
  row(s('15/01/20277'), 'שישי', 'יואב', 'עידו', 'גלית', null, 'לוי', null),
), '2027-01');
assert.deepStrictEqual(typed.map((x) => [x.date, x.ward[0]]), [['2027-01-14', 'גיל'], ['2027-01-15', 'גלית']]);

// ---- the "כונן" column writes one senior in two ways; there, and only there, both are the same person ----
const bp = R.BACKUP_PEOPLE[0], first = bp.also[0];
assert.strictEqual(R.backupCell(first), bp.person);
assert.strictEqual(R.backupCell(bp.person), bp.person);
assert.strictEqual(R.backupCell(`${first} ${bp.person}`), bp.person, 'the full name is one person, not two');
assert.strictEqual(R.backupCell(`${first} עד 16:00`), `${bp.person} עד 16:00`);
assert.strictEqual(R.backupCell('כהן'), 'כהן', 'other names are left alone');
assert.strictEqual(R.backupLabel(bp.person), bp.full);
assert.strictEqual(R.backupLabel('כהן'), 'כהן');
const two = parse(sheet(
  row(d(2027, 3, 1), 'שני', `ענבל, ${first}`, `סתיו, ${bp.person}`, 'גיל', null, first, null),      // written by first name
  row(d(2027, 3, 2), 'שלישי', `ענבל, ${first}`, `סתיו, ${bp.person}`, 'גיל', null, bp.person, null),  // written by surname
  row(d(2027, 3, 3), 'רביעי', `ענבל, ${first}`, `סתיו, ${bp.person}`, first, null, 'כהן', null),      // in any other column the first name is somebody else
), '2027-03');
assert.deepStrictEqual(two.map((x) => x.backup[0]), [bp.person, bp.person, 'כהן']);
assert.strictEqual(two[0].blue, `ענבל, ${first}`, 'team lists are not touched');
assert.deepStrictEqual(two[2].ward, [first], 'nor is the ward on-call column');
const r2 = R.buildRoster(two, [first, bp.person]);
assert.deepStrictEqual(two.map((x) => R.personDay(x, bp.person, r2).oncall.map((o) => o.type)), [['backup'], ['backup'], []]);
assert.deepStrictEqual(two.map((x) => R.personDay(x, first, r2).oncall.map((o) => o.type)), [[], [], ['ward']], 'the other person with that first name gets no "כונן" duty');
assert.strictEqual(R.personDay(two[0], first, r2).side, 'blue');
// the yearly numbers follow
assert.strictEqual(V.stats(two, r2, bp.person, 2027, R, H).duty.backup, 2);
assert.strictEqual(V.stats(two, r2, first, 2027, R, H).duty.backup, 0);

// every way the "כונן" column writes one of these people is that person; an hour after the name is kept
for (const e of R.BACKUP_PEOPLE) {
  for (const a of e.also) {
    assert.strictEqual(R.backupCell(a), e.person);
    assert.strictEqual(R.backupCell(`${a} מ16:00`), `${e.person} מ16:00`);
    assert.strictEqual(R.backupCell(`${a} / כהן`), `${e.person} / כהן`);
    // outside the column only a respelling is the same person; a first name is not
    assert.strictEqual(R.sameName(a), e.respelled ? e.person : a);
  }
  assert.strictEqual(R.sameName(e.person), e.person);
}
// a name typed in several spellings: all the duties are counted for the one person
const sp = R.BACKUP_PEOPLE.find((e) => e.respelled);
const spelled = parse(sheet(
  ...[sp.person, ...sp.also].map((name, i) => row(d(2027, 3, i + 1), 'שני', `ענבל, ${sp.person}`, 'סתיו', 'גיל', null, name, null)),
), '2027-03');
assert.deepStrictEqual(spelled.map((x) => x.backup[0]), spelled.map(() => sp.person));
const r3 = R.buildRoster(spelled, []);
assert.ok(sp.also.every((a) => !r3.names.includes(a)), 'the other spellings are not listed as separate people');
assert.strictEqual(V.stats(spelled, r3, sp.person, 2027, R, H).duty.backup, spelled.length);

console.log('parse tests passed');
