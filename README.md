# סידור פנימית ד׳ אימפריה · ward rota app

A phone app for the doctors of a hospital ward. It reads the ward's rota from the Google Sheet the ward already
keeps, and shows each doctor their own schedule and the whole ward's day. It installs to the home screen like an
app and also opens without a connection. The screens are in Hebrew, right to left.

There is no server and no build step: the whole thing is a folder of static files (HTML, CSS, plain JavaScript)
that a browser runs as they are.

## Try it

**Demo, with an invented ward:** <https://shakedcd.github.io/DashboardPnimitD/?demo>

Nobody in the demo is a real person. The rota is made up on your own device by `demo.js`, in the same grid layout
as the real sheet, and then goes through exactly the same code as a real rota. Nothing is read from Google and
nothing is sent anywhere. A purple ribbon on every screen says so.

Things to try: pick a name (the arrow opens the list), watch the year in review that opens, step through the days
with the arrows on the top card, open "המחלקה" for the whole ward, switch between week and month, tap a doctor's
name to see their schedule. In the settings (the gear) there are three demo buttons: show the demo sheet itself,
start the demo again, and leave it.

Without `?demo` the app asks for a link to a real rota sheet.

## Run it yourself

You need the files and any static web server. With Python installed:

```bash
git clone https://github.com/shakedcd/DashboardPnimitD.git
```

```bash
cd DashboardPnimitD
```

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/?demo>. Without git: "Code → Download ZIP" on GitHub, unzip, and run the last
command inside the folder. The demo also opens with no server at all: open `index.html` from the disk in a browser
and add `?demo` to the end of the address. Installing to the home screen and the offline copy need a real web
address (https), as on GitHub Pages.

The tests need only Node.js, with nothing to install:

```bash
node tests/parse.test.js
```

```bash
node tests/demo.test.js
```

## What the app shows

| Screen | Hebrew name | What is on it |
| --- | --- | --- |
| My schedule | הסידור שלי | Today's status on top (arrows step to tomorrow and back), who is in the ward today, my next on-call and next vacation, then my week or month with counters: working days, on-calls, vacation days, student days. A week can be sent to WhatsApp as text. |
| The ward | המחלקה | Any day, chosen from a week strip or a month calendar: both teams, the on-call doctors, who is away, remarks. In month view also the list of on-calls for the whole month. |
| Another doctor | חיפוש | Search a name and see that doctor's schedule without changing who "I" am. |
| Year in review | סיכום שנה | A tap-through story per doctor: working days, on-calls, holidays worked, most frequent teammates, vacations, and a title. Opens once when a name is first chosen. |
| Extras | | A short tour video, a one-time rating survey, a notice when my own days were edited in the sheet, Israeli holidays and rest days. |

## How it works

```
Google Sheet (one tab per month)
      │  read in the browser, one request per month
      ▼
parse.js      grid of cells  →  days  →  people and remarks
      │
      ▼
app.js        screens, navigation, what the phone remembers
review.js     the year-in-review numbers and story
holidays.js   holidays from the Hebrew calendar
sw.js         offline copy of the app itself
```

### 1. Reading the sheet

The sheet is shared as "anyone with the link can view". The app never needs a password or a Google sign-in.
For each month it asks Google's chart endpoint for one tab:

```
https://docs.google.com/spreadsheets/d/<sheet id>/gviz/tq?tqx=out:json;responseHandler:<name>&headers=0&sheet=<tab name>
```

A page on another website is not allowed to read that address with an ordinary request, so the app loads it as a
script that calls a function with the data (the JSONP technique; `jsonpOnce` in `app.js`). Tabs must be named with
the Hebrew month and the year, for example `דצמבר 2026`. At most four months are requested at a time, a failed
request is tried once more, and each kind of failure gets its own message (sheet not shared, sheet not found,
no connection, slow connection).

The sheet id comes from the address (`?sheet=<id>`) or from a link pasted on first launch, and is remembered on
the phone. It is not stored in this repository.

### 2. The layout of a month tab

