# yams
![License](https://img.shields.io/github/license/radwire/yams)
![Browser](https://img.shields.io/badge/Browser-Firefox-FF7139)
![Repo Size](https://img.shields.io/github/repo-size/radwire/yams)

YAMS (Yet Another Minimal Startpage). A quiet start page with a clock, your links and keyboard shortcuts.

## What's inside
- [`manifest.json`](./manifest.json): Extension manifest, replaces the new tab and homepage with `index.html`.
- [`index.html`](./index.html): The startpage itself, just a clock, a date, and your link groups.
- [`script.js`](./script.js): Clock, shortcuts, and the edit panel. Settings are stored locally, nothing leaves the browser.
- [`style.css`](./style.css): The dark monospace styling.
- [`font.woff2`](./font.woff2): Bundled JetBrains Mono, so the page looks the same everywhere.

## How to use this repo

### Clone the repo:
```bash
git clone https://github.com/radwire/yams.git
```

### Load it in Firefox:
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and select `manifest.json` from the cloned repo.
3. Open a new tab. Temporary add-ons go away when Firefox restarts, so you'd load it again after that.

### Make it yours:
Click **edit** in the bottom right. You can change the brand text/image, background, clock (timezone, 12-hour, date), colors and fonts, and add/remove/reorder groups and links. Each link can have a shortcut key, so pressing `g` goes to GitHub, `y` to YouTube, and so on. Settings can be exported and imported as JSON from the same panel.

## License

Copyright (C) 2026 radwire

This project is licensed under the [GNU General Public License v3.0 only](./LICENSE) (GPL-3.0-only). The bundled JetBrains Mono font is under the SIL Open Font License, see [`FONT-LICENSE.txt`](./FONT-LICENSE.txt).
