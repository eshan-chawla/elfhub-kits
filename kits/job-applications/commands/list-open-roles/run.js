// Lists every open role on the job board in front of it: a Greenhouse, Lever or Ashby board.
// Greenhouse boards page 50 roles at a time, so this steps through the board's own Next-page
// button until it stops, comparing what it collected with the count the board states.
// Lever and Ashby boards hold the whole list in the page; those are read twice, a second
// apart, and only returned when the two reads agree.

const query = String(kit.inputs.query || "").trim().toLowerCase();
const locationFilter = String(kit.inputs.location || "").trim().toLowerCase();
const resultBudget = 50000; // keep the result well under the 64,000-character host limit however it is measured

// How big a value is as JSON, counting each non-ASCII character the way a host may escape it.
function jsonSize(value) {
  return JSON.stringify(value).replace(/[\u0080-\uffff]/g, "......").length;
}

const host = location.hostname.toLowerCase();
const system =
  host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")
    ? "greenhouse"
    : host === "jobs.lever.co"
      ? "lever"
      : host === "jobs.ashbyhq.com"
        ? "ashby"
        : null;
if (!system) {
  throw new Error(
    "This page isn't one of the kit's job boards. Open the company's board — its address looks like " +
      "https://boards.greenhouse.io/<company>, https://job-boards.greenhouse.io/<company>, " +
      "https://jobs.lever.co/<company> or https://jobs.ashbyhq.com/<company> — and run again."
  );
}

// When the caller names the board, refuse to read a different one.
if (kit.inputs.board) {
  let wanted = "";
  try {
    const given = new URL(String(kit.inputs.board), location.href);
    wanted = given.hostname.replace(/^www\./, "") + given.pathname.replace(/\/+$/, "");
  } catch (badAddress) {
    wanted = "";
  }
  const here = location.hostname + location.pathname.replace(/\/+$/, "");
  if (wanted && here !== wanted && !here.startsWith(wanted + "/")) {
    throw new Error("The board in front is " + here + ", not " + wanted + ". Open that board and run again.");
  }
}

const idPattern = /^\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/[^/]+)?\/?$/i;
const looksLikeOnePosting =
  (system === "greenhouse" && /\/jobs\/\d+/.test(location.pathname)) ||
  ((system === "lever" || system === "ashby") && idPattern.test(location.pathname));
if (looksLikeOnePosting) {
  throw new Error(
    "This page is one job posting, not the board. Open the board itself — this address without the posting's " +
      "id at the end — and run list-open-roles again."
  );
}

function absolute(link) {
  if (!link) return "";
  return new URL(link.getAttribute("href") || "", location.origin).href;
}

function collectGreenhouse() {
  const roles = [];
  for (const row of kit.findAll("tr.job-post")) {
    const link = row.querySelector("a[href]");
    if (!link) continue;
    const paragraphs = link.querySelectorAll("p");
    let title = "";
    if (paragraphs[0]) {
      const copy = paragraphs[0].cloneNode(true);
      for (const tag of copy.querySelectorAll(".tag-container, .ellipse, .tag-text")) tag.remove();
      title = (copy.textContent || "").replace(/\s+/g, " ").trim();
    }
    const departmentBox = row.closest("div.job-posts--table--department");
    roles.push({
      title,
      team: kit.text(departmentBox ? departmentBox.querySelector("h3") : null),
      location: kit.text(paragraphs[1]),
      workType: "",
      link: absolute(link),
    });
  }
  return roles;
}

