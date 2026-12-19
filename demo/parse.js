/* Rota parsing: turns the raw sheet grid into days, people and notes.
   Pure functions, no DOM. Works in the browser (window.Rota) and in Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Rota = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  // Words that sit next to a name but are not names ("זיו עד 14").
  const STOP = new Set(['עד', 'עם', 'ללא', 'בלי', 'חצי', 'יום', 'בוקר', 'ערב', 'אחרי', 'לפני', 'בין', 'או', 'סטודנט', 'סטודנטים', 'סטודנטיות', 'חופש', 'מחלה', 'כללית', 'מילואים', 'ית', 'חוץ', 'גיבוי', 'בבוקר']);

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const clean = (s) => String(s).replace(/[‎‏ ]/g, ' ').replace(/\s+/g, ' ').trim();

  /** Name of the sheet tab for a month key like "2026-12". */
  function tabName(ym) {
    const [y, m] = ym.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }

  function cellVal(c) {
    if (c == null) return null;
    const v = typeof c === 'object' ? c.v : c;
    if (v == null) return null;
    if (typeof v === 'string') {
      const m = v.match(/^Date\((\d+),(\d+),(\d+)/);
      if (m) return { date: iso(+m[1], +m[2] + 1, +m[3]) };
      return clean(v) || null;
    }
    if (typeof v === 'number') return String(v);
    return null;
  }

  /** Google Visualization table -> plain grid of strings / {date} / null. */
  function gvizToRows(table) {
    const rows = [];
    const labels = (table.cols || []).map((c) => clean(c.label || '') || null);
    if (labels.some(Boolean)) rows.push(labels);
    for (const r of table.rows || []) rows.push((r.c || []).map(cellVal));
    return rows;
  }

  function findCol(header, test) {
    for (let i = 0; i < header.length; i++) {
      if (typeof header[i] === 'string' && test(header[i])) return i;
    }
    return -1;
  }

  /** Date held in the first columns of a row, if any. */
  function rowDate(row, ym, limit) {
    const [y, mo] = ym.split('-').map(Number);
    for (let i = 0; i < Math.min(limit, row.length); i++) {
      const c = row[i];
      if (c && typeof c === 'object' && c.date) return c.date;
      if (typeof c === 'string') {
        const m = c.match(/^(\d{1,2})[./](\d{1,2})(?:[./]\d+)?$/); // the year is taken from the tab, so a typo in it is harmless
        if (m) {
          const a = +m[1], b = +m[2];
          if (b === mo && a <= 31) return iso(y, mo, a);
          if (a === mo && b <= 31) return iso(y, mo, b);
        }
      }
    }
    return null;
  }

  // The senior on call ("כונן") is not always written the same way. In that column only, these are one person:
  //   person: the name used for this person everywhere in the app
  //   also:   other ways the "כונן" column writes the same person
  //   full:   how the person is shown in the "כונן" column, when that is more than `person`
  const BACKUP_PEOPLE = [
    // Written by first name or by surname. In the team lists the first name on its own is somebody else:
    // the invented ward has a resident called אופיר and a senior called אופיר ארבל.
    { person: 'ארבל', also: ['אופיר'], full: 'אופיר ארבל' },
    // One name typed in several spellings.
    { person: 'שגיא', also: ['שגיאא', 'סגיא'], respelled: true },
  ];
  const word = (w, tail) => new RegExp(`(^|[^א-ת])${w}${tail || ''}(?![א-ת"״'׳])`, 'g');

  /** A cell of the "כונן" column, with each of these people written one way. */
  function backupCell(text) {
    let t = text;
    for (const p of BACKUP_PEOPLE) {
      for (const a of p.also) {
        // "אופיר א." is the same person too: a first name with the surname's initial (but not "מ16", an hour)
        const initial = p.full && p.full.startsWith(`${a} `) ? `(?:\\s+${p.person[0]}['׳.]?(?![א-ת0-9]))?` : '';
        const alias = word(a, initial);
        t = word(p.person).test(t) ? t.replace(alias, '$1') : t.replace(alias, `$1${p.person}`);
      }
    }
    return clean(t);
  }
  /** How a person is shown in the "כונן" column. */
  function backupLabel(person) {
    const p = BACKUP_PEOPLE.find((x) => x.person === person);
    return (p && p.full) || person;
  }
  /** The one name of a person whose name the app used to list in another spelling. */
  function sameName(name) {
    const p = BACKUP_PEOPLE.find((x) => x.respelled && x.also.includes(name));
    return p ? p.person : name;
  }

  /** Grid of one month tab -> { ym, days: [...] }. Only days inside `ym` are kept,
      which also protects against Google returning a different tab. */
  function parseMonth(rows, ym) {
    let h = -1;
    for (let i = 0; i < Math.min(rows.length, 8); i++) {
      if (rows[i].some((c) => typeof c === 'string' && c.includes('כחול'))) { h = i; break; }
    }
    let col;
    if (h >= 0) {
      const hd = rows[h];
      col = {
        day: findCol(hd, (s) => s === 'יום'),
        blue: findCol(hd, (s) => s.includes('כחול') && !s.includes('סטאז')),
        orange: findCol(hd, (s) => s.includes('כתום') && !s.includes('סטאז')),
        ward: findCol(hd, (s) => s.includes('מחלקה')),
        er: findCol(hd, (s) => s.includes('מיון')),
        backup: findCol(hd, (s) => s.startsWith('כונ')),
        notes: findCol(hd, (s) => s.includes('הערות')),
      };
    } else {
      // No header row: find the weekday column and assume the current layout.
      const score = [0, 0, 0, 0];
      for (const r of rows) for (let i = 0; i < 4; i++) if (typeof r[i] === 'string' && DAYS.some((d) => r[i].startsWith(d))) score[i]++;
      const d = score.indexOf(Math.max(...score));
      if (!score[d]) return { ym, days: [] };
      col = { day: d, blue: d + 1, orange: d + 2, ward: d + 3, er: d + 4, backup: d + 5, notes: d + 6 };
    }
    const dateLimit = Math.max(1, col.day >= 0 ? col.day : col.blue);
    const get = (r, i) => (i >= 0 && typeof r[i] === 'string' ? r[i] : null);

    const has = (r, k) => !!get(r, col[k]);
    const HEAD = ['blue', 'orange', 'ward', 'er', 'backup'];

    // Every row that carries a date opens a day. `at` is that row, `from` is the first row of the day's block.
    const marks = [];
    for (let i = h + 1; i < rows.length; i++) {
      const date = rowDate(rows[i], ym, dateLimit);
      if (date) marks.push({ date, at: i, from: i });
    }
    // Normally the date sits on the first row of its block. In the sheet's block for the 31st it sits two rows
    // lower, so read row by row, that day's on-call line and the start of its teams land on the 30th.
    // A block that starts above its date is recognised by a second on-call line for the same day: once the
    // previous day's on-call rows have ended (a row with nothing but remarks), a row just above the date holds
    //   - a second "כונן", or
    //   - a second group of ward on-calls, while the rows from the date down have no ward on-call of their own.
    // A student's or a stand-by line ("סטודנט/ית - ...", "גיבוי - ...") is a late row of the same day, not a new block.
    const LATE = /^(?:סטודנט|גיבוי)/;
    for (let k = 1; k < marks.length; k++) {
      const prev = marks[k - 1], m = marks[k];
      const end = k + 1 < marks.length ? marks[k + 1].at : rows.length;
      let ownWard = false;
      for (let i = m.at; i < end && !ownWard; i++) ownWard = has(rows[i], 'ward');
      let ended = false, backups = 0, wards = 0;
      for (let i = prev.from; i < m.at; i++) {
        const r = rows[i];
        const ward = get(r, col.ward);
        if (ended && m.at - i <= 3) {
          const secondBackup = has(r, 'backup') && backups > 0;
          const secondWards = !!ward && !LATE.test(ward) && wards > 0 && !ownWard;
          if (secondBackup || secondWards) { m.from = i; break; }
        }
        if (has(r, 'backup')) backups++;
        if (i > prev.from && !HEAD.some((key) => has(r, key))) ended = true;
        if (ward && !ended) wards++; // ward on-calls of the day's own first line
      }
    }

    const days = [];
    for (let k = 0; k < marks.length; k++) {
      const m = marks[k];
      const end = k + 1 < marks.length ? marks[k + 1].from : rows.length;
      const cur = { date: m.date, label: get(rows[m.at], col.day) || '', blue: '', orange: '', ward: [], er: [], backup: [], notes: [] };
      for (let i = m.from; i < end; i++) {
        const r = rows[i];
        for (const key of ['blue', 'orange']) {
          const v = get(r, col[key]);
          if (v) cur[key] = cur[key] ? `${cur[key]}, ${v}` : v;
        }
        for (const key of ['ward', 'er', 'backup', 'notes']) {
          const v = get(r, col[key]);
          if (v) cur[key].push(key === 'backup' ? backupCell(v) : v);
        }
      }
      days.push(cur);
    }
    return { ym, days: days.filter((d) => d.date.startsWith(ym)) };
  }

  /* ---------- people ---------- */

  const TOKEN = /\(([^)]*)\)|([א-ת]+(?:["״'׳][א-ת]+)*)|([^\s,()א-ת]+)/g;

  /** "נגה (עד 13:30), בועז" -> [{name:'נגה', note:'עד 13:30'}, {name:'בועז', note:''}] */
  function members(raw) {
    const out = [];
    if (!raw) return out;
    let m;
    let inNote = false;
    TOKEN.lastIndex = 0;
    const addNote = (t) => {
      if (!out.length || !t || /^[-–־.:;]+$/.test(t)) return;
      const last = out[out.length - 1];
      last.note = last.note ? `${last.note} ${t}` : t;
    };
    const re = new RegExp(TOKEN.source, 'g');
    while ((m = re.exec(raw))) {
      if (m[2]) {
        const w = m[2];
        if (STOP.has(w) || /^מ?$/.test(w)) { addNote(w); inNote = true; }
        else if (w.length < 2) {
          const last = out[out.length - 1];
          if (last && !last.note && !last.initial && /^[\s-–־]*$/.test(raw.slice(last.end, m.index))) {
            last.initial = w; last.base = last.name; last.name = `${last.name} ${w}`;
          } else addNote(w);
        }
        else { out.push({ name: w, note: '', end: re.lastIndex }); inNote = false; }
      } else {
        const t = clean(m[1] != null ? m[1] : m[3]);
        addNote(t);
      }
    }
    void inNote;
    return out;
  }

  // a and b are the same name spelled with / without an inner י or ו.
  function near(a, b) {
    const bare = (x) => x.replace(/["״'׳]/g, '');
    if (a !== b && bare(a) === bare(b)) return true;
    if (Math.abs(a.length - b.length) !== 1) return false;
    const [long, short] = a.length > b.length ? [a, b] : [b, a];
    for (let i = 1; i < long.length - 1; i++) {
      if ((long[i] === 'י' || long[i] === 'ו') && long.slice(0, i) + long.slice(i + 1) === short) return true;
    }
    return false;
  }

  /** Learns who the staff are from the team and on-call columns. */
  function buildRoster(days, extra) {
    const counts = new Map();
    const bump = (raw) => { for (const m of members(raw)) counts.set(m.name, (counts.get(m.name) || 0) + 1); };
    for (const d of days) {
      bump(d.blue); bump(d.orange);
      for (const k of ['ward', 'er', 'backup']) d[k].forEach(bump);
      // "חגי - המטו": a single word before the dash in the notes is a person too.
      for (const line of d.notes) {
        for (const part of line.split(',')) {
          const m = clean(part).match(/^([\u05d0-\u05ea]{2,})\s*[-–־]\s*\D/);
          if (m && !STOP.has(m[1])) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
        }
      }
    }
    for (const e of extra || []) if (e) counts.set(e, Math.max(counts.get(e) || 0, 1000));
    let names = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const alias = new Map();
    const kept = [];
    for (const n of names) {
      const target = kept.find((k) => near(n, k) || (n === 'ו' + k && counts.get(k) >= 3 * counts.get(n)));
      if (target) alias.set(n, target); else kept.push(n);
    }
    names = kept;
    const set = new Set(names);
    const cache = new Map();
    function resolve(tok) {
      if (!tok) return null;
      if (cache.has(tok)) return cache.get(tok);
      let r = null;
      if (alias.has(tok)) r = alias.get(tok);
      else if (set.has(tok)) r = tok;
      else {
        const bare = tok[0] === 'ו' ? tok.slice(1) : null;
        if (bare && set.has(bare)) r = bare;
        else r = names.find((n) => near(tok, n)) || (bare && names.find((n) => near(bare, n))) || null;
      }
      cache.set(tok, r);
      return r;
    }
    return { names: [...names].sort((a, b) => a.localeCompare(b, 'he')), resolve, has: (n) => set.has(n) };
  }

  /** members() plus the matching roster person; also splits glued names ("דפנהרותם"). */
  function people(raw, roster) {
    const out = [];
    for (const m of members(raw)) {
      let p = roster.resolve(m.name);
      if (!p && m.initial) {
        // "ליאת- ח": the letter is a remark, not part of a name.
        p = roster.resolve(m.base);
        out.push({ name: m.base, person: p, note: [m.initial, m.note].filter(Boolean).join(' ') });
        continue;
      }
      if (!p && m.name.length >= 4) {
        let split = null;
        for (let i = 2; i <= m.name.length - 2 && !split; i++) {
          const a = m.name.slice(0, i), b = m.name.slice(i);
          if (roster.has(a) && roster.has(b)) split = [a, b];
        }
        if (split) {
          out.push({ name: split[0], person: split[0], note: '' }, { name: split[1], person: split[1], note: m.note });
          continue;
        }
      }
      out.push({ name: m.name, person: p, note: m.note });
    }
    return out;
  }

  function kindOf(text) {
    if (/חופש/.test(text)) return 'vacation';
    if (/מחלה/.test(text)) return 'sick';
    if (/מילואים/.test(text)) return 'reserve';
    if (/סטודנט/.test(text)) return 'students';
    if (/א\.\s?ת/.test(text)) return 'postcall';
    return 'other';
  }

  const DASH = /(?<!\d)\s*[-–־]\s*|\s*[-–־]\s*(?!\d)/;

  /** All note lines of a day, split into single items with the people they are about. */
  function dayItems(day, roster) {
    const items = [];
    for (const line of day.notes) {
      for (const part of line.split(/[,،](?![^(]*\))/)) {
        const text = clean(part);
        if (!text) continue;
        const idx = text.search(DASH);
        const named = (s) => [...new Set(people(s, roster).map((m) => m.person).filter(Boolean))];
        let who = [];
        if (idx > 0) {
          who = named(text.slice(0, idx));
          if (!who.length) who = named(text.slice(idx));
        } else {
          who = named(text);
        }
        items.push({ text, kind: kindOf(text), people: who });
      }
    }
    return items;
  }

  /** Everything known about one person on one day. */
  function personDay(day, person, roster) {
    const res = { side: null, note: '', mates: [], oncall: [], items: [] };
    for (const side of ['blue', 'orange']) {
      const ms = people(day[side], roster);
      const me = ms.find((m) => m.person === person);
      if (me && !res.side) {
        res.side = side;
        res.note = me.note;
        res.mates = ms.filter((m) => m !== me);
      }
    }
    for (const type of ['ward', 'er', 'backup']) {
      for (const raw of day[type]) {
        if (people(raw, roster).some((m) => m.person === person)) res.oncall.push({ type, raw });
      }
    }
    res.items = dayItems(day, roster).filter((it) => it.people.includes(person));
    // The morning after an on-call (א.ת.) is a working day, even though the person is on neither team.
    res.postcall = res.items.some((it) => it.kind === 'postcall');
    res.worked = !!res.side || res.postcall;
    res.empty = !res.side && !res.oncall.length && !res.items.length;
    return res;
  }

  return { MONTHS, DAYS, tabName, gvizToRows, parseMonth, members, buildRoster, people, dayItems, personDay, kindOf, iso, backupCell, backupLabel, sameName, BACKUP_PEOPLE };
});
