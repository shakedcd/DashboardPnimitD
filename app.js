/* Ward rota app: a personal view and a whole-ward view on top of a Google Sheet. */
(function () {
  'use strict';
  const VERSION = '52';
  // Usage log: when a web-app address is set here, each opening adds one row to a private sheet of the ward's admin.
  // Only the chosen name, the event, the device type and the app version are sent. Never the rota or its sheet id.
  const USAGE_URL = '';
  // Survey answers are posted straight into a Google Form; only the form's owner can read the responses.
  const SURVEY_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeSmGhmkrscMsx2Izp6jm3PAa-nyXCxvV6YSBnGYZlygDYaOA/formResponse';
  const SURVEY_FIELDS = { name: 'entry.2109363372', stars: 'entry.340109958', useful: 'entry.1454229807', text: 'entry.1455344978' };
  const R = window.Rota;
  const H = window.Holidays;
  const $app = document.getElementById('app');
  const $tabs = document.getElementById('tabs');
  const $sheet = document.getElementById('sheet');
  const $story = document.getElementById('story');
  const V = window.Review;
  // "?demo" in the address opens the app on an invented ward (demo.js) instead of a Google Sheet.
  const params = new URLSearchParams(location.search);
  const Demo = window.RotaDemo;
  const DEMO = params.has('demo');

  /* ---------- small helpers ---------- */
  // The demo keeps what it remembers under its own names, so trying it never touches a real rota saved on the same phone.
  const stored = (k) => (DEMO ? `demo:${k}` : k);
  const LS = {
    get(k) { try { return JSON.parse(localStorage.getItem(stored(k))); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(stored(k), JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
    del(k) { try { localStorage.removeItem(stored(k)); } catch (e) { /* ignore */ } },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const D = (iso) => new Date(iso + 'T00:00:00Z');
  const toIso = (d) => d.toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = D(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
  const dow = (iso) => D(iso).getUTCDay();
  const ymOf = (iso) => iso.slice(0, 7);
  const addMonths = (ym, n) => {
    let [y, m] = ym.split('-').map(Number);
    m += n - 1; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
    return `${y}-${pad(m)}`;
  };
  const weekStart = (iso) => addDays(iso, -dow(iso));
  const todayIso = () => { const d = new Date(); return R.iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const dayNum = (iso) => +iso.slice(8);
  const monNum = (iso) => +iso.slice(5, 7);
  const fmtShort = (iso) => `${dayNum(iso)}.${monNum(iso)}`;
  const fmtLong = (iso) => `יום ${R.DAYS[dow(iso)]}, ${dayNum(iso)} ב${R.MONTHS[monNum(iso) - 1]}`;
  const rel = (iso) => {
    const diff = Math.round((D(iso) - D(todayIso())) / 864e5);
    return { '-1': 'אתמול', 0: 'היום', 1: 'מחר', 2: 'מחרתיים' }[diff] || '';
  };
  const SIDE = { blue: 'צד כחול', orange: 'צד כתום' };
  const DUTY = { ward: 'תורנות מחלקה', er: 'תורנות מיון', backup: 'כוננות' };
  const KIND = { vacation: 'חופש', sick: 'מחלה', reserve: 'מילואים', students: 'סטודנטים', postcall: 'אחרי תורנות' };
  const OFF = ['vacation', 'sick', 'reserve'];
  // Senior doctors are shown in bold wherever a name appears; the head of the ward also gets a crown.
  const REAL_SENIORS = ['מזרחי', 'עפרוני', 'משה', 'מרדי', 'פלג']; // the head of the ward first
  const DEMO_SENIORS = (DEMO && Demo && Demo.SENIORS) || [];
  const SENIORS = new Set(DEMO ? DEMO_SENIORS : [...REAL_SENIORS, 'מיכל פלג']);
  const QUEEN = DEMO ? DEMO_SENIORS[0] : REAL_SENIORS[0];
  // In the year review each invented senior of the demo takes the title of the real senior in the same place.
  const STAND_IN = DEMO ? Object.fromEntries(DEMO_SENIORS.map((n, i) => [n, REAL_SENIORS[i]])) : null;
  const isSenior = (n) => SENIORS.has(String(n || '').trim());
  /** A name as HTML: seniors in bold, the queen with her crown. */
  const nm = (n, shown) => (isSenior(n) ? `<b class="sr">${n === QUEEN ? '👑 ' : ''}${esc(shown || n)}</b>` : esc(shown || n));
  const nms = (list) => list.map((n) => nm(n)).join(', '); // one argument each: map() would hand the position in as the name to show
  const LETTER = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

  /** One-line summary of a person's day: { cls, text, duty }. */
  function statusOf(pd, date) {
    if (!pd) return { cls: 'none', text: 'אין סידור', duty: false };
    const off = pd.items.find((i) => OFF.includes(i.kind));
    const duty = pd.oncall.length > 0;
    const parts = [];
    if (pd.side) parts.push(SIDE[pd.side]);
    pd.oncall.forEach((o) => parts.push(DUTY[o.type]));
    if (off) parts.push(KIND[off.kind]);
    const pc = pd.postcall && !pd.side && !off;
    if (pc) parts.push(KIND.postcall);
    let cls = off ? off.kind : pd.side || (pc ? 'postcall' : duty ? 'duty' : 'off');
    if (!parts.length) {
      if (pd.items.length) { parts.push(pd.items[0].text); cls = 'other'; }
      else {
        const hol = H.of(date);
        parts.push(hol && hol.off ? `${hol.name} · שבתון` : H.rest(date) ? 'שבתון' : 'לא מופיע/ה בסידור');
      }
    }
    return { cls, text: parts.join(' · '), duty };
  }

  function sheetIdFrom(text) {
    const t = String(text || '').trim();
    const m = t.match(/\/d\/([\w-]{20,})/) || t.match(/^([\w-]{25,})$/);
    return m ? m[1] : null;
  }

  /* ---------- state ---------- */
  // A name that was chosen in a spelling the app no longer lists moves to that person's one name.
  // The remembered days are dropped, so the move itself is not reported as a change in the schedule.
  (function () {
    const was = LS.get('rota:me'), now = was && R.sameName(was);
    if (!now || now === was) return;
    LS.set('rota:me', now);
    const done = LS.get(`rota:survey:${was}`);
    if (done && !LS.get(`rota:survey:${now}`)) LS.set(`rota:survey:${now}`, done);
    for (const k of ['survey', 'seen2', 'chg2']) LS.del(`rota:${k}:${was}`);
  })();
  const state = {
    sheet: DEMO ? 'demo' : sheetIdFrom(params.get('sheet')) || LS.get('rota:sheet'),
    view: LS.get('rota:me') ? 'me' : 'day', // opens on "הסידור שלי"; without a chosen name, on the ward
    date: todayIso(),
    me: LS.get('rota:me'),
    person: LS.get('rota:me'),
    range: 'week',
    wrange: LS.get('rota:wrange') === 'month' ? 'month' : 'week', // day picker of the ward view
    filter: 'all',
    months: {},
    error: null,
    busy: 0,
    review: null, // { who, year, i } while the year-in-review story is open
  };
  let derived = null;
  const inflight = {};
  const failed = {};
  let seq = 0;

  function rememberSheet() {
    if (!state.sheet || DEMO) return; // the demo has no sheet to remember, and its address stays "?demo"
    LS.set('rota:sheet', state.sheet);
    // Keep the sheet in the address so "Add to Home Screen" and shared links carry it.
    if (sheetIdFrom(params.get('sheet')) !== state.sheet) {
      try { history.replaceState(null, '', `${location.pathname}?sheet=${state.sheet}`); } catch (e) { /* file:// */ }
    }
  }

  /* ---------- data ---------- */
  // At most four requests at a time: a year in review asks for twelve months at once, and on a slow
  // phone connection that many together used to time out and show a false "cannot connect" message.
  let active = 0;
  const waiting = [];
  function slot() {
    if (active < 4) { active++; return Promise.resolve(); }
    return new Promise((go) => waiting.push(go));
  }
  function release() {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
  /** One month from the sheet, with a second try when the network hiccups. */
  function fetchMonth(ym) {
    if (DEMO) return demoMonth(ym);
    const once = () => slot().then(() => jsonpOnce(ym)).then((t) => { release(); return t; }, (e) => { release(); throw e; });
    return once().catch((e) => {
      if (e.message !== 'net') throw e;
      return new Promise((r) => setTimeout(r, 1200)).then(once);
    });
  }

  /** The demo's "sheet": demo.js writes the month on the spot, in the same shape Google answers in. */
  function demoMonth(ym) {
    return new Promise((resolve, reject) => { if (Demo) resolve(Demo.table(ym)); else reject(new Error('net')); });
  }

  function jsonpOnce(ym) {
    return new Promise((resolve, reject) => {
      const cb = `__rota${Date.now()}_${seq++}`;
      const s = document.createElement('script');
      let done = false;
      const fin = (fn, v) => {
        if (done) return;
        done = true; clearTimeout(timer); delete window[cb]; s.remove(); fn(v);
      };
      window[cb] = (o) => (o && o.status === 'ok' && o.table ? fin(resolve, Object.assign(o.table, { sig: o.sig })) : fin(reject, new Error('bad')));
      s.onerror = () => fin(reject, new Error(navigator.onLine === false ? 'offline' : 'net'));
      s.onload = () => setTimeout(() => fin(reject, new Error('private')), 0);
      const timer = setTimeout(() => fin(reject, new Error('net')), 25000);
      s.src = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(state.sheet)}/gviz/tq` +
        `?tqx=out:json;responseHandler:${cb}&headers=0&sheet=${encodeURIComponent(R.tabName(ym))}`;
      document.head.appendChild(s);
    });
  }

  function load(ym, force) {
    const m = state.months[ym];
    if (!force && m && Date.now() - m.at < 10 * 60e3) return Promise.resolve();
    if (!force && failed[ym] && Date.now() - failed[ym] < 30e3) return Promise.resolve();
    if (inflight[ym]) return inflight[ym];
    state.busy++;
    inflight[ym] = fetchMonth(ym)
      .then((table) => {
        const parsed = R.parseMonth(R.gvizToRows(table), ym);
        state.months[ym] = { days: parsed.days, at: Date.now() };
        // Google does not tell a link-shared reader when the sheet was edited, so the app notices it itself:
        // every answer carries a signature of the tab's content, and a new signature means the tab was edited.
        if (table.sig) {
          const sigs = LS.get('rota:sig') || {};
          if (sigs[ym] && sigs[ym] !== table.sig) LS.set('rota:edited', { at: Date.now(), ym });
          if (!LS.get('rota:sig0')) LS.set('rota:sig0', Date.now());
          if (sigs[ym] !== table.sig) { sigs[ym] = table.sig; LS.set('rota:sig', sigs); }
        }
        if (!DEMO) LS.set(`rota:m:${ym}`, state.months[ym]); // the demo is rebuilt on every opening, there is nothing to keep
        delete failed[ym];
        state.error = null;
        derived = null;
      })
      .catch((e) => {
        failed[ym] = Date.now();
        const known = ['private', 'bad', 'offline', 'net'].includes(e.message);
        if (!known) console.error(e); // a bug in reading the sheet, not a connection problem
        // A month that is already on the phone stays usable, so a passing network failure is not announced for it.
        if (e.message !== 'net' || !state.months[ym]) state.error = known ? e.message : 'read';
      })
      .finally(() => { delete inflight[ym]; state.busy--; render(); });
    return inflight[ym];
  }

  function loadCached() {
    if (DEMO) return;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('rota:m:')) continue;
        const v = LS.get(k);
        // Cached data is shown straight away but always counts as stale.
        if (v && Array.isArray(v.days)) state.months[k.slice(7)] = { days: v.days, at: 0, savedAt: v.at };
      }
    } catch (e) { /* ignore */ }
  }

  function ensure(yms) {
    for (const ym of yms) load(ym);
  }

  function derive() {
    if (derived) return derived;
    const days = [];
    for (const ym of Object.keys(state.months).sort()) days.push(...state.months[ym].days);
    const byDate = new Map(days.map((d) => [d.date, d]));
    const roster = R.buildRoster(days, [state.me, state.person]);
    const recent = new Set();
    const today = todayIso();
    const from = addDays(today, -31), to = addDays(today, 45);
    for (const d of days) {
      if (d.date < from || d.date > to) continue;
      for (const raw of [d.blue, d.orange, ...d.ward, ...d.er, ...d.backup]) {
        for (const p of R.people(raw, roster)) if (p.person) recent.add(p.person);
      }
      for (const it of R.dayItems(d, roster)) it.people.forEach((p) => recent.add(p));
    }
    derived = { byDate, roster, recent, changes: null };
    derived.changes = checkChanges(byDate, roster);
    return derived;
  }

  /** Remembers what my days looked like, and reports the ones that were edited since. */
  function checkChanges(byDate, roster) {
    const me = state.me;
    if (!me) return {};
    const seenKey = `rota:seen2:${me}`, chgKey = `rota:chg2:${me}`;
    const seen = LS.get(seenKey) || {}, chg = LS.get(chgKey) || {};
    const today = todayIso();
    let dirty = false;
    for (const map of [seen, chg]) for (const k of Object.keys(map)) if (k < today) { delete map[k]; dirty = true; }
    for (const [date, day] of byDate) {
      if (date < today) continue;
      const pd = R.personDay(day, me, roster);
      const text = statusOf(pd, date).text;
      // Built from the sheet's own content, not from the app's wording, so rewording a label never looks like a change.
      const sig = [pd.side || '', pd.note, ...pd.oncall.map((o) => `${o.type}:${o.raw}`), ...pd.items.map((i) => i.text)].join('|');
      const prev = seen[date];
      if (prev && prev.sig === sig) continue;
      if (prev && !chg[date]) chg[date] = { was: prev.text };
      seen[date] = { sig, text };
      dirty = true;
    }
    if (dirty) { LS.set(seenKey, seen); LS.set(chgKey, chg); }
    return chg;
  }
  /** People away on a day: [{ person, kind }] for vacation, sick leave and reserve duty. */
  function awayOn(day) {
    const { roster } = derive();
    const out = [];
    for (const it of R.dayItems(day, roster)) if (OFF.includes(it.kind)) it.people.forEach((p) => out.push({ person: p, kind: it.kind }));
    return out;
  }
  /** Vacation and reserve-duty stretches per person inside a list of dates. */
  function vacationRuns(dates) {
    const { byDate } = derive();
    const runs = [];
    const open = new Map();
    for (const d of dates) {
      const day = byDate.get(d);
      if (!day) continue;
      for (const a of awayOn(day)) {
        if (a.kind === 'sick') continue;
        const key = `${a.person}|${a.kind}`;
        const run = open.get(key);
        let joins = false;
        if (run) { // weekends and holidays in the middle do not break a vacation
          joins = true;
          for (let x = addDays(run.end, 1); x < d; x = addDays(x, 1)) if (!H.rest(x)) { joins = false; break; }
        }
        if (joins) run.end = d;
        else { const r = { person: a.person, kind: a.kind, start: d, end: d }; runs.push(r); open.set(key, r); }
      }
    }
    return runs.sort((a, b) => a.start.localeCompare(b.start) || a.person.localeCompare(b.person, 'he'));
  }
  // Both dates are written in full and wrapped in left-to-right marks. Without them Hebrew layout
  // flips the two ends, and "9–17.10" shows up as "17.10–9".
  const fmtRange = (a, b) => (a === b ? fmtShort(a) : `\u2066${fmtShort(a)}\u2060–\u2060${fmtShort(b)}\u2069`);

  const viewedChanges = new Set();
  function flushViewed() {
    if (!viewedChanges.size || !state.me) return;
    const chgKey = `rota:chg2:${state.me}`;
    const chg = LS.get(chgKey) || {};
    viewedChanges.forEach((d) => { delete chg[d]; if (derived) delete derived.changes[d]; });
    viewedChanges.clear();
    LS.set(chgKey, chg);
  }

  const monthState = (ym) => {
    const m = state.months[ym];
    if (m) return m.days.length ? 'ok' : 'missing';
    return failed[ym] && !inflight[ym] ? 'failed' : 'loading';
  };

  /* ---------- shared pieces ---------- */
  // Drawn chevrons: text arrows get mirrored by some phones in right-to-left pages.
  const CH_L = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.500 5.500L8 12l6.500 6.500"/></svg>';
  const CH_R = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 5.500L16 12l-6.500 6.500"/></svg>';
  const ICON = {
    refresh: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.900M20 4v5h-5"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/></svg>',
    wa: '<svg viewBox="0 0 24 24"><path d="M4 20l1.300-4.200A8 8 0 1 1 8.300 19L4 20z"/><path d="M9 9.500c0 3 2.500 5.500 5.500 5.500"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/></svg>',
  };

  function track(event, extra) {
    if (!USAGE_URL || DEMO) return;
    try {
      const ua = navigator.userAgent;
      const device = /iPhone|iPad|iPod/.test(ua) ? 'אייפון' : /Android/.test(ua) ? 'אנדרואיד' : 'מחשב';
      const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      fetch(USAGE_URL, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(Object.assign({ name: state.me || '', event, device, installed, v: VERSION }, extra || {})) }).catch(() => {});
    } catch (e) { /* the log must never break the app */ }
  }

  /** Opens WhatsApp with the text ready, so the person only picks who to send it to. */
  function whatsapp(text) {
    // Invisible direction marks help on screen but show up as broken squares inside a WhatsApp message.
    const clean = String(text).replace(/[\u2066-\u2069\u2060\u200e\u200f]/g, '');
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(clean)}`;
    // No "noopener" here: with it window.open always answers null, and the fallback below would then also
    // navigate the app itself away to WhatsApp.
    const w = window.open(url, '_blank');
    if (w) { try { w.opener = null; } catch (e) { /* cross-origin */ } } else location.href = url;
  }

  function top() {
    const ats = Object.values(state.months).map((m) => m.at || m.savedAt || 0).filter(Boolean);
    let sub = '';
    if (ats.length) {
      const t = new Date(Math.max(...ats));
      const sameDay = t.toDateString() === new Date().toDateString();
      sub = `עודכן ${sameDay ? '' : `${t.getDate()}.${t.getMonth() + 1} `}${pad(t.getHours())}:${pad(t.getMinutes())}`;
    }
    const stamp = (ms) => { const t = new Date(ms); return `${t.getDate()}.${t.getMonth() + 1} ${pad(t.getHours())}:${pad(t.getMinutes())}`; };
    const edited = LS.get('rota:edited'), since = LS.get('rota:sig0');
    // The time is when this phone noticed the edit, which is all a link-shared sheet lets a reader know.
    const ed = edited && typeof edited === 'object' ? edited : edited ? { at: edited } : null;
    const editLine = ed ? `זוהה שינוי בגיליון${ed.ym ? ` (${R.MONTHS[+ed.ym.slice(5) - 1]})` : ''}: ${stamp(ed.at)}` : since && Date.now() - since > 36e5 ? `לא זוהה שינוי בגיליון מאז ${stamp(since)}` : '';
    return `<header class="top">
      <img class="logo" src="icons/ichilov.png" alt="איכילוב" onerror="this.remove()">
      <h1>פנימית ד׳ אימפריה<small>${state.busy ? 'מתעדכן…' : esc(sub)}</small>${editLine ? `<small class="edit">${esc(editLine)}</small>` : ''}</h1>
      <button class="icon-btn" data-act="search" aria-label="חיפוש שם">${ICON.search}</button>
      <button class="icon-btn ${state.busy ? 'spin' : ''}" data-act="refresh" aria-label="רענון">${ICON.refresh}</button>
      <button class="icon-btn" data-act="settings" aria-label="הגדרות">${ICON.gear}</button>
    </header>
    <div class="userbar">
      ${state.me ? `<button type="button" class="logged" data-act="search-me"><i></i>מחובר: <b>${nm(state.me)}</b></button>` : '<button type="button" class="logged out" data-act="search-me">לא נבחר שם · בחירה</button>'}
      <button type="button" class="tourlink" data-act="tour">▶ סרטון הדרכה</button>
    </div>${demoBar()}${banner()}`;
  }
  /** Shown on every screen of the demo, so invented doctors are never taken for real ones. */
  const demoBar = () => (DEMO ? '<div class="demo-bar"><b>הדגמה</b>מחלקה מומצאת · כל השמות בדויים</div>' : '');

  function banner() {
    if (!state.error || state.busy) return '';
    const hasData = Object.values(state.months).some((m) => m.days.length);
    const msg = {
      private: 'אין גישה לגיליון. צריך שהשיתוף שלו יהיה "כל מי שיש לו את הקישור".',
      bad: 'הגיליון לא נמצא. כדאי לבדוק את הקישור בהגדרות.',
      offline: 'אין חיבור לאינטרנט.',
      net: 'לא הצלחתי להתחבר לגיליון. כדאי לבדוק את החיבור וללחוץ על רענון.',
      read: 'הגיליון נטען, אבל לא הצלחתי לקרוא אותו. כדאי לעדכן את מי שבנה את האפליקציה.',
    }[state.error] || 'לא הצלחתי להתחבר לגיליון.';
    return `<div class="banner">${msg}${hasData ? ' מוצג הסידור האחרון שנשמר.' : ''}</div>`;
  }

  function datebar(title, sub, withPicker) {
    return `<nav class="datebar">
      <button class="nav" data-act="step" data-n="-1" aria-label="הקודם">${CH_R}</button>
      <div class="cur"><b>${esc(title)}</b><span>${esc(sub || ' ')}</span>
        ${withPicker ? `<input type="date" value="${state.date}" data-act="pick" aria-label="בחירת תאריך">` : ''}</div>
      <button class="nav" data-act="step" data-n="1" aria-label="הבא">${CH_L}</button>
    </nav>`;
  }

  const seg = (items) => `<div class="seg">${items.map((i) => `<button type="button" class="${i.on ? 'on' : ''}" ${i.attrs}>${esc(i.label)}</button>`).join('')}</div>`;

  /** Holiday name for a date: from the Hebrew calendar, else whatever the sheet wrote next to the weekday. */
  function holiday(day, date) {
    const hol = H.of(date || (day && day.date));
    if (hol) return hol.name;
    if (!day || !day.label) return '';
    const base = R.DAYS.find((d) => day.label.startsWith(d));
    const extra = base ? day.label.slice(base.length).replace(/^[\s\-–־]+/, '') : '';
    return extra === 'ללא' ? '' : extra;
  }
  const restCls = (date) => (H.rest(date) ? 'rest' : '');
  const holMark = (date) => (H.of(date) ? '<i class="hol" title="חג"></i>' : '');

  /** The colour key under every calendar and week strip, so the same marks always mean the same thing. */
  function legendHtml(opts) {
    const o = opts || {};
    const mine = o.mine ? '<span><i class="dot blue"></i>כחול</span><span><i class="dot orange"></i>כתום</span><span><i class="moon"></i>תורנות</span><span><i class="dot green"></i>חופש</span><span><i class="dot teal"></i>אחרי תורנות</span>' : '';
    return `<div class="legend">${mine}${o.students ? '<span><i class="stud"></i>סטודנטים</span>' : ''}<span><i class="hol"></i>חג</span><span><i class="restkey"></i>שבתון</span>${o.extra || ''}</div>`;
  }
  /** An on-call cell as written in the sheet, with a senior's name in bold. */
  function dutyHtml(raw, roster, type) {
    const ps = R.people(raw, roster);
    // In the "כונן" column a person the sheet writes in more than one way is shown by full name.
    const shown = (p) => (type === 'backup' ? R.backupLabel(p) : p);
    let t = esc(raw);
    if (ps.length === 1 && ps[0].person && raw.includes(ps[0].person)) t = t.replace(esc(ps[0].person), nm(ps[0].person, shown(ps[0].person)));
    else for (const m of ps) if (m.person && shown(m.person) !== m.person) t = t.replace(esc(m.person), esc(shown(m.person)));
    return { html: t, people: ps };
  }

  function chip(m, side, me) {
    const cls = `chip ${side || ''} ${m.person && m.person === me ? 'me' : ''}`;
    const note = m.note ? `<small>${esc(m.note)}</small>` : '';
    const label = nm(m.person || m.name);
    return m.person
      ? `<button type="button" class="${cls}" data-act="person" data-p="${esc(m.person)}">${label}${note}</button>`
      : `<span class="${cls}">${label}${note}</span>`;
  }

  function placeholder(ym) {
    const st = monthState(ym);
    if (st === 'loading') return '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    if (st === 'failed') return '<div class="card empty">לא הצלחתי לטעון את הסידור.<br><button class="primary" data-act="refresh">לנסות שוב</button></div>';
    return `<div class="card empty">עדיין אין סידור ל${R.tabName(ym)}.</div>`;
  }

  /* ---------- day view ---------- */
  function myCard(day, who, title) {
    const { roster } = derive();
    const pd = R.personDay(day, who, roster);
    const vac = pd.items.find((i) => i.kind === 'vacation' || i.kind === 'sick' || i.kind === 'reserve');
    let big;
    if (pd.side) big = SIDE[pd.side] + (pd.note ? ` (${pd.note})` : '');
    else if (vac) big = KIND[vac.kind];
    else if (pd.postcall) big = KIND.postcall;
    else if (pd.oncall.length) big = DUTY[pd.oncall[0].type];
    else big = statusOf(pd, day.date).text;
    const mates = pd.mates.map((m) => m.person || m.name);
    const tags = [
      ...pd.oncall.map((o) => DUTY[o.type] + (o.raw.replace(/\s/g, '') !== who.replace(/\s/g, '') ? ` · ${o.raw}` : '')),
      ...pd.items.map((i) => i.text),
    ].filter((t) => t !== big);
    const chg = who === state.me ? derive().changes[day.date] : null;
    if (chg) viewedChanges.add(day.date);
    return `<section class="card mine-card">
      <h2>${esc(title)}${chg ? `<span class="changed">השתנה · היה: ${esc(chg.was)}</span>` : ''}</h2>
      <div class="big">${esc(big)}</div>
      ${mates.length ? `<div class="sub">עם ${nms(mates)}</div>` : ''}
      ${tags.length ? `<div class="rows">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    </section>`;
  }

  /** "Who is here today": both teams and the on-call doctors, folded open or shut by the person. */
  function hereCard(day, label) {
    const { roster } = derive();
    const open = LS.get('rota:here') !== 0;
    const me = state.me;
    const chips = (ms) => ms.map((m) => {
      const n = nm(m.person || m.name) + (m.note ? ` <small>(${esc(m.note)})</small>` : '');
      return `<span class="hchip ${me && m.person === me ? 'me' : ''}">${n}</span>`;
    }).join('');
    const blue = R.people(day.blue, roster), orange = R.people(day.orange, roster);
    const panel = (side, ms) => (ms.length ? `<div class="hside ${side}">
        <h3><i class="dot ${side}"></i>${SIDE[side]}<span>${ms.length}</span></h3>
        <div class="hchips">${chips(ms)}</div>
      </div>` : '');
    const duty = (type, label) => {
      if (!day[type].length) return '';
      let mine = false;
      const body = day[type].map((raw) => {
        const d = dutyHtml(raw, roster, type);
        if (me && d.people.some((m) => m.person === me)) mine = true;
        return d.html;
      }).join(', ');
      return `<div class="hduty ${type} ${mine ? 'me' : ''}"><span>${label}</span><b>${body}</b></div>`;
    };
    const duties = duty('ward', 'תורן מחלקה') + duty('er', 'תורן מיון') + duty('backup', 'כונן');
    const body = !open ? '' : (
      panel('blue', blue) + panel('orange', orange) + (duties ? `<div class="hduties">${duties}</div>` : '')
    ) || '<div class="line muted">אין שיבוצים ליום הזה בגיליון.</div>';
    return `<section class="card here ${open ? 'open' : ''}">
      <button type="button" class="here-head" data-act="here" aria-expanded="${open}"><b>${esc(label || 'מי פה היום')}</b><span>${open ? 'הסתרה' : 'הצגה'}</span></button>
      ${body}
    </section>`;
  }

  function dayBody(day) {
    const { roster } = derive();
    const me = state.me;
    let h = '';
    // Today's own card lives in "הסידור שלי"; here it is shown only for other days.
    if (me && day.date !== todayIso()) h += myCard(day, me, `${me} · ${rel(day.date) || fmtShort(day.date)}`);
    for (const side of ['blue', 'orange']) {
      const ms = R.people(day[side], roster);
      if (!ms.length) continue;
      h += `<section class="card side-${side}">
        <h2><i class="dot ${side}"></i>${SIDE[side]}<span class="count">${ms.length}</span></h2>
        <div class="chips">${ms.map((m) => chip(m, side, me)).join('')}</div>
      </section>`;
    }
    const cell = (type, label) => {
      const list = day[type];
      const body = list.length
        ? list.map((raw) => {
          const d = dutyHtml(raw, roster, type), ps = d.people;
          const p = ps.length === 1 ? ps[0].person : null;
          const mine = me && ps.some((x) => x.person === me) ? 'mine' : '';
          return p
            ? `<button type="button" class="${mine}" data-act="person" data-p="${esc(p)}">${d.html}</button>`
            : `<em class="${mine}" style="color:inherit;font-weight:700">${d.html}</em>`;
        }).join('')
        : '<em>—</em>';
      return `<div><span>${label}</span>${body}</div>`;
    };
    if (day.ward.length || day.er.length || day.backup.length) {
      h += `<section class="card"><h2>תורנים וכונן</h2>
        <div class="duty">${cell('ward', 'מחלקה')}${cell('er', 'מיון')}${cell('backup', 'כונן')}</div></section>`;
    }
    const all = R.dayItems(day, roster);
    const away = all.filter((it) => OFF.includes(it.kind));
    const items = all.filter((it) => !OFF.includes(it.kind));
    if (away.length) {
      h += `<section class="card"><h2>${day.date === todayIso() ? 'לא נמצאים היום' : 'לא נמצאים'}</h2><ul class="notes">${away.map((it) => `
        <li class="${me && it.people.includes(me) ? 'mine' : ''}">
          <span class="tag ${it.kind}">${KIND[it.kind]}</span><span>${it.people.length ? nms(it.people) : esc(it.text)}</span>
        </li>`).join('')}</ul></section>`;
    }
    if (items.length) {
      h += `<section class="card"><h2>הערות</h2><ul class="notes">${items.map((it) => `
        <li class="${me && it.people.includes(me) ? 'mine' : ''}">
          ${KIND[it.kind] ? `<span class="tag ${it.kind}">${KIND[it.kind]}</span>` : ''}<span>${esc(it.text)}</span>
        </li>`).join('')}</ul></section>`;
    }
    return h || '<div class="card empty">אין שיבוצים ביום הזה.</div>';
  }

  /** Sunday-to-Saturday strip; with a name chosen each day is coloured by my own status. */
  function strip(date) {
    const { byDate, roster, changes } = derive();
    const start = weekStart(date), today = todayIso(), me = state.me;
    const cells = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      const day = byDate.get(d);
      const st = me && day ? statusOf(R.personDay(day, me, roster), d) : { cls: 'plain', text: '', duty: false };
      return `<button type="button" class="st-${st.cls} ${restCls(d)} ${d === date ? 'sel' : ''} ${d === today ? 'now' : ''}" data-act="goto" data-date="${d}" aria-label="${fmtLong(d)}${st.text ? ` · ${esc(st.text)}` : ''}">
        <span>${LETTER[i]}</span><b>${dayNum(d)}</b>${holMark(d)}${st.duty ? '<i class="moon" title="תורנות"></i>' : ''}${changes[d] ? '<i class="alert"></i>' : ''}
      </button>`;
    }).join('');
    const back = date !== today ? `<button type="button" class="pill" data-act="goto" data-date="${today}">חזרה להיום</button>` : '';
    const legend = legendHtml({ mine: !!me, extra: back });
    return `<div class="strip">${cells}</div>${legend}`;
  }

  /** A whole month as a compact calendar for choosing a day; with a name chosen each day is coloured by my own status. */
  function monthPick(date) {
    const { byDate, roster, changes } = derive();
    const ym = ymOf(date), today = todayIso(), me = state.me;
    const n = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate();
    const dates = Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
    const cells = dates.map((d) => {
      const day = byDate.get(d);
      const st = me && day ? statusOf(R.personDay(day, me, roster), d) : { cls: 'plain', text: '', duty: false };
      return `<button type="button" class="st-${st.cls} ${restCls(d)} ${d === date ? 'sel' : ''} ${d === today ? 'now' : ''}" data-act="goto" data-date="${d}" data-keep="1" aria-label="${fmtLong(d)}${st.text ? ` · ${esc(st.text)}` : ''}"><b>${dayNum(d)}</b>${holMark(d)}${st.duty ? '<i class="moon"></i>' : ''}${changes[d] ? '<i class="alert"></i>' : ''}</button>`;
    }).join('');
    const back = date !== today ? `<button type="button" class="pill" data-act="goto" data-date="${today}" data-keep="1">חזרה להיום</button>` : '';
    return `<section class="card pick">
      <div class="pick-head">
        <button type="button" class="nav" data-act="step-month" data-n="-1" aria-label="החודש הקודם">${CH_R}</button>
        <b>${R.tabName(ym)}</b>
        <button type="button" class="nav" data-act="step-month" data-n="1" aria-label="החודש הבא">${CH_L}</button>
      </div>
      <div class="cal head">${LETTER.map((l, i) => `<span class="${i >= 5 ? 'rest' : ''}">${l}</span>`).join('')}</div>
      <div class="cal">${'<span></span>'.repeat(dow(dates[0]))}${cells}</div>
      ${legendHtml({ mine: !!me, extra: back })}
    </section>`;
  }

  /** "12-13.9 ראש השנה" lines for the holidays inside a list of dates. */
  function holidayList(dates) {
    const runs = [];
    for (const d of dates) {
      const hol = H.of(d);
      if (!hol) continue;
      const last = runs[runs.length - 1];
      if (last && last.name === hol.name && addDays(last.end, 1) === d) last.end = d;
      else runs.push({ name: hol.name, start: d, end: d, off: hol.off });
    }
    if (!runs.length) return '';
    return `<ul class="hols">${runs.map((r) => `<li><b>${fmtRange(r.start, r.end)}</b>${esc(r.name)}${r.off ? ' <span class="tag">שבתון</span>' : ''}</li>`).join('')}</ul>`;
  }

  function changeBanner(date) {
    const { changes } = derive();
    const dates = Object.keys(changes).filter((d) => d !== date).sort();
    if (!dates.length) return '';
    return `<div class="banner change">הסידור שלך השתנה: ${dates.map((d) => `<button type="button" data-act="goto" data-date="${d}">${R.DAYS[dow(d)]} ${fmtShort(d)}</button>`).join(' ')}</div>`;
  }

  /** My next on-call and my next vacation, from today on. */
  function nextUp() {
    const { byDate, roster } = derive();
    const today = todayIso();
    const dates = [...byDate.keys()].filter((d) => d >= today).sort();
    let duty = null, vac = null, vacDone = false;
    for (const d of dates) {
      const pd = R.personDay(byDate.get(d), state.me, roster);
      if (!duty && pd.oncall.length) duty = { d, text: pd.oncall.map((o) => DUTY[o.type]).join(' · ') };
      if (pd.items.some((i) => i.kind === 'vacation')) {
        if (!vac) vac = { d, end: d };
        else if (!vacDone && D(d) - D(vac.end) <= 3 * 864e5) vac.end = d; // a weekend in the middle is still one vacation
      } else if (vac && pd.side) vacDone = true;
    }
    if (!duty && !vac) return '';
    const when = (d) => rel(d) || `יום ${R.DAYS[dow(d)]} ${fmtShort(d)}`;
    return `<section class="card next">
      ${duty ? `<button type="button" data-act="goto" data-date="${duty.d}"><span>התורנות הבאה</span><b>${when(duty.d)}</b><em>${esc(duty.text)}</em></button>` : ''}
      ${vac ? `<button type="button" class="vac" data-act="goto" data-date="${vac.d}"><span>החופש הבא</span><b>${when(vac.d)}</b><em>${vac.end !== vac.d ? `עד ${fmtShort(vac.end)}` : 'יום אחד'}</em></button>` : ''}
    </section>`;
  }

  function installHint() {
    const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    if (standalone || LS.get('rota:hint')) return '';
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    return `<section class="card hint">
      <b>רוצים את זה כאפליקציה במסך הבית?</b>
      <p>${ios ? 'בספארי: לוחצים על שלוש הנקודות (⋯) ואז על "שיתוף". בספארי ישן יותר: על הריבוע עם החץ למעלה. בחלון שנפתח גוללים למטה ובוחרים "הוסף למסך הבית".' : 'בכרום: פותחים את התפריט (שלוש נקודות) ובוחרים "הוספה למסך הבית".'}</p>
      <button type="button" class="pill" data-act="hint-ok">הבנתי</button>
    </section>`;
  }

  /** On-call list for a whole month, shown in the ward tab. Vacations of other doctors are deliberately not listed. */
  function dutyMonth(ym, who) {
    const today = todayIso();
    const n = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate();
    const dates = Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
    let h = '';
      const { byDate: bd, roster: ro } = derive();
      const cellOf = (list, type) => list.map((raw) => {
        const d = dutyHtml(raw, ro, type);
        return who && d.people.some((m) => m.person === who) ? `<mark>${d.html}</mark>` : d.html;
      }).join(', ');
      const drows = dates.map((d) => ({ d, day: bd.get(d) })).filter((x) => x.day && (x.day.ward.length || x.day.er.length || x.day.backup.length));
      if (drows.length) {
        const pill = (cls, label, body) => (body ? `<span class="dp ${cls}"><small>${label}</small>${body}</span>` : '');
        const rowOf = ({ d, day }) => `<button type="button" class="${d === today ? 'now' : ''} ${restCls(d)}" data-act="goto" data-date="${d}">
            <b>${dayNum(d)}<small>${R.DAYS[dow(d)]}</small></b>
            <span class="dps">${pill('ward', 'מחלקה', cellOf(day.ward))}${pill('er', 'מיון', cellOf(day.er))}${pill('backup', 'כונן', cellOf(day.backup, 'backup'))}</span></button>`;
        // One collapsible block per week; only the week of the chosen day starts open.
        const openWk = weekStart(ymOf(state.date) === ym ? state.date : today);
        const groups = new Map();
        for (const x of drows) { const w = weekStart(x.d); if (!groups.has(w)) groups.set(w, []); groups.get(w).push(x); }
        const last = dates[dates.length - 1];
        h += `<section class="card"><h2>מי בתורנות החודש</h2><div class="duties">${[...groups.entries()].map(([w, list]) => {
          const label = w <= today && today <= addDays(w, 6) ? 'השבוע · ' : '';
          return `<details ${w === openWk ? 'open' : ''}><summary><span>${label}${fmtRange(w < dates[0] ? dates[0] : w, addDays(w, 6) > last ? last : addDays(w, 6))}</span><i>▾</i></summary>${list.map(rowOf).join('')}</details>`;
        }).join('')}</div></section>`;
      }
    return h;
  }

  function renderDay() {
    const { byDate } = derive();
    const date = state.date;
    ensure([ymOf(date)]);
    const day = byDate.get(date);
    const today = todayIso();
    const sub = [rel(date), holiday(day, date), H.rest(date) ? 'שבתון' : ''].filter(Boolean).join(' · ') || String(D(date).getUTCFullYear());
    ensure([ymOf(weekStart(date)), ymOf(addDays(weekStart(date), 6))]);
    // One screen for the whole ward: pick a day from the week strip or from a month calendar, read it below.
    const month = state.wrange === 'month';
    return top() +
      seg([['week', 'שבוע'], ['month', 'חודש']].map(([v, label]) => ({ label, on: (month ? 'month' : 'week') === v, attrs: `data-act="wrange" data-v="${v}"` }))) +
      (month ? monthPick(date) : strip(date)) +
      datebar(fmtLong(date), sub, true) + changeBanner(date) +
      (day ? dayBody(day) : placeholder(ymOf(date))) +
      (month ? dutyMonth(ymOf(date), state.me) : '');
  }

  /* ---------- personal view ---------- */
  function renderMe() {
    const { byDate, roster } = derive();
    const who = state.person || state.me;
    const today = todayIso();
    let dates, title, sub;
    if (state.range === 'week') {
      const start = weekStart(state.date);
      dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
      const diff = Math.round((D(start) - D(weekStart(today))) / (7 * 864e5));
      title = fmtRange(dates[0], dates[6]);
      sub = { '-1': 'שבוע שעבר', 0: 'השבוע', 1: 'שבוע הבא' }[diff] || '';
    } else {
      const ym = ymOf(state.date);
      const n = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate();
      dates = Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
      title = R.tabName(ym);
      sub = ym === ymOf(today) ? 'החודש' : '';
    }
    ensure([...new Set(dates.map(ymOf))]);

    let h = top() + `<div class="who">
        <button type="button" class="who-name" data-act="search"><span>${who ? nm(who) : 'בחירת שם…'}</span><small>${ICON.search}</small></button>
        ${!who ? '' : state.me && who !== state.me
          ? '<button type="button" data-act="back-me">חזרה אליי</button>'
          : who === state.me ? '' : '<button type="button" data-act="setme">זה אני</button>'}
      </div>`;
    if (!who) {
      ensure([ymOf(today)]);
      return h + '<div class="card empty">בוחרים שם מהרשימה כדי לראות את הסידור האישי.<br>אחרי לחיצה על "זה אני" השם יסומן בכל המסכים.</div>';
    }
    // What is happening today comes first, whatever week or month is being browsed below.
    ensure([ymOf(today)]);
    const todayDay = byDate.get(today);
    // The top card starts on today; the arrows on it step to tomorrow, the day after, and back.
    const peek = state.peek || today;
    ensure([ymOf(peek)]);
    const peekDay = peek === today ? todayDay : byDate.get(peek);
    const relName = rel(peek) || `יום ${R.DAYS[dow(peek)]}`;
    const peekTitle = `${rel(peek) ? `${rel(peek)} · יום ${R.DAYS[dow(peek)]}` : `יום ${R.DAYS[dow(peek)]}`} ${fmtShort(peek)}`;
    if (todayDay || peekDay) {
      h += `<div class="peek">
        <button type="button" class="pk prev" data-act="peek" data-d="-1" aria-label="היום הקודם">${CH_R}<small>הקודם</small></button>
        <button type="button" class="pk next" data-act="peek" data-d="1" aria-label="היום הבא">${CH_L}<small>הבא</small></button>
        ${peekDay ? `<div data-act="goto" data-date="${peek}" class="tap">${myCard(peekDay, who, peekTitle)}</div>`
          : `<section class="card mine-card"><h2>${esc(peekTitle)}</h2><div class="big">אין נתונים ליום הזה</div></section>`}
        ${peek !== today ? '<button type="button" class="pk-back" data-act="peek" data-d="0">חזרה להיום</button>' : ''}
      </div>` + (peekDay ? hereCard(peekDay, peek === today ? 'מי פה היום' : `${peek < today ? 'מי היה פה' : 'מי פה'} ${rel(peek) || `ביום ${R.DAYS[dow(peek)]}`}`) : '');
    }
    if (who === state.me) h += changeBanner('') + nextUp() + installHint();
    h += reviewCard(who);
    h += seg([['week', 'שבוע'], ['month', 'חודש']].map(([v, label]) => ({ label, on: state.range === v, attrs: `data-act="range" data-v="${v}"` }))) +
      datebar(title, sub, false);

    const tourLink = '';
    const rows = dates.map((date) => ({ date, day: byDate.get(date) })).map((r) => ({ ...r, pd: r.day ? R.personDay(r.day, who, roster) : null }));
    const has = {
      work: (r) => r.pd && r.pd.worked,
      duty: (r) => r.pd && r.pd.oncall.length > 0,
      vacation: (r) => r.pd && r.pd.items.some((i) => i.kind === 'vacation'),
      students: (r) => r.pd && r.pd.items.some((i) => i.kind === 'students'),
    };
    const tiles = [['work', 'ימי עבודה'], ['duty', 'תורנויות'], ['vacation', 'ימי חופש'], ['students', 'סטודנטים']];
    h += `<div class="stats">${tiles.map(([k, label]) => `
      <button type="button" class="${state.filter === k ? 'on' : ''}" data-act="filter" data-v="${k}"><b>${rows.filter(has[k]).length}</b><span>${label}</span></button>`).join('')}</div>`;

    if (!rows.some((r) => r.day)) return h + placeholder(ymOf(dates[0]));
    const month = state.range === 'month';
    if (month) {
      const blanks = '<span></span>'.repeat(dow(dates[0]));
      h += `<section class="card"><div class="cal head">${LETTER.map((l, i) => `<span class="${i >= 5 ? 'rest' : ''}">${l}</span>`).join('')}</div>
        <div class="cal">${blanks}${rows.map((r) => {
          const st = statusOf(r.pd, r.date);
          const dim = state.filter !== 'all' && !has[state.filter](r) ? 'dim' : '';
          return `<button type="button" class="st-${st.cls} ${restCls(r.date)} ${dim} ${r.date === today ? 'now' : ''}" data-act="goto" data-date="${r.date}" aria-label="${fmtLong(r.date)} · ${esc(st.text)}"><b>${dayNum(r.date)}</b>${holMark(r.date)}${st.duty ? '<i class="moon"></i>' : ''}${r.pd && r.pd.items.some((i) => i.kind === 'students') ? '<i class="stud"></i>' : ''}</button>`;
        }).join('')}</div>
        ${legendHtml({ mine: true, students: true })}
        ${holidayList(dates)}
      </section>`;
    }
    // In a month the calendar already shows plain team days, so the list keeps only what needs words.
    const notable = (r) => r.pd && (r.pd.oncall.length > 0 || r.pd.items.length > 0);
    const shown = state.filter !== 'all' ? rows.filter(has[state.filter]) : month ? rows.filter(notable) : rows;
    if (month && !shown.length) return h + tourLink;
    if (!shown.length) return h + '<div class="card empty">אין ימים כאלה בטווח הזה.</div>' + tourLink;
    h += `<section class="card">${shown.map(({ date, day, pd }) => {
      let badges = '', texts = '', withLine = '';
      if (pd) {
        if (pd.side) badges += `<span class="tag ${pd.side}">${SIDE[pd.side]}${pd.note ? ` · ${esc(pd.note)}` : ''}</span>`;
        pd.oncall.forEach((o) => { badges += `<span class="tag duty-tag">${DUTY[o.type]}</span>`; });
        pd.items.forEach((i) => {
          if (KIND[i.kind]) badges += `<span class="tag ${i.kind}">${KIND[i.kind]}</span>`;
          texts += `<div class="txt">${esc(i.text)}</div>`;
        });
        if (pd.mates.length) withLine = `<div class="with">עם ${nms(pd.mates.map((m) => m.person || m.name))}</div>`;
        if (pd.items.some((i) => i.kind === 'vacation')) {
          const also = [...new Set(awayOn(day).filter((x) => x.kind === 'vacation' && x.person !== who).map((x) => x.person))];
          if (also.length) withLine += `<div class="with">גם בחופש: ${nms(also)}</div>`;
        }
      }
      const off = !pd || pd.empty;
      const hol = holiday(day, date);
      return `<button type="button" class="prow ${restCls(date)} ${off ? 'off' : ''} ${date === today ? 'is-today' : ''}" data-act="goto" data-date="${date}">
        <div class="d"><b>${dayNum(date)}</b><span>${R.DAYS[dow(date)]}</span></div>
        <div class="c">${badges ? `<div class="badges">${badges}</div>` : ''}${texts}${withLine}
          ${off ? `<div class="with">${esc(statusOf(pd, date).text)}${hol && !statusOf(pd, date).text.includes(hol) ? ` · ${esc(hol)}` : ''}</div>` : (hol ? `<div class="with">${esc(hol)}</div>` : '')}</div>
      </button>`;
    }).join('')}</section>`;
    if (!month) {
      const lines = rows.map((r) => `${LETTER[dow(r.date)]} ${fmtShort(r.date)}: ${statusOf(r.pd, r.date).text}`);
      const text = `הסידור של ${who}, ${title}\n${lines.join('\n')}`;
      h += `<button type="button" class="secondary wide" data-act="share-week" data-text="${esc(text)}">שליחת השבוע בוואטסאפ</button>`;
    }
    return h + tourLink;
  }

  /* ---------- setup & settings ---------- */
  function renderSetup(err) {
    $tabs.hidden = true;
    $app.innerHTML = `<div class="setup">
      <img src="icons/icon-192.png" alt="">
      <h1>סידור פנימית ד׳ אימפריה</h1>
      <p>מדביקים פעם אחת את הקישור לגיליון הסידור (זה מקבוצת הוואטסאפ), וזהו.</p>
      <form data-act="setup">
        <input class="field" name="link" inputmode="url" autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…" required>
        <button class="primary" type="submit">המשך</button>
        ${err ? `<div class="err">${esc(err)}</div>` : ''}
      </form>
      <button type="button" class="link" data-act="demo">אין קישור? הצצה בהדגמה עם מחלקה מומצאת</button>
    </div>`;
  }

  /** Name field with suggestions: the list stays closed until something is typed or the arrow is pressed. */
  function combo(act, now, old) {
    const btn = (n, cls) => `<button type="button" class="${cls}" data-act="${act}" data-p="${esc(n)}">${nm(n)}</button>`;
    return `<div class="combo">
      <div class="combo-in">
        <input class="field search" id="pick-q" type="search" placeholder="מקלידים שם…" autocomplete="off" autocapitalize="off" enterkeyhint="search" aria-label="שם">
        <button type="button" class="combo-all" data-act="names-toggle" aria-label="הצגת כל השמות" aria-expanded="false">▾</button>
      </div>
      <div class="names" hidden>${now.map((n) => btn(n, '')).join('')}${old.map((n) => btn(n, 'old')).join('')}</div>
      <button type="button" class="secondary" id="pick-typed" data-act="${act}" hidden></button>
      <p class="fine" id="pick-none" hidden>אין שם כזה בסידור.</p>
    </div>`;
  }

  function renderWho() {
    const { roster, recent } = derive();
    const today = ymOf(todayIso());
    ensure([today, addMonths(today, -1), addMonths(today, 1)]);
    const names = roster.names.filter((n) => recent.has(n));
    const keep = document.activeElement && document.activeElement.id === 'pick-q' && $app.contains(document.activeElement) ? document.activeElement.value : null;
    const body = names.length
      ? combo('i-am', names, roster.names.filter((n) => !recent.has(n)))
      : (state.busy ? '<div class="skeleton"></div><div class="skeleton"></div>' : banner());
    $tabs.hidden = true;
    $app.innerHTML = `<div class="onboard">
      ${demoBar()}
      <h1>מי את/ה?</h1>
      <p>${DEMO ? 'בהדגמה בוחרים אחד מהרופאים הבדויים (החץ פותח את הרשימה), והאפליקציה נפתחת על הסידור שלו.' : 'מקלידים את השם ובוחרים מההצעות. עושים את זה פעם אחת, והאפליקציה תיפתח תמיד על הסידור שלך.'}</p>
      ${body}
      <button type="button" class="link" data-act="tour">▶ איך זה עובד? סרטון של דקה</button>
      <button type="button" class="link" data-act="skip-me">דילוג, רק להציץ בסידור</button>
    </div>`;
    if (keep !== null) { const q = $app.querySelector('#pick-q'); if (q) { q.value = keep; q.focus(); filterPicker(q); } }
  }

  /** Search sheet. mode 'view' opens that person's schedule, mode 'me' also saves the name as mine. */
  function openPicker(mode) {
    const { roster, recent } = derive();
    $sheet.dataset.mode = mode;
    $sheet.innerHTML = `<div class="sheet picker">
      <h2>${mode === 'me' ? (state.me ? 'החלפת משתמש' : 'מי את/ה?') : 'חיפוש רופא אחר'} <button type="button" data-act="close">סגירה</button></h2>
      ${mode === 'me' && state.me ? `<p class="fine">כרגע מחובר: <b>${esc(state.me)}</b>. בחירת שם אחר תחליף את המשתמש בטלפון הזה.</p>` : mode === 'view' ? '<p class="fine">רק להציץ בסידור של מישהו אחר. המשתמש שלך לא משתנה.</p>' : ''}
      ${combo('pick-name', roster.names.filter((n) => recent.has(n)), roster.names.filter((n) => !recent.has(n)))}
    </div>`;
    if (!$sheet.open) { if ($sheet.showModal) $sheet.showModal(); else $sheet.setAttribute('open', ''); }
  }
  function filterPicker(input) {
    const box = input.closest('.combo'); if (!box) return;
    const q = input.value.trim();
    const all = box.dataset.all === '1';
    let hits = 0;
    box.querySelectorAll('.names button').forEach((b) => {
      const hit = !q || b.dataset.p.includes(q);
      b.hidden = !hit;
      if (hit) hits++;
    });
    box.querySelector('.names').hidden = !(q || all) || !hits;
    box.querySelector('.combo-all').setAttribute('aria-expanded', String(all));
    const typed = box.querySelector('#pick-typed');
    typed.hidden = !q || hits > 0;
    typed.dataset.p = q;
    typed.textContent = `להשתמש בשם "${q}" כפי שהוא`;
    box.querySelector('#pick-none').hidden = hits > 0 || !q;
  }

  function openSettings() {
    const link = `${location.origin}${location.pathname}?${DEMO ? 'demo' : `sheet=${state.sheet}`}`;
    $sheet.innerHTML = `<div class="sheet">
      <h2>הגדרות <button type="button" data-act="close">סגירה</button></h2>
      <button type="button" class="tour-btn" data-act="tour"><img src="media/tour-en.jpg" alt=""><span><b>סרטון הדרכה</b><small>סיור של דקה באפליקציה, עם הסבר בקול</small></span></button>
      ${SURVEY_ON ? '<button type="button" class="secondary" data-act="survey">⭐ דירוג האפליקציה ומשוב</button>' : ''}
      <h3>מי אני</h3>
      <button type="button" class="secondary" data-act="search-me" style="margin-top:0">${state.me ? esc(state.me) + ' · החלפה' : 'בחירת שם'}</button>
      <h3>שיתוף עם הצוות</h3>
      <button type="button" class="secondary" data-act="share" data-link="${esc(link)}">שיתוף קישור לאפליקציה</button>
      <h3>הוספה למסך הבית</h3>
      <ol>
        <li>אייפון: בספארי לוחצים על שלוש הנקודות (⋯) ואז "שיתוף" (או על הריבוע עם החץ), גוללים למטה ובוחרים "הוסף למסך הבית".</li>
        <li>אנדרואיד: בכרום פותחים את התפריט (⋮) ואז "הוספה למסך הבית" או "התקנת האפליקציה".</li>
      </ol>
      <h3>מקור הנתונים</h3>
      ${DEMO ? `<button type="button" class="secondary" data-act="demo-sheet">הצגת גיליון ההדגמה</button>
      <button type="button" class="secondary" data-act="demo-reset">התחלת ההדגמה מחדש</button>
      <button type="button" class="secondary" data-act="demo-exit">יציאה מההדגמה</button>
      <p class="fine">זו הדגמה: הסידור נוצר במכשיר הזה ממחלקה מומצאת, באותו מבנה של הגיליון האמיתי. שום דבר לא נקרא מגיליון ושום דבר לא נשלח החוצה.</p>`
    : `<button type="button" class="secondary" data-act="open-sheet">פתיחת הגיליון המקורי</button>
      <button type="button" class="secondary" data-act="reset">החלפת גיליון</button>
      <p class="fine">הנתונים נקראים ישירות מהגיליון בכל פתיחה, ונשמרים במכשיר כדי שהאפליקציה תעבוד גם בלי קליטה.</p>`}
      ${USAGE_URL ? '<p class="fine">לצורך שיפור האפליקציה נרשמות כניסות: השם שנבחר, השעה, סוג המכשיר והמסך שנפתח. הנתונים גלויים רק למי שמנהל את האפליקציה.</p>' : ''}
      <p class="fine">גרסה ${VERSION}</p>
    </div>`;
    if ($sheet.showModal) $sheet.showModal(); else $sheet.setAttribute('open', '');
  }
  const closeSettings = () => { $sheet.querySelectorAll('video').forEach((v) => v.pause()); if ($sheet.open) $sheet.close(); };
  /** The guided tour: a short narrated video that lives with the app. */
  function openTour(welcome) {
    track('סרטון');
    $sheet.dataset.mode = 'tour';
    $sheet.innerHTML = `<div class="sheet tour">
      <h2>${welcome ? 'ברוכים הבאים 👋' : 'סרטון הדרכה'} <button type="button" data-act="close">${welcome ? 'דילוג' : 'סגירה'}</button></h2>
      ${welcome ? '<p class="lead">פחות מדקה שמסבירה הכול, כולל איך מתקינים באייפון ובאנדרואיד. לוחצים על הנגן כדי להתחיל.</p>' : ''}
      <video controls playsinline preload="metadata" poster="media/tour-en.jpg" src="media/tour-en.mp4?v=${VERSION}"></video>
      <p class="fine">פחות מדקה, קריינות וכתוביות באנגלית. השמות והסידורים שבסרטון בדויים.</p>
      ${welcome ? '<button type="button" class="primary wide" data-act="close">המשך לסיכום השנה שלי</button>' : ''}
    </div>`;
    if (!$sheet.open) { if ($sheet.showModal) $sheet.showModal(); else $sheet.setAttribute('open', ''); }
  }
  /* ---------- one-time survey ---------- */
  // Shown once per phone, on the third day the app is used, and always reachable from the settings.
  const SURVEY_ON = !!SURVEY_FORM;
  let survey = { stars: 0 };
  function openSurvey() {
    survey = { stars: 0 };
    $sheet.dataset.mode = 'survey';
    $sheet.innerHTML = `<div class="sheet survey">
      <h2>מה דעתך על האפליקציה? <button type="button" data-act="survey-later">אחר כך</button></h2>
      <p class="lead">חצי דקה, פעם אחת. זה עוזר לי לשפר אותה.</p>
      <div class="stars" role="radiogroup" aria-label="דירוג">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-act="star" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} מתוך 5">★</button>`).join('')}</div>
      <p class="stars-word" id="stars-word">בוחרים כוכבים</p>
      <h3>מה הכי שימושי לך?</h3>
      <div class="opts">${['הסידור שלי', 'מי פה היום', 'תורנויות החודש', 'חיפוש רופא אחר', 'סיכום השנה'].map((t) => `<button type="button" data-act="opt" aria-pressed="false">${t}</button>`).join('')}</div>
      <h3>מה לשפר או להוסיף?</h3>
      <textarea class="field" id="survey-text" rows="3" maxlength="600" placeholder="כל רעיון, באג או בקשה…"></textarea>
      <button type="button" class="primary" data-act="survey-send" disabled>שליחה</button>
      <p class="fine">${DEMO ? 'זו הדגמה: המשוב לא נשלח לשום מקום.' : `המשוב נשלח עם השם שבחרת (${esc(state.me || 'ללא שם')}) ורק מי שמנהל את האפליקציה רואה אותו.`}</p>
    </div>`;
    if (!$sheet.open) { if ($sheet.showModal) $sheet.showModal(); else $sheet.setAttribute('open', ''); }
  }
  // Pops up once per chosen name on this phone: the first time the app is opened with that name already chosen.
  // A name picked a moment ago is skipped until the next opening, so it never lands on top of the welcome screens.
  const surveyKey = () => `rota:survey:${state.me}`;
  let pickedNow = false, surveyTimer = 0;
  function maybeSurvey() {
    if (!SURVEY_ON || !state.me || pickedNow || LS.get(surveyKey())) return;
    // Something else is on screen (a sheet, the year review): try again shortly instead of giving up.
    if (state.review || $sheet.open || document.hidden) { clearTimeout(surveyTimer); surveyTimer = setTimeout(maybeSurvey, 4000); return; }
    LS.set(surveyKey(), 'shown');
    openSurvey();
  }

  // First time a name is chosen: the tour opens on top of the year review, once per phone.
  function welcomeTour() { pickedNow = true; track('בחירת שם'); if (LS.get('rota:toured')) return; LS.set('rota:toured', 1); openTour(true); }
  // A video must not keep talking after its sheet was closed.
  $sheet.addEventListener('close', () => $sheet.querySelectorAll('video').forEach((v) => v.pause()));

  /* ---------- year in review ---------- */
  // In January and February people still want to look back at the year that just ended.
  const reviewYear = () => { const d = new Date(); return d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear(); };
  function reviewCard(who) {
    return `<button type="button" class="wrap-card" data-act="review" data-p="${esc(who)}">
        <span class="e">🩺</span><span><b>${who === state.me ? 'השנה שלך' : `השנה של ${esc(who)}`} בפנימית ד׳ אימפריה</b><small>סיכום ${reviewYear()} · ימים, תורנויות, שותפים וחופשות</small></span><span class="go">‹</span>
      </button>`;
  }
  let storyHtml = '', storySlides = [];
  function renderStory() {
    const rv = state.review;
    document.documentElement.classList.toggle('story-open', !!rv);
    if (!rv) { $story.hidden = true; storyHtml = ''; $story.innerHTML = ''; return; }
    const yms = Array.from({ length: 12 }, (_, i) => `${rv.year}-${pad(i + 1)}`);
    ensure(yms);
    const waiting = yms.filter((ym) => monthState(ym) === 'loading').length;
    let theme, body, bars = '';
    if (waiting) {
      theme = 'ink';
      body = `<div class="emo float">🩺</div><h1 class="title">אוספים את השנה…</h1><p class="lead">${12 - waiting} מתוך 12 חודשים</p>`;
      storySlides = [];
    } else {
      const { roster } = derive();
      const days = yms.flatMap((ym) => (state.months[ym] ? state.months[ym].days : []));
      const st = V.stats(days, roster, rv.who, rv.year, R, H, STAND_IN);
      storySlides = V.slides(st, { mine: rv.who === state.me, esc, name: nm, MONTHS: R.MONTHS, DAYS: R.DAYS, fmtRange, partial: rv.year === new Date().getFullYear() && new Date().getMonth() < 11 });
      rv.i = Math.max(0, Math.min(rv.i, storySlides.length - 1));
      theme = storySlides[rv.i].theme;
      body = storySlides[rv.i].html;
      bars = storySlides.map((_, i) => `<i class="${i < rv.i ? 'done' : i === rv.i ? 'cur' : ''}"></i>`).join('');
    }
    const html = `<div class="story t-${theme}">
      <div class="bars">${bars}</div>
      <div class="chrome">
        ${storySlides.share ? `<button type="button" class="wa" data-act="review-share" data-text="${esc(storySlides.share)}">${ICON.wa}<span>שיתוף</span></button>` : '<span></span>'}
        <button type="button" class="x" data-act="review-close" aria-label="סגירה">✕</button>
      </div>
      <div class="zones"><button type="button" data-act="review-prev" aria-label="הקודם"></button><button type="button" data-act="review-next" aria-label="הבא"></button></div>
      <div class="slide">${body}</div>
      ${storySlides.length && rv.i < storySlides.length - 1 ? '<p class="tap">הקשה להמשך</p>' : ''}
    </div>`;
    $story.hidden = false;
    if (html === storyHtml) return; // data refreshed in the background, nothing new to draw
    storyHtml = html;
    $story.innerHTML = html;
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    $story.querySelectorAll('[data-count]').forEach((el) => {
      const target = +el.dataset.count;
      if (still || !target) return;
      const t0 = performance.now();
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / 900);
        el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3)));
        if (k < 1 && el.isConnected) requestAnimationFrame(tick);
      };
      el.textContent = '0';
      requestAnimationFrame(tick);
    });
  }
  function reviewStep(n) {
    const rv = state.review;
    if (!rv || !storySlides.length) return;
    const i = rv.i + n;
    if (i >= storySlides.length) return;
    rv.i = Math.max(0, i);
    renderStory();
  }

  /* ---------- render ---------- */
  function render() {
    renderStory();
    if (!state.sheet) { renderSetup(); return; }
    if (!state.me && !LS.get('rota:skipme')) { renderWho(); return; }
    $tabs.hidden = false;
    $tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
    const active = document.activeElement;
    if (active && active.tagName === 'SELECT' && $app.contains(active)) return; // do not close an open picker
    $app.innerHTML = { day: renderDay, me: renderMe }[state.view]();
  }

  function setMe(name) {
    state.me = name || null;
    if (state.me) LS.set('rota:me', state.me); else LS.del('rota:me');
    derived = null;
  }

  function refreshVisible(force) {
    const today = ymOf(todayIso());
    const yms = new Set([ymOf(state.date), today, addMonths(today, 1), addMonths(today, -1)]);
    if (state.view !== 'day') {
      const s = weekStart(state.date);
      yms.add(ymOf(s)); yms.add(ymOf(addDays(s, 6)));
    }
    yms.forEach((ym) => load(ym, force));
    render();
  }

  /* ---------- events ---------- */
  function step(n) {
    if (state.view === 'day') state.date = addDays(state.date, n);
    else if (state.range === 'week') state.date = addDays(state.date, 7 * n);
    else state.date = `${addMonths(ymOf(state.date), n)}-01`;
  }

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('#tabs button');
    if (tab) {
      flushViewed();
      if (state.view === tab.dataset.view && state.view !== 'me') state.date = todayIso();
      state.view = tab.dataset.view;
      if (state.view === 'me') { state.person = state.me; state.filter = 'all'; derived = null; }
      window.scrollTo(0, 0);
      render();
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'step' || act === 'goto' || act === 'person') flushViewed();
    if (act === 'review') { state.review = { who: el.dataset.p, year: reviewYear(), i: 0 }; track('סיכום שנה'); render(); }
    else if (act === 'review-close') { state.review = null; render(); }
    else if (act === 'review-next') { reviewStep(1); }
    else if (act === 'review-prev') { reviewStep(-1); }
    else if (act === 'review-share') {
      whatsapp(el.dataset.text);
    }
    // A first-time choice of name opens straight into that person's year in review, as a welcome.
    else if (act === 'i-am') { setMe(el.dataset.p); state.person = state.me; state.view = 'me'; state.review = { who: state.me, year: reviewYear(), i: 0 }; window.scrollTo(0, 0); render(); welcomeTour(); }
    else if (act === 'search') { openPicker('view'); }
    else if (act === 'search-me') { openPicker('me'); }
    else if (act === 'pick-name') {
      const v = el.dataset.p; let first = false;
      if ($sheet.dataset.mode === 'me') {
        if (!state.me) { state.review = { who: v, year: reviewYear(), i: 0 }; first = true; }
        setMe(v);
      }
      state.view = 'me'; window.scrollTo(0, 0);
      state.person = v; state.filter = 'all'; derived = null;
      closeSettings(); render();
      if (first) welcomeTour();
    }
    else if (act === 'skip-me') { LS.set('rota:skipme', 1); state.view = 'day'; render(); }
    else if (act === 'back-me') { state.person = state.me; state.filter = 'all'; derived = null; render(); }
    else if (act === 'here') { LS.set('rota:here', LS.get('rota:here') === 0 ? 1 : 0); render(); }
    else if (act === 'hint-ok') { LS.set('rota:hint', 1); render(); }
    else if (act === 'share-week') {
      whatsapp(el.dataset.text);
    }
    else if (act === 'step') { step(+el.dataset.n); render(); }
    else if (act === 'goto') {
      state.date = el.dataset.date;
      if (!el.dataset.keep) { state.view = 'day'; window.scrollTo(0, 0); }
      render();
    }
    else if (act === 'person') { state.person = el.dataset.p; state.view = 'me'; state.filter = 'all'; derived = null; window.scrollTo(0, 0); render(); }
    // The star only marks "this is me"; tapping it offers to change the name instead of silently forgetting it.
    else if (act === 'setme') { if (state.person && state.person !== state.me) { setMe(state.person); render(); } else openPicker('me'); }
    else if (act === 'filter') { state.filter = state.filter === el.dataset.v ? 'all' : el.dataset.v; render(); }
    else if (act === 'range') { state.range = el.dataset.v; render(); }
    else if (act === 'wrange') { state.wrange = el.dataset.v; LS.set('rota:wrange', state.wrange); render(); }
    else if (act === 'step-month') { const ym = addMonths(ymOf(state.date), +el.dataset.n); state.date = ym === ymOf(todayIso()) ? todayIso() : `${ym}-01`; render(); }
    else if (act === 'refresh') { refreshVisible(true); }
    else if (act === 'settings') { openSettings(); }
    else if (act === 'tour') { openTour(); }
    else if (act === 'survey') { openSurvey(); }
    else if (act === 'star') {
      survey.stars = +el.dataset.n;
      $sheet.querySelectorAll('.stars button').forEach((b) => { const on = +b.dataset.n <= survey.stars; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(+b.dataset.n === survey.stars)); });
      $sheet.querySelector('#stars-word').textContent = ['', 'צריך הרבה שיפור', 'לא משהו', 'בסדר', 'טובה', 'מעולה!'][survey.stars];
      $sheet.querySelector('[data-act="survey-send"]').disabled = false;
    }
    else if (act === 'opt') { el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true')); }
    else if (act === 'survey-later') { closeSettings(); }
    else if (act === 'survey-send') {
      const useful = [...$sheet.querySelectorAll('.opts [aria-pressed="true"]')].map((b) => b.textContent).join(', ');
      const body = new URLSearchParams();
      body.set(SURVEY_FIELDS.name, state.me || '');
      body.set(SURVEY_FIELDS.stars, String(survey.stars));
      body.set(SURVEY_FIELDS.useful, useful);
      body.set(SURVEY_FIELDS.text, `${$sheet.querySelector('#survey-text').value.trim()} [גרסה ${VERSION}]`.trim());
      if (!DEMO) fetch(SURVEY_FORM, { method: 'POST', mode: 'no-cors', keepalive: true, body }).catch(() => {});
      if (state.me) LS.set(surveyKey(), 'sent');
      $sheet.innerHTML = `<div class="sheet survey done"><div class="big">🙏</div><h2>תודה רבה!</h2><p class="lead">${DEMO ? 'בהדגמה המשוב לא נשלח לשום מקום.' : 'המשוב התקבל.'}</p><button type="button" class="primary" data-act="close">סגירה</button></div>`;
    }
    else if (act === 'peek') { const d = +el.dataset.d; state.peek = d ? addDays(state.peek || todayIso(), d) : null; if (state.peek === todayIso()) state.peek = null; render(); }
    else if (act === 'names-toggle') { const box = el.closest('.combo'); box.dataset.all = box.dataset.all === '1' ? '0' : '1'; filterPicker(box.querySelector('#pick-q')); }
    else if (act === 'close') { closeSettings(); }
    else if (act === 'demo') { location.href = `${location.pathname}?demo`; }
    else if (act === 'demo-exit') { location.href = location.pathname; }
    else if (act === 'demo-sheet') { window.open(`demo-sheet.html?ym=${ymOf(state.date)}`, '_blank', 'noopener'); }
    else if (act === 'demo-reset') {
      if (!confirm('להתחיל את ההדגמה מחדש? השם שנבחר בהדגמה יישכח.')) return;
      try { Object.keys(localStorage).filter((k) => k.startsWith('demo:')).forEach((k) => localStorage.removeItem(k)); } catch (err) { /* ignore */ }
      location.replace(`${location.pathname}?demo`);
    }
    else if (act === 'open-sheet') { window.open(`https://docs.google.com/spreadsheets/d/${state.sheet}/edit`, '_blank', 'noopener'); }
    else if (act === 'reset') {
      if (!confirm('להחליף את הגיליון? הסידור השמור במכשיר יימחק.')) return;
      Object.keys(state.months).forEach((ym) => LS.del(`rota:m:${ym}`));
      LS.del('rota:sheet'); LS.del('rota:sig'); LS.del('rota:sig0'); LS.del('rota:edited');
      state.sheet = null; state.months = {}; derived = null;
      try { history.replaceState(null, '', location.pathname); } catch (err) { /* ignore */ }
      closeSettings(); render();
    }
    else if (act === 'share') {
      const url = el.dataset.link;
      const done = () => { el.textContent = 'הקישור הועתק ✓'; };
      if (navigator.share) navigator.share({ title: 'סידור פנימית ד׳ אימפריה', url }).catch(() => {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt('הקישור:', url));
      else prompt('הקישור:', url);
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'pick' && el.value) { state.date = el.value; render(); }
  });

  document.addEventListener('input', (e) => { if (e.target.id === 'pick-q') filterPicker(e.target); });
  document.addEventListener('keydown', (e) => {
    if (state.review) {
      if (e.key === 'Escape') { state.review = null; render(); }
      else if (e.key === 'ArrowLeft' || e.key === ' ') reviewStep(1);
      else if (e.key === 'ArrowRight') reviewStep(-1);
      return;
    }
    if (e.key !== 'Enter' || e.target.id !== 'pick-q') return;
    const box = e.target.closest('.combo');
    const first = [...box.querySelectorAll('.names button')].find((b) => !b.hidden) || box.querySelector('#pick-typed:not([hidden])');
    if (first) first.click();
  });

  document.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-act="setup"]');
    if (!form) return;
    e.preventDefault();
    const id = sheetIdFrom(form.link.value);
    if (!id) { renderSetup('זה לא נראה כמו קישור לגיליון של גוגל. צריך את הקישור המלא מהוואטסאפ.'); return; }
    state.sheet = id;
    rememberSheet();
    refreshVisible(true);
  });

  $sheet.addEventListener('click', (e) => { if (e.target === $sheet) closeSettings(); });

  // Swipe between days / weeks. In a right-to-left layout "next" comes from the left.
  let touch = null;
  $app.addEventListener('touchstart', (e) => { const t = e.touches[0]; touch = { x: t.clientX, y: t.clientY }; }, { passive: true });
  $app.addEventListener('touchend', (e) => {
    if (!touch || !state.sheet || state.review) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 45) return;
    step(dx > 0 ? 1 : -1);
    render();
  }, { passive: true });

  // Coming back to the app after a while: jump to today and fetch fresh data.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); flushViewed(); return; }
    if (!state.sheet) return;
    // Every return to the app counts as an opening for the survey, also in an installed app that was never closed.
    pickedNow = false; clearTimeout(surveyTimer); surveyTimer = setTimeout(maybeSurvey, 1500);
    if (hiddenAt && Date.now() - hiddenAt > 30 * 60e3) {
      track('כניסה');
      state.date = todayIso(); state.view = state.me ? 'me' : 'day'; state.peek = null; state.person = state.me; state.filter = 'all'; derived = null;
    }
    refreshVisible(Date.now() - hiddenAt > 60e3);
  });
  window.addEventListener('online', () => state.sheet && refreshVisible(true));

  /* ---------- start ---------- */
  if (state.sheet) {
    track('כניסה');
    rememberSheet();
    loadCached();
    refreshVisible(true);
  } else {
    render();
  }

  surveyTimer = setTimeout(maybeSurvey, 1500);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // When a new version of the app takes over, reload once so nobody keeps using the old screens.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
  }
})();
