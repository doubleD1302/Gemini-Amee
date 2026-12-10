<div align="center">

<img src="public/favicon.svg" width="80" height="80" alt="Amee logo">

# Amee

**A desktop coding assistant for Gemini Web**

Ask about a local codebase, review Agent edits, or run Codex and Antigravity CLI in the same workspace. Amee uses the Gemini Web session already open in your browser.

[![Download for Windows](https://img.shields.io/badge/Download%20for%20Windows-GitHub%20Releases-A5A3F2?style=for-the-badge)](https://github.com/doubleD1302/Gemini-Amee/releases/latest)

English · [Tiếng Việt](README.vi.md) · [Download source ZIP](https://github.com/doubleD1302/Gemini-Amee/archive/refs/heads/main.zip)

</div>

## What you can do

| Mode | What it does |
| --- | --- |
| **Chat** | Ask read-only questions about a project. Amee selects relevant files, and you can pin more with `@`. Follow Gemini’s visible thinking steps and send a suggested reply with one click when Gemini supplies one. |
| **Agent** | Give Gemini a task that spans multiple steps. Amee shows its plan and diffs, keeps rollback checkpoints, and supports up to three parallel Agent sessions. |
| **CLI** | Run Codex CLI or Antigravity CLI in the project folder with separate profiles and usage information. |

Reopen a project to resume its Agent stage and queue. Isolated worktrees keep pending edits between launches. CLI queues can be resumed with **Run next stage**. The Agent completion message lists the project checks that passed after the last edit. For JavaScript and TypeScript, the Agent can look up definitions and references by line and column.

Choose **Vietnamese or English** for the main desktop interface and set Gemini’s response language independently under **Settings → Language**. The Agent, Git, Terminal and CLI panels, the full guide and the phone interface still use Vietnamese for some labels.

Change a key binding under **Settings → Shortcuts** or press **Ctrl+/** to see your current bindings. The default keys include **Ctrl+K** for file search, **Ctrl+N** for a new chat and **Ctrl+Shift+A** to switch between Chat and Agent.

Open **Project** in the sidebar to group local folders and chats, choose a primary folder, search across folders, and manage pinned or archived chats. You can pin projects, assign them to named groups, and reorder them within a group. Commands saved in a project run from its primary folder when you choose **Run**. Amee reopens the last folder you used when you launch it again.

## Run it

Download `Gemini.Project.Studio.Setup.X.Y.Z.exe` from [GitHub Releases](https://github.com/doubleD1302/Gemini-Amee/releases/latest) and run it. Installed copies check for new versions and show **Restart to update** when one is ready (Settings → Updates).

To run from source, install Node.js 22 or later:

```sh
git clone https://github.com/doubleD1302/Gemini-Amee.git
cd Gemini-Amee
npm ci
npm run dev
```

On Windows you can also double-click `scripts\windows\start-windows.bat`. `npm run package:win` creates the installer and portable executable in `release/`. See [packaging instructions](docs/PACKAGING.md) for filenames and signing details.

### Connect Gemini Web

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the [`extension/` folder](extension/).
3. Sign in to [Gemini Web](https://gemini.google.com/app), open or reload the tab, then choose **Allow** when Amee asks to pair.

Amee can also copy a prepared prompt to your clipboard so you can paste the prompt and reply manually.

## Project data and permissions

- Amee Bridge connects to the desktop app over loopback. It sends your prompt and the included files to Gemini Web in your signed-in browser. It requires no Gemini API key.
- Agent can write files and run commands according to your settings. Review **Auto-edit files** and **Auto-run commands** before starting an Agent session. Destructive commands, Git commits and web previews still require approval.
- The browser integration reads Gemini’s page as it changes. If a Gemini Web update breaks it, reload the extension or use manual copy and paste. Gemini tools and generated-file downloads are experimental.

## Development

```sh
npm test
npm run typecheck
npm run build
```

[Architecture and contributor notes](CLAUDE.md) · [MIT license](LICENSE)
