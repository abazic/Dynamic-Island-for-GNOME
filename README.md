# Dynamic Island for GNOME

A lightweight, native-feeling Dynamic Island for GNOME Shell. The project aims to bring the most useful ideas from [dynamic-pill](https://github.com/abazic/dynamic-pill) and [DynamicWin](https://github.com/FlorianButz/DynamicWin) to the GNOME desktop, with a simpler Preferences experience and two distinct visual layouts: **Pill** and **Notch**.

> **Project status:** Early working implementation. Pill and Notch layouts, Preferences, themes, media controls, notification previews, system status, a countdown timer, and clock display are implemented. Multi-timer management, stopwatch, calendar, and Bluetooth remain planned work.

### Implemented

- GNOME Shell extension skeleton with Preferences and GSettings.
- Pill and Notch layout selection, island size (70%–150%), and font size (80%–150%), both in 5% steps.
- Appearance themes: **Black** (default), **Custom color** (six-digit HEX), and **Liquid Glass**.
- **Always active** (on by default): when off, the island is hidden until music is playing or a countdown is running, and it stays while expanded. Paused media, paused timers, and notifications do not bring it up. A running countdown is shown in the compact view when no music is playing. Not yet runtime-verified.
- Expand on hover, animations preference, and clock visibility / 12- or 24-hour format with optional seconds.
- Expanded countdown timer with 1, 5, 10, and 15-minute presets, Start/Pause, Reset, and completion notification.
- Compact view: one line with the track title (or "Dynamic Island") and the clock.
- Media (MPRIS): title, artist, album artwork, elapsed / total time, previous, play/pause, next, and ±10 second seek, using solid built-in icons.
- Optional CAVA audio visualizer: live spectrum rendering while an MPRIS player is playing; choose Bars, Mirrored, Wave, or Spectrum; select Auto (audio-reactive), Application (player identity color), or Custom (HEX) color; and tune bar count, sensitivity, frame rate, smoothing, and height in Preferences. Requires the `cava` package.
- Latest notification preview, battery state, and network connectivity.
- Pill is centered inside the top panel; Notch is attached to the screen edge. Both use the primary monitor.

### Expanded two-column views

Expanded Pill and Notch modes now share the same content and two-column arrangement. When media is available, album art, track details, and playback controls appear on the left; date, countdown timer, notifications, and system status appear on the right. Without media, the information column remains visible, matching the Notch behavior. Both expanded layouts grow vertically to fit their content; Pill stays a rounded capsule inside the top panel, while Notch remains attached to the screen edge. The expanded view also has a Timer button in the information column; opening it adds a third column and widens the island to show countdown controls.

### Notch expanded view

The notch has flared top corners drawn with Cairo, and its content follows the active features:

| Condition | Content |
| --- | --- |
| Media playing or paused, Media controls on | Two columns: album art, track, and controls on the left; information on the right |
| No media, or Media controls off | One column with the information only |

The information column always shows the date, plus the clock, notification, and system status when enabled. Calendar events are not implemented. Liquid Glass on the Notch is translucent without blur, because the blur effect cannot follow the curved shape; Blur my Shell blur applies to the Pill only.

Album artwork is read directly from the player's MPRIS `mpris:artUrl` metadata and rendered as a CSS background image. Both remote HTTP(S) URLs and existing local `file://` URLs are supported; the extension does not search for artwork through an external API.

## Installation

Requires GNOME Shell 51 and `glib-compile-schemas`. The optional audio visualizer also requires CAVA (`cava` package). On Arch-based systems such as CachyOS, install it with `sudo pacman -S cava`.

```bash
git clone https://github.com/abazic/Dynamic-Island-for-GNOME.git
cd Dynamic-Island-for-GNOME
make install
```

Log out and back in, then enable the extension:

```bash
gnome-extensions enable dynamic-island@abazic
```

To update, run `git pull` and `make install`, then log out and back in. If the extension fails to load, check the log:

```bash
journalctl -b /usr/bin/gnome-shell | grep -i -A5 "dynamic"
```

## Recent changes

- **Font size preference:** text size is adjustable independently of island size.
- **Sharper text:** fonts and icons are sized directly instead of scaling the whole island.
- **Two-column layouts:** expanded Notch and media-enabled expanded Pill show album art, track details, and controls beside date and status cards.
- **Media buttons:** solid built-in icons that do not depend on the icon theme; playback controls verified with Spotube over MPRIS.
- **Album artwork:** compact and expanded artwork rendering follows the MPRIS `mpris:artUrl` supplied by the player.
- **CAVA visualizer:** optional real-time audio visualization using CAVA raw ASCII output; its model and rendering parameters are configurable in Preferences and apply during playback.
- **Timer and clock:** expanded Pill and Notch views include a countdown timer with quick presets; the clock supports optional seconds and 12/24-hour formatting.
- **Layout fixes:** compact view limited to one line, content centered and filled correctly, Pill moved into the top panel, and primary-monitor positioning.

## 1. Product vision

Build a polished, responsive desktop island that presents relevant activity at the top of the screen and expands into a compact control surface when needed.

The extension should feel like part of GNOME rather than a separate application:
- Use GNOME Shell and GJS APIs wherever practical.
- Keep the interface lightweight, accessible, and visually consistent with the desktop.
- Show useful information at the right time without constantly demanding attention.
- Make common behavior configurable through a small number of clear settings.
- Keep the two layouts — **Pill** and **Notch** — first-class, not cosmetic afterthoughts.

## 2. Reference projects and design boundaries

The project takes product inspiration from:

- [Andbal23/dynamic-music-pill](https://github.com/Andbal23/dynamic-music-pill) — GNOME-oriented island interactions and activity ideas.
- [FlorianButz/DynamicWin](https://github.com/FlorianButz/DynamicWin) — media, calendar, file tray, Bluetooth, and activity/view concepts.

These projects are references for behavior and feature ideas. Do not copy code, assets, icons, branding, or distinctive visual implementations without checking their licenses and satisfying the applicable terms. DynamicWin's README identifies its project as CC BY-SA 4.0; any reuse must comply with that license. Prefer an independent GNOME-native implementation.

## 3. Core experience

### 3.1 Two layout modes

| Layout | Intended behavior |
| --- | --- |
| **Pill** | A floating, horizontally centered capsule inside the top panel. It should feel compact and detached from the screen edge. |
| **Notch** | A top-attached island with a cut-out/notch silhouette, visually integrated with the top edge. Expanded content grows downward. |

Requirements for both layouts:
- Share the same activity providers, state model, controls, and Preferences.
- Support compact, peek/attention, and expanded states.
- Animate between states smoothly and avoid layout jumps.
- Respect panel position, screen geometry, scaling, and monitor changes where supported.
- Never make the desktop panel or normal window interaction unusable.
- Provide sensible behavior when the extension is disabled or reloaded.

### 3.2 Interaction model

- **Idle:** show a minimal clock or a restrained idle state.
- **Activity:** show a concise preview when media, notifications, or a system event needs attention.
- **Expanded:** reveal the relevant controls and information.
- Hover may preview/expand; click may pin or open the expanded view.
- Escape closes/unpins the expanded view.
- Scrolling between views is optional and must not conflict with normal desktop scrolling.
- Provide keyboard-accessible controls and clear focus states.

The interaction model must be consistent in Pill and Notch modes.

## 4. Feature goals

Features are grouped by priority. A checkbox is a development task, not a statement that the feature exists.

### P0 — Foundation and MVP

- [x] Create a valid GNOME Shell extension skeleton with metadata, entry point, and Preferences.
- [ ] Define a clean architecture for the island actor, layout renderer, activity providers, settings, and lifecycle.
- [x] Implement the basic Pill layout.
- [x] Implement the basic Notch layout.
- [x] Add a simple layout selector in Preferences.
- [ ] Implement compact, peek, and expanded states.
- [ ] Add smooth open/close and content-transition animations.
- [ ] Add an idle clock with 12/24-hour format support.
- [x] Implement lifecycle cleanup for the island actor, signals, and clock source (manual disable/re-enable verification is still recommended).
- [ ] Add basic logging and a repeatable local development/install workflow.

### P1 — Media and desktop activity

- [x] Detect active media players through MPRIS over the session D-Bus.
- [x] Display album artwork from the active player's MPRIS `mpris:artUrl` alongside track information. Runtime-verified with Spotube on GNOME Shell 51.1 / Wayland. Player identity is shown in the expanded Pill view only.
- [x] Add previous, play/pause, and next controls (only when the player advertises the capability).
- [x] Show elapsed / total playback time for tracks with duration metadata.
- [x] Add relative seek controls (±10 seconds) when the player advertises `CanSeek`.
- [x] Handle multiple media players predictably: prefer a playing player, then a paused player, then the first discovered player. Show the selected player's identity in the expanded Pill view.
- [x] Preview the latest GNOME notification in the expanded island without replacing the native notification.
- [ ] Show transient system activity where supported: volume, brightness, charging state, low battery, and connectivity changes. Battery percentage/charging state and NetworkManager connectivity are implemented; volume/brightness OSD activity remains pending.
- [ ] Ensure activity previews do not steal focus or interrupt typing.

### P2 — Useful mini-apps and quick views

- [x] Single countdown timer with preset durations, pause/resume, reset, and completion notification.
- [ ] Multi-timer support: create, pause, resume, reset, rename, and remove multiple independent timers.
- [ ] Stopwatch with start, pause, lap, and reset actions.
- [x] Expanded clock/date display with optional seconds.
- [ ] Dedicated clock view with additional time-zone support.
- [ ] Calendar view with today's date and upcoming events.
- [ ] Bluetooth view showing adapter/device state and available battery information.
- [ ] System status view for battery, network, and audio state.
- [ ] Quick access to relevant GNOME Settings panels where direct control is not supported by public APIs.
- [ ] Define a provider/view registry so new views can be added without rewriting the main UI.

### P3 — Optional advanced features

- [ ] Favorites for media players or frequently used views.
- [ ] File tray / temporary file shelf, using supported GNOME file and drag-and-drop APIs.
- [ ] View switching by buttons or gestures, with an accessible alternative.
- [ ] Per-activity display rules and notification/preview suppression.
- [ ] Multi-monitor behavior and monitor selection if technically reliable.
- [ ] Localization and translations.
- [ ] Optional themes or appearance presets, only after the default design is stable.

## 5. Preferences: simple by design

Preferences must remain intentionally small. Do not create a settings page for every feature.

### Proposed sections

**General**
- Enable/disable the island's main behavior.
- Layout: **Pill** or **Notch**.
- Expand behavior: hover, click, or both.
- Optional idle clock toggle.

**Appearance**
- Island size: 70%–150% in 5% increments.
- Font size: 80%–150% in 5% increments.
- Theme: Black (default), Custom color (HEX), or Liquid Glass (requires Blur my Shell Popups blur).
- Animation: On / Off.

**Features**
- A short list of module toggles: Media, Notifications, Timers & Clock, Calendar, Bluetooth, and System Status.
- A module should expose extra settings only when genuinely necessary.

### Preferences acceptance criteria

- [x] A new user can choose Pill or Notch without reading documentation.
- [x] Common setup takes less than one minute.
- [ ] Labels are understandable without GNOME/GJS knowledge.
- [ ] Defaults are sensible; advanced options are not shown unless justified.
- [x] Appearance, size, visibility, and clock settings apply immediately where implemented.
- [x] Preferences use GSettings and follow GNOME conventions.

## 6. Technical direction

- **Platform:** GNOME Shell extension.
- **Language/runtime:** JavaScript with GJS.
- **Settings:** GSettings schema; keep keys documented and namespaced.
- **UI:** GNOME Shell actors and supported Shell/St APIs; avoid embedding a web UI.
- **Media:** MPRIS over D-Bus or supported GNOME media APIs.
- **System integration:** Prefer documented/public GNOME, UPower, NetworkManager, and BlueZ interfaces where applicable.
- **Compatibility:** Establish a declared minimum GNOME Shell version and test each supported major version. Do not claim compatibility based only on metadata.
- **Performance:** Avoid tight polling loops. Prefer signals/events and use the lowest practical update frequency for clocks and progress indicators.
- **Lifecycle:** Every signal, timeout, source, actor, and D-Bus subscription must be released during disable/destroy.
- **Resilience:** A missing optional service or unsupported player must degrade gracefully instead of crashing the Shell.

Do not depend on private GNOME Shell internals when a stable public interface exists. If a private API is unavoidable, isolate it behind a compatibility helper and document the risk.

## 7. Architecture goals

Keep responsibilities separated. Exact filenames may change as implementation evolves, but the code should preserve these boundaries:

- **Extension lifecycle:** enable, disable, cleanup, and integration with the panel.
- **Island controller:** owns state transitions and coordinates the active layout.
- **Layout renderer:** Pill and Notch geometry/appearance; no feature-specific business logic.
- **Activity manager:** registers providers, chooses the active activity, and dispatches updates.
- **Providers:** independent modules for media, notifications, timers, clock, calendar, Bluetooth, and system status.
- **Preferences:** concise UI bound to GSettings.
- **Utilities:** animation helpers, formatting, logging, and compatibility wrappers.

Avoid a single giant file or a monolithic actor that handles every provider.

### Current validation status

- **Environment reported by user:** GNOME Shell 51.1 on Wayland.
- **Manually verified by user:** GNOME Shell 51.1 on Wayland; Black, Custom color, and Liquid Glass themes; media playback controls with Spotube; and album artwork rendering from Spotube's MPRIS `mpris:artUrl`.
- **Seen in user screenshots:** one-line compact view, Notch shape, single-column expanded Notch with date, notification, and battery/network cards, and track details in the expanded Pill (earlier version).
- **Not yet runtime-verified:** the new countdown timer and optional clock seconds; two-column Notch layout in all feature combinations, sharp-text sizing, font size preference, X11, other GNOME Shell versions, and multi-monitor behavior.
- **Not implemented:** multi-timer management, stopwatch, volume/brightness activity, and calendar events.
- **Checks run during development:** JavaScript syntax checks, strict schema compilation, and temporary mock-based logic tests (not included in the repository).

## 8. Quality, testing, and acceptance criteria

- [ ] JavaScript syntax checks pass.
- [ ] GSettings schema compiles successfully.
- [ ] Extension installs and enables on every declared supported GNOME version.
- [ ] Extension disables cleanly and restores the original panel/desktop state.
- [ ] Pill and Notch both work at common display scale factors.
- [ ] Expanded content stays within the visible screen area.
- [ ] Missing media player, Bluetooth adapter, calendar account, or battery service does not crash GNOME Shell.
- [ ] Timers remain accurate across UI collapse/expand and do not create duplicate timeout sources.
- [ ] No unbounded polling, leaked signals, or orphaned actors.
- [ ] Keyboard navigation, focus visibility, and accessible labels are provided.
- [ ] User-visible strings are prepared for translation.
- [ ] README installation and troubleshooting steps are verified on a real GNOME session.

Never mark a checklist item complete based only on code being written. Verify it with a test, manual runtime check, or clearly documented reason why it cannot yet be tested.

## 9. Instructions for AI coding agents

When working on this repository, follow these rules:

1. **Inspect before editing.** Read the current repository structure, metadata, schemas, and existing implementation before proposing or changing architecture.
2. **Work incrementally.** Implement one coherent feature or milestone at a time. Avoid large rewrites unless explicitly requested.
3. **Preserve working behavior.** Do not remove or silently change existing functionality to make a new feature easier.
4. **GNOME first.** Use GJS and GNOME Shell conventions. Do not port Windows-specific APIs or assume Windows interaction patterns map directly to GNOME.
5. **Keep Preferences simple.** Add a setting only when it solves a real user need. Prefer sensible defaults and a small number of choices.
6. **Treat Pill and Notch equally.** New features must work in both layouts unless a documented technical limitation prevents it.
7. **Use supported APIs.** Prefer public GNOME/D-Bus interfaces. Isolate unavoidable private API usage and document compatibility risks.
8. **Own the lifecycle.** Pair every signal connection, timeout, actor, and external resource with deterministic cleanup.
9. **Do not fake integrations.** If an API is unavailable, report the limitation; do not display fabricated device, media, calendar, or system data.
10. **Test every change.** Run available syntax checks, schema compilation, and tests. Perform a GNOME runtime test when possible.
11. **Be honest about validation.** Clearly distinguish implemented, automated-tested, manually-tested, and unverified behavior.
12. **Update documentation.** Update this checklist and user documentation when a feature's behavior or installation process changes.
13. **Keep commits focused.** Use clear, conventional commit messages and avoid unrelated formatting or generated-file changes.
14. **Respect licenses.** Do not copy code/assets from reference projects without checking license compatibility, attribution, and redistribution obligations.

### Required completion report for each implementation task

At the end of each task, report:
- What changed and why.
- Files added or modified.
- Tests/checks executed and their results.
- GNOME Shell versions and session types actually tested (Wayland/X11).
- Known limitations or unverified behavior.
- Which checklist items are now complete.

## 10. Suggested implementation roadmap

1. **Milestone 1 — Skeleton:** extension loads, clean lifecycle, GSettings, basic Preferences.
2. **Milestone 2 — Visual foundation:** Pill and Notch layouts, compact/expanded states, animations.
3. **Milestone 3 — MVP activity:** clock, MPRIS media controls, and notification preview.
4. **Milestone 4 — Utility views:** timers, stopwatch, calendar, Bluetooth, and system status.
5. **Milestone 5 — Polish:** accessibility, localization, multi-monitor behavior, performance, packaging, and documentation.

Complete and validate each milestone before starting the next. Prioritize a stable, elegant core over a long list of unreliable integrations.

---

## License

Choose and add a project license before distributing code. Do not assume the licenses of the reference projects automatically apply to this repository.
