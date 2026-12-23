// Reads one LinkedIn job post. Applies to nothing and saves nothing.
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const isShown = (element) => element.getClientRects().length > 0;
// LinkedIn asks for a sign-in or a security check on pages of their own: stop there, that is the user's to do.
function stopIfBlocked() {
  if (/^\/(login|uas|authwall|checkpoint)/.test(location.pathname)) {
    throw new Error("LinkedIn wants a sign-in or a security check: do that yourself in the browser, then run again.");
  }
}
stopIfBlocked();
const ID = String(kit.inputs["job-id"]);
const main = () => document.querySelector("main");
// The description is the long text that isn't about the company or the people there.
function descriptionBox() {
  const boxes = Array.from(document.querySelectorAll('main [data-testid="expandable-text-box"]')).filter((box) =>
    !box.closest('[componentkey*="AboutTheCompany"], [componentkey*="PeopleWhoCanHelp"], [componentkey*="SimilarJobs"]'));
  const underHeading = boxes.find((box) => {
    let around = box;
    for (let up = 0; up < 6 && around; up += 1) {
      const heading = around.querySelector("h2");
      if (heading) return /^About the job$/i.test(clean(heading.innerText));
      around = around.parentElement;
    }
    return false;
  });
  return underHeading || boxes.sort((a, b) => b.textContent.length - a.textContent.length)[0] || null;
}
let last = -1;
for (let same = 0; same < 4;) {
  stopIfBlocked();
  if (kit.timeLeft() < 5000) {
    throw new Error("That job didn't open: it may have been removed. LinkedIn shows: " + clean(main() ? main().innerText : document.body.innerText).slice(0, 160));
  }
  await kit.sleep(300);
  const box = descriptionBox();
  same = box && box.textContent.length === last ? same + 1 : 0;
  last = box ? box.textContent.length : -1;
}
const box = descriptionBox();
const more = box.querySelector('[data-testid="expandable-text-button"]') || (box.parentElement && box.parentElement.querySelector('[data-testid="expandable-text-button"]'));
if (more && isShown(more)) { more.click(); await kit.sleep(600); }
const buttonText = more ? clean(more.innerText) : "";
let description = (box.innerText || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
if (buttonText && description.endsWith(buttonText)) description = description.slice(0, -buttonText.length).trim();

// The browser tab's title is "Title | Company | LinkedIn", after an optional count of notifications.
const parts = document.title.replace(/^\(\d+\+?\)\s*/, "").split(" | ");
const company = parts.length > 2 ? clean(parts[parts.length - 2]) : "";
const title = clean(parts.slice(0, Math.max(1, parts.length - 2)).join(" | "));
const lines = main().innerText.split("\n").map(clean).filter(Boolean);
const applyButton = Array.from(document.querySelectorAll("main button, main a")).find((element) => isShown(element) && /^(easy )?apply( now)?$/i.test(clean(element.innerText)));
const apply = applyButton ? clean(applyButton.innerText) : "";
const facts = [];
const titleAt = lines.indexOf(title);
for (const line of titleAt < 0 ? [] : lines.slice(titleAt + 1, titleAt + 16)) {
  if (line === apply || /^(Save|Saved|Applied.*|About the job|Use AI.*|Show match details)$/i.test(line)) break;
  if (line !== company && line !== "·") facts.push(line);
}
const result = { id: ID, title, company, facts, apply, description, link: "https://www.linkedin.com/jobs/view/" + ID + "/" };
const closed = lines.slice(0, 40).find((line) => /no longer accepting applications/i.test(line));
if (closed) result.note = closed;
if (JSON.stringify(result).length > 63500) {
  result.description = description.slice(0, 50000);
  result.note = (result.note ? result.note + "; " : "") + "the description was cut to fit the 64,000-character limit";
}
return result;