A header row names the columns: date, day (`יום`), blue team (`צד כחול`), orange team (`צד כתום`), ward on-call
(`תורן מחלקה`), emergency-room on-call (`תורן מיון`), senior on call (`כונן`), remarks (`הערות`). Under it every
day takes a block of rows (six for a working day, fewer for a rest day). The first row of a block has the date,
the teams and the first on-call doctor; the rows below continue the on-call list and the remarks.

To see a tab exactly as the app receives it, open the demo, then settings → "הצגת גיליון ההדגמה"
(`demo-sheet.html`).

### 3. From cells to days (`parse.js`)

`parseMonth` finds the header row by its words, not by position, so columns may move. Then it reads in two passes:

1. Every row that carries a date opens a day. A date is either a real date cell or typed text such as
   `15/01/2026`; the year is taken from the tab name, so a typo in the year does no harm.
2. Each day collects the rows of its block. One quirk of the real sheet needs a rule of its own: in the block of
   the 31st the date is written two rows below the top of the block (one row in January). Read naively, the 31st's
   on-call doctors land on the 30th. The parser recognises a block that starts above its date by a second "כונן"
   (or a second group of ward on-calls) appearing right above a date, after the previous day's on-call rows ended.

Only days that belong to the requested month are kept, which also protects against Google answering with a
different tab.

### 4. From text to people

Nobody types a staff list into the app. `buildRoster` learns it from the sheet: every name that appears at least
three times in the team and on-call columns (or alone before a dash in the remarks) is a doctor. On top of that:

- `members` splits a cell such as `מור (עד 13:30), יותם` into names and their notes, and skips words that are not
  names (`עד`, `חופש`, …).
- Spellings that differ by an inner `י` or `ו` are one person; `ורותם` after another name is "and רותם"; two names
  typed without a space are split when both are known.
- In the "כונן" column only, a short list in `BACKUP_PEOPLE` maps the several ways the sheet writes two seniors
  to one name each.
- `dayItems` cuts the remarks at commas, reads who each one is about (the part before the dash) and what kind it
  is by its words: vacation (`חופש`), sick leave (`מחלה`), reserve duty (`מילואים`), students (`סטודנט`),
  post-call (`א.ת.`), or other.
- `personDay` puts together everything known about one doctor on one day: team, teammates, on-calls, remarks.
  A post-call morning counts as a working day even though the doctor is on neither team.

### 5. What the phone remembers

Everything is kept in the browser's `localStorage` on that phone only, under keys that start with `rota:`:
the sheet id, the chosen name, the last copy of each month (so the app opens offline), a few display choices,
and whether the tour and the survey were already shown.

Two kinds of change are noticed, both per phone:

- **My days changed.** For the chosen name the app keeps a short signature of each coming day. When a later
  reading gives a different one, a banner lists the days that changed and what they were.
- **The sheet was edited.** Google's answer carries a signature of the tab's content. A new signature means the
  tab was edited since this phone last read it. A reader of a link-shared sheet cannot learn the real edit time,
  so the time shown is when this phone noticed.

### 6. Home screen and offline (`sw.js`, `manifest.webmanifest`)

The service worker keeps a copy of the app's own files. It always asks the network first, so an update arrives
the next time or two the app is opened, and falls back to the copy when there is no connection. The rota itself
is the copy in `localStorage`. Each release raises `VERSION` in `app.js` and `CACHE` in `sw.js` together.

### 7. What leaves the phone

Only two things: the requests to Google for the sheet, and the answers of the rating survey, which go to a
Google Form whose owner alone can read them. Sharing to WhatsApp only opens WhatsApp with the text ready; the
person sends it. There are no analytics. (`extras/usage-log.gs` is an optional usage
log that is switched off: `USAGE_URL` in `app.js` is empty.)

## The demo ward (`demo.js`)

`RotaDemo.table('2026-12')` returns one month tab in the same shape as Google's answer, and `app.js` uses it in
place of the network when the address has `?demo`. The ward has 5 seniors and 12 residents, all invented.

- **Rules.** Two residents are on call in the ward on working days and one on rest days, another covers the
  emergency room four days a week, one senior is on call each day and keeps the whole weekend. Nobody is on call
  two days running; the morning after an on-call is written as `א.ת.` and that doctor is on no team. On-calls go
  to whoever waited longest, with a little chance mixed in.
