# Patterns for page commands

Code for the jobs most page commands do. `run.js` is the body of an async function: use `await` at the top level,
`return` a JSON value, `throw new Error("…")` with a short reason the user can read. It gets one object, `kit`
(`spec/page-runtime.md` in the Kit Spec). Selectors below are examples: find the real ones with `inspect-page.py`.

## Read a list

The most common command. Wait for the first item, load the whole list by its items, read each field from inside its
own item, report honestly when the list may be incomplete.

```js
const ITEM = '[data-testid="job-card"]';
await kit.waitFor(ITEM, 20000);

// If the page shows a total ("128 jobs"), pass it: loadAll stops there and you can say when you got fewer.
const totalText = kit.text(kit.find('[data-testid="results-count"]'));
const total = /\d[\d,]*/.test(totalText) ? parseInt(totalText.match(/\d[\d,]*/)[0].replace(/,/g, ""), 10) : undefined;

const list = await kit.loadAll(ITEM, total ? { total } : {});
const seen = new Set();
const jobs = [];
for (const card of list.items) {
  const link = card.querySelector("a[href]");
  const address = link ? new URL(link.getAttribute("href"), location.origin).href : "";
  const key = address || kit.text(card);
  if (seen.has(key)) continue;          // some lists render an item twice while loading
  seen.add(key);
  jobs.push({
    title: kit.text(card.querySelector("h3")),
    company: kit.text(card.querySelector('[data-testid="company"]')),
    location: kit.text(card.querySelector('[data-testid="location"]')),
    link: address,
  });
}

const result = { count: jobs.length, jobs };
if (total) result.pageTotal = total;
if (!list.complete || (total && jobs.length < total)) {
  result.note = `list may be incomplete: loaded ${jobs.length}${total ? " of " + total : ""}`;
}
return result;
```

- `kit.loadAll` presses the list's own "Show more" button and scrolls the last item into view until nothing new comes.
  If it misses the button, pass `{ moreButton: '<selector>' }`; for a list in its own scrolling box,
  `{ container: '<selector>' }`.
- Return plain values (strings, numbers, arrays, objects). Elements and functions don't survive as JSON.
- Keep results under 64,000 characters of JSON: return what the job needs, not every field on the card.

## Lists that drop items as you scroll ("virtual" lists)

Some sites keep only the rows on screen in the page (feeds, chat lists, long tables). `inspect-page` shows the same
small count however far you scroll, and `loadAll` returns only the rows still there. Collect as you go:

```js
const ROW = '[role="row"]';
await kit.waitFor(ROW);
const collected = new Map();
let quietRounds = 0;
while (quietRounds < 3 && kit.timeLeft() > 3000 && collected.size < 2000) {
  const before = collected.size;
  for (const row of kit.findAll(ROW)) {
    const key = row.getAttribute("data-id") || kit.text(row);
    if (!collected.has(key)) collected.set(key, { name: kit.text(row.querySelector("[data-name]")) });
  }
  const rows = kit.findAll(ROW);
  rows[rows.length - 1]?.scrollIntoView({ block: "end" });
  await kit.sleep(800);
  quietRounds = collected.size === before ? quietRounds + 1 : 0;
}
const items = Array.from(collected.values());
return { count: items.length, items, ...(quietRounds < 3 ? { note: "stopped before the end of the list" } : {}) };
```

Collecting this way takes about a second per few rows: raise the command's `timeoutSeconds` for long lists (60 rows
took 25 s in a test), and keep the note when it stops early.

## Search: put the inputs in the address

When the site's search has an address (`/jobs?q=designer&l=remote`), give the command a `page` with placeholders and
let the host open it. No typing, no clicking, nothing to wait for but the results.

```json
"page": "https://www.example.com/jobs?q={query}&l={location}",
"inputSchema": {
  "type": "object",
  "properties": {
    "query": { "type": "string", "description": "What to search for, e.g. a job title" },
    "location": { "type": "string", "description": "A city or \"remote\"" }
  },
  "required": ["query"]
}
```

Every placeholder needs a value when the command runs: give an optional input a `default` (an empty string works
when the site accepts `l=`), or try-page stops with "needs an input you didn't give".

When the search has no address (it runs in the page), fill the box and press the site's own search button, then wait
for the results to change: that's `fill` plus `navigate`, and the code below ("Fill a form") shows how to set a value.

## Read one item's detail page

Have the list command return each item's id, and take it as an input in the detail command's `page`:

```json
"page": "https://www.example.com/jobs/{job-id}",
"inputSchema": { "type": "object", "properties": {
  "job-id": { "type": "string", "description": "The job's id, from list-open-roles", "pattern": "^[0-9]+$" }
}, "required": ["job-id"] }
```

