// Reads a repository's home page: About box, counts, branch, release and README.
function blockText(element) {
  if (!element) return "";
  // innerText leaves out closed "details" sections: open them for the read, then close them again.
  const closed = Array.from(element.querySelectorAll("details:not([open])"));
  for (const section of closed) section.open = true;
  const text = (element.innerText || element.textContent || "").replace(/\r\n/g, "\n").trim();
  for (const section of closed) section.open = false;
  return text;
}

function aboutSection() {
  const heading = kit.findAll("h2").find((element) => kit.text(element) === "About");
  return heading ? heading.parentElement : null;
}

function countFromButton(selector, labelPattern) {
  const button = kit.find(selector);
  if (!button) return "";
  const match = kit.text(button).match(labelPattern);
  return match ? match[1] : "";
}

const repoHeader = await kit.waitFor('[data-testid="repo-name-wrapper"]', 20000).catch(() => null);
if (!repoHeader) {
  throw new Error("The repository page didn't load: check the owner and repository name, and that you can view it.");
}
function releaseHeadingElement() {
  return kit.findAll("h2").find((heading) => /^Releases\b/.test(kit.text(heading))) || null;
}
const readyDeadline = Date.now() + 15000;
while (Date.now() < readyDeadline) {
  const heading = releaseHeadingElement();
  const section = heading ? heading.parentElement : null;
  const releaseReady = Boolean(section && (section.querySelector('a[href*="/releases/tag/"]')
    || /No releases published/i.test(kit.text(section))));
  const app = kit.find("react-app");
  const appLoaded = !app || app.classList.contains("loaded");
  if (document.readyState === "complete" && appLoaded && kit.find('[data-testid="star-button"]')
    && kit.find('[data-testid="fork-button"]') && releaseReady) break;
  await kit.sleep(150);
}

const about = aboutSection();
const aboutText = about ? kit.text(about) : "";

const descriptionElement = about ? about.querySelector("p") : null;
const description = descriptionElement ? kit.text(descriptionElement) : "";

const stars = countFromButton('[data-testid="star-button"]', /\bStar\s*([\d.,]+[kKmM]?)/i)
  || (aboutText.match(/([\d.,]+[kKmM]?)\s+stars?\b/i) || [])[1]
  || "0";
const forks = countFromButton('[data-testid="fork-button"]', /\bFork\s*([\d.,]+[kKmM]?)/i)
  || (aboutText.match(/([\d.,]+[kKmM]?)\s+forks?\b/i) || [])[1]
  || "0";

const branchButton = kit.find('[data-testid="anchor-button"]');
let defaultBranch = "";
if (branchButton) {
  const label = (branchButton.getAttribute("aria-label") || "").trim();
  defaultBranch = label.replace(/\s+branch$/i, "").trim() || kit.text(branchButton);
}

let license = "";
if (about) {
  const licenseLink = Array.from(about.querySelectorAll("a")).find((anchor) => {
    const text = kit.text(anchor);
    return /\blicen[cs]e\b/i.test(text) && !/readme/i.test(text);
  });
  if (licenseLink) license = kit.text(licenseLink);
}

let latestRelease = "";
let latestReleaseTag = "";
let latestReleaseLink = "";
const releaseHeading = releaseHeadingElement();
const releaseSection = releaseHeading ? releaseHeading.parentElement : null;
const releaseLink = releaseSection ? releaseSection.querySelector('a[href*="/releases/tag/"]') : null;
if (releaseLink) {
  const href = releaseLink.getAttribute("href") || "";
  const tagMatch = href.match(/\/releases\/tag\/([^/?#]+)/);
  latestReleaseTag = tagMatch ? decodeURIComponent(tagMatch[1]) : "";
  latestRelease = kit.text(releaseLink).replace(/\s*\bLatest\b\s*$/i, "").trim();
  latestReleaseLink = new URL(href, location.origin).href;
}

let readmeElement = kit.find("article.markdown-body") || kit.find('[class*="SharedMarkdownContent"]');
let readme = blockText(readmeElement);
let note = "";
const MAX_README = 20000;
if (readme.length > MAX_README) {
  readme = readme.slice(0, MAX_README);
  note = "The README text was cut at " + MAX_README + " characters.";
} else if (!readme) {
  note = "No README is shown on the repository home page.";
}

const result = {
  description,
  stars,
  forks,
  defaultBranch,
  license,
  latestRelease,
  latestReleaseTag,
  latestReleaseLink,
  readme,
};
if (note) result.note = note;
return result;
