// The outline scripts/inspect-page.py reads from a page: its structure, for choosing selectors. It only reads, never
// clicks or types, and never reads a field's value. Text is cut short, and email addresses and long numbers are
// masked, but the outline of a signed-in page still carries what the page shows (names, subjects): it goes to
// whoever reads the output, including a coding agent's model.
//
// It is an expression: `(selectorsToTry) => outline`, called by inspect-page.py.

(selectorsToTry) => {
  const MAXIMUM_TEXT = 80;
  const MAXIMUM_PER_SECTION = 40;

  function maskedText(rawText) {
    return (rawText || "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
      .replace(/\d[\d\s().-]{5,}\d/g, (number) => number.replace(/\d/g, "#"))
      .slice(0, MAXIMUM_TEXT);
  }

  // Every element, open shadow roots included, with whether it sits in one.
  function allElements() {
    const found = [];
    const rootsToSearch = [{ root: document, inShadowRoot: false }];
    while (rootsToSearch.length > 0) {
      const { root, inShadowRoot } = rootsToSearch.shift();
      for (const element of root.querySelectorAll("*")) {
        found.push({ element, inShadowRoot });
        if (element.shadowRoot) rootsToSearch.push({ root: element.shadowRoot, inShadowRoot: true });
      }
    }
    return found;
  }

  function findAllIncludingShadowRoots(selector) {
    return allElements().map((entry) => entry.element).filter((element) => element.matches(selector));
  }

  function isShown(element) {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  }

  // Generated ids and class names (long digit runs, hashes, colons) break when the site rebuilds.
  const looksGenerated = (name) => /\d{3,}|[:]|^[a-z]{1,3}-?[a-z0-9]{5,}$|_[a-zA-Z0-9]{5,}$/.test(name);
  const cssString = (value) => '"' + String(value).replace(/["\\]/g, "\\$&") + '"';

  // A selector a kit can rely on, preferring what sites keep stable.
  function suggestedSelector(element) {
    const tag = element.tagName.toLowerCase();
    for (const testIdAttribute of ["data-testid", "data-test-id", "data-test"]) {
      const testId = element.getAttribute(testIdAttribute);
      if (testId) return `[${testIdAttribute}=${cssString(testId)}]`;
    }
    if (element.id && !looksGenerated(element.id)) return `#${CSS.escape(element.id)}`;
    const ariaLabel = element.getAttribute("aria-label");
    if (ariaLabel && ariaLabel.length <= 60) return `${tag}[aria-label=${cssString(ariaLabel)}]`;
    const name = element.getAttribute("name");
    if (name && ["input", "textarea", "select", "button"].includes(tag)) return `${tag}[name=${cssString(name)}]`;
    const role = element.getAttribute("role");
    if (role) return `${tag}[role=${cssString(role)}]`;
    if (tag === "button" && element.getAttribute("type")) return `button[type=${cssString(element.getAttribute("type"))}]`;
    const stableClass = Array.from(element.classList).find((className) => !looksGenerated(className));
    if (stableClass) return `${tag}.${CSS.escape(stableClass)}`;
    return tag;
  }

  function accessibleName(element) {
    const labelledBy = element.getAttribute("aria-labelledby");
    if (labelledBy) {
      const labelText = labelledBy.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean)
        .map((label) => label.textContent).join(" ");
      if (labelText.trim()) return maskedText(labelText);
    }
    return maskedText(element.getAttribute("aria-label") || (element.labels && element.labels[0] && element.labels[0].textContent)
      || element.getAttribute("placeholder") || element.getAttribute("title") || element.innerText || element.textContent || "");
  }

  const everyElement = allElements();
  const outline = {
    address: location.origin + location.pathname,
    title: maskedText(document.title),
    headings: [],
    landmarks: [],
    repeatedItems: [],
    buttons: [],
    fields: [],
    links: { count: 0, samples: [] },
    testIds: [],
    shadowRoots: everyElement.filter((entry) => entry.element.shadowRoot).length,
    frames: Array.from(document.querySelectorAll("iframe")).map((frame) => {
      try { return new URL(frame.src, location.href).origin; } catch { return "(no address)"; }
    }).slice(0, MAXIMUM_PER_SECTION),
    selectorTests: [],
  };

  const testIds = new Map();
  for (const { element, inShadowRoot } of everyElement) {
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute("role");
    const testId = element.getAttribute("data-testid");
    if (testId) testIds.set(testId, (testIds.get(testId) || 0) + 1);
    if (!isShown(element)) continue;

    if (/^h[1-3]$/.test(tag) || role === "heading") {
      outline.headings.push({ level: /^h\d$/.test(tag) ? Number(tag[1]) : Number(element.getAttribute("aria-level") || 0),
        text: maskedText(element.innerText || element.textContent), selector: suggestedSelector(element) });
    }
    if (["main", "nav", "header", "aside", "form", "dialog"].includes(tag)
        || ["main", "navigation", "dialog", "list", "grid", "feed", "listbox", "tablist", "search", "form"].includes(role)) {
      outline.landmarks.push({ kind: role || tag, name: maskedText(element.getAttribute("aria-label") || ""),
        selector: suggestedSelector(element), inShadowRoot });
    }
    if (tag === "button" || role === "button" || (tag === "input" && ["submit", "button"].includes(element.type))) {
      outline.buttons.push({ name: accessibleName(element), selector: suggestedSelector(element),
        disabled: Boolean(element.disabled) || element.getAttribute("aria-disabled") === "true", inShadowRoot });
    }
    if ((tag === "input" && !["submit", "button", "hidden"].includes(element.type)) || tag === "textarea" || tag === "select"
        || element.getAttribute("contenteditable") === "true" || role === "textbox" || role === "combobox") {
      const autocomplete = (element.getAttribute("autocomplete") || "").toLowerCase();
      const isSecret = element.type === "password" || /one-time-code|cc-|current-password|new-password/.test(autocomplete);
      outline.fields.push({ kind: tag === "input" ? `input ${element.type}` : tag, name: accessibleName(element),
        autocomplete: autocomplete || undefined, required: Boolean(element.required) || undefined,
        secret: isSecret || undefined, selector: suggestedSelector(element), inShadowRoot });
    }
    if (tag === "a" && element.hasAttribute("href")) {
      outline.links.count += 1;
      if (outline.links.samples.length < 15) {
        let path = "";
        try { const linkAddress = new URL(element.href); path = (linkAddress.origin === location.origin ? "" : linkAddress.origin) + linkAddress.pathname; } catch {}
        outline.links.samples.push({ text: maskedText(element.innerText || element.getAttribute("aria-label")), path });
      }
    }

    // A list: a parent with at least three shown children that look alike (same tag and role or first stable class).
    const shownChildren = Array.from(element.children).filter(isShown);
    if (shownChildren.length >= 3) {
      const signatureOf = (child) => child.tagName + "|" + (child.getAttribute("role") || "") + "|"
        + (child.getAttribute("data-testid") || Array.from(child.classList).find((className) => !looksGenerated(className)) || "");
      const signatureCounts = new Map();
      for (const child of shownChildren) signatureCounts.set(signatureOf(child), (signatureCounts.get(signatureOf(child)) || 0) + 1);
      const [commonSignature, commonCount] = Array.from(signatureCounts.entries()).sort((first, second) => second[1] - first[1])[0];
      if (commonCount >= 3 && commonCount >= shownChildren.length * 0.6) {
        const sampleItems = shownChildren.filter((child) => signatureOf(child) === commonSignature);
        const containerSelector = suggestedSelector(element);
        const itemSelector = suggestedSelector(sampleItems[0]);
        outline.repeatedItems.push({
          container: containerSelector,
          item: itemSelector,
          itemSelector: containerSelector === element.tagName.toLowerCase() ? itemSelector : `${containerSelector} > ${itemSelector}`,
          count: commonCount,
          samples: sampleItems.slice(0, 2).map((item) => maskedText(item.innerText || item.textContent)),
          inShadowRoot,
        });
      }
    }
  }
  outline.testIds = Array.from(testIds.entries()).sort((first, second) => second[1] - first[1])
    .slice(0, MAXIMUM_PER_SECTION).map(([testId, count]) => ({ testId, count }));
  outline.repeatedItems.sort((first, second) => second.count - first.count);
  for (const sectionName of ["headings", "landmarks", "repeatedItems", "buttons", "fields"]) {
    const sectionEntries = outline[sectionName];
    if (sectionEntries.length > MAXIMUM_PER_SECTION) {
      outline[sectionName] = sectionEntries.slice(0, MAXIMUM_PER_SECTION);
      outline[sectionName + "Left"] = sectionEntries.length - MAXIMUM_PER_SECTION;
    }
  }

  for (const selector of selectorsToTry) {
    try {
      const matches = findAllIncludingShadowRoots(selector);
      outline.selectorTests.push({ selector, count: matches.length,
        shown: matches.filter(isShown).length,
        samples: matches.slice(0, 3).map((match) => maskedText(match.innerText || match.textContent)) });
    } catch (selectorError) {
      outline.selectorTests.push({ selector, error: "not a valid selector" });
    }
  }
  return outline;
}
