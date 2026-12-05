/**
 * Usage log for the ward rota app.
 * Paste into Extensions > Apps Script of a NEW, private Google Sheet, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). The app can only add rows; nothing here ever returns the sheet's content.
 */
function doPost(e) {
  var d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) {}
  // Short plain text only, and never a formula.
  function clean(v) { v = String(v == null ? '' : v).slice(0, 40); return /^[=+\-@]/.test(v) ? "'" + v : v; }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sheet.getLastRow() === 0) sheet.appendRow(['זמן', 'שם', 'אירוע', 'מכשיר', 'מותקן', 'גרסה']);
  sheet.appendRow([new Date(), clean(d.name), clean(d.event), clean(d.device), d.installed ? 'כן' : 'לא', clean(d.v)]);
  return ContentService.createTextOutput('ok');
}
