chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  const tabId = Number(message.tabId);
  if (!Number.isInteger(tabId)) {
    sendResponse({ ok: false, error: "Missing active tab id." });
    return false;
  }

  if (message.type === "TOGGLE_CONTRAST") {
    chrome.scripting
      .executeScript({
        target: { tabId },
        func: toggleHighContrast,
      })
      .then(() => {
        sendResponse({ ok: true });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });

    return true;
  }

  if (message.type === "REPLACE_LINKS") {
    chrome.scripting
      .executeScript({
        target: { tabId },
        func: replaceLinks,
        args: [message.payload, { debug: false }],
      })
      .then((results) => {
        const replacedCount = Array.isArray(results) && results[0] ? results[0].result : 0;
        sendResponse({ ok: true, replacedCount });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });

    return true;
  }

  if (message.type === "START_REPLACE_LINKS_AUTO") {
    chrome.scripting
      .executeScript({
        target: { tabId },
        func: runReplaceLinksAutoCommand,
        args: ["start", message.payload, { debug: false }],
      })
      .then((results) => {
        const result = Array.isArray(results) && results[0] ? results[0].result : null;
        const replacedCount = result && Number.isFinite(result.replacedCount) ? result.replacedCount : 0;
        sendResponse({ ok: true, replacedCount });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });

    return true;
  }

  if (message.type === "STOP_REPLACE_LINKS_AUTO") {
    chrome.scripting
      .executeScript({
        target: { tabId },
        func: runReplaceLinksAutoCommand,
        args: ["stop", null, null],
      })
      .then(() => {
        sendResponse({ ok: true });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });

    return true;
  }

  sendResponse({ ok: false, error: "Unknown command." });
  return false;
});

function toggleHighContrast() {
  const styleId = 'high-contrast-style';
  const existing = document.getElementById(styleId);
  if (existing) {
    // Remove the style tag if it exists
    existing.remove();
  } else {
    // Add a style tag to apply high contrast
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `embed, canvas { filter: invert(1) contrast(1) !important; }`;
    document.head.appendChild(style);
  }
}

