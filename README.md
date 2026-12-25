<div align="center">

# LUMON VIEW

<img src="media/demo.gif" alt="Lumon demo" width="100%">

### *Your outie organizes notes in a tree.<br>Your innie refines records in an infinite CRT field.*

![Obsidian](https://img.shields.io/badge/Obsidian-1.7.2%2B-01223d?style=for-the-badge&logo=obsidian&logoColor=c8f4fc)
![Platform](https://img.shields.io/badge/Desktop-only-013356?style=for-the-badge)
![License](https://img.shields.io/badge/License-0BSD-50c5e4?style=for-the-badge)

[Install](#install) · [Tour](#the-tour) · [Controls](#controls) · [Contributors](#contributors)

</div>

---

I use Obsidian, love its open plugin ecosystem, and really love the look of *Severance*. So I rebuilt the show's terminal as a file manager: your real vault, laid out as a zoomable field of records instead of a sidebar list.

## Install

**Lumon View is available in the Obsidian Community Plugin directory.**

1. Open **Settings → Community plugins** in Obsidian.
2. Select **Browse** and search for **Lumon View**.
3. Select **Install**, then **Enable**.

[View Lumon View in the Community Plugin directory](https://community.obsidian.md/plugins/lumon-view).

## The tour

### An infinite field
Your folder's files tile across a canvas you can drag in any direction. Hover a record and it grows to **150%**, its edge neighbors to **122%** and its corners to **108%**.

### A proper clock-in
The workstation opens with a CRT boot sequence. Click anywhere to skip it.

### Departments
Subfolders are bins along the bottom, with hinged lids, `WO` `FC` `DR` `MA` temper panels and progress bars. Inside a subfolder, the first bin takes you back.

### Query
Press <kbd>/</kbd> to search. Open a note, or fly straight to it in the field.

### Still Obsidian underneath
Records open in the native editor. Right-click for open, rename, move, reveal or delete. The field updates as your vault changes.

## Controls

| Do this | To |
|---|---|
| Mouse wheel, pinch, <kbd>+</kbd> <kbd>-</kbd> | Zoom |
| Drag, or arrow keys | Pan |
| Click a record | Open it |
| <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + click | Open in a new tab |
| Right-click a record or bin | Show actions |
| <kbd>/</kbd> | Search |
| <kbd>Enter</kbd> / <kbd>Shift</kbd> + <kbd>Enter</kbd> in search | Open / locate |
| <kbd>Backspace</kbd> | Go up a folder |
| <kbd>0</kbd> or **HOME** | Reset the view |

<details>
<summary><b>Settings</b></summary>
<br>

Under **Settings → Lumon View**: record order (name or last modified), open mode, trackpad scrolling (zoom or pan), idle drift, open on startup, and collapse left sidebar.

</details>

## Contributors

Contributions, bug reports and thoughtful suggestions are welcome.

### Development setup

You'll need **Node.js 22+**.

```bash
git clone https://github.com/molarmuaz/lumon-view.git
cd lumon-view
npm install
npm run dev     # watch mode
npm run build   # type-check and production bundle
npm test        # unit tests
```

### Testing in Obsidian

For local testing, copy the generated `main.js`, `manifest.json` and `styles.css` into:

```text
<your-vault>/.obsidian/plugins/lumon-view/
```

Then enable or reload **Lumon View** under **Settings → Community plugins**. Keep this manual installation workflow for development and testing; regular users should install through the Community Plugin directory.

---

<div align="center">

<sub>An independent fan project, not affiliated with Apple, Lumon Industries or the makers of Severance.</sub>

</div>