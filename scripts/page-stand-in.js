// A stand-in for the `kit` object a Kit Spec host gives page code (kits-spec spec/page-runtime.md §1–2), for trying a
// page command in the browser's DevTools without a host. scripts/try-page.py puts this file, the command's run.js
// and its inputs into one snippet.
//
// It follows the spec's stable members and the draft fill / choose / check helpers. Where it is simpler than a real
// host: shownCount is always null (it doesn't read the count a page shows next to a list), attachFile isn't
// available, and nothing checks the page's address again after the run. A command that works here can still fail in
// a host, so run it in one before publishing.

function createStandInKit({ inputs, timeoutMilliseconds }) {
  const deadline = Date.now() + timeoutMilliseconds;
  const timeLeft = () => Math.max(0, deadline - Date.now());
  const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

  // Every match for the selector, looking inside open shadow roots too.
  function findAllIncludingShadowRoots(selector, searchRoot = document) {
    const matches = [];
    const rootsToSearch = [searchRoot];
    while (rootsToSearch.length > 0) {
      const currentRoot = rootsToSearch.shift();
      matches.push(...currentRoot.querySelectorAll(selector));
      for (const element of currentRoot.querySelectorAll("*")) {
        if (element.shadowRoot) rootsToSearch.push(element.shadowRoot);
      }
    }
    return Array.from(new Set(matches));
  }

  function elementFor(target) {
    if (typeof target !== "string") return target;
    const element = findAllIncludingShadowRoots(target)[0];
    if (!element) throw new Error(target + " isn't on the page");
    return element;
  }

  // Sets a field's value so frameworks (React, Vue) notice, as page-runtime.md suggests.
  function setFieldValue(field, value) {
    const fieldPrototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(fieldPrototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function isVisibleAndEnabled(element) {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && !element.disabled && element.getAttribute("aria-disabled") !== "true";
  }

  // The list's own "Show more" / "Load more" / "View more" button: never a link, inside or right around the list.
  function moreButtonFor(lastItem, containerElement, moreButtonSelector) {
    if (moreButtonSelector) {
      const namedButton = findAllIncludingShadowRoots(moreButtonSelector)[0];
      return namedButton && isVisibleAndEnabled(namedButton) ? namedButton : null;
    }
    const searchAreas = [];
    if (containerElement) searchAreas.push(containerElement);
    let ancestor = lastItem ? lastItem.parentElement : null;
    for (let level = 0; ancestor && level < 3; level += 1) {
      searchAreas.push(ancestor);
      ancestor = ancestor.parentElement;
    }
    for (const searchArea of searchAreas) {
      for (const candidate of searchArea.querySelectorAll("button, [role='button']")) {
        if (candidate.closest("a[href]")) continue;
        const label = (candidate.innerText || candidate.textContent || "").replace(/\s+/g, " ").trim();
        if (/^(show|load|view|see) more\b/i.test(label) && isVisibleAndEnabled(candidate)) return candidate;
      }
    }
    return null;
  }

  const kit = {
    inputs: Object.freeze({ ...inputs }),

    timeLeft,

    sleep(milliseconds) {
      if (milliseconds > timeLeft()) return Promise.reject(new Error("the command ran out of time"));
      return pause(milliseconds);
    },

    find(selector) {
      return findAllIncludingShadowRoots(selector)[0] || null;
    },

    findAll(selector) {
      return findAllIncludingShadowRoots(selector);
    },

    text(element) {
      if (!element) return "";
      return (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim();
    },

    async waitFor(selector, milliseconds = 10000) {
      const waitDeadline = Date.now() + Math.min(milliseconds, timeLeft());
      while (Date.now() < waitDeadline) {
        const element = findAllIncludingShadowRoots(selector)[0];
        if (element) return element;
        await pause(100);
      }
      throw new Error(selector + " didn't appear");
    },

    async loadAll(itemSelector, options = {}) {
      const { total, maxItems = 2000, quietMilliseconds = 1500, container, moreButton } = options;
      const containerElement = container ? findAllIncludingShadowRoots(container)[0] || null : null;
      const currentItems = () => findAllIncludingShadowRoots(itemSelector, containerElement || document);
      const finish = (complete, reason) => ({ items: currentItems().slice(0, maxItems), complete, reason, shownCount: null });

      while (true) {
        const items = currentItems();
        if (total && items.length >= total) return finish(true, "reached the total");
        if (items.length >= maxItems) return finish(false, "reached maxItems");
        if (timeLeft() < quietMilliseconds + 500) return finish(false, "ran out of time");

        const lastItem = items[items.length - 1];
        if (lastItem) lastItem.scrollIntoView({ block: "end" });
        const showMoreButton = moreButtonFor(lastItem, containerElement, moreButton);
        if (showMoreButton) showMoreButton.click();

        const countBefore = items.length;
        const quietDeadline = Date.now() + quietMilliseconds;
        let grew = false;
        while (Date.now() < quietDeadline) {
          await pause(100);
          if (currentItems().length > countBefore) { grew = true; break; }
        }
        if (!grew) return finish(true, "nothing more came");
      }
    },

    async scrollToEnd({ maxScreens = 12 } = {}) {
      for (let screen = 0; screen < maxScreens; screen += 1) {
        const scroller = document.scrollingElement || document.documentElement;
        if (scroller.scrollTop + window.innerHeight >= scroller.scrollHeight - 2) return { complete: true };
        if (timeLeft() < 1000) return { complete: false, reason: "ran out of time" };
        window.scrollBy(0, window.innerHeight);
        await pause(500);
      }
      return { complete: false, reason: "reached maxScreens" };
    },

    async fill(target, value) {
      const field = elementFor(target);
      field.focus();
      setFieldValue(field, String(value));
    },

    async choose(target, optionText) {
      const control = elementFor(target);
      if (control instanceof HTMLSelectElement) {
        const option = Array.from(control.options).find((candidate) => candidate.text.trim() === optionText);
        if (!option) throw new Error("no option " + optionText);
        setFieldValue(control, option.value);
        return;
      }
      const choices = control.querySelectorAll("[role='option'], [role='radio'], label, input[type='radio']");
      const choice = Array.from(choices).find((candidate) => kit.text(candidate) === optionText
        || (candidate.labels && Array.from(candidate.labels).some((label) => kit.text(label) === optionText)));
      if (!choice) throw new Error("no option " + optionText);
      choice.click();
    },

    async check(target, on) {
      const control = elementFor(target);
      const isOn = control.checked !== undefined ? control.checked : control.getAttribute("aria-checked") === "true";
      if (isOn !== Boolean(on)) control.click();
    },

    async attachFile() {
      throw new Error("attachFile needs a host: the stand-in can't hand page code a file");
    },
  };
  return Object.freeze(kit);
}
