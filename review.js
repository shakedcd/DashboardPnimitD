/* "Year in review": a tap-through story of one person's year in the ward.
   Review.stats() is pure (testable in Node); Review.slides() turns the numbers into story cards. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Review = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const D = (iso) => new Date(iso + 'T00:00:00Z');
  const next = (iso) => { const d = D(iso); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const dow = (iso) => D(iso).getUTCDay();
  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const bump = (map, k) => map.set(k, (map.get(k) || 0) + 1);

  /** Numbers for one person and one calendar year. R = Rota (parse.js), H = Holidays. */
  function stats(days, roster, who, year, R, H, standIn) {
    const s = {
      who, year, months: new Set(), daysSeen: 0,
      work: 0, blue: 0, orange: 0,
      duty: { ward: 0, er: 0, backup: 0 }, dutyTotal: 0, weekendDuty: 0,
      dutyByMonth: Array(12).fill(0), dutyByDow: Array(7).fill(0), holidayDuty: [],
      mates: new Map(), dutyMates: new Map(), places: new Map(),
      students: 0, postcall: 0, vacation: 0, vacRun: null, streak: null,
    };
    const mine = days.filter((d) => d.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
    let streak = null, vac = null;
    const holSeen = new Set();
    for (const day of mine) {
      const pd = R.personDay(day, who, roster);
      s.months.add(day.date.slice(0, 7));
      s.daysSeen++;
      const wd = dow(day.date);

      if (pd.worked) s.work++;
      if (pd.side) {
        s[pd.side]++;
        pd.mates.forEach((m) => { if (m.person && m.person !== who) bump(s.mates, m.person); });
      }
      if (pd.oncall.length) {
        s.dutyTotal++;
        pd.oncall.forEach((o) => { s.duty[o.type]++; });
        if (wd >= 5) s.weekendDuty++;
        s.dutyByMonth[+day.date.slice(5, 7) - 1]++;
        s.dutyByDow[wd]++;
        const hol = H.of(day.date);
        if (hol && !holSeen.has(hol.name)) { holSeen.add(hol.name); s.holidayDuty.push(hol.name); }
        if (pd.oncall.some((o) => o.type === 'ward')) {
          for (const raw of day.ward) R.people(raw, roster).forEach((m) => { if (m.person && m.person !== who) bump(s.dutyMates, m.person); });
        }
      }

      // longest run of days in a row with a team day or an on-call
      if (pd.worked || pd.oncall.length) {
        if (streak && next(streak.end) === day.date) { streak.end = day.date; streak.len++; }
        else streak = { start: day.date, end: day.date, len: 1 };
        if (!s.streak || streak.len > s.streak.len) s.streak = { ...streak };
      }

      let onVacation = false;
      for (const it of pd.items) {
        if (it.kind === 'vacation') onVacation = true;
        else if (it.kind === 'students') s.students++;
        else if (it.kind === 'postcall') s.postcall++;
        else if (it.kind === 'other') {
          const m = it.text.split(/\s*[-–־]\s*/);
          if (m.length >= 2) {
            const place = m.slice(1).join(' ').replace(/\([^)]*\)/g, '').replace(/[.\s]+$/, '').trim();
            if (place && place.length <= 18 && !/\d{2}[:.]\d{2}/.test(place)) bump(s.places, place);
          }
        }
      }
      if (onVacation) {
        s.vacation++;
        let joins = !!vac;
        if (vac) for (let x = next(vac.end); x < day.date; x = next(x)) if (!H.rest(x)) { joins = false; break; }
        if (joins) { vac.end = day.date; vac.len++; } else vac = { start: day.date, end: day.date, len: 1 };
        if (!s.vacRun || vac.len > s.vacRun.len) s.vacRun = { ...vac };
      }
    }
    s.topMates = top(s.mates, 3);
    s.topDutyMate = top(s.dutyMates, 1)[0] || null;
    s.topPlaces = top(s.places, 3);
    s.busiestMonth = s.dutyTotal ? s.dutyByMonth.indexOf(Math.max(...s.dutyByMonth)) : -1;
    s.favDow = s.dutyTotal ? s.dutyByDow.indexOf(Math.max(...s.dutyByDow)) : -1;
    s.persona = persona(who, roster && roster.names, standIn);
    s.empty = !s.work && !s.dutyTotal && !s.vacation && !s.students;
    return s;
  }

  // Every doctor gets a title of their own. Seniors have fixed ones; everyone else draws from the pool below.
  const FIXED = {
    'מזרחי': ['👑', 'מלכת האימפריה', 'המחלקה היא הממלכה, וכולנו נתינים גאים. יחי המלכה!'],
    'עפרוני': ['💥', 'הארטילריה הכבדה', 'כשהמקרה מסובך, קוראים לתותחים. כלומר אליך.'],
    'משה': ['🧠', 'המוח של האימפריה', 'כל שאלה קשה מגיעה לכאן, ויוצאת עם תשובה. תותח אמיתי.'],
    'מרדי': ['🚀', 'ליגת העל', 'רמה אחרת לגמרי. "תותח" זו מילה קטנה מדי.'],
    'פלג': ['🏆', 'הנשק הסודי של המחלקה', 'ידע, ניסיון ורוגע. תותחים כאלה כבר לא מייצרים.'],
  };
  FIXED['מיכל פלג'] = FIXED['פלג'];
  const POOL = [
    ['🏛️', 'עמוד התווך', 'בלי הנוכחות שלך הצוות לא אותו צוות.'],
    ['🦉', 'ינשוף הלילה', 'הלילות של המחלקה בידיים טובות.'],
    ['☀️', 'קרן השמש של המחלקה', 'נכנסים לחדר, ומיד יותר נעים.'],
    ['🧭', 'המצפן של הצוות', 'כשאת/ה שם, כולם יודעים לאן הולכים.'],
    ['🔥', 'הלהבה של הסבב', 'אנרגיה שמדביקה את כולם.'],
    ['💎', 'יהלום המחלקה', 'נדיר, מבריק, ולא מוותרים עליו.'],
    ['🦸', 'כוח־על בלי גלימה', 'ניסים קטנים כל יום, בלי לעשות מזה עניין.'],
    ['🎻', 'הכינור הראשון', 'הטון של כל הצוות מתחיל כאן.'],
    ['⚓', 'העוגן של המשמרת', 'גם בסערה, הכול נשאר יציב.'],
    ['🌟', 'כוכב הצפון', 'כולם מתיישרים לפיך.'],
    ['🧩', 'החלק שמשלים את הפאזל', 'כל צוות שלם יותר איתך.'],
    ['🕊️', 'שגרירות הרוגע', 'לחץ נכנס, שלווה יוצאת.'],
    ['🔋', 'סוללה שלא נגמרת', 'עוד סבב, עוד חיוך, עוד כוח.'],
    ['🎯', 'בול פגיעה', 'אבחנה מדויקת, כל פעם מחדש.'],
    ['🩺', 'מי שכולם רוצים בצוות', 'כחול או כתום, טוב שאת/ה שם.'],
    ['🧡', 'הלב של המחלקה', 'המטופלים מרגישים את זה, וגם אנחנו.'],
    ['📚', 'אנציקלופדיה מהלכת', 'שואלים, ומקבלים תשובה עם מקור.'],
    ['☄️', 'כוכב שביט', 'מהירות, דיוק, ואפס דרמה.'],
    ['🦁', 'לב אריה', 'אומץ, נוכחות, ואחריות עד הסוף.'],
    ['✨', 'הקסם של המחלקה', 'דברים פשוט מסתדרים כשאת/ה בסביבה.'],
    ['🏅', 'מדליית הזהב', 'מצוינות שקטה, יום אחרי יום.'],
    ['🎓', 'בית הספר לרפואה', 'דור העתיד לומד ממך.'],
    ['🔑', 'מפתח המאסטר', 'אין בעיה שלא נמצא לה פתרון אצלך.'],
    ['🌱', 'הדור הבא של האימפריה', 'העתיד של המחלקה נראה מצוין.'],
    ['🕯️', 'האור של המשמרת', 'גם בשלוש בלילה, יש על מי לסמוך.'],
    ['🤝', 'הדבק של הצוות', 'החיבור בין כולם עובר דרכך.'],
    ['🎬', 'התפקיד הראשי', 'כל סצנה במחלקה טובה יותר איתך.'],
    ['⚙️', 'המנוע של המחלקה', 'הדברים זזים, כי את/ה שם.'],
    ['🏰', 'חומת המגן', 'האימפריה בטוחה כשאת/ה על המשמר.'],
    ['🦅', 'עין הנץ', 'שום פרט לא חומק.'],
    ['🍀', 'קמע המזל של הצוות', 'משמרות איתך פשוט עוברות חלק יותר.'],
    ['🎵', 'הקצב של הסבב', 'איתך הבוקר זורם.'],
    ['🌋', 'כוח טבע', 'אי אפשר לעצור, וגם לא רוצים.'],
    ['🧊', 'קור רוח של אלופים', 'כשהכול בוער, אצלך הכול בשליטה.'],
    ['🌈', 'כל צבעי הקשת', 'כחול, כתום, מה שצריך. תמיד בחיוך.'],
    ['🛟', 'גלגל ההצלה', 'כשצריך עזרה, את/ה כבר שם.'],
    ['🥇', 'ה־MVP של העונה', 'אם היו מחלקים גביע, הוא היה אצלך.'],
    ['💡', 'חשיבה חדה כתער', 'קושיות קליניות נפתרות אצלך.'],
    ['🌅', 'הזריחה של הבוקר', 'ביקור הבוקר מתחיל טוב כשאת/ה שם.'],
    ['🎁', 'מתנה למחלקה', 'זכינו בך.'],
    ['🦋', 'אפקט הפרפר', 'מעשה קטן שלך, שינוי גדול למטופל.'],
    ['🧱', 'אבן הפינה', 'עליך בונים.'],
    ['🚦', 'האור הירוק', 'איתך הכול מתקדם.'],
    ['🪨', 'הסלע', 'יציבות שאפשר להישען עליה.'],
    ['🎤', 'קול ההיגיון', 'כשהקול הזה נשמע, כולם מקשיבים.'],
    ['🌻', 'החמנייה של המחלקה', 'תמיד עם הפנים אל הצד החיובי.'],
    ['🛡️', 'מגן המחלקה', 'כשאת/ה במשמרת, כולם רגועים.'],
    ['🎖️', 'אות ההצטיינות', 'מקצועיות שרואים מרחוק.'],
  ];
  const hash = (t) => { let h = 7; for (const c of String(t)) h = (h * 31 + c.codePointAt(0)) % 100003; return h; };
  /** Titles are handed out over the whole roster so that no two doctors share one.
      `standIn` ({ name: senior }) gives a name the fixed title of that senior; the demo's invented seniors use it. */
  function persona(who, names, standIn) {
    const pack = (a) => ({ emoji: a[0], title: a[1], why: a[2] });
    const fixed = (n) => FIXED[(standIn && standIn[n]) || n];
    if (fixed(who)) return pack(fixed(who));
    const all = [...new Set([...(names || []), who])].filter((n) => !fixed(n)).sort();
    const taken = new Set(); let mine = 0;
    for (const n of all) {
      let i = hash(n) % POOL.length;
      for (let k = 0; k < POOL.length && taken.has(i); k++) i = (i + 1) % POOL.length;
      taken.add(i);
      if (n === who) { mine = i; break; }
    }
    return pack(POOL[mine]);
  }

  // What the ward "owes" for an on-call on a holiday, matched to that holiday's own food.
  const TREATS = [
    ['חנוכה', 'סופגנייה 🍩'], ['פסח', 'קופסת מצות ומרק קניידלך 🍲'], ['ראש השנה', 'תפוח בדבש 🍎🍯'],
    ['פורים', 'משלוח מנות עם אוזני המן 🎭'], ['שבועות', 'עוגת גבינה 🍰'], ['סוכות', 'ארוחה בסוכה 🌿'],
    ['שמחת תורה', 'ארוחה בסוכה 🌿'], ['הושענא רבה', 'ארוחה בסוכה 🌿'], ['כיפור', 'ארוחה מפסקת כמו שצריך 🍽️'],
    ['העצמאות', 'מנגל 🍢'], ['ל"ג בעומר', 'תפוח אדמה מהמדורה 🔥'], ['ט"ו בשבט', 'מגש פירות יבשים 🌰'],
  ];
  function treat(holidays) {
    for (const h of holidays) {
      const hit = TREATS.find(([key]) => h.includes(key));
      if (hit) return `המחלקה חייבת לך ${hit[1]}`;
    }
    return 'המחלקה חייבת לך חג אחד בחזרה 🙏';
  }

  /** Story cards. ctx = { mine, esc, name, MONTHS, DAYS, fmtRange, partial } */
  function slides(s, ctx) {
    const e = ctx.esc;
    const name = ctx.name || e; // seniors keep their bold name and crown here too
    const yours = ctx.mine ? 'שלך' : `של ${e(s.who)}`;
    const num = (n) => `<span data-count="${n}">${n}</span>`;
    const out = [];

    out.push({ theme: 'ink', html: `
      <div class="emo float">🩺</div>
      <p class="kicker">פנימית ד׳ אימפריה · ${s.year}${ctx.partial ? ' · עד כה' : ''}</p>
      <h1 class="title xl">השנה ${yours}</h1>
      <p class="lead">${ctx.mine ? 'ימים, לילות, צוותים וחופשות. בואו נראה מה היה לנו.' : 'ימים, לילות, צוותים וחופשות.'}</p>
      <p class="lead dim">👩‍⚕️ 🧑‍⚕️ 👨‍⚕️</p>` });

    if (s.empty) {
      out.push({ theme: 'violet', html: `
        <div class="emo">🔍</div>
        <h1 class="title">לא מצאתי את השם הזה בסידור של ${s.year}</h1>
        <p class="lead">אולי הוא כתוב אחרת בגיליון.</p>` });
      return out;
    }

    const side = s.orange > s.blue ? 'orange' : s.blue > s.orange ? 'blue' : null;
    const pct = s.blue + s.orange ? Math.round((Math.max(s.blue, s.orange) / (s.blue + s.orange)) * 100) : 0;
    out.push({ theme: side === 'orange' ? 'orange' : 'blue', html: `
      <p class="kicker">ימי עבודה</p>
      <div class="huge">${num(s.work)}</div>
      <p class="lead">ימים של סבבים, מכתבים וקבלות 🏥</p>
      <div class="split"><i style="flex:${s.blue || 0.01}" class="b"></i><i style="flex:${s.orange || 0.01}" class="o"></i></div>
      <p class="pair"><span>💙 כחול ${s.blue}</span><span>🧡 כתום ${s.orange}</span>${s.work - s.blue - s.orange > 0 ? `<span>☕ אחרי תורנות ${s.work - s.blue - s.orange}</span>` : ''}</p>
      <p class="lead strong">${side ? `הלב ${yours} ${side === 'orange' ? 'כתום' : 'כחול'} (${pct}%)` : 'חצי כחול, חצי כתום. דיפלומטיה מושלמת.'}</p>` });

    out.push({ theme: 'night', html: `
      <div class="emo float">🌙</div>
      <p class="kicker">תורנויות וכוננויות</p>
      <div class="huge">${num(s.dutyTotal)}</div>
      ${s.dutyTotal ? `
      <ul class="facts">
        ${s.duty.ward ? `<li><b>${s.duty.ward}</b> במחלקה 🛏️</li>` : ''}
        ${s.duty.er ? `<li><b>${s.duty.er}</b> במיון 🚑</li>` : ''}
        ${s.duty.backup ? `<li><b>${s.duty.backup}</b> כוננויות 📟</li>` : ''}
        ${s.weekendDuty ? `<li><b>${s.weekendDuty}</b> מהן בשישי־שבת 😴</li>` : ''}
      </ul>
      <p class="lead strong">החודש העמוס: ${ctx.MONTHS[s.busiestMonth]} (${s.dutyByMonth[s.busiestMonth]})</p>
      <p class="lead dim">היום הקבוע ${yours}: יום ${ctx.DAYS[s.favDow]}</p>` : '<p class="lead">שנה בלי תורנות אחת. איך עושים את זה?! 🤯</p>'}` });

    out.push({ theme: 'pink', html: s.holidayDuty.length ? `
      <div class="emo">🕯️</div>
      <p class="kicker">חגים במחלקה</p>
      <h1 class="title">כשכולם חגגו, ${ctx.mine ? 'היית' : `${e(s.who)} היה/תה`} בתורנות ב־</h1>
      <ul class="pills">${s.holidayDuty.map((h) => `<li>${e(h)}</li>`).join('')}</ul>
      <p class="lead">${treat(s.holidayDuty)}</p>` : `
      <div class="emo">🎉</div>
      <p class="kicker">חגים במחלקה</p>
      <h1 class="title">אף תורנות בחג השנה</h1>
      <p class="lead">מישהו שם למעלה אוהב אותך 🙏</p>` });

    if (s.topMates.length) {
      out.push({ theme: 'teal', html: `
        <div class="emo">🤝</div>
        <p class="kicker">השותפים ${yours} לצוות</p>
        <ol class="rank">${s.topMates.map(([n, c], i) => `<li><span class="n">${i + 1}</span><b>${name(n)}</b><em>${c} ימים יחד</em></li>`).join('')}</ol>
        ${s.topDutyMate ? `<p class="lead">ובלילות: הכי הרבה תורנויות עם <b>${name(s.topDutyMate[0])}</b> (${s.topDutyMate[1]}) 🌙</p>` : ''}` });
    }

    if (s.topPlaces.length || s.students || s.postcall) {
      out.push({ theme: 'violet', html: `
        <div class="emo float">🧭</div>
        <p class="kicker">לא רק בסבב</p>
        ${s.topPlaces.length ? `<h1 class="title">איפה עוד ${ctx.mine ? 'היית' : 'היה/תה'}</h1>
        <ul class="facts">${s.topPlaces.map(([p, c]) => `<li><b>${c}</b> ימים: ${e(p)}</li>`).join('')}</ul>` : ''}
        ${s.students ? `<p class="lead strong">🎓 ${s.students} ימים עם סטודנטים</p>` : ''}
        ${s.postcall ? `<p class="lead">☕ ${s.postcall} בקרים של אחרי תורנות</p>` : ''}` });
    }

    out.push({ theme: 'sun', html: s.vacation ? `
      <div class="emo float">🏖️</div>
      <p class="kicker">חופש</p>
      <div class="huge">${num(s.vacation)}</div>
      <p class="lead">ימי חופש. מגיע, ועוד איך.</p>
      ${s.vacRun && s.vacRun.len > 1 ? `<p class="lead strong">החופשה הארוכה: ${ctx.fmtRange(s.vacRun.start, s.vacRun.end)} ✈️</p>` : ''}
      ${s.streak && s.streak.len >= 5 ? `<p class="lead dim">ולעומת זאת: ${s.streak.len} ימי עבודה ברצף (${ctx.fmtRange(s.streak.start, s.streak.end)}) 💪</p>` : ''}` : `
      <div class="emo">😳</div>
      <p class="kicker">חופש</p>
      <div class="huge">0</div>
      <p class="lead">אף יום חופש בסידור?! הגיע הזמן לבקש.</p>` });

    const p = s.persona;
    const share = [
      `🏥 השנה של ${s.who} בפנימית ד׳ אימפריה · ${s.year}`,
      `📅 ${s.work} ימי עבודה (💙 ${s.blue} · 🧡 ${s.orange})`,
      `🌙 ${s.dutyTotal} תורנויות וכוננויות${s.weekendDuty ? `, ${s.weekendDuty} בסופ״ש` : ''}`,
      s.students ? `🎓 ${s.students} ימים עם סטודנטים` : '',
      `🌴 ${s.vacation} ימי חופש`,
      `🏆 התואר: ${p.title}`,
    ].filter(Boolean).join('\n');
    out.push({ theme: 'ink', html: `
      <p class="kicker">התואר ${yours} לשנת ${s.year}</p>
      <div class="emo big">${p.emoji}</div>
      <h1 class="title xl">${e(p.title)}</h1>
      <p class="lead">${e(p.why)}</p>
      <div class="recap">
        <div><b>${s.work}</b><span>ימי עבודה</span></div>
        <div><b>${s.dutyTotal}</b><span>תורנויות</span></div>
        <div><b>${s.vacation}</b><span>ימי חופש</span></div>
        <div><b>${s.students}</b><span>ימי סטודנטים</span></div>
      </div>
      <button type="button" class="share" data-act="review-share" data-text="${e(share)}">שיתוף בוואטסאפ</button>
      <p class="lead dim small">תודה על שנה שלמה 💙🧡</p>` });
    out.share = share; // the same summary is offered from every slide
    return out;
  }

  return { stats, slides, persona };
});
