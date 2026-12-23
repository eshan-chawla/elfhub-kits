// Reads one Google Doc through Google's own plain page for it, as simple Markdown. Nothing is edited.
const START = Math.max(0, Number(kit.inputs.start) || 0);
const PART = 50000;
const clean = (text) => String(text || "").replace(/[\u00a0 \t\r\n]+/g, " ");

if (/accounts\.google\.com$/.test(location.hostname)) throw new Error("Sign in to Google first.");
let content = null;
const deadline = Date.now() + 20000;
while (!(content = document.querySelector(".doc-content")) && Date.now() < deadline) await kit.sleep(200);
if (!content) {
  throw new Error("That document didn't open. Google says: " + clean(document.body.innerText).trim().slice(0, 200));
}
// Google marks files whose owner has turned off copying and downloading: leave those to be read by hand.
if (document.querySelector('[class*="docsshared-no-select"]')) {
  throw new Error("The owner of this file has turned off copying and downloading, so this command doesn't read it. Open it in Google to read it yourself.");
}
// The page arrives in one piece; make sure it has all arrived.
let length = -1;
for (let same = 0; same < 3 && kit.timeLeft() > 5000;) {
  await kit.sleep(300);
  same = document.readyState !== "loading" && content.textContent.length === length ? same + 1 : 0;
  length = content.textContent.length;
}

let images = 0;
function realLink(href) {
  try {
    const url = new URL(href, location.href);
    if (/(^|\.)google\.com$/.test(url.hostname) && url.pathname === "/url" && url.searchParams.get("q")) return url.searchParams.get("q");
    return url.href;
  } catch (error) {
    return "";
  }
}
// The text inside a paragraph, list item or cell, with links, line breaks and image marks.
function inline(node) {
  let text = "";
  for (const child of node.childNodes) {
    if (child.nodeType === 3) text += clean(child.nodeValue);
    else if (child.nodeType !== 1 || /^(STYLE|SCRIPT)$/.test(child.tagName)) continue;
    else if (child.tagName === "BR") text += "\n";
    else if (child.tagName === "IMG") { images += 1; text += "[image" + (child.alt ? ": " + clean(child.alt).trim() : "") + "]"; }
    else if (child.tagName === "A" && child.getAttribute("href") && !child.getAttribute("href").startsWith("#")) {
      const label = inline(child);
      const link = realLink(child.getAttribute("href"));
      text += label.trim() && link && label.trim() !== link ? label.replace(label.trim(), () => "[" + label.trim() + "](" + link.replace(/\(/g, "%28").replace(/\)/g, "%29") + ")") : label;
    } else text += inline(child);
  }
  return text;
}
const tidy = (text) => text.replace(/ *\n */g, "\n").replace(/^\n+|\s+$/g, "").replace(/^ +/, "");

const lines = [];
const numbers = new Map();
function listItem(item, list) {
  // Google writes the nesting level as the last part of the list's class: lst-kix_abc-2.
  const kind = (String(list.className).match(/lst-\S+/) || [""])[0];
  const level = Number((kind.match(/-(\d+)$/) || [])[1] || 0);
  const style = getComputedStyle(item).listStyleType;
  const before = getComputedStyle(item, "::before").content || "";
  const numbered = /decimal|alpha|latin|roman/.test(style) || /counter\(/.test(before) || /^"?\s*[0-9a-z]+[.)]/i.test(before);
  if (list.classList.contains("start") && item === list.querySelector("li")) numbers.delete(kind);
  const number = (numbers.get(kind) || Number(list.getAttribute("start") || 1) - 1) + 1;
  numbers.set(kind, number);
  return "  ".repeat(level) + (numbered ? number + ". " : "- ") + tidy(inline(item)).replace(/\n/g, "\n" + "  ".repeat(level + 1));
}
function table(element) {
  const rows = Array.from(element.rows).map((row) => Array.from(row.cells).map((cell) =>
    (cell.querySelector("p, li, h1, h2, h3") ? Array.from(cell.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6")).map((part) => tidy(inline(part))).filter(Boolean).join(" / ") : tidy(inline(cell)))
      .replace(/\n/g, " ").replace(/\|/g, "\\|")));
  return rows.map((row, index) => "| " + row.join(" | ") + " |" + (index === 0 ? "\n|" + " --- |".repeat(row.length) : "")).join("\n");
}
function walk(parent) {
  for (const element of parent.children) {
    const tag = element.tagName;
    if (/^(STYLE|SCRIPT)$/.test(tag)) continue;
    if (/^H[1-6]$/.test(tag)) { const text = tidy(inline(element)); if (text) lines.push("#".repeat(Number(tag[1])) + " " + text.replace(/\n/g, " ")); }
    else if (tag === "P") { const text = tidy(inline(element)); if (text) lines.push(text); }
    else if (/^(OL|UL)$/.test(tag)) { for (const item of element.querySelectorAll("li")) lines.push(listItem(item, item.closest("ol, ul"))); }
    else if (tag === "TABLE") lines.push(table(element));
    else if (tag === "HR") lines.push("---");
    else if (element.querySelector("p, h1, h2, h3, h4, h5, h6, ol, ul, table, hr")) walk(element);
    else { const text = tidy(inline(element)); if (text) lines.push(text); }
  }
}
walk(content);

const text = lines.join("\n");
let end = Math.min(text.length, START + PART);
if (end < text.length) end = Math.max(START + 1, text.lastIndexOf("\n", end) > START ? text.lastIndexOf("\n", end) + 1 : end);
const title = kit.text(document.querySelector(".docs-ml-header-document-title-text")) || document.title;
const result = { title, link: location.href.replace(/\/mobilebasic.*$/, "/edit"), content: "", contentLength: text.length, start: START, images, truncated: false };
for (;;) {
  result.content = text.slice(START, end);
  result.truncated = end < text.length;
  if (result.truncated) result.nextStart = end; else delete result.nextStart;
  if (JSON.stringify(result).length <= 63500 || end - START < 1000) break;
  end = START + Math.floor((end - START) * 0.85);
}
if (START && START >= text.length) result.note = "start is past the end of the document";
else if (!text) result.note = "the document has no text";
return result;
