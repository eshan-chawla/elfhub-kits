// Creates the issue draft left open by draft-issue. Never clicks Create twice.
function visible(element) {
  return Boolean(element && (element.offsetParent || element.getClientRects().length));
}

if (!/\/issues\/new\/?$/.test(location.pathname)) {
  throw new Error("No issue draft is open: run draft-issue first and keep the new issue form open.");
}
const titleInput = kit.find('input[aria-label="Add a title"], input[placeholder="Title"]');
const bodyField = kit.find('textarea[aria-label="Markdown value"]');
const createButton = kit.find('[data-testid="create-issue-button"]');
if (!titleInput || !bodyField || !createButton
  || !visible(titleInput) || !visible(bodyField) || !visible(createButton)) {
  throw new Error("No issue draft is open: run draft-issue first and keep the new issue form open.");
}
const title = String(titleInput.value || "").trim();
if (!title) {
  throw new Error("The issue title is empty: add a title before submitting.");
}
if (createButton.disabled || createButton.getAttribute("aria-disabled") === "true") {
  throw new Error("The Create button isn't available: the form may still be loading or incomplete.");
}

createButton.click();

let confirmed = false;
const deadline = Date.now() + 25000;
while (Date.now() < deadline && kit.timeLeft() > 1000) {
  if (/\/issues\/\d+\/?$/.test(location.pathname) && !/\/issues\/new/.test(location.pathname)) {
    confirmed = true;
    break;
  }
  if (kit.find('[data-testid="issue-created-announcement"]')) {
    confirmed = true;
    break;
  }
  await kit.sleep(200);
}
if (confirmed) {
  return { created: true, issue: location.href.split("#")[0], title };
}
return {
  created: false,
  note: "Create was clicked, but GitHub didn't show a confirmation. Check the repository's issues before trying again.",
};