function greenhouseStatedTotal() {
  const match = kit.text(kit.find('[data-testid="job-count-header"]')).match(/(\d[\d,]*)\s+jobs?\b/i);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

function collectLever() {
  const roles = [];
  for (const posting of kit.findAll("div.posting")) {
    const titleLink = posting.querySelector("a.posting-title");
    if (!titleLink) continue;
    const group = posting.closest("div.postings-group");
    roles.push({
      title: kit.text(posting.querySelector('h5[data-qa="posting-name"]')),
      team: kit.text(group ? group.querySelector("div.posting-category-title") : null),
      location: kit.text(posting.querySelector("span.sort-by-location")),
      workType: kit.text(posting.querySelector(".workplaceTypes")) + " " + kit.text(posting.querySelector(".commitment")),
      link: absolute(titleLink),
    });
  }
  return roles;
}

function leverCountsAgree() {
  const postings = kit.findAll("div.posting").length;
  const ids = new Set(kit.findAll("div.posting[data-qa-posting-id]").map((p) => p.getAttribute("data-qa-posting-id"))).size;
  const titleLinks = kit.findAll("a.posting-title").length;
  return postings === ids && postings === titleLinks;
}

function ashbyTeam(anchor) {
  const list = anchor.closest(".ashby-job-posting-brief-list");
  let sibling = list ? list.previousElementSibling : null;
  while (sibling && !sibling.matches("h2.ashby-department-heading")) sibling = sibling.previousElementSibling;
  if (sibling) {
    const levels = sibling.querySelectorAll("span.ashby-department-heading-level");
    if (levels.length) return Array.from(levels).map((level) => kit.text(level)).filter(Boolean).join(" / ");
    return kit.text(sibling);
  }
  return "";
}

function collectAshby() {
  const roles = [];
  for (const anchor of kit.findAll(".ashby-job-posting-brief-list a[href]")) {
    const details = kit.text(anchor.querySelector(".ashby-job-posting-brief-details p")).split(" • ");
    const looksLikeType = (text) => /(full|part)[ -]?time|intern|contract|temporar|casual/i.test(text || "");
    let team = "";
    let where = "";
    let type = "";
    if (details.length >= 2 && looksLikeType(details[1])) {
      // no department in the details line: "Location • Full time • Remote"
      where = details[0];
      type = details.slice(1).join(" • ");
    } else {
      team = details[0] || "";
      where = details[1] || "";
      type = details.slice(2).join(" • ");
    }
    const headingTeam = ashbyTeam(anchor);
    roles.push({
      title: kit.text(anchor.querySelector("h3.ashby-job-posting-brief-title")),
      team: headingTeam || team,
      location: where,
      workType: type,
      link: absolute(anchor),
    });
  }
  return roles;
}

function ashbyStatedTotal() {
  const match = kit.text(kit.find('h1[role="status"]')).match(/\((\d[\d,]*)\)/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

function companyName() {
  const pageTitle = (document.title || "").trim();
  if (system === "greenhouse") {
    const fromPageHeading = kit.text(kit.find("h1")).match(/openings at\s+(.+)$/i);
    if (fromPageHeading) return fromPageHeading[1].trim();
    const fromTitle = pageTitle.match(/^Jobs at\s+(.+)$/);
    return fromTitle ? fromTitle[1].trim() : "";
  }
  if (system === "lever") return pageTitle;
  return pageTitle.replace(/\s+jobs$/i, "").trim();
}

const notes = [];
let roles = [];
let boardTotal = null;

if (system === "greenhouse") {
  // The board streams its HTML and fills its title in afterwards: wait for the document
  // to be complete and for the header that states the role count before reading anything.
  while (document.readyState !== "complete" && kit.timeLeft() > 20000) await kit.sleep(200);
  try {
    await kit.waitFor('[data-testid="job-count-header"]', 8000);
  } catch (noHeader) {
    // some boards hide the count; the rows below are still read
  }
  const statedTotal = greenhouseStatedTotal();
  boardTotal = statedTotal;
  let rowsAppeared = true;
  try {
    await kit.waitFor("tr.job-post", 20000);
  } catch (noRows) {
    rowsAppeared = false;
  }
  if (!rowsAppeared) {
    if (statedTotal === 0) return { count: 0, boardTotal: 0, company: companyName(), roles: [], note: "the board lists no open roles" };
    if (statedTotal === null && kit.find("main")) {
      return { count: 0, boardTotal: null, company: companyName(), roles: [], note: "the board shows no job list; it may have no open roles, or a design this kit can't read" };
    }
    throw new Error("The board's job list didn't appear. Reload the board's page and run again.");
  }

  const seen = new Set();
  let pagesRead = 0;
  let stoppedEarly = false;
  await kit.sleep(500); // a human beat, and a moment for the board's own scripts to attach
  while (true) {
    for (const role of collectGreenhouse()) {
      if (!seen.has(role.link)) {
        seen.add(role.link);
        roles.push(role);
      }
    }
    pagesRead += 1;

    const sizeSoFar = jsonSize(roles);
    const filtersGiven = query || locationFilter;
    if (!filtersGiven && sizeSoFar + 600 > resultBudget) {
      notes.push(
        "showing the first " + roles.length + " of the board's " +
          (statedTotal !== null ? statedTotal + " " : "") +
          "roles (a host caps results); narrow with query or location to see the rest"
      );
      break;
    }

    let pagination = kit.find('nav[aria-label="Pagination"]');
    if (!pagination && statedTotal !== null && roles.length < statedTotal) {
      // the paging controls hadn't arrived yet; give them a moment
      for (let tries = 0; tries < 20 && !pagination && kit.timeLeft() > 15000; tries += 1) {
        await kit.sleep(250);
        pagination = kit.find('nav[aria-label="Pagination"]');
      }
    }
    const next = pagination
      ? Array.from(pagination.querySelectorAll('button[aria-label="Next page"]'))[0]
      : null;
    const lastPage = !next || next.disabled || next.getAttribute("aria-disabled") === "true";
    if (lastPage) {
      if (statedTotal !== null && roles.length < statedTotal) stoppedEarly = true;
      break;
    }
    if (pagesRead >= 60 || kit.timeLeft() < 15000) {
      stoppedEarly = true;
      break;
    }

    const before = (collectGreenhouse()[0] || {}).link;
    // Press the board's own next-page button; if the page provably didn't move (a press
    // before the board's scripts were ready does nothing), press it once more.
    let changed = false;
    for (let attempt = 0; attempt < 2 && !changed; attempt += 1) {
      next.click();
      for (let tries = 0; tries < 40 && kit.timeLeft() > 2000; tries += 1) {
        await kit.sleep(150);
        const current = collectGreenhouse();
        if (current.length > 0 && (current[0] || {}).link !== before) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      stoppedEarly = true;
      break;
    }
  }
  if (stoppedEarly) notes.push("stopped before the board's last page; the list may be incomplete");
  if (statedTotal !== null && roles.length !== statedTotal) {
    if (roles.length === 0) throw new Error("The board says it has " + statedTotal + " open roles, but none could be read. Reload and run again.");
    if (!notes.length) notes.push("loaded " + roles.length + " of the " + statedTotal + " roles the board says it has");
  }
} else if (system === "lever") {
  let listAppeared = true;
  try {
    await kit.waitFor("div.posting", 20000);
  } catch (noPostings) {
    listAppeared = false;
  }
  if (!listAppeared) {
    if (/no job postings/i.test(kit.text(kit.find("body")))) {
      return { count: 0, boardTotal: 0, company: companyName(), roles: [], note: "the board lists no open roles" };
    }
    throw new Error("The board's job list didn't appear. Reload the board's page and run again.");
  }
  // Lever renders the whole list up front. Read it repeatedly, a second apart, and only
  // trust it after three reads in a row agree and the page's own counts agree with each other.
  let settled = false;
  let lastCount = -2;
  let runOfAgreeingReads = 0;
  for (let reads = 0; reads < 15 && kit.timeLeft() > 4000; reads += 1) {
    const count = collectLever().length;
    if (count === lastCount && count > 0) runOfAgreeingReads += 1;
    else runOfAgreeingReads = 0;
    lastCount = count;
    if (runOfAgreeingReads >= 2 && leverCountsAgree()) {
      settled = true;
      break;
    }
    await kit.sleep(900);
  }
  roles = collectLever();
  boardTotal = roles.length;
  if (!settled) notes.push("the list didn't settle into agreeing reads; it may be incomplete");
  if (!leverCountsAgree()) notes.push("the page's own counts disagree; the list may be incomplete");
} else {
  const statedTotal = ashbyStatedTotal();
  boardTotal = statedTotal;
  let itemsAppeared = true;
  try {
    await kit.waitFor(".ashby-job-posting-brief-list a[href]", 20000);
  } catch (noItems) {
    itemsAppeared = false;
  }
  if (!itemsAppeared) {
    if (statedTotal === 0) return { count: 0, boardTotal: 0, company: companyName(), roles: [], note: "the board lists no open roles" };
    throw new Error("The board's job list didn't appear. Reload the board's page and run again.");
  }
  // Ashby boards fill in as they load: wait until the count the board states has arrived,
  // confirmed by a second read that agrees.
  let unchanged = 0;
  let lastCount = -1;
  while (kit.timeLeft() > 6000) {
    const count = kit.findAll(".ashby-job-posting-brief-list a[href]").length;
    if (statedTotal !== null && count >= statedTotal) {
      await kit.sleep(700);
      if (kit.findAll(".ashby-job-posting-brief-list a[href]").length >= statedTotal) break;
    }
    if (count === lastCount) unchanged += 1;
    else unchanged = 0;
    lastCount = count;
    if (unchanged >= 3 && (statedTotal === null || count >= statedTotal)) break;
    if (unchanged >= 6 && statedTotal !== null && count < statedTotal) break; // stalled short of the stated count
    await kit.sleep(700);
  }
  roles = collectAshby();
  const seen = new Set();
  roles = roles.filter((role) => (role.link && !seen.has(role.link) ? (seen.add(role.link), true) : false));
  if (statedTotal !== null && roles.length !== statedTotal) {
    if (roles.length === 0) throw new Error("The board says it has " + statedTotal + " open roles, but none could be read. Reload and run again.");
    notes.push("loaded " + roles.length + " of the " + statedTotal + " roles the board says it has; the list may be incomplete");
  }
}

const company = companyName();
const unfilteredCount = roles.length;

let kept = [];
if (query || locationFilter) {
  roles = roles.filter((role) => {
    if (query && !(role.title.toLowerCase().includes(query) || role.team.toLowerCase().includes(query))) return false;
    if (locationFilter && !((role.location + " " + role.workType).toLowerCase().includes(locationFilter))) return false;
    return true;
  });
}

for (const role of roles) {
  const larger = kept.concat([role]);
  if (jsonSize(larger) > resultBudget) {
    notes.push(
      "showing the first " + kept.length + " of the " + roles.length + " matching roles (a host caps results); narrow with query or location to see the rest"
    );
    break;
  }
  kept = larger;
}

const result = {
  count: kept.length,
  boardTotal: boardTotal === null ? unfilteredCount : boardTotal,
  company,
  roles: kept,
};
if (!kept.length && (query || locationFilter)) {
  result.note =
    "no roles on this board match" +
    (query ? " query \"" + query + "\"" : "") +
    (locationFilter ? " location \"" + locationFilter + "\"" : "") +
    " (" + unfilteredCount + " roles on the board)";
} else if (notes.length) {
  result.note = notes.join("; ");
}
return result;
