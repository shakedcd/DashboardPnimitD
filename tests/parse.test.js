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
console.log('parse tests passed');