- **Teams.** About half of each team changes sides every two months; a team left much shorter than the other borrows a
  resident for the day.
- **Life.** Vacations, sick days, army reserve duty, a conference, a month in another department, a weekly
  clinic for each senior, and students to teach during the academic year. Rest days follow the real Hebrew
  calendar.
- **Same every time.** There is no random seed to store: each choice is a fixed function of its date and name,
  and the days are always built in order from 1 December 2024. Any device, asked for any month in any order,
  gets the same rota. Tabs exist from January 2025 until three months after the current one, the way a real rota
  is written only a little ahead.
- **Quirks on purpose.** The demo sheet repeats the oddities of the real one, because reading them is part of
  the app: the displaced date of the 31st, January's tab with the two team columns swapped and its dates typed
  as text, shorter blocks on rest days, stray spaces in the header.
- **Kept apart.** The demo stores what it remembers under `demo:` keys, so trying it on a phone that holds a
  real rota changes nothing there. The survey can be filled in but is not sent.

`RotaDemo.day('2026-12-19')` returns the schedule as it was planned, before it was written into the grid.
`tests/demo.test.js` compares the two for three whole years: whatever was planned must be what the parser reads.

### Running the real path on a sheet of your own

To see the app read from Google rather than from `demo.js`: open `demo-sheet.html`, press the copy button, paste
into cell A1 of a new Google Sheet whose tab is named like the month (for example `דצמבר 2026`), share the sheet
as "anyone with the link: viewer", then open the app without `?demo` and paste the sheet's link. The pasted text
was checked only in a test that imitates Google's answer, not against Google itself.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.css` | The page and its styles (light and dark). |
| `app.js` | Screens, navigation, loading and caching, change notices, settings, survey, demo switch. |
| `parse.js` | The sheet grid → days → people and remarks. No screen code; also runs in Node. |
| `review.js` | Year-in-review numbers (`stats`) and story cards (`slides`). |
| `holidays.js` | Israeli holidays and rest days, computed on the device from the Hebrew calendar. |
| `demo.js`, `demo-sheet.html` | The invented ward, and a page that shows its sheet. |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home-screen install and offline support. |
| `media/` | The tour video and its poster image. |
| `tests/` | `parse.test.js` (parser, with made-up names) and `demo.test.js` (the demo ward against the parser). |
| `extras/usage-log.gs` | The optional usage log, not in use. |

## Known limits

- The parser is written for this ward's sheet. Another ward's layout would need changes in `parseMonth`.
- A remark that lists several names before one label with commas, such as `א, ב, ג - א.ת.`, is credited only to
  the last name. Written with "and" (`א וב - א.ת.`) or one name per remark, everyone is credited.
- Names come from the sheet. A doctor who appears fewer than three times is not offered in the list (the name can
  still be typed), and two doctors written with the same single name cannot be told apart.
- The list of seniors (bold names, fixed titles) is written in `app.js` and `review.js`, not read from the sheet.
- "The sheet was edited" is noticed per phone, on its next reading; it is not a shared edit history.
- Holidays rely on the browser's Hebrew calendar. Without it the app still works, with Fridays and Saturdays as
  the only rest days.
- The tour video was recorded on an earlier version, so a few screens in it look different now.

## A few Hebrew words

| Hebrew | Meaning |
| --- | --- |
| צד כחול, צד כתום | The blue team and the orange team: the two halves of the ward. |
| תורן מחלקה, תורן מיון | The doctor on call for the ward, and for the emergency room. |
| כונן | The senior doctor on call. |
| א.ת. (אחרי תורנות) | Post-call: the morning after an on-call. Counts as a working day. |
| חופש, מחלה, מילואים | Vacation, sick leave, army reserve duty. |
| סטודנטים | Teaching medical students that day. |
| שבתון | Rest day: Friday, Saturday or a holiday. |
| הערות | The remarks column of the sheet. |

## Publishing

Serve the folder from any static host. With GitHub Pages: Settings → Pages → Deploy from a branch → `main`,
`/ (root)`. No rota data and no sheet link are stored in this repository.
