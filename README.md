# סידור פנימית ד׳ אימפריה

A small phone app (installable web app) that shows the ward rota from the department's Google Sheet.

- **הסידור שלי**: the screen the app opens on. Today's status, who is in the ward today, the next on-call and the
  next vacation, then one person's week or month with team days, on-calls, vacation days and student days.
- **המחלקה**: the whole ward for any day. The day is picked from a week strip or a month calendar, and its teams,
  on-call doctors, absences and notes are shown below.
- **סיכום שנה**: a year-in-review story per person, which can be shared to WhatsApp.
- **סרטון הדרכה**: a short narrated tour (`media/tour-en.mp4`), recorded with fictional names.

## How it works

The app is plain HTML, CSS and JavaScript with no build step. It reads the sheet live in the browser, one tab per month
(tabs must be named like `דצמבר 2026`), and keeps the last copy on the phone so it also opens offline.

No rota data and no sheet link are stored in this repository. Each person opens the app once with a link that
contains the sheet id (`…/?sheet=SHEET_ID`) or pastes the sheet link on first launch. The sheet must be shared as
"anyone with the link can view".

## Files

- `index.html`, `app.css`, `app.js`: the screens.
- `parse.js`: turns the sheet grid into days, people and notes.
- `holidays.js`: Israeli holidays and rest days, computed from the Hebrew calendar on the phone.
- `review.js`: the year-in-review story for one person.
- `sw.js`, `manifest.webmanifest`, `icons/`: home-screen install and offline support.
- `media/`: the guided tour video and its poster image.
- `tests/parse.test.js`: run with `node tests/parse.test.js`.

## Publishing

Serve the folder from any static host. With GitHub Pages: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
