// Reads one sheet of a Google Sheets file through Google's own plain page for it. Nothing is edited.
const WANTED = String(kit.inputs.sheet || "").trim();
const FROM = Math.max(1, Number(kit.inputs["start-row"]) || 1);
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 200, 1000));
const clean = (text) => String(text || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();

if (/accounts\.google\.com$/.test(location.hostname)) throw new Error("Sign in to Google first.");
const tabs = () => Array.from(document.querySelectorAll(".switcherTable .switcherItem, .switcherTable .switcherItemActive"));
const frame = () => document.querySelector("#sheets-viewport iframe, iframe#pageswitcher-content");
const deadline = Date.now() + 20000;
while (!(tabs().length && frame()) && Date.now() < deadline) await kit.sleep(200);
if (!tabs().length || !frame()) {
  throw new Error("That spreadsheet didn't open. Google says: " + clean(document.body.innerText).replace(/\s+/g, " ").slice(0, 200));
}

// Google marks files whose owner has turned off copying and downloading: leave those to be read by hand.
if (document.querySelector('[class*="docsshared-no-select"]')) {
  throw new Error("The owner of this file has turned off copying and downloading, so this command doesn't read it. Open it in Google to read it yourself.");
}
const names = tabs().map((tab) => clean(tab.textContent));
let index = tabs().findIndex((tab) => tab.classList.contains("switcherItemActive"));
let earlier = null;
if (WANTED) {
  let wanted = names.indexOf(WANTED);
  if (wanted < 0) wanted = names.findIndex((name) => name.toLowerCase() === WANTED.toLowerCase());
  if (wanted < 0) throw new Error("There is no sheet called \"" + WANTED + "\". The sheets are: " + names.join(", "));
  if (wanted !== index) {
    earlier = frame().contentDocument;
    tabs()[wanted].click();
    index = wanted;
  }
}
// The sheet itself is a page inside the page: wait for the right one, then until its rows stop arriving.
let sheet = null;
let rowCount = -1;
for (let same = 0; same < 4;) {
  if (kit.timeLeft() < 4000) throw new Error("The sheet didn't finish loading. Run again.");
  await kit.sleep(250);
  const page = frame() ? frame().contentDocument : null;
  const table = page && page !== earlier && page.readyState === "complete" && tabs()[index].classList.contains("switcherItemActive")
    ? page.querySelector("table.waffle") : null;
  same = table && table.rows.length === rowCount ? same + 1 : 0;
  rowCount = table ? table.rows.length : -1;
  sheet = table;
}

// Rows of cells, with merged cells kept in place: the text is in the first cell, the ones it covers are empty.
const rows = [];
const covered = new Map();
let columns = 0;
let lastRow = 0;
for (const row of Array.from(sheet.tBodies).flatMap((body) => Array.from(body.rows))) {
  const heading = row.querySelector("th");
  const number = heading ? Number(clean(heading.textContent)) : 0;
  if (!number) continue; // the line under frozen rows
  const cells = [];
  const skipCovered = () => { while (covered.get(cells.length) > 0) { covered.set(cells.length, covered.get(cells.length) - 1); cells.push(""); } };
  for (const cell of row.querySelectorAll("td")) {
    if (cell.classList.contains("freezebar-cell")) continue;
    skipCovered();
    const checkbox = cell.querySelector('use[href*="heckbox"], use[*|href*="heckbox"], input[type="checkbox"]');
    const text = clean(cell.innerText || cell.textContent);
    const first = cells.length;
    for (let i = 0; i < (cell.colSpan || 1); i += 1) {
      if (cell.rowSpan > 1) covered.set(first + i, cell.rowSpan - 1);
      cells.push(i ? "" : text || (checkbox ? (/unchecked/i.test(checkbox.outerHTML) ? "FALSE" : "TRUE") : ""));
    }
  }
  skipCovered();
  while (cells.length && !cells[cells.length - 1]) cells.pop();
  if (!cells.length) continue;
  columns = Math.max(columns, cells.length);
  lastRow = number;
  rows.push({ row: number, cells });
}

const from = rows.filter((row) => row.row >= FROM);
const result = { title: clean(document.title.replace(/ - Google (Drive|Sheets).*$/, "")), sheet: names[index], sheets: names, columns, lastRow, count: 0, rows: from.slice(0, LIMIT) };
const finish = () => {
  result.count = result.rows.length;
  const next = from[result.rows.length];
  if (next) result.nextRow = next.row; else delete result.nextRow;
};
finish();
while (JSON.stringify(result).length > 63500 && result.rows.length > 1) {
  result.rows.length = Math.max(1, Math.floor(result.rows.length * 0.9));
  finish();
}
if (!rows.length) result.note = "this sheet is empty";
else if (!from.length) result.note = "start-row is past the last filled row, " + lastRow;
return result;
