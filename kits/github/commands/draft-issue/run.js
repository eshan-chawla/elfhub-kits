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

let titleInput = null;
let bodyField = null;
let clickedTemplate = false;
let templateLabel = "";
const deadline = Date.now() + 25000;
while (Date.now() < deadline) {
  const titleCandidate = kit.find('input[aria-label="Add a title"], input[placeholder="Title"]');
  const bodyCandidate = Array.from(kit.findAll("textarea")).find((field) =>
    visible(field) && (/Markdown value/i.test(field.getAttribute("aria-label") || "")
      || /description|comment/i.test(field.placeholder || ""))
  ) || kit.find('textarea[aria-label="Markdown value"]');
  if (titleCandidate && visible(titleCandidate) && bodyCandidate && visible(bodyCandidate)) {
    titleInput = titleCandidate;
    bodyField = bodyCandidate;
    break;
  }
  if (!clickedTemplate && kit.find('[data-testid="template-list"]')) {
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

const filled = [];
const leftForTheUser = [];
titleInput.focus();
setFieldValue(titleInput, title);
if (titleInput.value === title) filled.push("title");
else leftForTheUser.push("title");

if (bodyProvided) {
  bodyField.focus();
  setFieldValue(bodyField, body);
  if (bodyField.value === body) filled.push("body");
  else leftForTheUser.push("body");
} else {
  leftForTheUser.push("body");
}
for (const fieldName of ["assignees", "labels", "type", "projects", "milestone"]) {
  leftForTheUser.push(fieldName);
}

const result = {
  filled,
  leftForTheUser,
  note: "Nothing has been created. Review the draft; run submit-issue to create it.",
};
if (templateLabel) result.template = templateLabel;
return result;
