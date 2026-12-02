<div align="center">

<img src="assets/logo.png" alt="dshpet-dshwe" width="96">

# dshpet-dshwe 🐟

<p><a href="README.md">简体中文</a> · <a href="README.en.md"><b>English</b></a></p>

<p>
  <img alt="Status" src="https://img.shields.io/badge/Status-Maintained%20%7C%20%E5%B8%B8%E8%A7%84%E7%BB%B4%E6%8A%A4-1f6feb?style=flat-square">
  <a href="https://www.npmjs.com/package/dshpet-dshwe"><img alt="npm version" src="https://img.shields.io/npm/v/dshpet-dshwe?label=npm&color=4f8cff&style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dshpet-dshwe"><img alt="npm downloads" src="https://img.shields.io/npm/dt/dshpet-dshwe?label=downloads&color=4f8cff&style=flat-square"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/github/license/Fish-under-sea/dshpet-dshwe?label=license&style=flat-square"></a>
  <img alt="platform" src="https://img.shields.io/badge/platform-DeepSeek%20Harness%20Web-8A2BE2?style=flat-square">
  <img alt="assets" src="https://img.shields.io/badge/assets-9%20animations%20%2B%205%20memes-ff69b4?style=flat-square">
</p>

<p><b>A DeepSeek Harness desktop pet plugin that pulls open your sidebar—DSHWE-linked adaptation based on a dsh-pet snapshot.</b></p>

</div>

