# High Contrast Toggle for Paperpile PDF viewer

Just a simple chrome extension to toggle high contrast mode in Paperpile's PDF viewer.


## Screenshot

![screenshot](screenshot.png)


## Installation

Unzip the contents of this repository and load it as an unpacked extension in Chrome.
1. Open Chrome and go to `chrome://extensions/`.
2. Enable "Developer mode" in the top right corner.
3. Click on "Load unpacked" and select the unzipped folder of this repository.
4. The extension should now be loaded and ready to use.
5. Open the Paperpile PDF viewer and click on the extension icon to toggle high contrast mode.


## No installation one-liner

If you prefer not to install an extension, you can use this one-liner in the browser console:

```javascript
document.getElementById('high-contrast-pdf') ? 
    document.getElementById('high-contrast-pdf').remove() : 
    document.head.insertAdjacentHTML('beforeend', '<style id="high-contrast-pdf">embed, canvas { filter: invert(1) contrast(1) !important; }</style>');
```