Inputs are URL-encoded into the address, so a placeholder can't stand for a whole address (`"page": "{job-link}"`
becomes `https%3A%2F%2F…`). Put a placeholder only where the address changes, and check the input with a `pattern`.

## Pages that load a new document

Page code runs inside one document. A click that loads a new page (a "Next page" link, a submit that reloads) ends the
run: try-page reports "the page moved to another address during the run". So:

- **Numbered pages** (a "Next" link that loads `?page=2`): one page per run. Return that page's items with a
  `note` ("page 1 of 7") and the next page's number (`nextPage: 2`), and take the page as an optional input in the
  command's `page` address (`…&page={page}`, default `"1"`), described in words ("which page of results, from the last
  run's nextPage"), so an agent can ask for the next one. Prefer the site's "Show more" or endless loading when it has
  them: then `loadAll` gets the whole list in one run.
- **Single-page apps** change the address without loading a new document (`history.pushState`): those clicks are fine.
  Wait for the new content with `kit.waitFor`.
- **A submit that reloads** is the last thing a `submit` command does: click, and return before the page goes. The
  next run (or a separate `read-confirmation` command) reads what came after.

## Wait for something to finish

```js
await kit.waitFor('[data-testid="results"]');
// …then for a spinner to go:
while (kit.find('[data-testid="spinner"]') && kit.timeLeft() > 1000) await kit.sleep(200);
if (kit.find('[data-testid="spinner"]')) throw new Error("The results didn't finish loading");
```

Never `await kit.sleep(5000)` and hope: wait for what you need, and fail with a reason when it doesn't come.

## Fill a form (without sending it)

Effects `["fill"]`. Leave the form ready; return what you filled and what you left for the user.

```js
function setFieldValue(field, value) {   // so React and Vue see the change (page-runtime.md)
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
function fieldLabelled(labelText) {
  const label = kit.findAll("label").find((candidate) => kit.text(candidate).replace(/\*$/, "").trim() === labelText);
  return label && (label.control || (label.htmlFor && document.getElementById(label.htmlFor)));
}

await kit.waitFor("form");
const filled = [];
const leftForTheUser = [];
for (const [labelText, value] of [["Full name", kit.inputs["full-name"]], ["Email", kit.inputs.email]]) {
  const field = fieldLabelled(labelText);
  if (!field || value === undefined) { leftForTheUser.push(labelText); continue; }
  field.focus();
  setFieldValue(field, value);
  if (field.value === value) filled.push(labelText); else leftForTheUser.push(labelText);
}
return { filled, leftForTheUser };
```

- Find fields by their label text or `name`, not by position.
- Never touch password, one-time-code, card or identity fields (`inspect-page` marks them SECRET): leave them for the
  user and list them in `leftForTheUser`.
- Dropdowns that load options from the server, file uploads and CAPTCHAs: leave them for the user.

## The step that sends

A separate command with the one consequential effect (`submit`, `publish`, `message`…). Check the state first, click
the site's own button, return what you can see. elfhub asks the user before every run of it.

```js
const button = kit.findAll("button").find((candidate) => kit.text(candidate) === "Submit application");
if (!button) throw new Error("The Submit button isn't on this page: is the application open?");
if (button.disabled) throw new Error("The form isn't complete yet: the site hasn't enabled Submit");
button.click();
const confirmation = await kit.waitFor('[data-testid="confirmation"]', 15000).catch(() => null);
return { submitted: Boolean(confirmation), confirmation: kit.text(confirmation) };
```

## Things page code can't do

- **Frames** from another origin (embedded forms, payment boxes, some editors): page code doesn't reach inside them.
  `inspect-page` lists them under "Frames". Leave that part to the user, or find the frame's own address and target it.
- **The network**: no `fetch` or any request. The page already has the data on screen; read it from there.
- **Cookies and storage**, **password and card fields**, **text as code** (`eval`): refused by the build.
- **Hover-only content**: menus that open on hover may need `element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))`;
  prefer the page's own links or a detail page.

## Results agents can use

- A `count`, an array of objects with the same keys in each, camelCase keys (`pageTotal`, `leftForTheUser`).
- Absolute links (`new URL(href, location.origin).href`) so the agent can pass them to the next command.
- `note` whenever something was left out or may be wrong; never return a partial list as if it were whole.
- Dates as the page shows them unless the job needs them parsed; say which in `outputSchema`'s descriptions.
- Describe the shape in `outputSchema` so agents can plan the next step.