> [!NOTE]
> **Maintenance Status: Maintained** — Actively maintained for upstream compatibility and key improvements. For flagship projects, visit [Fish-under-sea](https://github.com/Fish-under-sea).

This package (`dshpet-dshwe`) is a **DSHWE-linked adaptation** of [**dsh-pet**](https://github.com/PC2005-cloud/dsh-pet): forked from the upstream `3ec5f5f` (2026-10-30) snapshot, renamed for side-by-side coexistence, and extended with choreographed `pet-link` sequences for DSH Wallpaper Engine.

> **Scope note**: This is a linked adaptation rather than a rolling mirror of upstream. Upstream animations, protocol fields, and fixes are synced on an issue-driven basis and tracked in the Compatibility Baseline below.

## ✨ Features & Compatibility Baseline

All baseline `dsh-pet` capabilities (idle breathing, random actions, screen roaming, squishy clicks, drag & throw, idle chatter, chat & balance) are preserved, plus choreographed `pet-link` interactions with `dsh-wallpaper-engine`. Without `dsh-wallpaper-engine` (or with linkage toggled off), it behaves as the baseline desktop pet.

| Capability | Description |
| --- | --- |
| 🎬 **9 Exclusive Sequences** | Edge walk, wind-up, pull-back, kick, fling, landing, rope grab, hiss, half-turn—made specifically for linkage |
| 🧠 **Fixed-Duration Pacing** | Each stage advances on deterministic timers rather than waiting on media end events |
| 🔒 **Animation Whitelist Lock** | During linkage, only choreographed animations may play; chatter, random chains, clicks, and drags never interrupt |
| 🖥️ **Dual-Surface Awareness** | Targets the web pet when `display` is `both`, or whichever single surface is active (including standalone desktop) |
| 💬 **Native Speech Bubbles** | Uses `/broadcast` with native bubble styling and meme support |
| 🎛️ **49 Tunable Parameters** | Walk duration, edge alignment ratio, pull distance, easing, bubble timelines—all live-editable in the WE panel |

### Compatibility Baseline

| Item | Value |
| --- | --- |
| Upstream `dsh-pet` base | [`PC2005-cloud/dsh-pet@3ec5f5f`](https://github.com/PC2005-cloud/dsh-pet/commit/3ec5f5f) (2026-10-30) |
| Package version | `0.4.2` (2026-11-26) |
| Linked DSHWE version | `dsh-plugin-wallpaper-engine >= 1.4.2` (`pet-link`) |
| Required `link` protocol | `link.version = 4` (falls back to native mascot on mismatch) |
| Declared DSH compatibility | `0.2.2-rc.4` / `0.2.2-rc.5` / `0.2.3-alpha.2` |
| Last upstream sync | `2026-10-30` (`3ec5f5f`, plus cherry-picked `46b51e0` / `8306e18` fixes) |
| Sync policy | Issue-driven upstream syncs |

> [!TIP]
> **Paths & Coexistence**:
> - Runtime data directory stays at `~/.dsh/dsh-pet-dshwe` (legacy path required for existing configs and DSHWE `pet-link` detection); HTTP prefix is `/dsh-pet-dshwe-7340` and Cordis service name is `petApiDshwe`.
> - Coexists safely with official `dsh-pet`: client slots, sidebar tabs, hotkeys, and i18n namespaces are isolated; slash commands `/balance`, `/pet`, `/chat` automatically fall back to `/balance-dshwe`, `/pet-dshwe`, `/chat-dshwe` if already taken.

## 🚀 Quick Install

### As a DSH Plugin

```bash
# Install into your DSH profile
dsh plugin add dshpet-dshwe
```

Or build from source for development:

```bash
git clone https://github.com/Fish-under-sea/dshpet-dshwe.git
cd dshpet-dshwe
pnpm install --frozen-lockfile
npm run build   # Builds client, host, desktop core, and type declarations into lib/
```

### Enable DSHWE Linkage

1. Install [`dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) (including `pet-link`)
2. Open WE **Settings → Extensions** and enable **Desktop Pet Linkage**
3. Save to hand over control; toggling off immediately reverts to standard pet behavior

> [!IMPORTANT]
> Linkage requires `pet-link` capability version ≥ 4. If WE reports `runtime-too-old`, upgrade this plugin.

## 📖 Three Linkage Sequences & Parameter Panel

### Sequences

1. **① Pull Open Sidebar**: `Edge walk → Wind-up → Pull back → Sidebar opens → Wait for close → Walk back`. Aligns the hand to the right edge via `handRightRatio`; **the animation lock releases while waiting** so the pet never freezes.
2. **② Rope Mascot Grab**: `Walk under rope → Align fingertips to rope top → Jump & grab → Pull down → Land → Sidebar opens`.
3. **③ Easter Egg (Kick & Fling)**: `Kick → Physics fling with 3-stage bounce → Landing bubble → Sidebar opens`.

### Parameter Panel

All parameters live in WE's **Desktop Pet Linkage** panel, take effect immediately, and persist in browser storage:

| Group | Key Parameters | Purpose |
| --- | --- | --- |
| **Edge** | `handRightRatio`, `edgeGapPx` | Right-hand horizontal ratio / edge gap. Higher ratio shifts pet left (`center = W − size×(ratio−0.5)`) |
| **Walk** | `sidebarWalkMs`, `followSpeed` | Walk duration / follow speed |
| **Rope** | `mascotTopOffsetPx`, `mascotRopeDownPx` | Grab offset / mascot pull-down distance |
| **Easter Egg** | `egg1FlingPx`, `egg1FlingMs` | Fling distance and duration |
| **Bubbles** | `bubbleTiming` | Per-stage millisecond anchors for bubble show/hide |

> [!TIP]
> Each `0.01` step of `handRightRatio` is ~`4.6px` (at pet size 462). Pixel-measured right edge of the crab-walk clip is **`0.597`** (0 px error against the right screen edge).

## 🛠️ Assets & Project Structure

| Type | Count | Notes |
| --- | --- | --- |
| Linked animations | 9 clips | `assets/webm/*-dshwe.webm`, 640×360 VP9-alpha |
| Memes | 5 images | `assets/memes/*.png`, referenced by bubble `image` |

All assets are bundled and registered under `animations.events.DSHWE` in `assets/config.jsonc`.

```text
dshpet-dshwe/
├── assets/
│   ├── config.jsonc        # Animation & meme pools (DSHWE pool registered here)
│   ├── webm/               # 118 clips (including 9 DSHWE-exclusive)
│   └── memes/              # 32 memes (including 5 DSHWE-exclusive)
├── src/
│   ├── client/             # Renderer: pet body, animation chains, linkage control plane
│   └── host/               # Host routes: /anim, /position, /broadcast, etc.
└── lib/                    # Build outputs (client.js, index.js, etc.)
```

## 🤝 Credits, Fork Diff & License

| Role | Project | Contribution |
| --- | --- | --- |
| Original Author | [**PC2005-cloud/dsh-pet**](https://github.com/PC2005-cloud/dsh-pet) | Core desktop pet, animation chains, host routes, asset pipeline |
| Linkage Partner | [**elysia395/dsh-wallpaper-engine**](https://github.com/elysia395/dsh-wallpaper-engine) | `pet-link` bridge, sidebar control, mascot, parameter panel |
| This Fork | [**Fish-under-sea/dshpet-dshwe**](https://github.com/Fish-under-sea/dshpet-dshwe) | Linkage sequences, whitelist lock, fixed-duration pacing, dual-surface awareness |

The original upstream README is preserved verbatim at [README.upstream.md](README.upstream.md).

Licensed under **MIT** (same as upstream). See [LICENSE](LICENSE).
