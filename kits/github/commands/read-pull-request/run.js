// Reads a pull request's overview page.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const number = Number(kit.inputs.number);
if (!owner || !repo || !Number.isInteger(number) || number < 1) {
  throw new Error("Give the repository owner, repository name and pull request number.");
}

function blockText(element) {
  if (!element) return "";
  // innerText leaves out closed "details" sections: open them for the read, then close them again.
  const closed = Array.from(element.querySelectorAll("details:not([open])"));
  for (const section of closed) section.open = true;
  const text = (element.innerText || element.textContent || "").replace(/\r\n/g, "\n").trim();
  for (const section of closed) section.open = false;
  return text;
}

const heading = await kit.waitFor("h1", 20000).catch(() => null);
if (!heading || /Page not found/i.test(document.title)) {
  throw new Error("The pull request page didn't load: check the repository, pull request number and that you can view it.");
}
const readyDeadline = Date.now() + 20000;
while (Date.now() < readyDeadline) {
  const filesTabNow = kit.find("#prs-files-anchor-tab")
    || kit.findAll('a[href$="/changes"]').find((anchor) => /Files changed/i.test(kit.text(anchor)));
  const miniText = kit.findAll('[data-testid="mini-status"]').map((section) => kit.text(section)).join(" ");
  if (document.readyState === "complete"
    && kit.findAll('[data-testid*="skeleton"]').length === 0
    && filesTabNow && /Files changed\s+[\d,]+/i.test(kit.text(filesTabNow))
    && !/Loading/i.test(miniText)) break;
  await kit.sleep(150);
}

let title = kit.text(heading).replace(/\s*-\s*#\d+\s*$/, "").trim();
if (!title) title = kit.text(heading);

const stateLabel = kit.find('[data-component="StateLabel"][data-status]');
let state = "";
if (stateLabel) {
  const status = (stateLabel.getAttribute("data-status") || "").toLowerCase();
  const text = kit.text(stateLabel).toLowerCase();
  if (/merged/.test(status) || /\bmerged\b/.test(text)) state = "merged";
  else if (/closed/.test(status) || /\bclosed\b/.test(text)) state = "closed";
  else if (/open/.test(status) || /\bopen\b/.test(text)) state = "open";
  else state = status || text;
}

const descriptionHeading = kit.findAll("h2").find((element) => kit.text(element) === "Description")
  || kit.findAll("h3").find((element) => kit.text(element) === "Description");
const descriptionCard = descriptionHeading ? descriptionHeading.parentElement : null;

function authorFromCard(card) {
  if (!card) return "";
  const timeElement = card.querySelector("relative-time");
  if (timeElement) {
    const previous = timeElement.previousElementSibling;
    if (previous && kit.text(previous) && !/^\d/.test(kit.text(previous))) return kit.text(previous);
    const attribution = timeElement.parentElement;
    if (attribution) {
      const match = kit.text(attribution).match(/\bby\s+([^\s]+)/i);
      if (match) return match[1];
    }
  }
  const actor = card.querySelector('[class*="actorLogin"]');
  return actor ? kit.text(actor) : "";
}

const author = authorFromCard(descriptionCard);

let description = "";
if (descriptionCard) {
  description = blockText(
    descriptionCard.querySelector(".markdown-body") || descriptionCard.querySelector('[data-testid="markdown-body"]')
  );
}
let noteParts = [];
const MAX_DESCRIPTION = 16000;
if (description.length > MAX_DESCRIPTION) {
  description = description.slice(0, MAX_DESCRIPTION);
  noteParts.push("The description was cut at 16,000 characters.");
}

function branchNamed(labelText) {
  const label = kit.findAll("span").find((element) => kit.text(element) === labelText);
  if (!label) return "";
  const container = label.parentElement;
  if (!container) return "";
  const link = container.querySelector('a[data-component="BranchName"], a');
  return link ? kit.text(link) : "";
}
const baseBranch = branchNamed("Base branch:");
const headBranch = branchNamed("Head branch:");

function checksSummary() {
  const sections = kit.findAll('[data-testid="mini-status"]');
  const checksSection = sections.find((section) =>
    /checks/i.test((section.getAttribute("aria-label") || "") + " " + kit.text(section).slice(0, 40))
  );
  if (checksSection) {
    const described = checksSection.querySelector('[aria-label*="checks" i]');
    if (described) {
      const label = (described.getAttribute("aria-label") || "").trim();
      if (label) return label.split(/\.\s+/)[0];
    }
    const text = kit.text(checksSection).replace(/^Expand checks\s*/i, "").replace(/^Checks\s*/i, "").trim();
    if (text) return text;
  }
  const checksLink = kit.find("#prs-checks-anchor-tab")
    || kit.findAll('a[href$="/checks"]').find((anchor) => /checks/i.test(kit.text(anchor)));
  if (checksLink) {
    const count = kit.text(checksLink).match(/([\d,]+)/);
    if (count) return count[1] + " checks (results not shown)";
  }
  return "";
}
const checks = checksSummary();
if (/results not shown/.test(checks)) {
  noteParts.push("GitHub doesn't show a pass/fail checks summary on this pull request's overview page.");
}

function reviewState() {
  const approvalsSection = kit.findAll('[data-testid="mini-status"]').find((section) =>
    /approvals|approvals/i.test((section.getAttribute("aria-label") || "") + " " + kit.text(section).slice(0, 40))
  );
  if (approvalsSection) {
    const lines = (approvalsSection.innerText || "").split(/\n+/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      if (/^Expand approvals$/i.test(line) || /^Approvals$/i.test(line) || /^\d+(?:\/\d+)?$/.test(line)) continue;
      if (/^(Approved|Review required|Changes requested|Reviewed|No reviews?|Review needed|Pending)/i.test(line)) return line;
    }
    const afterCount = lines.find((line) => !/^Expand approvals$/i.test(line)
      && !/^Approvals$/i.test(line) && !/^\d+(?:\/\d+)?$/.test(line));
    if (afterCount) return afterCount;
  }
  const reviewers = kit.find('section[aria-label="Reviewers"]');
  if (reviewers) {
    const text = (reviewers.textContent || "") + " " + (reviewers.innerText || "");
    if (/approved these changes/i.test(text)) return "Approved";
    if (/requested changes|changes requested/i.test(text)) return "Changes requested";
    if (/awaiting requested review|review required/i.test(text)) return "Review required";
  }
  return "";
}
const review = reviewState();

let changedFiles = 0;
const filesTab = kit.find("#prs-files-anchor-tab")
  || kit.findAll('a[href$="/changes"]').find((anchor) => /Files changed/i.test(kit.text(anchor)));
if (filesTab) {
  const match = kit.text(filesTab).match(/Files changed\s+([\d,]+)/i)
    || kit.text(filesTab).match(/([\d,]+)/);
  if (match) changedFiles = Number(match[1].replace(/,/g, ""));
}

const result = {
  number,
  title,
  state,
  author,
  baseBranch,
  headBranch,
  description,
  checksSummary: checks,
  reviewState: review,
  changedFiles,
  link: location.href.split("#")[0],
};
if (noteParts.length) result.note = noteParts.join(" ");
return result;
