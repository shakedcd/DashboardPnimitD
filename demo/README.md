# RotaLayer demo

A phone web app for a hospital ward's rota, with an area where **AI schedules next month's on-calls**.
Everything here runs on an invented ward: 5 senior doctors and 12 residents, all fictional.

Open it: `https://shakedcd.github.io/DashboardPnimitD/demo/`
Straight to the scheduling area, in English: `https://shakedcd.github.io/DashboardPnimitD/demo/?lang=en#plan`

This folder is self-contained. It shares no code, no data and no storage with any other app on the same site.

## What is real and what is simulated

| Real | Simulated |
| --- | --- |
| The app's code: the parser that reads a ward's Google Sheet, the three screens, the scheduling engine | The ward, its doctors and its rota (`demo.js` writes them on the device) |
| The sheet layout, including its quirks (see `demo.js`, "the sheet") | The requests of the other residents, and their answers to a reminder |
| The scheduling run: it happens on your device, on the rules and requests you see | Publishing: the new month is kept on your device, not written to a shared sheet |

Nothing is read from the network and nothing is sent anywhere. There is no server and no API key.

## Try the scheduling area

1. Open the **AI scheduling** tab. The board shows that 9 of 12 residents have sent requests (75%).
2. Under **My requests**, step in as a resident, mark days ("cannot", "rather not", "would like"), and send.
3. Back on the board, send a reminder. The remaining answers come in and the bar reaches 100%.
4. Change a rule if you like, then press **Schedule**. Look at the result: on-calls filled, broken rules (always 0), wishes kept, the share per resident, and every day of the month.
5. Set a rule too tight (for example 5 on-calls a month). The engine leaves on-calls open and says what stood in the way, instead of breaking a rule.
6. **Publish**. The month now shows in the other two tabs like any month of the sheet. **Copy as a tab** gives the same month as text to paste into Google Sheets.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `app.css` | The page and its styles |
| `app.js` | The three screens' shell: "my rota", "ward", settings, loading and caching months |
| `parse.js` | Reads one month tab of the sheet into days (teams, on-calls, remarks). No screen code |
| `holidays.js` | Israeli holidays and rest days from the Hebrew calendar |
| `review.js` | "Year in review" numbers and story cards |
| `demo.js` | The invented ward: its rota in the sheet's layout, leave, and the residents' requests |
| `schedule.js` | **The scheduling engine** (see below). No screen code, no network |
| `plan.js` | The scheduling area's screens: requests, progress, rules, result, publishing |
| `demo-sheet.html` | Shows a month tab of the invented sheet as a table |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and "add to home screen" |
| `tests/` | Tests for the parser, the invented ward and the engine |

## How the engine schedules (`schedule.js`)

**Input:** the days of the month and the on-calls each needs, the residents, approved leave, each resident's requests, the past twelve months (read from the sheet), and the rules.

**Hard rules** are never broken:

- no on-call during leave or on a "cannot" day
- at most N on-calls per resident in the month (default 7)
- at most N on Fridays, Saturdays and holidays (default 2)
- at least N free days between two on-calls (default 2)
- at most N working days in a row (default 6); the day after an on-call counts as rest
- no on-call on the day before a leave starts (can be switched off)

**Soft goals** are weighed against each other: an even share of on-calls, of rest-day on-calls and of emergency-room on-calls (in proportion to the days a resident is available), fewer on-calls for those who did more in the past year, "rather not" days, "would like" days, and space between on-calls.

**Search:** a first draft fills the hardest days first. Then simulated annealing tries 60,000 changes (move an on-call to another resident, swap two, or move one into an open slot), undoing any change that breaks a hard rule. A last pass takes every single change that still helps. This runs three times from different drafts and the best month wins. A seed drives the search, so the same input always gives the same schedule.

**Second check:** `check()` reads the finished schedule against every rule again, written separately from the search. The result screen shows its count.

**When the rules cannot hold the month:** the on-call stays open, and the report says for every resident which rule stood in the way. The search also chooses which on-calls stay open: a second ward on-call goes first, so that no day is left with nobody on the ward or in the emergency room while that can be avoided.

This is constraint-search AI. It is not a language model: it cannot invent a name or a date, and a hard rule cannot be talked around.

## Run it yourself

It is a static site. From the repository root:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/demo/`.

Tests need Node.js only, no packages:

```bash
node tests/parse.test.js
```

```bash
node tests/demo.test.js
```

```bash
node tests/schedule.test.js
```

## A Google Sheet of your own

Add `?own` to the address (or: Settings, "הרצה על גיליון Google משלי") and paste a link to a sheet built like the demo sheet: one tab per month, named like `ינואר 2027`. `demo-sheet.html` shows the layout and can copy a month to paste. The sheet must be shared as "anyone with the link: viewer". The scheduling area stays with the invented ward.

## Address options

- `?lang=en` or `?lang=he`: language of the scheduling area (the rota screens are in Hebrew, the language of the sheet)
- `#plan`: open on the scheduling area
- Settings, "התחלת ההדגמה מחדש": clear everything the demo kept on this device
