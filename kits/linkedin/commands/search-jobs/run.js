// Lists one page of LinkedIn's job search. Opens no job, saves nothing and applies to nothing.
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const isShown = (element) => element.getClientRects().length > 0;
// LinkedIn asks for a sign-in or a security check on pages of their own: stop there, that is the user's to do.
function stopIfBlocked() {
  if (/^\/(login|uas|authwall|checkpoint)/.test(location.pathname)) {
    throw new Error("LinkedIn wants a sign-in or a security check: do that yourself in the browser, then run again.");
  }
}
stopIfBlocked();
const PREFIX = "job-card-component-ref-";
const START = Math.max(0, Number(kit.inputs.start) || 0);
const main = () => document.querySelector("main");
function cards() {
  const found = new Map();
  for (const card of document.querySelectorAll('main [componentkey^="' + PREFIX + '"]')) {
    const id = card.getAttribute("componentkey").slice(PREFIX.length);
    if (/^\d+$/.test(id) && isShown(card) && !found.has(id)) found.set(id, card);
  }
  return found;
}

// Wait until the cards are there and have stopped changing. No results is believed only after a longer wait.
let state = "";
let since = Date.now();
for (;;) {
  stopIfBlocked();
  const found = cards();
  const now = found.size + "|" + Array.from(found.values()).map((card) => card.innerText.length).join(",") + (found.size ? "" : clean(main() ? main().innerText : "").length);
  if (now !== state) { state = now; since = Date.now(); }
  if (main() && Date.now() - since > (found.size ? 1500 : 8000)) break;
  if (kit.timeLeft() < 5000) throw new Error("LinkedIn's results didn't finish loading. Run again.");
  await kit.sleep(250);
}

const jobs = [];
for (const [id, card] of cards()) {
  // Screen-reader lines repeat the title ("Selected, …", "… (Verified job)") and the date ("Posted …"): drop the repeats.
  const lines = [];
  let posted = "";
  for (const line of card.innerText.split("\n").map(clean).filter((text) => text && !/^[·•]$/.test(text))) {
    if (/^Posted (on )?/.test(line)) { posted = line.replace(/^Posted (on )?/, ""); continue; }
    if (/^Selected, |\((Verified job)\)$/.test(line) || line === posted || lines.includes(line)) continue;
    lines.push(line);
  }
  const [title = "", company = "", place = "", ...rest] = lines;
  const pay = rest.find((line) => /^[^\w\s]?\s?[A-Z]{0,3}[$€£₹¥]\s?[\d.,]+/.test(line)) || "";
  jobs.push({ id, title, company, location: place, pay, posted, details: rest.filter((line) => line !== pay), link: "https://www.linkedin.com/jobs/view/" + id + "/" });
}

const pageText = clean(main().innerText);
const place = Array.from(document.querySelectorAll("main button, main label, main [role='button'], main [role='radio']"))
  .map((element) => clean(element.getAttribute("aria-label") || element.innerText)).find((text) => /^Location .+/.test(text) && text.length < 90);
const next = Array.from(document.querySelectorAll('[data-testid="pagination-controls-next-button-visible"]')).some(isShown);
const result = { count: jobs.length, shownTotal: (pageText.match(/[\d,]+\+? results?\b/i) || [""])[0], place: place ? place.replace(/^Location /, "") : "", jobs };
if (next && jobs.length) result.nextStart = START + 25;
const notes = [];
if (!jobs.length) notes.push("no jobs on this page; LinkedIn shows: " + pageText.slice(0, 160));
if (jobs.length && !place) notes.push("LinkedIn shows no place filter for this search, so the jobs can be anywhere: put the place in the query");
if (notes.length) result.note = notes.join("; ");
return result;
