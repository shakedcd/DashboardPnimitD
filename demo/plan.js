/* The scheduling area: next month's on-calls, from the residents' requests to a published month.
   Screen code only. The engine is schedule.js; the invented ward and its residents' requests come from demo.js.
   What is marked and set here is kept on the device, under the demo's own storage names:
     rota:plan:2027-01   requests filled in on this device, the rules, and the latest schedule
     rota:plans          the months that were published ({ '2027-01': assign }); demo.js writes them into the sheet */
(function () {
  'use strict';

  const CAP = 4; // "cannot" days one resident may mark in a month
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const LETTER = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const MARKS = ['cant', 'avoid', 'want'];
  const SIGN = { cant: '✕', avoid: '~', want: '★' };

  function create(app) {
    const { R, H, S, Demo, LS, state, esc } = app;
    const t = (he, en) => (state.lang === 'en' ? en : he);
    const nameOf = (p) => (state.lang === 'en' ? Demo.EN[p] || p : p);
    const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();
    const dayNum = (iso) => +iso.slice(8);
    const short = (iso) => `${dayNum(iso)}.${+iso.slice(5, 7)}`;
    const dayName = (iso) => (state.lang === 'en' ? DAYS_EN[dow(iso)] : LETTER[dow(iso)]);
    const monthName = (ym) => (state.lang === 'en' ? `${MONTHS_EN[+ym.slice(5) - 1]} ${ym.slice(0, 4)}` : R.tabName(ym));
    const list = (dates) => dates.map(short).join(', ');
    /** The month being scheduled: the one after the current month. */
    const month = () => app.addMonths(app.todayIso().slice(0, 7), 1);

    /* ---------- what is kept ---------- */
    const fresh = () => ({ mine: {}, nudged: false, waived: [], rules: {}, runs: 0, assign: null, ms: 0, search: null });
    const load = (ym) => Object.assign(fresh(), LS.get(`rota:plan:${ym}`) || {});
    const save = (ym, p) => LS.set(`rota:plan:${ym}`, p);
    const plans = () => LS.get('rota:plans') || {};
    const isPublished = (ym) => !!plans()[ym];
    const rulesOf = (p) => Object.assign({}, S.DEFAULTS, p.rules || {});
    // What is only on screen: the open panel, the chosen mark, a reminder on its way, a message.
    const ui = { panel: null, brush: 'cant', pickAs: false, peek: null, row: null, busy: false, nudge: 0, note: '', all: false };
    let memo = null, shown = null;

    /** The resident whose requests are filled in on this device: the chosen name when it is a resident's. */
    const actor = (p) => (p.as !== undefined ? p.as : Demo.RESIDENTS.includes(state.me) ? state.me : null);

    /** Every resident's requests and whether they were sent. The other residents are invented (demo.js);
        the ones who had not answered do so when the coordinator sends a reminder. */
    function statuses(ym, p) {
      const invented = Demo.requests(ym), me = actor(p);
      let late = 0;
      return Demo.RESIDENTS.map((r) => {
        const mine = p.mine[r];
        if (mine) return Object.assign({ name: r, me: r === me, own: true }, mine);
        // the resident on this device starts from an empty form (once the month is published, nothing is waited for)
        if (r === me && !isPublished(ym)) return { name: r, me: true, own: true, cant: [], avoid: [], want: [], sent: false };
        if (p.waived.includes(r)) return { name: r, me: false, waived: true, cant: [], avoid: [], want: [], sent: true };
        let sent = invented[r].sent || p.nudged;
        if (!sent && ui.nudge) sent = Date.now() - ui.nudge >= 650 * ++late; // the answers come in one after another
        return { name: r, me: r === me, cant: invented[r].cant, avoid: invented[r].avoid, want: invented[r].want, sent };
      });
    }

    /** What the engine needs to know about the twelve months before, read from the sheet like the rest of the app. */
    function history(ym) {
      const yms = Array.from({ length: 12 }, (_, i) => app.addMonths(ym, i - 12));
      app.ensure(yms);
      if (yms.some((m) => !state.months[m])) return null; // still being read
      const stamp = yms.map((m) => state.months[m].at).join();
      if (!memo || memo.ym !== ym || memo.stamp !== stamp) {
        const days = yms.flatMap((m) => state.months[m].days);
        memo = { ym, stamp, before: S.before(days, R.buildRoster(days, []), Demo.RESIDENTS, ym, R, (date) => H.rest(date)) };
      }
      return memo.before;
    }

    function inputOf(ym, p, st) {
      const before = history(ym);
      if (!before) return null;
      const pick = (k) => Object.fromEntries(st.filter((s) => s.sent).map((s) => [s.name, s[k]]));
      return { days: Demo.needs(ym), people: Demo.RESIDENTS, leave: Demo.leave(ym), cant: pick('cant'), avoid: pick('avoid'), want: pick('want'), before, rules: rulesOf(p), seed: `${ym}|${p.runs}` };
    }

    /** The numbers of the latest schedule. Worked out once, and again only when the schedule changes. */
    function reportOf(ym, p, input) {
      if (!p.assign || !input) return null;
      const key = `${ym}|${p.at}`;
      if (!shown || shown.key !== key) shown = { key, report: S.report(input, p.assign, p.search) };
      return shown.report;
    }

    /* ---------- pieces ---------- */
    const seg = (items, cls) => `<div class="seg ${cls || ''}">${items.map((i) => `<button type="button" class="${i.on ? 'on' : ''}" ${i.attrs}>${i.label}</button>`).join('')}</div>`;
    const note = () => (ui.note ? `<div class="plan-note" role="status">${esc(ui.note)}</div>` : '');
    const range = (dates) => { // 19.1–20.1, read left to right in both languages
      const runs = [];
      for (const d of dates) {
        const last = runs[runs.length - 1];
        if (last && Date.parse(d) - Date.parse(last[1]) === 864e5) last[1] = d; else runs.push([d, d]);
      }
      return runs.map(([a, b]) => (a === b ? short(a) : `\u2066${short(a)}–${short(b)}\u2069`)).join(', ');
    };

    /* ---------- a resident's side ---------- */
    function mePanel(ym, p, st, me) {
      const published = isPublished(ym);
      const chooser = `<section class="card">
          <h2>${t('בשם מי ממלאים?', 'Who is filling in?')}</h2>
          <div class="chips">${Demo.RESIDENTS.map((r) => `<button type="button" class="chip ${r === me ? 'me' : ''}" data-act="plan-as" data-p="${esc(r)}">${esc(nameOf(r))}</button>`).join('')}</div>
          <p class="plan-fine">${t('בהדגמה אפשר להיכנס בשם כל מתמחה במחלקה המומצאת. באפליקציה אמיתית כל מתמחה רואה רק את הטופס שלו.', 'In the demo you can step in as any resident of the invented ward. In a real ward each resident sees only their own form.')}</p>
        </section>`;
      if (!me || ui.pickAs) return chooser;

      const mine = st.find((s) => s.me);
      const leave = new Set((Demo.leave(ym)[me] || []).filter((d) => d.startsWith(ym)));
      const days = Demo.needs(ym).map((d) => d.date);
      const mark = (d) => (leave.has(d) ? 'leave' : MARKS.find((k) => mine[k].includes(d)) || '');
      const word = { cant: t('לא יכול/ה', 'Cannot'), avoid: t('עדיף שלא', 'Rather not'), want: t('רוצה תורנות', 'Would like'), leave: t('חופשה מאושרת', 'Approved leave') };
      const cells = days.map((d) => {
        const m = mark(d);
        const label = `${dayNum(d)} ${monthName(ym)}${m ? `, ${word[m]}` : ''}`;
        return `<button type="button" class="rq ${m ? `rq-${m}` : ''} ${H.rest(d) ? 'rest' : ''}" data-act="plan-day" data-date="${d}" ${m === 'leave' || published ? 'disabled' : ''} aria-label="${esc(label)}"><b>${dayNum(d)}</b><i>${m === 'leave' ? t('חופש', 'leave') : m ? SIGN[m] : ''}</i></button>`;
      }).join('');
      const head = (state.lang === 'en' ? DAYS_EN : LETTER).map((l, i) => `<span class="${i >= 5 ? 'rest' : ''}">${l}</span>`).join('');
      const brushes = seg(MARKS.map((k) => ({ label: `<i class="rqdot rq-${k}">${SIGN[k]}</i>${word[k]}`, on: ui.brush === k, attrs: `data-act="plan-brush" data-v="${k}" aria-pressed="${ui.brush === k}"` })), 'marks');
      const status = published ? `<div class="plan-ok">${t('השיבוץ של החודש פורסם. לשינויים פונים לאחראי/ת השיבוץ.', 'This month\'s schedule is published. For changes, talk to the coordinator.')}</div>`
        : mine.sent ? `<div class="plan-ok">✓ ${t('האילוצים נשלחו. שינוי שתסמנו כאן נשמר מיד, עד שהשיבוץ מתפרסם.', 'Your requests were sent. A change you mark here is saved at once, until the schedule is published.')}</div>` : '';
      return `<section class="card">
          <div class="plan-as"><span>${t('ממלא/ת:', 'Filling in:')} <b>${esc(nameOf(me))}</b></span><button type="button" class="text-btn" data-act="plan-as-open">${t('החלפה', 'Change')}</button></div>
          <p class="plan-lead">${t('בוחרים סוג סימון ומקישים על הימים. הקשה נוספת מוחקת.', 'Pick a mark, then tap the days. A second tap clears it.')}</p>
          ${published ? '' : brushes}
          <div class="cal head">${head}</div>
          <div class="cal rqcal">${'<span></span>'.repeat(dow(days[0]))}${cells}</div>
          <ul class="rq-sum">
            <li><i class="rqdot rq-cant">${SIGN.cant}</i><span>${word.cant}: <b>${mine.cant.length}</b> ${t(`מתוך ${CAP} לכל היותר. בימים האלה לא תשובצו.`, `of ${CAP} at most. You will not be scheduled on these days.`)}</span></li>
            <li><i class="rqdot rq-avoid">${SIGN.avoid}</i><span>${word.avoid}: <b>${mine.avoid.length}</b>. ${t('ה-AI ישתדל, ויגיד אם לא הצליח.', 'The AI will try, and says so when it could not.')}</span></li>
            <li><i class="rqdot rq-want">${SIGN.want}</i><span>${word.want}: <b>${mine.want.length}</b>.</span></li>
            ${leave.size ? `<li><i class="rqdot rq-leave"></i><span>${word.leave}: ${range([...leave])}. ${t('מגיעה מהגיליון ונעולה.', 'Read from the sheet, and locked.')}</span></li>` : ''}
          </ul>
          ${note()}${status}
          ${published || mine.sent ? '' : `<button type="button" class="primary" data-act="plan-send">${mine.cant.length + mine.avoid.length + mine.want.length ? t('שליחת האילוצים', 'Send my requests') : t('אין לי אילוצים החודש · שליחה', 'No requests this month · send')}</button>`}
        </section>
        ${mine.sent && !published ? `<button type="button" class="secondary wide" data-act="plan-panel" data-v="board">${t('למצב ההגשות ולוח השיבוץ', 'See who has answered, and the scheduling board')}</button>` : ''}`;
    }

    /* ---------- the coordinator's side ---------- */
    function progressCard(ym, p, st) {
      const sent = st.filter((s) => s.sent).length, pct = Math.round((sent / st.length) * 100);
      const waiting = st.filter((s) => !s.sent), published = isPublished(ym);
      const chips = st.map((s) => `<button type="button" class="pchip ${s.sent ? 'ok' : 'wait'} ${ui.peek === s.name ? 'sel' : ''}" data-act="plan-peek" data-p="${esc(s.name)}"><i>${s.sent ? '✓' : '…'}</i>${esc(nameOf(s.name))}${s.me ? `<small>${t('אני', 'me')}</small>` : ''}</button>`).join('');
      let peek = '';
      const s = st.find((x) => x.name === ui.peek);
      if (s) {
        const leave = (Demo.leave(ym)[s.name] || []).filter((d) => d.startsWith(ym));
        const rows = [];
        if (s.sent) {
          if (s.waived) rows.push(t('סומן על ידי האחראי/ת: ללא אילוצים.', 'Marked by the coordinator: no requests.'));
          else if (!s.cant.length && !s.avoid.length && !s.want.length) rows.push(t('שלח/ה: אין אילוצים החודש.', 'Sent: no requests this month.'));
          if (s.cant.length) rows.push(`${t('לא יכול/ה', 'Cannot')}: ${list(s.cant)}`);
          if (s.avoid.length) rows.push(`${t('עדיף שלא', 'Rather not')}: ${list(s.avoid)}`);
          if (s.want.length) rows.push(`${t('רוצה תורנות', 'Would like')}: ${list(s.want)}`);
        } else rows.push(s.me ? t('עדיין לא שלחת. הטופס נמצא ב"האילוצים שלי".', 'You have not sent yet. The form is under "My requests".') : t('עדיין לא ענה/תה.', 'Has not answered yet.'));
        if (leave.length) rows.push(`${t('חופשה מאושרת', 'Approved leave')}: ${range(leave)}`);
        peek = `<div class="plan-peek"><b>${esc(nameOf(s.name))}</b>${rows.map((r) => `<span>${esc(r)}</span>`).join('')}
          ${!s.sent && !s.me && !ui.nudge ? `<button type="button" class="text-btn" data-act="plan-waive" data-p="${esc(s.name)}">${t('לסמן: ללא אילוצים', 'Mark: no requests')}</button>` : ''}
          ${!s.sent && s.me ? `<button type="button" class="text-btn" data-act="plan-panel" data-v="me">${t('למילוי האילוצים שלי', 'Fill in my requests')}</button>` : ''}</div>`;
      }
      const others = waiting.filter((x) => !x.me);
      return `<section class="card">
          <h2>${t('1 · אילוצים', '1 · Requests')}<span class="count">${monthName(ym)}</span></h2>
          <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
          <div class="pline"><b>${pct}%</b><span>${t(`${sent} מתוך ${st.length} מתמחים שלחו אילוצים`, `${sent} of ${st.length} residents have sent their requests`)}</span></div>
          <div class="pchips">${chips}</div>
          ${peek}
          ${others.length && !published ? `<button type="button" class="secondary wide" data-act="plan-nudge" ${ui.nudge ? 'disabled' : ''}>${ui.nudge ? t('התשובות מגיעות…', 'Answers are coming in…') : t(`שליחת תזכורת ל-${others.length} שעוד לא ענו`, `Send a reminder to the ${others.length} who have not answered`)}</button>
          <p class="plan-fine">${t('בהדגמה שאר המתמחים בדויים, והתזכורת מדמה את התשובות שלהם. הקשה על שם מציגה מה ביקש/ה.', 'In the demo the other residents are invented, and the reminder simulates their answers. Tap a name to see what they asked for.')}</p>` : ''}
          ${waiting.some((x) => x.me) && !published ? `<button type="button" class="primary" data-act="plan-panel" data-v="me">${others.length ? t('למילוי האילוצים שלי', 'Fill in my requests') : t('מחכים רק לך · למילוי האילוצים שלי', 'Waiting only for you · fill in my requests')}</button>` : ''}
        </section>`;
    }

    const RULE_TEXT = {
      perMonth: ['מקסימום תורנויות למתמחה בחודש', 'Most on-calls per resident in the month'],
      perWeekend: ['מקסימום תורנויות בשישי, שבת וחג', 'Most on-calls on Fridays, Saturdays and holidays'],
      rest: ['ימים פנויים בין תורנות לתורנות', 'Free days between two on-calls'],
      run: ['מקסימום ימי עבודה רצופים', 'Most working days in a row'],
      eve: ['בלי תורנות ביום שלפני חופשה', 'No on-call on the day before a leave'],
      year: ['איזון מול 12 החודשים האחרונים', 'Balance against the past 12 months'],
    };
    function rulesCard(ym, p, input) {
      const rules = rulesOf(p), locked = isPublished(ym);
      const rows = S.RULES.map((r) => {
        const label = t(...RULE_TEXT[r.key]);
        if (typeof r.def === 'boolean') {
          return `<div class="rule"><span>${label}</span><button type="button" class="switch ${rules[r.key] ? 'on' : ''}" role="switch" aria-checked="${!!rules[r.key]}" aria-label="${esc(label)}" data-act="plan-toggle" data-k="${r.key}" ${locked ? 'disabled' : ''}><i></i></button></div>`;
        }
        const v = rules[r.key];
        return `<div class="rule"><span>${label}</span><div class="stepper">
            <button type="button" data-act="plan-rule" data-k="${r.key}" data-d="-1" aria-label="${t('פחות', 'Less')}" ${locked || v <= r.min ? 'disabled' : ''}>−</button>
            <b>${v}</b>
            <button type="button" data-act="plan-rule" data-k="${r.key}" data-d="1" aria-label="${t('יותר', 'More')}" ${locked || v >= r.max ? 'disabled' : ''}>+</button>
          </div></div>`;
      }).join('');
      let room = '';
      if (input) {
        const c = S.capacity(input);
        room = c.ok
          ? `<p class="plan-fine">${t(`החודש צריך ${c.slots} תורנויות. בכללים האלה יש מקום ל-${c.room}.`, `The month needs ${c.slots} on-calls. These rules leave room for ${c.room}.`)}</p>`
          : `<div class="plan-warn">${t(`החודש צריך ${c.slots} תורנויות (${c.weekendSlots} מהן בשישי, שבת וחג), ובכללים האלה יש מקום ל-${c.room} (${c.weekendRoom} בסופי שבוע). ה-AI לא יפר כלל: מה שלא ייכנס יישאר פתוח ויוסבר.`, `The month needs ${c.slots} on-calls (${c.weekendSlots} of them on rest days), and these rules leave room for ${c.room} (${c.weekendRoom} on rest days). The AI will not break a rule: what does not fit stays open, with the reason.`)}</div>`;
      }
      const changed = S.RULES.some((r) => rules[r.key] !== r.def);
      return `<section class="card">
          <h2>${t('2 · כללים', '2 · Rules')}${changed && !locked ? `<button type="button" class="text-btn count" data-act="plan-rules-reset">${t('חזרה לברירת המחדל', 'Back to defaults')}</button>` : ''}</h2>
          <div class="rules">${rows}</div>
          <p class="plan-fine">${t('חופשה מאושרת ויום "לא יכול/ה" הם תמיד כלל קשיח. "עדיף שלא" ו"רוצה תורנות" הם בקשות, וה-AI שוקל אותן מול חלוקה שווה.', 'Approved leave and a "cannot" day are always hard rules. "Rather not" and "would like" are wishes, which the AI weighs against an even share.')}</p>
          ${room}
        </section>`;
    }

    const WHY = {
      taken: ['כבר בתורנות באותו יום', 'already on call that day'], leave: ['בחופשה', 'on leave'], cant: ['סימנו "לא יכול/ה"', 'marked "cannot"'],
      eve: ['ערב חופשה', 'day before a leave'], rest: ['במנוחה בין תורנויות', 'resting between on-calls'], perMonth: ['הגיעו למקסימום החודשי', 'at the monthly maximum'],
      perWeekend: ['הגיעו למקסימום בסופי שבוע', 'at the rest-day maximum'], run: ['יעברו את רצף ימי העבודה', 'would pass the working-days run'], free: ['יכולים', 'could take it'],
    };
    function resultCards(ym, p, input, me) {
      const rep = reportOf(ym, p, input);
      if (!rep) return '';
      const published = isPublished(ym);
      const open = rep.open.reduce((a, o) => a + o.missing, 0), clean = rep.problems.length === 0;
      const whole = Demo.RESIDENTS.filter((r) => !(input.leave[r] || []).some((d) => d.startsWith(ym)));
      const totals = whole.map((r) => rep.people[r].total);
      const spread = totals.length ? (Math.min(...totals) === Math.max(...totals) ? `${totals[0]}` : `\u2066${Math.min(...totals)}–${Math.max(...totals)}\u2069`) : '–';
      const cantKept = rep.wishes.cant - rep.problems.filter((x) => x.rule === 'cant').length;
      const tile = (value, label, cls) => `<div class="${cls || ''}"><b>${value}</b><span>${label}</span></div>`;
      const frac = (a, b) => `\u2066${a}/${b}\u2069`;
      const head = `<section class="card result ${open || !clean ? 'part' : 'full'}">
          <h2>${t('3 · השיבוץ', '3 · The schedule')}<span class="count">${monthName(ym)}</span></h2>
          <div class="res-top"><b>${frac(rep.filled, rep.slots)}</b><span>${t('תורנויות שובצו', 'on-calls filled')}${open ? ` · ${t(`${open} נשארו פתוחות`, `${open} left open`)}` : ''}</span></div>
          <div class="res-line ${clean ? 'ok' : 'bad'}">${clean ? '✓' : '✕'} ${t(`${rep.problems.length} הפרות כללים. נבדק פעמיים: המנוע, ואחריו בדיקה נפרדת שקוראת את הכללים מחדש מהתאריכים.`, `${rep.problems.length} broken rules. Checked twice: by the engine, and then by a separate check that reads the rules again from the dates.`)}</div>
          <div class="tiles">
            ${tile(frac(cantKept, rep.wishes.cant), t('ימי "לא יכול/ה" נשמרו', '"cannot" days kept'), 'k-cant')}
            ${tile(frac(rep.wishes.avoid.kept, rep.wishes.avoid.asked), t('"עדיף שלא" נשמרו', '"rather not" kept'), 'k-avoid')}
            ${tile(frac(rep.wishes.want.kept, rep.wishes.want.asked), t('"רוצה תורנות" ניתנו', '"would like" given'), 'k-want')}
            ${tile(spread, t('תורנויות למי שנוכח/ת כל החודש', 'on-calls each, for those present all month'), 'k-fair')}
          </div>
          <p class="plan-fine">${p.search ? t(`נבדקו ${p.search.tried.toLocaleString('en')} שינויים ב-${(p.ms / 1000).toFixed(2)} שניות, במכשיר הזה. `, `${p.search.tried.toLocaleString('en')} changes were tried in ${(p.ms / 1000).toFixed(2)} seconds, on this device. `) : ''}${t('אותם אילוצים וכללים נותנים תמיד אותו שיבוץ.', 'The same requests and rules always give the same schedule.')}</p>
          ${note()}
          ${published
            ? `<div class="plan-ok">✓ ${t(`פורסם. ${monthName(ym)} מופיע עכשיו ב"הסידור שלי" וב"המחלקה", כמו כל חודש אחר בגיליון.`, `Published. ${monthName(ym)} now shows under "My rota" and "Ward", like any other month of the sheet.`)}</div>
              <div class="plan-acts"><button type="button" class="primary" data-act="plan-view">${t('לצפייה בחודש במחלקה', 'See the month in the ward view')}</button>
              <button type="button" class="secondary" data-act="plan-sheet">${t('הצגת הלשונית בגיליון', 'Show the sheet tab')}</button>
              <button type="button" class="secondary" data-act="plan-copy">${t('העתקה כלשונית ל-Google Sheets', 'Copy as a tab for Google Sheets')}</button>
              <button type="button" class="secondary" data-act="plan-unpublish">${t('ביטול הפרסום', 'Take the month back')}</button></div>`
            : `<div class="plan-acts"><button type="button" class="primary" data-act="plan-publish">${t('פרסום לגיליון', 'Publish to the sheet')}</button>
              <button type="button" class="secondary" data-act="plan-rerun">${t('שיבוץ חלופי', 'Another valid schedule')}</button>
              <button type="button" class="secondary" data-act="plan-copy">${t('העתקה כלשונית ל-Google Sheets', 'Copy as a tab for Google Sheets')}</button></div>`}
        </section>`;

      // slots nobody may take: every one with what stands in the way
      const openCard = !rep.open.length ? '' : `<section class="card"><h2>${t('תורנויות שנשארו פתוחות', 'On-calls left open')}</h2><ul class="open-list">${rep.open.map((o) => `
          <li><b>${dayName(o.date)} ${short(o.date)} · ${o.role === 'er' ? t('מיון', 'ER') : t('מחלקה', 'ward')}${o.missing > 1 ? ` ×${o.missing}` : ''}</b>
            <span>${Object.entries(o.why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${t(...WHY[k])}`).join(' · ')}</span></li>`).join('')}</ul>
          <p class="plan-fine">${t('אף מתמחה לא יכול לקחת אותן בלי להפר כלל. אפשר לרכך כלל ולשבץ שוב, או לאייש אותן ידנית.', 'No resident may take them without breaking a rule. Loosen a rule and schedule again, or staff them by hand.')}</p></section>`;

      // one row per resident; a tap opens the dates
      const wishCell = (row, s) => {
        const parts = [];
        if (s && s.avoid.length) parts.push(`<i class="${row.avoidBroken.length ? 'miss' : 'hit'}">${SIGN.avoid} ${frac(s.avoid.length - row.avoidBroken.length, s.avoid.length)}</i>`);
        if (s && s.want.length) parts.push(`<i class="${row.wantKept.length < s.want.length ? 'miss' : 'hit'}">${SIGN.want} ${frac(row.wantKept.length, s.want.length)}</i>`);
        return parts.join(' ') || '<i class="none">–</i>';
      };
      const st = statuses(ym, p);
      const people = `<section class="card"><h2>${t('לכל מתמחה', 'Per resident')}</h2>
          <div class="tbl"><table class="ptable"><thead><tr><th>${t('מתמחה', 'Resident')}</th><th>${t('תורנויות', 'On-calls')}</th><th>${t('סופ״ש', 'Rest days')}</th><th>${t('מיון', 'ER')}</th><th>${t('שנה', 'Year')}</th><th>${t('בקשות', 'Wishes')}</th></tr></thead><tbody>
          ${Demo.RESIDENTS.map((r) => {
            const row = rep.people[r], s = st.find((x) => x.name === r);
            const away = (input.leave[r] || []).filter((d) => d.startsWith(ym)).length;
            const more = ui.row !== r ? '' : `<tr class="more"><td colspan="6">
                <span>${row.dates.length ? row.dates.map((d) => `${short(d)}${p.assign[d].er.includes(r) ? ` (${t('מיון', 'ER')})` : ''}`).join(', ') : t('אין תורנויות החודש', 'No on-calls this month')}</span>
                ${row.avoidBroken.length ? `<span class="miss">${t('שובץ/ה ביום "עדיף שלא":', 'Scheduled on a "rather not" day:')} ${list(row.avoidBroken)}</span>` : ''}
                ${s && s.want.length > row.wantKept.length ? `<span class="miss">${t('ביקש/ה תורנות ולא קיבל/ה:', 'Asked for an on-call and did not get it:')} ${list(s.want.filter((d) => !row.wantKept.includes(d)))}</span>` : ''}
                ${away ? `<span>${t(`${away} ימי חופשה בחודש, ולכן פחות תורנויות.`, `${away} days of leave in the month, hence fewer on-calls.`)}</span>` : ''}</td></tr>`;
            return `<tr class="${r === me ? 'mine' : ''} ${ui.row === r ? 'sel' : ''}" data-act="plan-row" data-p="${esc(r)}" tabindex="0" aria-expanded="${ui.row === r}"><td>${esc(nameOf(r))}${away ? `<small>${t('חופשה', 'leave')}</small>` : ''}</td><td><b>${row.total}</b></td><td>${row.weekend}</td><td>${row.er}</td><td>${row.year}</td><td class="wish">${wishCell(row, s)}</td></tr>${more}`;
          }).join('')}</tbody></table></div>
          <p class="plan-fine">${t('"שנה" היא מספר התורנויות ב-12 החודשים שלפני, מהגיליון. הקשה על שורה מציגה את התאריכים.', '"Year" is the number of on-calls in the 12 months before, from the sheet. Tap a row for the dates.')}</p></section>`;

      // the month, day by day
      const days = input.days.filter((d, i) => ui.all || i < 10);
      const cell = (names, need) => {
        const out = names.map((n) => `<span class="${n === me ? 'mine' : ''}">${esc(nameOf(n))}</span>`);
        for (let i = names.length; i < need; i++) out.push(`<span class="hole">${t('פתוח', 'open')}</span>`);
        return out.join(', ') || '<i class="none">–</i>';
      };
      const table = `<section class="card"><h2>${t('לפי יום', 'Day by day')}</h2>
          <div class="tbl"><table class="dtable"><thead><tr><th>${t('יום', 'Day')}</th><th>${t('תורני מחלקה', 'Ward on-call')}</th><th>${t('תורן מיון', 'ER on-call')}</th></tr></thead><tbody>
          ${days.map((d) => `<tr class="${d.rest ? 'rest' : ''}"><td><b>${dayNum(d.date)}</b> ${dayName(d.date)}</td><td>${cell(p.assign[d.date].ward, d.ward)}</td><td>${cell(p.assign[d.date].er, d.er)}</td></tr>`).join('')}
          </tbody></table></div>
          <button type="button" class="text-btn" data-act="plan-all">${ui.all ? t('הצגת עשרה ימים', 'Show ten days') : t(`הצגת כל ${input.days.length} הימים`, `Show all ${input.days.length} days`)}</button></section>`;
      return head + openCard + people + table;
    }

    function boardPanel(ym, p, st, me) {
      const input = inputOf(ym, p, st);
      const sent = st.filter((s) => s.sent).length, all = sent === st.length;
      const pct = Math.round((sent / st.length) * 100);
      const run = p.assign ? '' : `<section class="card">
          <h2>${t('3 · השיבוץ', '3 · The schedule')}</h2>
          <button type="button" class="primary run" data-act="plan-run" ${all && input && !ui.busy ? '' : 'disabled'}>${ui.busy ? t('ה-AI משבץ…', 'The AI is scheduling…') : t(`שיבוץ ${monthName(ym)}`, `Schedule ${monthName(ym)}`)}</button>
          ${all ? '' : `<p class="plan-fine">${t(`אפשר לשבץ כשכל המתמחים שלחו אילוצים. כרגע ${pct}%.`, `Scheduling opens once every resident has sent their requests. Now at ${pct}%.`)}</p>`}
          ${note()}
        </section>`;
      const how = `<details class="card how"><summary>${t('איך ה-AI משבץ?', 'How does the AI schedule?')}</summary>
          <ol>
            <li>${t('קורא מהגיליון את 12 החודשים האחרונים: מי עשה כמה תורנויות, ומי בחופשה.', 'It reads the past 12 months from the sheet: who did how many on-calls, and who is on leave.')}</li>
            <li>${t('בונה טיוטה: קודם הימים הקשים (שישי, שבת, חג, וימים שמעט מתמחים פנויים בהם).', 'It builds a first draft: the hard days first (Fridays, Saturdays, holidays, and days on which few residents are free).')}</li>
            <li>${t('מנסה כ-190,000 שינויים (העברת תורנות, החלפה בין שניים). שינוי שמפר כלל מבוטל מיד, ושינוי שמשפר את החודש נשמר.', 'It tries about 190,000 changes (moving an on-call, swapping two). A change that breaks a rule is undone at once, and one that improves the month is kept.')}</li>
            <li>${t('בדיקה שנייה, נפרדת, עוברת על התוצאה מול כל כלל. מה שאי אפשר לאייש נשאר פתוח, עם הסיבה.', 'A second, separate check reads the result against every rule. What cannot be staffed stays open, with the reason.')}</li>
          </ol>
          <p class="plan-fine">${t('זה AI מסוג חיפוש עם אילוצים, לא צ\'אטבוט: הוא לא מנחש ולא ממציא, רץ כולו במכשיר, ושום דבר לא נשלח החוצה.', 'This is constraint-search AI, not a chatbot: it does not guess or invent, it runs entirely on the device, and nothing is sent anywhere.')}</p>
        </details>`;
      return progressCard(ym, p, st) + rulesCard(ym, p, input) + run + resultCards(ym, p, input, me) + how
        + `<button type="button" class="link wide" data-act="plan-reset">${t('איפוס אזור השיבוץ', 'Reset the scheduling area')}</button>`;
    }

    /* ---------- the screen ---------- */
    function render() {
      const ym = month(), p = load(ym), st = statuses(ym, p), me = actor(p);
      const mine = st.find((s) => s.me);
      const panel = ui.panel || (mine && !mine.sent ? 'me' : 'board');
      return `<div class="plan">
          <div class="plan-head"><h2>${t('שיבוץ', 'Scheduling')} ${monthName(ym)}</h2>
            <p>${t('המתמחים שולחים אילוצים. כשכולם שלחו, ה-AI משבץ את תורנויות החודש לפי הכללים שנקבעו.', 'Residents send their requests. Once everyone has, the AI schedules the month\'s on-calls inside the rules that were set.')}</p></div>
          ${seg([['me', t('האילוצים שלי', 'My requests')], ['board', t('לוח השיבוץ', 'Scheduling board')]].map(([v, label]) => ({ label, on: panel === v, attrs: `data-act="plan-panel" data-v="${v}"` })))}
          ${panel === 'me' ? mePanel(ym, p, st, me) : boardPanel(ym, p, st, me)}
        </div>`;
    }

    /* ---------- actions ---------- */
    /** A change in the requests or the rules makes the schedule out of date: it is dropped, and scheduled again on demand. */
    const stale = (p) => { p.assign = null; p.search = null; };

    function click(act, el) {
      const ym = month(), p = load(ym), me = actor(p), published = isPublished(ym);
      ui.note = '';
      if (act === 'plan-panel') { ui.panel = el.dataset.v; ui.pickAs = false; window.scrollTo(0, 0); }
      else if (act === 'plan-as-open') ui.pickAs = true;
      else if (act === 'plan-as') {
        if (p.as !== el.dataset.p && actor(p) !== el.dataset.p && !published) stale(p);
        p.as = el.dataset.p; ui.pickAs = false; save(ym, p);
      }
      else if (act === 'plan-brush') ui.brush = el.dataset.v;
      else if (act === 'plan-day') {
        if (!me || published) return;
        const date = el.dataset.date;
        const mine = p.mine[me] || { cant: [], avoid: [], want: [], sent: false };
        const had = MARKS.find((k) => mine[k].includes(date));
        for (const k of MARKS) mine[k] = mine[k].filter((d) => d !== date);
        if (had !== ui.brush) {
          if (ui.brush === 'cant' && mine.cant.length >= CAP) ui.note = t(`אפשר לסמן עד ${CAP} ימי "לא יכול/ה" בחודש. לשאר הימים יש "עדיף שלא".`, `Up to ${CAP} "cannot" days a month. For other days there is "rather not".`);
          else mine[ui.brush] = [...mine[ui.brush], date].sort();
        }
        p.mine[me] = mine; stale(p); save(ym, p);
      }
      else if (act === 'plan-send') {
        if (!me) return;
        p.mine[me] = Object.assign({ cant: [], avoid: [], want: [] }, p.mine[me], { sent: true });
        if (p.as === undefined) p.as = me;
        stale(p); save(ym, p);
      }
      else if (act === 'plan-nudge') {
        if (ui.nudge) return;
        ui.nudge = Date.now();
        const tick = () => {
          const left = statuses(ym, load(ym)).filter((s) => !s.sent && !s.me).length;
          if (!left) { const q = load(ym); q.nudged = true; save(ym, q); ui.nudge = 0; } else setTimeout(tick, 220);
          app.render();
        };
        setTimeout(tick, 220);
      }
      else if (act === 'plan-peek') ui.peek = ui.peek === el.dataset.p ? null : el.dataset.p;
      else if (act === 'plan-waive') {
        if (!confirm(t(`לסמן ש${el.dataset.p} בלי אילוצים החודש? השיבוץ יתייחס אליו/ה כפנוי/ה בכל יום שאינו חופשה.`, `Mark ${nameOf(el.dataset.p)} as having no requests this month? The schedule will treat them as free on every day that is not leave.`))) return;
        p.waived = [...new Set([...p.waived, el.dataset.p])]; stale(p); save(ym, p);
      }
      else if (act === 'plan-rule' || act === 'plan-toggle') {
        if (published) return;
        const rule = S.RULES.find((r) => r.key === el.dataset.k), now = rulesOf(p);
        p.rules = Object.assign({}, p.rules, { [rule.key]: act === 'plan-toggle' ? !now[rule.key] : Math.max(rule.min, Math.min(rule.max, now[rule.key] + +el.dataset.d)) });
        stale(p); save(ym, p);
      }
      else if (act === 'plan-rules-reset') { p.rules = {}; stale(p); save(ym, p); }
      else if (act === 'plan-run' || act === 'plan-rerun') {
        if (ui.busy || published) return;
        if (act === 'plan-rerun') { p.runs++; stale(p); save(ym, p); }
        ui.busy = true;
        // The screen first says "scheduling", and only then the search starts: it holds the phone for a moment.
        setTimeout(() => {
          const q = load(ym), input = inputOf(ym, q, statuses(ym, q));
          if (input) {
            const t0 = performance.now(), out = S.solve(input);
            Object.assign(q, { assign: out.assign, search: out.report.search, ms: Math.round(performance.now() - t0), at: Date.now() });
            save(ym, q);
          }
          ui.busy = false; ui.row = null; ui.all = false;
          app.render();
        }, 60);
      }
      else if (act === 'plan-publish') {
        if (!p.assign) return;
        LS.set('rota:plans', Object.assign(plans(), { [ym]: p.assign }));
        app.reload(ym);
      }
      else if (act === 'plan-unpublish') {
        const all = plans(); delete all[ym]; LS.set('rota:plans', all);
        if (me && !p.mine[me]) { stale(p); save(ym, p); } // the resident on this device has not sent: the month waits for them again
        app.reload(ym);
      }
      else if (act === 'plan-copy') {
        if (!p.assign) return;
        const text = Demo.tsv(ym, undefined, Object.assign(plans(), { [ym]: p.assign }));
        const say = (ok) => { ui.note = ok ? t(`הועתק. בגיליון Google יוצרים לשונית בשם "${R.tabName(ym)}" ומדביקים בתא A1.`, `Copied. In the Google Sheet, add a tab named "${R.tabName(ym)}" and paste into cell A1.`) : t('ההעתקה נחסמה בדפדפן הזה.', 'This browser blocked the copy.'); app.render(); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => say(true), () => say(false)); else say(false);
        return;
      }
      else if (act === 'plan-sheet') { window.open(`demo-sheet.html?ym=${ym}`, '_blank', 'noopener'); return; }
      else if (act === 'plan-view') { app.show(`${ym}-01`); return; }
      else if (act === 'plan-row') ui.row = ui.row === el.dataset.p ? null : el.dataset.p;
      else if (act === 'plan-all') ui.all = !ui.all;
      else if (act === 'plan-reset') {
        if (!confirm(t('לאפס את אזור השיבוץ? האילוצים שמולאו כאן, הכללים והשיבוץ של החודש יימחקו.', 'Reset the scheduling area? The requests filled in here, the rules and this month\'s schedule will be cleared.'))) return;
        LS.del(`rota:plan:${ym}`);
        const all = plans(); delete all[ym]; LS.set('rota:plans', all);
        Object.assign(ui, { panel: null, pickAs: false, peek: null, row: null, nudge: 0, all: false });
        shown = null;
        app.reload(ym);
        return;
      }
      app.render();
    }

    return { render, click, month };
  }

  window.RotaPlan = { create };
})();
