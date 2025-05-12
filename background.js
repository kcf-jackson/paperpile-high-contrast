chrome.action.onClicked.addListener((tab) => {
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: toggleHighContrast
  });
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