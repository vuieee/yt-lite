# YT Lite

A lightweight, personal YouTube userscript built around a few things I wanted to keep simple: automatic ad skipping, anti-adblock popup cleanup, less aggressive short-timer activity, and a preferred playback quality.

It is intentionally a single-file script. No build tools, external libraries, or additional setup are required beyond a userscript manager.

> [!IMPORTANT]
> ## Disclaimer
>
> Please read this before installing the script.
>
> **1. YouTube changes.** This relies on YouTube's player API, page structure, CSS selectors, and internal behavior. YouTube updates can break parts of the script without notice.
>
> **2. Ad handling is not guaranteed.** The ad-skipping and anti-adblock behavior is best-effort. It may stop working as YouTube changes its ad delivery or enforcement mechanisms.
>
> **3. CPU tamer trade-offs.** Short timers are batched onto animation frames while the tab is visible. This can change callback timing, so applications that depend on precise timer intervals may behave differently.
>
> **4. Personal project.** This is a small personal userscript, not a fully maintained browser extension or a replacement for a dedicated content blocker. Use it at your own discretion.
>
> **5. No automatic updates.** The script intentionally has no `@updateURL`, so an installed copy will not be automatically overwritten by an update source.

## Included

### Playback & Ads

* **Ad Skip:** Attempts to skip available ad buttons and accelerate video ads by setting playback speed to `16x` and jumping to the end.
* **Anti-Adblock:** Removes the known enforcement dialog and the "Experiencing interruptions?" notification.
* **Feed Ad Hiding:** Hides known sponsored cards, banners, masthead ads, and other ad containers.

### Performance

* **CPU Tamer:** Batches eligible short `setTimeout` and `setInterval` callbacks onto `requestAnimationFrame` while the tab is visible.
* **Timer Cleanup:** Keeps the wrapped timeout and interval functions compatible with their corresponding clear functions.
* **Hidden Tab Handling:** Runs queued work when the document becomes hidden, since animation frames may be paused in background tabs.

### Playback Quality

* **Quality Lock:** Attempts to keep playback at or below the configured quality, defaulting to `1080p`.
* **Available Quality Fallback:** Uses the highest available quality that does not exceed the configured cap.

## Quick Install

1. Install a userscript manager, such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open the manager's dashboard.
3. Create a new userscript.
4. Replace the editor contents with `yt-lite.user.js`.
5. Save the script and open or refresh YouTube.

The script matches `youtube.com` and `m.youtube.com`. It runs at `document-start` and does not run inside frames.

## Configuration

The settings are located near the top of `yt-lite.user.js`, inside the `CONFIG` object.

| Option | Default | Description |
| --- | --- | --- |
| `quality` | `'hd1080'` | Maximum preferred playback quality. Set to `'auto'` to disable the quality lock. |
| `adSkip` | `true` | Enables ad-button clicking and video-ad acceleration. |
| `antiAdblock` | `true` | Enables removal of the known anti-adblock dialog and interruption toast. |
| `hideFeedAds` | `true` | Hides known sponsored cards, banners, and ad containers. |
| `cpuTamer` | `true` | Batches eligible short timers onto animation frames. |
| `pollMs` | `250` | Interval for ad and popup checks, in milliseconds. |
| `timerMinMs` | `16` | Minimum timer delay eligible for batching. |
| `timerMaxMs` | `250` | Maximum timer delay eligible for batching. |

### Quality values

The `quality` option accepts:

* `'hd2160'` — 2160p
* `'hd1440'` — 1440p
* `'hd1080'` — 1080p
* `'hd720'` — 720p
* `'large'` — 480p
* `'auto'` — leave YouTube's automatic quality selection alone

For example, to prefer 720p, change:

```js
quality: 'hd1080',
```

to:

```js
quality: 'hd720',
```

## Known Issues

* YouTube may change its player, ad, or popup elements, making some selectors and behaviors ineffective.
* Sponsored-card detection currently relies partly on English-language labels.
* The CPU tamer changes when eligible timer callbacks execute. Disable it if a site feature behaves unexpectedly.
* Playback quality is subject to the quality levels YouTube makes available for a video.
* This has not been validated across every browser, userscript manager, or YouTube layout.

## Layout

```text
yt-lite/
├── README.md
└── yt-lite.user.js
```

## Credits

* [Tampermonkey](https://www.tampermonkey.net/) and [Violentmonkey](https://violentmonkey.github.io/) for userscript support.
