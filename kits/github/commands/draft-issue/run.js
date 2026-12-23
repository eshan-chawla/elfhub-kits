// Opens a new issue form, handles a template chooser, and fills title and body without creating.
const owner = String(kit.inputs.owner || "").trim();
const repo = String(kit.inputs.repo || "").trim();
const title = String(kit.inputs.title ?? "");
const bodyProvided = Object.prototype.hasOwnProperty.call(kit.inputs, "body") && kit.inputs.body !== undefined && kit.inputs.body !== null;
const body = bodyProvided ? String(kit.inputs.body) : "";
if (!owner || !repo) throw new Error("Give the repository owner and repository name.");
if (!title.trim()) throw new Error("Give the issue title to draft.");

function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}
function setFieldValue(field, value) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}
// The form is drawn before GitHub's own code takes it over and clears it: anything filled earlier is lost.
function pageReady() {
  const app = kit.find("react-app");
  return document.readyState === "complete" && (!app || app.classList.contains("loaded"));
}
// GitHub also swaps a field for a new one just after loading: wait until the same one has stayed for a while.
async function settledField(find, milliseconds) {
  const deadline = Date.now() + milliseconds;
  let field = null;
  let since = Date.now();
  while (Date.now() < deadline) {
    const current = pageReady() ? find() : null;
    if (current !== field) {
      field = current;
      since = Date.now();
    } else if (field && Date.now() - since >= 1200) {
      return field;
    }
    await kit.sleep(100);
  }
  return null;
}
// Fills a field and checks the text is still there a moment later, looking the field up again each time.
async function fillAndKeep(find, value) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const field = find();
    if (field) {
      field.focus();
      setFieldValue(field, value);
      await kit.sleep(700);
      const current = find();
      if (current && current.value === value) return true;
    }
    await kit.sleep(300);
  }
  return false;
}
function findTitle() {
  return kit.find('input[aria-label="Add a title"], input[placeholder="Title"]');
}
function findBody() {
  return Array.from(kit.findAll("textarea")).find((field) =>
    visible(field) && (/Markdown value/i.test(field.getAttribute("aria-label") || "")
      || /description|comment/i.test(field.placeholder || ""))
  ) || kit.find('textarea[aria-label="Markdown value"]');
}

let titleInput = null;
let bodyField = null;
let clickedTemplate = false;
let templateLabel = "";
const deadline = Date.now() + 25000;
while (Date.now() < deadline) {
  const titleCandidate = findTitle();
  const bodyCandidate = findBody();
  if (pageReady() && titleCandidate && visible(titleCandidate) && bodyCandidate && visible(bodyCandidate)) {
    titleInput = titleCandidate;
    bodyField = bodyCandidate;
    break;
  }
  if (!clickedTemplate && pageReady() && kit.find('[data-testid="template-list"]')) {
    const links = Array.from(kit.findAll('main a[href*="/issues/new"]')).filter((anchor) =>
      /template=/.test(anchor.getAttribute("href") || "") || /blank/i.test(kit.text(anchor))
    );
    const blank = links.find((anchor) =>
      /blank/i.test(kit.text(anchor)) || /blank/i.test(anchor.getAttribute("href") || "")
    );
    const chosen = blank || links[0];
    if (!chosen) {
      throw new Error("This repository shows a template chooser, but no issue template link was found.");
    }
    templateLabel = kit.text(chosen).slice(0, 160);
    chosen.click();
    clickedTemplate = true;
  }
  await kit.sleep(200);
}
if (!titleInput || !bodyField) {
  throw new Error("The new issue form didn't appear: check the repository and that you can open issues there.");
}

await settledField(findTitle, 8000);
const filled = [];
const leftForTheUser = [];
if (await fillAndKeep(findTitle, title)) filled.push("title");
else leftForTheUser.push("title");

if (bodyProvided) {
  if (await fillAndKeep(findBody, body)) filled.push("body");
  else leftForTheUser.push("body");
} else {
  leftForTheUser.push("body");
}
// Filling the body can redraw the form: the title has to be there at the end too.
if (filled.includes("title") && findTitle()?.value !== title) {
  filled.splice(filled.indexOf("title"), 1);
  leftForTheUser.push("title");
}
for (const fieldName of ["assignees", "labels", "type", "projects", "milestone"]) {
  leftForTheUser.push(fieldName);
}

const result = {
  filled,
  leftForTheUser,
  note: "Nothing has been created. Review the draft; run submit-issue to create it.",
};
if (templateLabel) {
  result.template = templateLabel;
  result.note += " The repository asks for a template, so this one was opened: " + templateLabel + ". Check that it's the right one.";
}
return result;
