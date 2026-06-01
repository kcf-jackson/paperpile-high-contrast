const toggleContrastButton = document.getElementById("toggle-contrast");
const replaceLinksButton = document.getElementById("replace-links");
const stopReplaceLinksAutoButton = document.getElementById("stop-replace-links-auto");
const autoReapplyCheckbox = document.getElementById("auto-reapply");
const jsonInput = document.getElementById("json-input");
const statusElement = document.getElementById("status");
const jsonInputStorageKey = "paperpile-tools-json-input";

function loadSavedJsonInput() {
  try {
    const savedValue = localStorage.getItem(jsonInputStorageKey);
    if (typeof savedValue === "string") {
      jsonInput.value = savedValue;
    }
  } catch (_error) {
    // Ignore storage failures to keep popup functional.
  }
}

function saveJsonInput(value) {
  try {
    localStorage.setItem(jsonInputStorageKey, value);
  } catch (_error) {
    // Ignore storage failures to keep popup functional.
  }
}

loadSavedJsonInput();

jsonInput.addEventListener("input", () => {
  saveJsonInput(jsonInput.value);
});

function setStatus(message, variant = "info") {
  statusElement.textContent = message;
  statusElement.classList.remove("success", "error");

  if (variant === "success") {
    statusElement.classList.add("success");
  }

  if (variant === "error") {
    statusElement.classList.add("error");
  }
}

async function getActiveTabId() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs || tabs.length === 0 || !tabs[0].id) {
    throw new Error("No active tab found.");
  }

  return tabs[0].id;
}

function sendCommand(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response || !response.ok) {
        reject(new Error(response && response.error ? response.error : "Unknown extension error."));
        return;
      }

      resolve(response);
    });
  });
}

toggleContrastButton.addEventListener("click", async () => {
  toggleContrastButton.disabled = true;
  setStatus("Toggling contrast...");

  try {
    const tabId = await getActiveTabId();
    await sendCommand({ type: "TOGGLE_CONTRAST", tabId });
    setStatus("Contrast mode toggled.", "success");
  } catch (error) {
    setStatus(`Error: ${error.message}`, "error");
  } finally {
    toggleContrastButton.disabled = false;
  }
});

replaceLinksButton.addEventListener("click", async () => {
  replaceLinksButton.disabled = true;

  try {
    const rawJson = jsonInput.value.trim();
    if (!rawJson) {
      throw new Error("Please paste a JSON object first.");
    }

    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Input must be a JSON object.");
    }

    const enableAuto = autoReapplyCheckbox.checked;
    setStatus(enableAuto ? "Starting persistent replacement..." : "Replacing links...");

    const tabId = await getActiveTabId();
    const response = await sendCommand({
      type: enableAuto ? "START_REPLACE_LINKS_AUTO" : "REPLACE_LINKS",
      tabId,
      payload: parsed,
    });

    if (enableAuto) {
      setStatus(
        `Persistent effect enabled. Initial pass replaced ${response.replacedCount} link(s).`,
        "success"
      );
    } else {
      setStatus(`replaceLinks complete. Replaced ${response.replacedCount} link(s).`, "success");
    }
  } catch (error) {
    setStatus(`Error: ${error.message}`, "error");
  } finally {
    replaceLinksButton.disabled = false;
  }
});

stopReplaceLinksAutoButton.addEventListener("click", async () => {
  stopReplaceLinksAutoButton.disabled = true;
  setStatus("Stopping persistent replacement...");

  try {
    const tabId = await getActiveTabId();
    await sendCommand({
      type: "STOP_REPLACE_LINKS_AUTO",
      tabId,
    });
    setStatus("Persistent effect stopped.", "success");
  } catch (error) {
    setStatus(`Error: ${error.message}`, "error");
  } finally {
    stopReplaceLinksAutoButton.disabled = false;
  }
});
