/**
 * Usage log for the ward rota app.
 * Paste into Extensions > Apps Script of a NEW, private Google Sheet, then Deploy > New deployment > Web app
 * (Execute as: Me, Who has access: Anyone). The app can only add rows; nothing here ever returns the sheet's content.
 */
function doPost(e) {
  var d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) {}
  // Short plain text only, and never a formula.
  function clean(v, n) { v = String(v == null ? '' : v).slice(0, n || 40); return /^[=+\-@]/.test(v) ? "'" + v : v; }
  var book = SpreadsheetApp.getActiveSpreadsheet();
  if (d.event === 'משוב') {
    // Survey answers go to their own tab.
    var fb = book.getSheetByName('משוב') || book.insertSheet('משוב');
    if (fb.getLastRow() === 0) fb.appendRow(['זמן', 'שם', 'כוכבים', 'הכי שימושי', 'מה לשפר', 'מכשיר', 'גרסה']);
    fb.appendRow([new Date(), clean(d.name), Number(d.stars) || '', clean(d.useful, 200), clean(d.text, 600), clean(d.device), clean(d.v)]);
    return ContentService.createTextOutput('ok');
  }
  var sheet = book.getSheets()[0];
  if (sheet.getLastRow() === 0) sheet.appendRow(['זמן', 'שם', 'אירוע', 'מכשיר', 'מותקן', 'גרסה']);
  sheet.appendRow([new Date(), clean(d.name), clean(d.event), clean(d.device), d.installed ? 'כן' : 'לא', clean(d.v)]);
  return ContentService.createTextOutput('ok');
}
