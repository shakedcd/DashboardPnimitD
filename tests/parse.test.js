// Run with: node tests/parse.test.js   (made-up names, same layout as the real sheet)
const assert = require('assert');
const R = require('../parse.js');

const d = (y, m, day) => ({ v: `Date(${y},${m - 1},${day})` });
const s = (v) => ({ v });
const table = { cols: [], rows: [{ c: [null, null, s('יום '), s('צד כחול'), s('צד כתום'), s('תורן  מחלקה'), s('תורן מיון'), s('כונן'), s('הערות')] }] };
for (let i = 1; i <= 4; i++) {
  table.rows.push({ c: [d(2026, 12, i), null, s('שני'), s('דנה רון (עד 13:30), יואב'), s('מיכל, עידו נגהגלית'), s('רון'), null, s('כהן'), s('גלית - חופש, יואב ומיכל - א.ת.')] });
  table.rows.push({ c: [null, null, null, null, null, s('עידו'), null, null, s('דנה - סטודנטים')] });
}
table.rows.push({ c: [d(2027, 1, 1), null, s('שישי'), s('דנה'), null, null, null, null, null] });

const month = R.parseMonth(R.gvizToRows(table), '2026-12');
assert.strictEqual(month.days.length, 4, 'only days of the requested month are kept');
const day = month.days[0];
assert.deepStrictEqual(day.ward, ['רון', 'עידו']);
assert.strictEqual(R.parseMonth(R.gvizToRows(table), '2026-11').days.length, 0, 'a wrong tab yields nothing');

const roster = R.buildRoster(month.days, ['גלית']);
const blue = R.people(day.blue, roster);
assert.deepStrictEqual(blue.map((m) => m.person), ['דנה', 'רון', 'יואב']);
assert.strictEqual(blue[1].note, 'עד 13:30');

const dana = R.personDay(day, 'דנה', roster);
assert.strictEqual(dana.side, 'blue');
assert.deepStrictEqual(dana.items.map((i) => i.kind), ['students']);
assert.strictEqual(R.personDay(day, 'רון', roster).oncall[0].type, 'ward');
assert.strictEqual(R.personDay(day, 'מיכל', roster).items[0].kind, 'postcall', '"יואב ומיכל" names both people');
assert.strictEqual(R.personDay(day, 'גלית', roster).items[0].kind, 'vacation');
// the morning after an on-call counts as a working day, whether or not the person is on a team
const michal = R.personDay(day, 'מיכל', roster);
assert.strictEqual(michal.postcall, true);
assert.strictEqual(michal.worked, true);
assert.strictEqual(R.personDay(day, 'גלית', roster).worked, false, 'a vacation day is not a working day');
assert.strictEqual(R.personDay(day, 'דנה', roster).worked, true);

// year in review: working days include post-call days, and never fall below the team days
const V = require('../review.js');
const H = require('../holidays.js');
const st = V.stats(month.days, roster, 'מיכל', 2026, R, H);
assert.ok(st.work >= st.blue + st.orange);
assert.strictEqual(st.postcall, 4);
const cards = V.slides(st, { mine: true, esc: String, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange: (x, y) => `${x}-${y}`, partial: false });
assert.ok(cards.length >= 5 && typeof cards.share === 'string' && !/undefined|NaN/.test(cards.share));
assert.strictEqual(V.slides(V.stats(month.days, roster, 'אין כזה', 2026, R, H), { mine: false, esc: String, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange: () => '', partial: false }).length, 2, 'an unknown name gets a short story');
console.log('parse tests passed');
