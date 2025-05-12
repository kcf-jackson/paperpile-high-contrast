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
    existing.remove();  // Toggle off
  } else {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `canvas { filter: invert(1) contrast(1) !important; }`;
    document.head.appendChild(style);
  }
}