function replaceLinks(replacements, options = {}) {
  if (!replacements || typeof replacements !== "object") {
    throw new TypeError("replacements must be an object");
  }

  const debug = options.debug !== false;
  const logUnmatchedLimit = Number.isFinite(options.logUnmatchedLimit)
    ? Math.max(0, Math.floor(options.logUnmatchedLimit))
    : 20;

  const isPlainObject = (value) =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);

  const hasPdfExtractionShape =
    isPlainObject(replacements) &&
    Array.isArray(replacements.mappings) &&
    Object.prototype.hasOwnProperty.call(replacements, "pdf_path") &&
    Object.prototype.hasOwnProperty.call(replacements, "total_mappings");

  const replacementMap =
    isPlainObject(replacements.replacements) ? replacements.replacements : replacements;

  if (!isPlainObject(replacementMap)) {
    throw new TypeError("replacement map must be a plain object of 'fromHref -> toHref'");
  }

  const currentDocumentBase = (() => {
    const url = new URL(window.location.href);
    url.hash = "";
    return url.toString();
  })();

  const normalizedReplacementMap = {};
  Object.entries(replacementMap).forEach(([key, value]) => {
    if (typeof key !== "string" || typeof value !== "string") {
      return;
    }

    normalizedReplacementMap[key] = value;

    if (key.startsWith("#")) {
      normalizedReplacementMap[`${currentDocumentBase}${key}`] = value;
    }

    if (key.startsWith("cite.")) {
      normalizedReplacementMap[`#${key}`] = value;
      normalizedReplacementMap[`${currentDocumentBase}#${key}`] = value;
    }

    try {
      const parsed = new URL(key, window.location.href);
      if (parsed.hash) {
        normalizedReplacementMap[parsed.hash] = value;
      }
    } catch (_error) {
      // Ignore keys that are not parseable URLs.
    }
  });

  const resolveReplacement = (link) => {
    const rawHref = link.getAttribute("href");
    const absoluteHref = link.href;
    const parsedHref = rawHref ? new URL(rawHref, window.location.href) : null;
    const hashHref = parsedHref ? parsedHref.hash : "";

    if (rawHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, rawHref)) {
      return {
        replacementHref: normalizedReplacementMap[rawHref],
        matchType: "raw",
        matchKey: rawHref,
        rawHref,
        absoluteHref,
        hashHref,
      };
    }

    if (absoluteHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, absoluteHref)) {
      return {
        replacementHref: normalizedReplacementMap[absoluteHref],
        matchType: "absolute",
        matchKey: absoluteHref,
        rawHref,
        absoluteHref,
        hashHref,
      };
    }

    if (hashHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, hashHref)) {
      return {
        replacementHref: normalizedReplacementMap[hashHref],
        matchType: "hash",
        matchKey: hashHref,
        rawHref,
        absoluteHref,
        hashHref,
      };
    }

    return {
      replacementHref: null,
      matchType: null,
      matchKey: null,
      rawHref,
      absoluteHref,
      hashHref,
    };
  };

  let replacedCount = 0;
  const replacementKeys = Object.keys(replacementMap);
  const normalizedReplacementKeys = Object.keys(normalizedReplacementMap);
  const links = Array.from(document.querySelectorAll("a[href]"));
  const citeLinks = links.filter((link) => {
    const href = link.getAttribute("href") || "";
    return href.includes("#cite.");
  });
  const unmatchedDebugRows = [];
  const matchedByType = {
    raw: 0,
    absolute: 0,
    hash: 0,
  };

  if (debug) {
    console.group("replaceLinks debug");
    if (replacementMap !== replacements) {
      console.log("input object contains .replacements; using that nested map");
    }
    console.log(`available replacement keys: ${replacementKeys.length}`);
    console.log(`normalized replacement keys: ${normalizedReplacementKeys.length}`);
    console.log(`current document base: ${currentDocumentBase}`);
    console.log(`links found in DOM: ${links.length}`);
    console.log(`links with #cite.* href: ${citeLinks.length}`);
    if (hasPdfExtractionShape) {
      console.warn(
        "Input looks like PDF extraction output (pdf_path/total_mappings/mappings). This is not a replacement map. Use CLI replacement mode (--tex --bbl --paperpile) or pass output.replacements."
      );
    }
  }

  links.forEach((link, index) => {
    const resolution = resolveReplacement(link);
    if (!resolution.replacementHref) {
      if (debug && unmatchedDebugRows.length < logUnmatchedLimit) {
        unmatchedDebugRows.push({
          index,
          text: (link.textContent || "").trim().slice(0, 100),
          rawHref: resolution.rawHref,
          absoluteHref: resolution.absoluteHref,
          hashHref: resolution.hashHref,
        });
      }
      return;
    }

    const fromHref = link.getAttribute("href") || link.href || "";

    // Replacing the element removes element-level listeners that keep internal citation navigation active.
    const replacementNode = link.cloneNode(true);
    replacementNode.setAttribute("href", resolution.replacementHref);
    replacementNode.setAttribute("target", "_blank");
    replacementNode.setAttribute("rel", "noopener noreferrer");
    replacementNode.removeAttribute("onclick");
    replacementNode.addEventListener(
      "click",
      (event) => {
        event.stopPropagation();
      },
      true
    );

    link.replaceWith(replacementNode);
    matchedByType[resolution.matchType] += 1;
    console.log(`${fromHref} -> ${resolution.replacementHref} (matched by ${resolution.matchType}: ${resolution.matchKey})`);
    replacedCount += 1;
  });

  if (debug) {
    console.log(`replaced links: ${replacedCount}`);
    console.log(
      `match distribution: raw=${matchedByType.raw}, absolute=${matchedByType.absolute}, hash=${matchedByType.hash}`
    );

    if (replacedCount === 0) {
      const sampleKeys = replacementKeys.slice(0, 15);
      console.warn("No links were replaced.");
      console.log("Sample replacement keys:", sampleKeys);
      if (unmatchedDebugRows.length > 0) {
        console.table(unmatchedDebugRows);
      } else {
        console.log("No anchor tags with href were found in the document.");
      }
    }

    console.groupEnd();
  }

  return replacedCount;
}

