<div align="center">

<img src="public/favicon.svg" width="80" height="80" alt="Amee logo">

# Amee

**A desktop coding assistant for Gemini Web**

Ask about a local codebase, review Agent edits, or run Codex, Antigravity or OpenCode CLI in the same workspace. Amee uses the Gemini Web session already open in your browser.

[![Download for Windows](https://img.shields.io/badge/Download%20for%20Windows-GitHub%20Releases-A5A3F2?style=for-the-badge)](https://github.com/doubleD1302/Gemini-Amee/releases/latest)

English · [Tiếng Việt](README.vi.md) · [Download source ZIP](https://github.com/doubleD1302/Gemini-Amee/archive/refs/heads/main.zip)

</div>

## What you can do

| Mode | What it does |
| --- | --- |
| **Chat** | Ask read-only questions about a project. Amee selects relevant files, and you can pin more with `@`. Follow Gemini’s visible thinking steps and send a suggested reply with one click when Gemini supplies one. |
| **Agent** | Give Gemini a task that spans multiple steps. Amee shows its plan and diffs, keeps rollback checkpoints, and supports up to three parallel Agent sessions. |
| **CLI** | Run Codex CLI, Antigravity CLI or OpenCode CLI in the project folder with separate profiles and usage information. Amee shows the CLI’s plan, what each file change did (created, edited, deleted, renamed) and the lines added and removed. When a profile runs out of quota, the work continues on another profile of the same kind. |
| **Studio** | Make game assets: low-poly 3D models, 2D images and sprites, textures, and animation. Edit by hand or ask a CLI to do it, then export for Godot, Unity, Unreal, three.js or Blender. |

When **Agent** or **CLI** offers choices, select a button below the question to send that reply immediately in the same session. Amee keeps your draft and attachments in the composer. You can also type your own reply.

Reopen a project to resume its Agent stage and queue. Isolated worktrees keep pending edits between launches. CLI queues can be resumed with **Run next**. The Agent completion message lists the project checks that passed after the last edit.

While Gemini, the Agent or a CLI is working you can still send: **Send now** interrupts it and delivers your message right away, **Queue** waits for the current work to finish. `Ctrl+Enter` sends the other way. For JavaScript and TypeScript, the Agent can look up definitions and references by line and column.

Choose **Vietnamese or English** for the main desktop interface and set Gemini’s response language independently under **Settings → Language**. The Agent, Git, Terminal and CLI panels, the full guide and the phone interface still use Vietnamese for some labels.

Change a key binding under **Settings → Shortcuts** or press **Ctrl+/** to see your current bindings. The default keys include **Ctrl+K** for file search, **Ctrl+N** for a new chat and **Ctrl+Shift+A** to switch between Chat and Agent.

Open **Project** in the sidebar to group local folders and chats, choose a primary folder, search across folders, and manage pinned or archived chats. You can pin projects, assign them to named groups, and reorder them within a group. Commands saved in a project run from its primary folder when you choose **Run**. Amee reopens the last folder you used when you launch it again.

**Switch projects while work continues.** Start a task in one project, then open another from the sidebar. Chat, Agent, CLI, Terminal and Studio tasks keep running in their original folders while Amee stays open. A spinner marks each active project. Select it to check progress. Stop its tasks before removing the folder.

**Use several folders in one project.** In **Project → Folders**, choose **Add folder** and tick the folders you need (up to 8, including the primary folder). Chat, Agent and CLI can read, search and edit files in every ticked folder. Files in an extra folder look like `api:/src/server.ts` and are pinned with `@api:/src/server.ts`. The Git and Terminal panels have a folder selector. Agent sessions running in their own worktree can only read the extra folders.

**Amee Studio** opens from the **Work / Studio** switch at the top. The 3D model editor needs [Blender](https://www.blender.org/download/) installed, while the 2D tools work without it. Studio supports undo, exports files to your project on request and checks exports in Godot when it is installed. FBX files for Unity and Unreal have been reopened in Blender. Testing in the two engines is pending. For 3D models based on drawings, use the 3D tab in **Draw with Amee**. TripoSG conversion is currently unavailable.

**Studio → Map Studio** offers 26 level layouts including Cultivation valley, 5 art styles, 10 environments, 3 lighting modes and 53 terrain tiles and objects. Paint in top-down, isometric, oblique or side view. Preview the level in WebGL, lock design choices for AI proposals and export PNG, Tiled and JSON files. Extract the [sample maps](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.13.0/Map-Studio-25-mau.zip) and import any `.ameeasset` file in Studio. See the [Map Studio guide in Vietnamese](docs/STUDIO-1.0.md#map-studio-cho-nhiều-game).

Play a draft before saving, then press **Esc** to return to the editor. Your CLI agent can design the layout and draw editable character and object assets. [Play Linh Hồ offline](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.14.0/Linh-Ho.html) or download the [editable map and assets](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.14.0/Linh-Ho.zip).

**Studio → Create with AI** queues each request in the background. Check progress in **Queue** and choose **Review designs** when the three previews are ready. Select one, describe any changes and choose **Revise design**. Compare versions, revise again or choose **Approve and build**. Cancel to leave your library unchanged. Generating previews and requesting revisions each use a CLI turn.

Open **Music → Scenes & music** in the top bar to preview 20 themes. Choose from **Aurora**, **Galaxy**, **Tide**, **Sunset**, **Blossom**, **Neon city**, **Fireflies**, **Snowfall**, **Deep sea**, **Desert**, **Dawn**, **Circuit**, **Sky lanterns**, **Bamboo moon**, **Meteors**, **Crystals**, **Windmills**, **Raceway**, **Mushrooms** and **Fireworks**. Select **Expand scene** in the upper right of the preview to fill the window. Move the pointer to shift the view, use **←** and **→** to switch scenes and press **Esc** to return to the controls. You can switch themes during playback.

Choose **Ambient → Turn on** for continuous motion without audio capture. Choose **With music → Turn on** to follow Windows playback, including YouTube. Amee processes sound locally without using the microphone or saving a recording. It remembers your theme, mode, level (**Low**, **High** or **Max**) and intensity. Effects start off each time you open Amee.

When effects are on, the preview scene fills the window as a single background. In **With music** mode, bass moves the sea or aurora, midrange attacks light the lamps and treble brings out reflections or stars. The preview holds still while waiting for sound.

The strip beneath the prompt and at the bottom of all four tabs in the right panel combines the live waveform with 48 frequency bands. Each theme draws it differently, from crystal facets to twin trails of light on a racetrack. At **High** or **Max**, drum hits send two points of light along the waveform. Select **Expand scene** during playback for a larger view.

Open **Music → Work effects** to preview and toggle typing, folder, click and task feedback individually. Press **Enter** in the sample box to see a sweep along the edge. Newly opened or added folders light up. Refresh the file list to pick up folders created outside Amee, including empty ones. Choose a theme here to change both the music scene and the feedback while you work. Try typing in the sample box. **Gentle** is the default. Choose **Vivid** for stronger motion or **Off** to disable all work effects. A light beneath the top bar moves while any project has work running, turns amber when only approvals remain and fades when idle. These effects work independently of music. With reduced motion enabled in Windows, only a static task indicator appears.

### Draw with Amee

Open **Studio → Draw with Amee** to sketch, accept stroke suggestions, ask AI to edit a selection, and preview motion. Switch to **Advanced** to work on the same drawing with the full toolset. Choose a CLI profile, model, context mode and turn limit, then select **Hand over** for a simplified drawing screen. For Android, connect a data cable, enable USB debugging and choose **Tablet → Find USB devices** on a computer with ADB installed. Studio routes AI tasks through the chosen CLI only.

### 2D game animation

In **Studio → Create → 2D**, select the **48** preset and click **Create image**. To try the Idle, Run and Jump clips, open **Studio Ops**, import [Mochi-48.json](docs/Mochi-48.json), and choose **Preview → Keep**.

1. Select a clip and press **Enter** to play or pause. Step with **,** and **.**. The FPS control changes frame durations. Preview speed and ping pong only affect playback.
2. Select a rigged layer and press **K**. Drag to move it, **Shift-drag** to rotate, or drag the joint center to change the pivot for all poses. In **Layer tracks**, double-click a cell to toggle a key or drag a key into an empty cell on the same track.
3. In **Game**, enter a frame event such as `step` or `land`. Click **Draw selection**, drag a rectangle and click **Use selection** to set the hitbox.
4. Export **Sprite sheet + JSON**. Each animation has zero-based, inclusive `from` and `to` indices. Each frame stores its duration in `ms` and can include one `event` and one `hitbox`. Hitbox coordinates `x` and `y` are pixel offsets from the frame’s top-left corner, with width `w` and height `h`.

### Studio 1.1

Select a game folder in **Game Project** to inspect resources, set texture and triangle limits, test linked assets and review files before export. Each game keeps its own settings.

Start from one of 12 **Game Kit** templates or generate a playable level with linked assets. Paint tiles, try the level in Studio and save an offline HTML demo. **Pose Studio** lets you save, blend and animate poses. Press **Ctrl+F** to search the library or **F8** to focus on the 2D or 3D editor.

Open **Rig & Mesh** to connect cutout layers, solve a two-bone chain, pin a hand or foot over a clip, or bake secondary motion. **AI Director** previews ten local presets. Its game draft fills missing actions, builds a rig and assigns states for **Game Preview**. Test movement with A/D, Shift and Space.

**Studio Ops** accepts a JSON array of edit operations. Run it on a draft, review the result and keep or discard the whole batch. Local presets and JSON do not require an AI account. The Studio agent can also inspect joint positions at a frame and render an individual action. See the [Vietnamese workflow and example recipes](docs/STUDIO-1.0.md).

**World** creates layered maps and low-poly scenes. **VFX** generates particle sprites and WebM previews. In 3D, select an unlocked part for **Sculpt** or **Material · UV · Cloth**. **Motion Lab** supports rig presets, name-based remapping, blending and local tracking of one color marker in a video.

Godot 4 exports include SpriteFrames or an editable Node2D hierarchy with an AnimationPlayer. The Unity editor helper and Unreal Paper2D export are experimental and have not been tested inside those editors.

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

In Chat or Agent, type `@` and choose a folder such as `@src/components/`. The composer previews the number of indexed files included and omitted, and the number of source characters. Paths containing spaces are quoted automatically.

If the Gemini UI changes, open **Connection → Repair Gemini Web connection**. Check the tab, load or paste a JSON object mapping `composer`, `sendButton`, `response` or `responseContent` to CSS selectors, then test and apply it. Use a conversation with a reply to test response selectors. Undo restores the previous rules. Applying `{}` restores the defaults.

The Agent transcript includes **Build error history** after a failed check. Compare commands, edited files and repeated diagnostics across attempts, including checks restored from a saved session.

In the Agent web preview, open localhost and choose a PNG, JPEG or WebP reference. **Capture localhost and compare** shows both images and a local pixel-difference map. Images are aligned at the top left at their original size. You can attach the pair to your next Agent message for visual review.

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
