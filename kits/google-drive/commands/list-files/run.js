// Lists the files in one of Drive's own views. Only scrolls the list: no file is opened and nothing is changed.
const LIMIT = Math.max(1, Math.min(Number(kit.inputs.limit) || 100, 500));
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const isShown = (element) => element.getClientRects().length > 0;

// One file: a tile in Drive's grid layout, a table row in its list layout. Parts inside repeat the same id.
function shownFiles() {
  return Array.from(document.querySelectorAll('[role="main"] [role="gridcell"][data-id], [role="main"] [role="row"][data-id]'))
    .filter((element) => isShown(element) && !element.parentElement.closest("[data-id]"));
}

// The page says each file's name and type together ("Budget Google Sheets"), and the name alone.
function nameAndType(file) {
  // In the list layout the other columns have labels of their own: look only at the name's cell.
  const element = Array.from(file.querySelectorAll("td")).find((cell) => cell.querySelector("[data-id]")) || file;
  const labels = [element, ...element.querySelectorAll("[aria-label], [data-tooltip]")]
    .flatMap((part) => [part.getAttribute("data-tooltip"), part.getAttribute("aria-label")]).map(clean).filter(Boolean);
  const texts = Array.from(element.querySelectorAll("div, span, strong"))
    .filter((part) => !part.children.length && !part.closest('[role="tooltip"], [role="img"]')).map((part) => clean(part.textContent)).filter(Boolean);
  let best = null;
  for (const name of texts) {
    for (const label of labels) {
      if (label.length > name.length && label.startsWith(name + " ") && (!best || name.length > best.name.length)) {
        best = { name, type: label.slice(name.length).trim() };
      }
    }
  }
  if (!best) return { name: texts[0] || "", type: "" };
  best.type = best.type.replace(/\s+More info \(.*$/, "");
  // Marks beside the name ("Shared", "In shared drive", "Follow up") are read out after the type: take them off.
  best.type = best.type.replace(/^(Google (?:Docs|Sheets|Slides|Forms|Drawings|Sites|Colab|My Maps|Vids|Apps Script)) .*$/, "$1");
  const marks = Array.from(element.querySelectorAll('[aria-label], [data-tooltip], [role="img"]'))
    .flatMap((part) => [part.getAttribute("aria-label"), part.getAttribute("data-tooltip"), part.children.length ? "" : part.textContent])
    .map(clean).filter((text) => text && !text.startsWith(best.name) && text !== best.type);
  for (let changed = true; changed;) {
    const mark = marks.find((text) => best.type.endsWith(" " + text));
    changed = Boolean(mark);
    if (mark) best.type = best.type.slice(0, -mark.length).trim();
  }
  return best;
}

function columnNames() {
  const names = new Map();
  for (const header of document.querySelectorAll('[role="main"] th[data-column-field]')) {
    if (!isShown(header) || header.querySelector('[role="menu"], button[aria-label]')) continue;
    const name = clean(header.innerText);
    if (name) names.set(header.getAttribute("data-column-field"), name);
  }
  return names;
}

function linkFor(id, type) {
  if (/folder/i.test(type) && !/^shortcut/i.test(type)) return "https://drive.google.com/drive/folders/" + id;
  if (/^Google Docs$/.test(type)) return "https://docs.google.com/document/d/" + id + "/edit";
  if (/^Google Sheets$/.test(type)) return "https://docs.google.com/spreadsheets/d/" + id + "/edit";
  if (/^Google Slides$/.test(type)) return "https://docs.google.com/presentation/d/" + id + "/edit";
  return "https://drive.google.com/open?id=" + id;
}

function readFile(element, columns) {
  const id = element.getAttribute("data-id");
  const { name, type } = nameAndType(element);
  const file = { id, name, type, link: linkFor(id, type) };
  if (element.matches('[role="row"]')) {
    file.details = {};
    for (const cell of element.querySelectorAll("td[data-column-field]")) {
      const column = columns.get(cell.getAttribute("data-column-field"));
      if (!column || cell.contains(element.querySelector("[data-id]"))) continue;
      const labelled = cell.querySelector("[data-tooltip]");
      const value = clean(labelled ? labelled.getAttribute("data-tooltip") : cell.innerText);
      if (value) file.details[column] = value;
    }
  }
  return file;
}

const mainText = () => clean(Array.from(document.querySelectorAll('[role="main"]')).filter(isShown).map((main) => main.innerText).join(" "));

// Files, or Drive's own words for an empty or unavailable place. Empty is believed only once it has stayed that way.
if (/accounts\.google\.com$|\/ServiceLogin/.test(location.hostname + location.pathname)) throw new Error("Sign in to Google first.");
let emptySince = 0;
let emptyText = "";
const loadDeadline = Date.now() + 30000;
while (!shownFiles().length) {
  if (Date.now() > loadDeadline || kit.timeLeft() < 4000) throw new Error("Drive's file list didn't load: reload the page and run again.");
  const text = mainText();
  if (text && text === emptyText) {
    if (Date.now() - emptySince > 5000) break;
  } else {
    emptyText = text;
    emptySince = Date.now();
  }
  await kit.sleep(200);
}

if (!shownFiles().length && !/Google Drive/.test(document.title)) {
  throw new Error("Drive couldn't open that: check the id, and that this account has access. Google says: " + emptyText.slice(0, 200));
}

const files = new Map();
function collect() {
  const columns = columnNames();
  for (const element of shownFiles()) {
    const id = element.getAttribute("data-id");
    if (!files.has(id) || !files.get(id).name) files.set(id, readFile(element, columns));
  }
}
function listScroller() {
  let element = shownFiles()[0];
  while (element && element !== document.body) {
    if (element.scrollHeight > element.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(element).overflowY)) return element;
    element = element.parentElement;
  }
  return null;
}
await kit.sleep(500);
collect();
// Drive adds about 50 files each time the end comes near, and keeps a loading circle there even when there is
// nothing more. The end is real once nothing has been added for a while.
let reachedEnd = files.size === 0;
let quietSince = Date.now();
while (files.size && files.size < LIMIT + 1 && kit.timeLeft() > 5000) {
  const scroller = listScroller();
  const before = files.size;
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
  await kit.sleep(300);
  collect();
  if (files.size !== before) quietSince = Date.now();
  else if (Date.now() - quietSince > 6000) { reachedEnd = true; break; }
  // A small step back and forth makes Drive notice the end again.
  if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight * 2);
  await kit.sleep(150);
}

const all = Array.from(files.values());
const grid = Boolean(shownFiles()[0] && !shownFiles()[0].matches('[role="row"]'));
const result = { count: 0, files: all.slice(0, LIMIT) };
const notes = [];
if (!all.length) notes.push("no files; Drive says: " + emptyText.slice(0, 200));
if (all.length > LIMIT) notes.push("only the first " + LIMIT + " files are included; there are more");
else if (all.length && !reachedEnd) notes.push("the list may be incomplete: stopped before its end");
if (grid) notes.push("Drive is in its grid layout, which shows only names and types: owner, dates and sizes appear when the user switches to the list layout");
let cutToFit = false;
const addNote = () => {
  result.count = result.files.length;
  result.note = [...notes, ...(cutToFit ? ["cut to fit the 64,000-character limit: later files were left out"] : [])].join("; ");
  if (!result.note) delete result.note;
};
addNote();
while (JSON.stringify(result).length > 63500 && result.files.length > 1) {
  result.files.pop();
  cutToFit = true;
  addNote();
}
return result;