let replaceLinksAutoController = null;

function installReplaceLinksAuto(replacements, options = {}) {
  const observerDebounceMs = Number.isFinite(options.observerDebounceMs)
    ? Math.max(0, Math.floor(options.observerDebounceMs))
    : 120;
  const autoDebug = options.autoDebug === true;
  const runOptions = {
    ...options,
    // Auto mode reruns frequently; keep per-run logs off unless explicitly requested.
    debug: options.debug === true,
  };

  if (replaceLinksAutoController) {
    replaceLinksAutoController.stop();
  }

  let timerId = null;
  let isApplying = false;

  const runApply = (reason) => {
    if (isApplying) {
      return;
    }

    isApplying = true;
    try {
      const count = replaceLinks(replacements, runOptions);
      if (autoDebug) {
        console.log(`[replaceLinks:auto] ${reason} -> replaced=${count}`);
      }
    } finally {
      isApplying = false;
    }
  };

  const scheduleApply = (reason) => {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    timerId = setTimeout(() => {
      timerId = null;
      runApply(reason);
    }, observerDebounceMs);
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "childList") {
        if (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0) {
          scheduleApply("dom-mutation");
          return;
        }
      }

      if (mutation.type === "attributes" && mutation.attributeName === "href") {
        scheduleApply("href-attribute-change");
        return;
      }
    }
  });

  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["href"],
  });

  const onHashChange = () => scheduleApply("hashchange");
  const onPopState = () => scheduleApply("popstate");
  window.addEventListener("hashchange", onHashChange);
  window.addEventListener("popstate", onPopState);

  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  history.pushState = function patchedPushState(...args) {
    const result = originalPushState.apply(this, args);
    scheduleApply("pushState");
    return result;
  };

  history.replaceState = function patchedReplaceState(...args) {
    const result = originalReplaceState.apply(this, args);
    scheduleApply("replaceState");
    return result;
  };

  runApply("initial");

  replaceLinksAutoController = {
    stop() {
      observer.disconnect();
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onPopState);
      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;

      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }

      if (replaceLinksAutoController === this) {
        replaceLinksAutoController = null;
      }
    },
  };

  return replaceLinksAutoController;
}

function stopReplaceLinksAuto() {
  if (replaceLinksAutoController) {
    replaceLinksAutoController.stop();
  }
}

