# High Contrast Toggle for Paperpile PDF viewer

Chrome extension for Paperpile's PDF viewer with a popup panel that provides:
- Light/Dark (high contrast) toggle
- JSON-driven citation link replacement via `replaceLinks`
- Optional persistent replacement effect that re-applies on dynamic page updates


## Screenshot

![screenshot](screenshot.png)


## Installation

Unzip the contents of this repository and load it as an unpacked extension in Chrome.
1. Open Chrome and go to `chrome://extensions/`.
2. Enable "Developer mode" in the top right corner.
3. Click on "Load unpacked" and select the unzipped folder of this repository.
4. The extension should now be loaded and ready to use.
5. Open the Paperpile PDF viewer and click the extension icon to open the popup.
6. Use `Toggle Light/Dark Mode` to switch high contrast mode.
7. Paste JSON and click `Run replaceLinks` to replace matching anchors.
8. Enable `persistent effect` before running if you want replacement to stay active while the page changes.
9. Use `Stop persistent effect` to disable the auto re-apply behavior.


## JSON format for replaceLinks

Provide a plain object mapping existing href values to replacement URLs:

```json
{
    "#cite.smith2024": "https://doi.org/10.1234/example",
    "#cite.lee2023": "https://arxiv.org/abs/2401.01234"
}
```

You can also pass an object containing a nested `replacements` map:

```json
{
    "replacements": {
        "#cite.smith2024": "https://doi.org/10.1234/example"
    }
}
```


## No installation one-liner

If you prefer not to install an extension, you can use this one-liner in the browser console:

```javascript
document.getElementById('high-contrast-pdf') ? 
    document.getElementById('high-contrast-pdf').remove() : 
    document.head.insertAdjacentHTML('beforeend', '<style id="high-contrast-pdf">embed, canvas { filter: invert(1) contrast(1) !important; }</style>');
```
