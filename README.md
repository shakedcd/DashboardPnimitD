# סידור פנימית ד׳

A small phone app (installable web app) that shows the ward rota from the department's Google Sheet.

- **יום**: who is on each side today, tomorrow or any date, plus on-call doctors and notes.
- **שבוע**: the whole week at a glance.
- **אישי**: one person's week or month, with team days, on-calls, vacation days and student days.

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
- `tests/parse.test.js`: run with `node tests/parse.test.js`.

## Publishing

Serve the folder from any static host. With GitHub Pages: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