function runReplaceLinksAutoCommand(command, replacements, options = {}) {
  const stateKey = "__paperpileReplaceLinksAutoState";

  if (!window[stateKey]) {
    let replaceLinksAutoController = null;

    const replaceLinksInPage = (inputReplacements, inputOptions = {}) => {
      if (!inputReplacements || typeof inputReplacements !== "object") {
        throw new TypeError("replacements must be an object");
      }

      const debug = inputOptions.debug !== false;
      const logUnmatchedLimit = Number.isFinite(inputOptions.logUnmatchedLimit)
        ? Math.max(0, Math.floor(inputOptions.logUnmatchedLimit))
        : 20;

      const isPlainObject = (value) =>
        Boolean(value) && typeof value === "object" && !Array.isArray(value);

      const hasPdfExtractionShape =
        isPlainObject(inputReplacements) &&
        Array.isArray(inputReplacements.mappings) &&
        Object.prototype.hasOwnProperty.call(inputReplacements, "pdf_path") &&
        Object.prototype.hasOwnProperty.call(inputReplacements, "total_mappings");

      const replacementMap =
        isPlainObject(inputReplacements.replacements)
          ? inputReplacements.replacements
          : inputReplacements;

      if (!isPlainObject(replacementMap)) {
        throw new TypeError("replacement map must be a plain object of 'fromHref -> toHref'");
      }

      const currentDocumentBase = (() => {
        const url = new URL(window.location.href);
        url.hash = "";
        return url.toString();
      })();

      const normalizedReplacementMap = {};
      Object.entries(replacementMap).forEach(([key, value]) => {
        if (typeof key !== "string" || typeof value !== "string") {
          return;
        }

        normalizedReplacementMap[key] = value;

        if (key.startsWith("#")) {
          normalizedReplacementMap[`${currentDocumentBase}${key}`] = value;
        }

        if (key.startsWith("cite.")) {
          normalizedReplacementMap[`#${key}`] = value;
          normalizedReplacementMap[`${currentDocumentBase}#${key}`] = value;
        }

        try {
          const parsed = new URL(key, window.location.href);
          if (parsed.hash) {
            normalizedReplacementMap[parsed.hash] = value;
          }
        } catch (_error) {
          // Ignore keys that are not parseable URLs.
        }
      });

      const resolveReplacement = (link) => {
        const rawHref = link.getAttribute("href");
        const absoluteHref = link.href;
        const parsedHref = rawHref ? new URL(rawHref, window.location.href) : null;
        const hashHref = parsedHref ? parsedHref.hash : "";

        if (rawHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, rawHref)) {
          return {
            replacementHref: normalizedReplacementMap[rawHref],
            matchType: "raw",
            matchKey: rawHref,
            rawHref,
            absoluteHref,
            hashHref,
          };
        }

        if (absoluteHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, absoluteHref)) {
          return {
            replacementHref: normalizedReplacementMap[absoluteHref],
            matchType: "absolute",
            matchKey: absoluteHref,
            rawHref,
            absoluteHref,
            hashHref,
          };
        }

        if (hashHref && Object.prototype.hasOwnProperty.call(normalizedReplacementMap, hashHref)) {
          return {
            replacementHref: normalizedReplacementMap[hashHref],
            matchType: "hash",
            matchKey: hashHref,
            rawHref,
            absoluteHref,
            hashHref,
          };
        }

        return {
          replacementHref: null,
          matchType: null,
          matchKey: null,
          rawHref,
          absoluteHref,
          hashHref,
        };
      };

      let replacedCount = 0;
      const replacementKeys = Object.keys(replacementMap);
      const normalizedReplacementKeys = Object.keys(normalizedReplacementMap);
      const links = Array.from(document.querySelectorAll("a[href]"));
      const citeLinks = links.filter((link) => {
        const href = link.getAttribute("href") || "";
        return href.includes("#cite.");
      });
      const unmatchedDebugRows = [];
      const matchedByType = {
        raw: 0,
        absolute: 0,
        hash: 0,
      };

      if (debug) {
        console.group("replaceLinks debug");
        if (replacementMap !== inputReplacements) {
          console.log("input object contains .replacements; using that nested map");
        }
        console.log(`available replacement keys: ${replacementKeys.length}`);
        console.log(`normalized replacement keys: ${normalizedReplacementKeys.length}`);
        console.log(`current document base: ${currentDocumentBase}`);
        console.log(`links found in DOM: ${links.length}`);
        console.log(`links with #cite.* href: ${citeLinks.length}`);
        if (hasPdfExtractionShape) {
          console.warn(
            "Input looks like PDF extraction output (pdf_path/total_mappings/mappings). This is not a replacement map. Use CLI replacement mode (--tex --bbl --paperpile) or pass output.replacements."
          );
        }
      }

      links.forEach((link, index) => {
        const resolution = resolveReplacement(link);
        if (!resolution.replacementHref) {
          if (debug && unmatchedDebugRows.length < logUnmatchedLimit) {
            unmatchedDebugRows.push({
              index,
              text: (link.textContent || "").trim().slice(0, 100),
              rawHref: resolution.rawHref,
              absoluteHref: resolution.absoluteHref,
              hashHref: resolution.hashHref,
            });
          }
          return;
        }

        const fromHref = link.getAttribute("href") || link.href || "";

        // Replacing the element removes element-level listeners that keep internal citation navigation active.
        const replacementNode = link.cloneNode(true);
        replacementNode.setAttribute("href", resolution.replacementHref);
        replacementNode.setAttribute("target", "_blank");
        replacementNode.setAttribute("rel", "noopener noreferrer");
        replacementNode.removeAttribute("onclick");
        replacementNode.addEventListener(
          "click",
          (event) => {
            event.stopPropagation();
          },
          true
        );

        link.replaceWith(replacementNode);
        matchedByType[resolution.matchType] += 1;
        console.log(
          `${fromHref} -> ${resolution.replacementHref} (matched by ${resolution.matchType}: ${resolution.matchKey})`
        );
        replacedCount += 1;
      });

      if (debug) {
        console.log(`replaced links: ${replacedCount}`);
        console.log(
          `match distribution: raw=${matchedByType.raw}, absolute=${matchedByType.absolute}, hash=${matchedByType.hash}`
        );

        if (replacedCount === 0) {
          const sampleKeys = replacementKeys.slice(0, 15);
          console.warn("No links were replaced.");
          console.log("Sample replacement keys:", sampleKeys);
          if (unmatchedDebugRows.length > 0) {
            console.table(unmatchedDebugRows);
          } else {
            console.log("No anchor tags with href were found in the document.");
          }
        }

        console.groupEnd();
      }

      return replacedCount;
    };

    const installReplaceLinksAutoInPage = (inputReplacements, inputOptions = {}) => {
      const observerDebounceMs = Number.isFinite(inputOptions.observerDebounceMs)
        ? Math.max(0, Math.floor(inputOptions.observerDebounceMs))
        : 120;
      const autoDebug = inputOptions.autoDebug === true;
      const runOptions = {
        ...inputOptions,
        debug: inputOptions.debug === true,
      };

      if (replaceLinksAutoController) {
        replaceLinksAutoController.stop();
      }

      let timerId = null;
      let isApplying = false;
      let lastReplacedCount = 0;

      const runApply = (reason) => {
        if (isApplying) {
          return;
        }

        isApplying = true;
        try {
          lastReplacedCount = replaceLinksInPage(inputReplacements, runOptions);
          if (autoDebug) {
            console.log(`[replaceLinks:auto] ${reason} -> replaced=${lastReplacedCount}`);
          }
        } finally {
          isApplying = false;
        }
      };

      const scheduleApply = (reason) => {
        if (timerId !== null) {
          clearTimeout(timerId);
        }
        timerId = setTimeout(() => {
          timerId = null;
          runApply(reason);
        }, observerDebounceMs);
      };

      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === "childList") {
            if (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0) {
              scheduleApply("dom-mutation");
              return;
            }
          }

          if (mutation.type === "attributes" && mutation.attributeName === "href") {
            scheduleApply("href-attribute-change");
            return;
          }
        }
      });

      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["href"],
      });

      const onHashChange = () => scheduleApply("hashchange");
      const onPopState = () => scheduleApply("popstate");
      window.addEventListener("hashchange", onHashChange);
      window.addEventListener("popstate", onPopState);

      const originalPushState = history.pushState;
      const originalReplaceState = history.replaceState;

      history.pushState = function patchedPushState(...args) {
        const result = originalPushState.apply(this, args);
        scheduleApply("pushState");
        return result;
      };

      history.replaceState = function patchedReplaceState(...args) {
        const result = originalReplaceState.apply(this, args);
        scheduleApply("replaceState");
        return result;
      };

      runApply("initial");

      replaceLinksAutoController = {
        stop() {
          observer.disconnect();
          window.removeEventListener("hashchange", onHashChange);
          window.removeEventListener("popstate", onPopState);
          history.pushState = originalPushState;
          history.replaceState = originalReplaceState;

          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }

          if (replaceLinksAutoController === this) {
            replaceLinksAutoController = null;
          }
        },
      };

      return {
        replacedCount: lastReplacedCount,
      };
    };

    const stopReplaceLinksAutoInPage = () => {
      if (replaceLinksAutoController) {
        replaceLinksAutoController.stop();
      }
    };

    window[stateKey] = {
      replaceLinksInPage,
      installReplaceLinksAutoInPage,
      stopReplaceLinksAutoInPage,
    };
  }

  const tools = window[stateKey];

  if (command === "start") {
    return tools.installReplaceLinksAutoInPage(replacements, options || {});
  }

  if (command === "stop") {
    tools.stopReplaceLinksAutoInPage();
    return { replacedCount: 0 };
  }

  throw new Error("Unknown replaceLinks auto command.");
}
