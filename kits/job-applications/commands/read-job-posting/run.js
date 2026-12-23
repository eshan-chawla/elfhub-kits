// Reads the job posting in front of it: title, company, team, location, salary when shown,
// the description, and the apply link the form commands need.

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
    "This page isn't one of the kit's job boards. Open a posting from a Greenhouse, Lever or Ashby board " +
      "(list-open-roles returns each role's link) and run again."
  );
}

if (kit.inputs["job-link"]) {
  let wanted = "";
  try {
    const given = new URL(String(kit.inputs["job-link"]), location.href);
    wanted = given.hostname.replace(/^www\./, "") + given.pathname.replace(/\/+$/, "");
  } catch (badAddress) {
    wanted = "";
  }
  const here = location.hostname + location.pathname.replace(/\/+$/, "");
  if (wanted && here !== wanted) {
    throw new Error("The page in front is " + here + ", not the posting " + wanted + ". Open that posting and run again.");
  }
}

const DESCRIPTION_LIMIT = 6000;
const notes = [];

// The page's own text with paragraph breaks kept, not collapsed to one line.
function rawText(element) {
  if (!element) return "";
  return (element.innerText || element.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

function trimmedDescription(text) {
  const clean = (text || "").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length > DESCRIPTION_LIMIT) {
    notes.push("description trimmed to its first " + DESCRIPTION_LIMIT + " characters (" + clean.length + " in full)");
    return clean.slice(0, DESCRIPTION_LIMIT);
  }
  return clean;
}

// A pay mention: a line or two with money amounts in it, or text under a compensation heading.
// Lines are real lines (paragraph breaks kept), so this can't swallow a whole collapsed page.
function salaryFromText(text) {
  if (!text) return "";
  const lines = text.split(/\n/).map((line) => line.trim()).filter(Boolean);
  const moneyLine = /(\$\s?|\u20ac\s?|\u00a3\s?|\u20b9\s?)\d[\d,.]*\s*[kK]?/; // $ / € / £ / ₹ amounts
  const payWord = /salary|compensation|pay range|base pay/i;
  for (let index = 0; index < lines.length; index += 1) {
    if (payWord.test(lines[index]) && moneyLine.test(lines[index + 1] || "")) return lines[index] + " — " + lines[index + 1];
    if (payWord.test(lines[index]) && moneyLine.test(lines[index])) return lines[index];
  }
  for (const line of lines) {
    if (moneyLine.test(line) && /[–—-]\s?(\$\s?|\u20ac\s?|\u00a3\s?|\u20b9\s?)?\d[\d,.]*\s*[kK]?/.test(line)) return line;
  }
  return "";
}

let result = null;

if (system === "greenhouse") {
  if (!/\/jobs\/\d+/.test(location.pathname)) {
    throw new Error("This page isn't a job posting. Open one (list-open-roles returns each role's link) and run again.");
  }
  await kit.waitFor("div.body", 15000);
  const title = kit.text(kit.find("h1"));
  if (!title) throw new Error("The posting didn't finish loading. Reload it and run again.");
  const company = (document.title || "").match(/\bat\s+(.+)$/)?.[1]?.trim() || "";
  const descriptionText = rawText(kit.find("div.body"));
  result = {
    title,
    company,
    team: "", // Greenhouse posting pages don't show the department; list-open-roles has it
    location: kit.text(kit.find(".job__location")),
    salary: salaryFromText(descriptionText),
    description: trimmedDescription(descriptionText),
    applyLink: location.href.split("#")[0], // the application form is on this very page
  };
} else if (system === "lever") {
  if (/\/apply\/?$/.test(location.pathname)) {
    throw new Error("This is the application form, not the posting. Open the posting itself (the same address without /apply) and run again.");
  }
  await kit.waitFor(".posting-headline h2", 15000);
  const title = kit.text(kit.find(".posting-headline h2"));
  if (!title) throw new Error("The posting didn't finish loading. Reload it and run again.");
  const logo = kit.find("img[alt]");
  const companyFromLogo = logo ? logo.getAttribute("alt").replace(/\s+logo$/i, "").trim() : "";
  const company = companyFromLogo || (document.title || "").split(" - ")[0].trim();
  const team = kit.text(kit.find(".posting-headline .sort-by-team")).replace(/\s*\/\s*$/, "");
  // The content block also holds the posting's header (title, categories, APPLY); skip it.
  const content = kit.find("div.content");
  const descriptionParts = [];
  if (content) {
    for (const child of content.children) {
      if (child.matches(".accent-section, .posting-header, .last-section-apply")) continue;
      const text = rawText(child);
      if (text) descriptionParts.push(text);
    }
  }
  const descriptionText = descriptionParts.join("\n\n");
  const applyLink = kit.findAll('a[href$="/apply"]').map((link) => new URL(link.getAttribute("href"), location.origin).href)[0] || "";
  result = {
    title,
    company,
    team,
    location: kit.text(kit.find(".posting-headline .location")),
    salary: salaryFromText(descriptionText),
    description: trimmedDescription(descriptionText),
    applyLink,
  };
} else {
  if (/\/application\/?$/.test(location.pathname)) {
    throw new Error("This is the application form, not the posting. Open the posting's Overview page (the same address without /application) and run again.");
  }
  await kit.waitFor("div.ashby-job-posting-description", 15000);
  const title = kit.text(kit.find("h1"));
  if (!title) throw new Error("The posting didn't finish loading. Reload it and run again.");
  const company = (document.title || "").match(/@\s+(.+)$/)?.[1]?.trim() || "";
  const pane = {};
  for (const section of kit.findAll(".ashby-job-posting-left-pane h2")) {
    const heading = kit.text(section).toLowerCase();
    let value = "";
    let sibling = section.nextElementSibling;
    while (sibling && kit.text(sibling) === "") sibling = sibling.nextElementSibling;
    if (sibling) value = kit.text(sibling);
    pane[heading] = value;
  }
  const descriptionText = rawText(kit.find("div.ashby-job-posting-description"));
  const applyLink = kit.findAll('a[href$="/application"]').map((link) => new URL(link.getAttribute("href"), location.origin).href)[0] || "";
  result = {
    title,
    company,
    team: pane["department"] || "",
    location: pane["location"] || "",
    salary: pane["compensation"] || salaryFromText(descriptionText),
    description: trimmedDescription(descriptionText),
    applyLink,
  };
}

if (notes.length) result.note = notes.join("; ");
return result;
