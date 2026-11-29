// ==UserScript==
// @name         YT Lite: 16x Ad Skip, Anti-Adblock, CPU Tamer, 1080p
// @namespace    local.yt-lite
// @version      1.0.10
// @description  Lean personal YouTube script: instant ad skip, anti-adblock popup removal, rAF timer throttling, configurable quality lock & feed toggles.
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @exclude      https://www.youtube.com/live_chat*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// ==/UserScript==
// No @updateURL on purpose: nothing will ever overwrite any edits.

(function () {
  'use strict';
  const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (win.__YT_LITE__) return;
  win.__YT_LITE__ = true;

  // ───────────── CONFIG ─────────────
  const CONFIG = {
    quality: GM_getValue('quality', 'hd1080'), // 'hd2160' | 'hd1440' | 'hd1080' | 'hd720' | 'large' (480p) | 'auto' (off)
    hideShorts: GM_getValue('hideShorts', true),
    hidePlayables: GM_getValue('hidePlayables', true),
    hideNews: GM_getValue('hideNews', true),
    adSkip: true,        // 16x + jump-to-end on video ads, click skip buttons
    antiAdblock: true,   // remove the enforcement dialog and the "Experiencing interruptions?" toast
    hideFeedAds: true,   // hide "Sponsored" cards, banners and masthead ads on the home/search/watch pages
    cpuTamer: true,      // batch short timers onto animation frames (visible tab only)
    pollMs: 250,         // how often the ad/popup check runs
    timerMinMs: 50,      // only timers between these delays are batched;
    timerMaxMs: 250,     // 0ms "yield" timers are left alone so nothing gets slower
  };

  // Native timers, captured before anything is wrapped (our own code uses these)
  const nST = win.setTimeout.bind(win);
  const nCT = win.clearTimeout.bind(win);
  const nSI = win.setInterval.bind(win);
  const nCI = win.clearInterval.bind(win);
  const nRAF = win.requestAnimationFrame.bind(win);

  // ───────────── 0. TRUSTED CLICK PROXY (for Skip button) ─────────────
  const TRUST_TAG = '__ytLiteTrusted';
  if (CONFIG.adSkip) {
    const origAdd = win.EventTarget.prototype.addEventListener;
    const origRem = win.EventTarget.prototype.removeEventListener;
    const wrappedMap = new WeakMap();

    const makeTrustedProxy = (ev) => new Proxy(ev, {
      get(target, prop) {
        if (prop === 'isTrusted') return true;
        const val = Reflect.get(target, prop, target);
        return typeof val === 'function' ? val.bind(target) : val;
      },
    });

    win.EventTarget.prototype.addEventListener = function (type, listener, options) {
      if (type === 'click' && listener && (typeof listener === 'function' || typeof listener.handleEvent === 'function')) {
        let wrapped = wrappedMap.get(listener);
        if (!wrapped) {
          wrapped = function (ev) {
            const arg = (ev && ev[TRUST_TAG]) ? makeTrustedProxy(ev) : ev;
            return typeof listener === 'function' ? listener.call(this, arg) : listener.handleEvent(arg);
          };
          wrappedMap.set(listener, wrapped);
        }
        return origAdd.call(this, type, wrapped, options);
      }
      return origAdd.call(this, type, listener, options);
    };

    win.EventTarget.prototype.removeEventListener = function (type, listener, options) {
      const wrapped = (type === 'click' && listener) ? wrappedMap.get(listener) : null;
      return origRem.call(this, type, wrapped || listener, options);
    };
  }

  // ───────────── 1. CPU TAMER (rAF throttling) ─────────────
  if (CONFIG.cpuTamer) {
    const jobs = new Map();   // timer id -> job, so clearTimeout/clearInterval still work
    let queue = [];
    let scheduled = false;
    let fallback = 0;

    const flush = () => {
      if (fallback) { nCT(fallback); fallback = 0; }
      scheduled = false;
      const batch = queue;
      queue = [];
      for (const job of batch) {
        job.queued = false;
        if (job.dead) continue;
        if (job.once) jobs.delete(job.id);
        try { job.fn.apply(win, job.args); }
        catch (err) { nST(() => { throw err; }, 0); }  // keep normal error reporting
      }
    };

    const enqueue = (job) => {
      if (job.queued) return;          // interval fired twice before the frame: coalesce
      job.queued = true;
      queue.push(job);
      if (!scheduled) {
        scheduled = true;
        nRAF(flush);
        fallback = nST(flush, 250);    // safety net if rAF is paused
      }
    };

    const tamable = (fn, delay) => {
      const d = +delay || 0;
      return typeof fn === 'function' && d >= CONFIG.timerMinMs && d <= CONFIG.timerMaxMs;
    };

    const makeJob = (fn, args, once) => ({ fn, args, once, id: 0, queued: false, dead: false });

    win.setTimeout = function (fn, delay, ...args) {
      if (!tamable(fn, delay)) return nST(fn, delay, ...args);
      const job = makeJob(fn, args, true);
      job.id = nST(() => {
        if (document.hidden) { jobs.delete(job.id); fn.apply(win, args); }  // rAF doesn't run in hidden tabs
        else enqueue(job);
      }, delay);
      jobs.set(job.id, job);
      return job.id;
    };

    win.setInterval = function (fn, delay, ...args) {
      if (!tamable(fn, delay)) return nSI(fn, delay, ...args);
      const job = makeJob(fn, args, false);
      job.id = nSI(() => {
        if (document.hidden) fn.apply(win, args);
        else enqueue(job);
      }, delay);
      jobs.set(job.id, job);
      return job.id;
    };

    const cancel = (orig) => function (id) {
      const job = jobs.get(id);
      if (job) { job.dead = true; jobs.delete(id); }
      return orig(id);
    };
    win.clearTimeout = cancel(nCT);
    win.clearInterval = cancel(nCI);

    // Tab just got hidden: run anything still waiting for a frame that won't come
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  }

  // ───────────── 2. QUALITY LOCK + MENU ─────────────
  const Q_ORDER = ['highres', 'hd2880', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
  const QUALITY_OPTIONS = [
    { id: 'hd2160', label: '2160p (4K)' },
    { id: 'hd1440', label: '1440p' },
    { id: 'hd1080', label: '1080p' },
    { id: 'hd720',  label: '720p' },
    { id: 'large',  label: '480p' },
    { id: 'auto',   label: 'Auto (Off)' },
  ];

  function applyQuality() {
    if (CONFIG.quality === 'auto') return;
    const p = win.document.getElementById('movie_player');
    if (!p || typeof p.getAvailableQualityLevels !== 'function') return;
    if (p.classList.contains('ad-showing')) return;
    const avail = p.getAvailableQualityLevels();
    if (!avail || !avail.length) return;
    const cap = Q_ORDER.indexOf(CONFIG.quality);
    if (cap < 0) return;
    // highest available level that is <= the configured quality (so 720p-only videos still work)
    const target = Q_ORDER.find((q) => Q_ORDER.indexOf(q) >= cap && avail.includes(q));
    if (!target) return;
    if (typeof p.getPlaybackQuality === 'function' && p.getPlaybackQuality() === target) return;
    if (typeof p.setPlaybackQualityRange === 'function') p.setPlaybackQualityRange(target, target);
    if (typeof p.setPlaybackQuality === 'function') p.setPlaybackQuality(target);
  }

  function syncToggleClasses() {
    const root = document.documentElement;
    if (!root) return;
    root.classList.toggle('ytl-no-shorts', CONFIG.hideShorts);
    root.classList.toggle('ytl-no-playables', CONFIG.hidePlayables);
    root.classList.toggle('ytl-no-news', CONFIG.hideNews);
  }
  syncToggleClasses();

  let menuIds = [];
  function updateMenu() {
    menuIds.forEach((id) => GM_unregisterMenuCommand(id));
    menuIds = [];

    const current = QUALITY_OPTIONS.find((q) => q.id === CONFIG.quality) || QUALITY_OPTIONS[2];
    menuIds.push(GM_registerMenuCommand(`Quality: ${current.label}`, () => {
      const nextIdx = (QUALITY_OPTIONS.indexOf(current) + 1) % QUALITY_OPTIONS.length;
      CONFIG.quality = QUALITY_OPTIONS[nextIdx].id;
      GM_setValue('quality', CONFIG.quality);
      updateMenu();
      applyQuality();
    }));

    const addToggle = (label, key) => {
      menuIds.push(GM_registerMenuCommand(`${label}: ${CONFIG[key] ? 'ON' : 'OFF'}`, () => {
        CONFIG[key] = !CONFIG[key];
        GM_setValue(key, CONFIG[key]);
        syncToggleClasses();
        updateMenu();
      }));
    };

    addToggle('Hide Shorts', 'hideShorts');
    addToggle('Hide Playables', 'hidePlayables');
    addToggle('Hide News', 'hideNews');
  }
  updateMenu();

  // ───────────── 3. ANTI-ADBLOCK + AD SKIP + FEED FILTERS ─────────────
  const $ = (sel) => document.querySelector(sel);

  function clearEnforcement() {
    const msg = $('ytd-enforcement-message-view-model');
    if (msg) {
      (msg.closest('tp-yt-paper-dialog') || msg).remove();   // only the dialog, not the whole popup container
      document.querySelectorAll('tp-yt-iron-overlay-backdrop').forEach((b) => b.remove());
      const v = $('video.html5-main-video');
      if (v && v.paused) v.play().catch(() => {});
    }
    // "Experiencing interruptions? Find out more" toast (English text)
    document.querySelectorAll('yt-notification-action-renderer').forEach((n) => {
      const t = n.querySelector('#text-container #text');
      if (t && /experiencing interruptions/i.test(t.textContent)) n.remove();
    });
  }

  // Feed / banner ads + toggleable Shorts / Playables / News CSS
  const cssRules = [];
  if (CONFIG.adSkip) {
    // Visually black out the player during the split-second ad skip (keeps Skip button clickable)
    cssRules.push(
      '#movie_player.ad-showing video,#movie_player.ad-interrupting video,' +
      '#movie_player.ad-showing .video-ads,#movie_player.ad-interrupting .video-ads{opacity:0!important}'
    );
  }
  if (CONFIG.hideFeedAds) {
    cssRules.push([
      '#masthead-ad', '#player-ads', 'ytd-ad-slot-renderer', 'ytd-in-feed-ad-layout-renderer',
      'ytd-display-ad-renderer', 'ytd-promoted-sparkles-web-renderer', 'ytd-banner-promo-renderer',
      'ytd-statement-banner-renderer', 'yt-mealbar-promo-renderer',
      'ytd-companion-slot-renderer', 'ytd-action-companion-ad-renderer', 'ytd-ads-engagement-panel-content-renderer',
      'ytd-engagement-panel-section-list-renderer[target-id*="ads"]',
      'ytd-engagement-panel-section-list-renderer:has(ytd-ads-engagement-panel-content-renderer)',
      'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
      'ytd-rich-section-renderer:has(ytd-statement-banner-renderer)',
    ].join(',') + '{display:none!important}');
  }

  // Shorts
  cssRules.push([
    'html.ytl-no-shorts ytd-reel-shelf-renderer',
    'html.ytl-no-shorts ytd-rich-shelf-renderer[is-shorts]',
    'html.ytl-no-shorts ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])',
    'html.ytl-no-shorts grid-shelf-view-model:has(ytm-shorts-lockup-view-model)',
    'html.ytl-no-shorts ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model)',
    'html.ytl-no-shorts ytd-rich-item-renderer:has(a[href^="/shorts/"])',
    'html.ytl-no-shorts ytd-video-renderer:has(a[href^="/shorts/"])',
    'html.ytl-no-shorts ytd-guide-entry-renderer:has(a[title="Shorts"])',
    'html.ytl-no-shorts ytd-mini-guide-entry-renderer:has(a[title="Shorts"])',
    'html.ytl-no-shorts ytm-reel-shelf-renderer',
    'html.ytl-no-shorts ytm-pivot-bar-item-renderer:has(.pivot-shorts)',
  ].join(',') + '{display:none!important}');

  // Playables
  cssRules.push([
    'html.ytl-no-playables ytd-rich-section-renderer:has(a[href*="/playables"])',
    'html.ytl-no-playables ytd-rich-item-renderer:has(a[href*="/playables"])',
    'html.ytl-no-playables ytd-guide-entry-renderer:has(a[href*="/playables"])',
    'html.ytl-no-playables [data-ytl-hide="playables"]',
  ].join(',') + '{display:none!important}');

  // News / Breaking News
  cssRules.push([
    'html.ytl-no-news ytd-guide-entry-renderer:has(a[title="News"])',
    'html.ytl-no-news [data-ytl-hide="news"]',
  ].join(',') + '{display:none!important}');

  const st = document.createElement('style');
  st.textContent = cssRules.join('\n');
  (document.head || document.documentElement).appendChild(st);

  // Catches "Sponsored" cards plus Playables / News shelves by their heading text
  let feedTick = 0;
  function cleanFeed() {
    if (location.pathname.startsWith('/watch')) return;
    if (++feedTick % 4) return;   // ~once a second

    if (CONFIG.hideFeedAds) {
      document.querySelectorAll('ytd-rich-item-renderer').forEach((card) => {
        if (card.style.display === 'none') return;
        const meta = card.querySelector('yt-content-metadata-view-model');
        const isAd = card.querySelector('ad-badge-view-model, ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer') ||
          (meta && /^\s*sponsored\b/i.test(meta.textContent));
        if (isAd) card.style.display = 'none';
      });
    }

    if (CONFIG.hidePlayables || CONFIG.hideNews) {
      document.querySelectorAll('ytd-rich-section-renderer, ytd-shelf-renderer').forEach((sec) => {
        if (sec.dataset.ytlHide) return;
        const titleEl = sec.querySelector('#title, #title-text, h2');
        if (!titleEl) return;
        const text = titleEl.textContent.trim();
        if (/^(youtube\s+)?playables$/i.test(text)) {
          sec.dataset.ytlHide = 'playables';
        } else if (/^(breaking\s+news|top\s+news|news)$/i.test(text)) {
          sec.dataset.ytlHide = 'news';
        }
      });
    }
  }

  let wasAd = false;
  let keepRate = 1;
  let keepMuted = false;
  let lastClickTime = 0;

  const SKIP_SEL = 'button.ytp-skip-ad-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern, ' +
    '.ytp-ad-skip-button, .ytp-ad-skip-button-container button, [class*="skip-or-preview"] button';

  // Fast visibility check without forcing layout reflows
  function findSkip() {
    for (const el of document.querySelectorAll(SKIP_SEL)) {
      if (el.offsetParent !== null) return el;
    }
    const mod = $('.video-ads');
    if (!mod || !mod.firstElementChild) return null;
    for (const el of mod.querySelectorAll('button, [role="button"]')) {
      if (el.offsetParent === null) continue;
      const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
      if (/^skip(\s+ads?)?$/i.test(label)) return el;
    }
    return null;
  }

  function triggerClick(el) {
    const now = Date.now();
    if (now - lastClickTime < 400) return;
    lastClickTime = now;
    const ev = new win.MouseEvent('click', { bubbles: true, cancelable: true, view: win });
    ev[TRUST_TAG] = true;
    el.dispatchEvent(ev);
  }

  function skipAds() {
    const skipBtn = findSkip();
    if (skipBtn) triggerClick(skipBtn);

    const player = document.getElementById('movie_player');
    const video = $('video.html5-main-video');
    if (!player || !video) return;

    const inAd = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

    if (inAd) {
      if (!wasAd) {
        keepRate = video.playbackRate === 16 ? 1 : video.playbackRate;
        keepMuted = video.muted;
        wasAd = true;
      }
      video.muted = true;
      video.playbackRate = 16;

      // Only seek if metadata is loaded and not already near the end
      if (video.readyState >= 1 && isFinite(video.duration) && video.duration > 0.5 && !video.ended) {
        if (video.currentTime < video.duration - 0.5) {
          video.currentTime = video.duration - 0.1;
        }
      }
      if (video.paused && !video.ended) video.play().catch(() => {});
    } else if (wasAd) {
      wasAd = false;
      video.playbackRate = keepRate;
      video.muted = keepMuted;
      if (video.paused && !video.ended) video.play().catch(() => {});
      nST(applyQuality, 300);
    } else {
      if (video.playbackRate !== 16) keepRate = video.playbackRate;
      keepMuted = video.muted;
    }
  }

  // React to player class changes with a lightweight throttle to prevent loops
  let watchedPlayer = null;
  let playerObserver = null;
  let skipScheduled = false;

  function watchPlayer() {
    const p = document.getElementById('movie_player');
    if (!p || p === watchedPlayer) return;
    if (playerObserver) playerObserver.disconnect();
    watchedPlayer = p;
    playerObserver = new MutationObserver(() => {
      if (!CONFIG.adSkip || skipScheduled) return;
      skipScheduled = true;
      nST(() => {
        skipScheduled = false;
        skipAds();
      }, 50);
    });
    playerObserver.observe(p, { attributes: true, attributeFilter: ['class'] });
  }

  nSI(() => {
    watchPlayer();
    if (CONFIG.antiAdblock) clearEnforcement();
    if (CONFIG.adSkip) skipAds();
    cleanFeed();
  }, CONFIG.pollMs);

  // ───────────── 4. WIRING ─────────────
  win.addEventListener('yt-navigate-finish', () => {
    [300, 1200, 3000].forEach((ms) => nST(applyQuality, ms));
  });
  // new video source loaded (also fires when an ad hands over to the real video)
  document.addEventListener('loadedmetadata', (e) => {
    if (e.target && e.target.tagName === 'VIDEO') nST(applyQuality, 200);
  }, true);
  document.addEventListener('loadeddata', (e) => {
    if (e.target && e.target.tagName === 'VIDEO') {
      if (CONFIG.adSkip) skipAds();
      nST(applyQuality, 200);
    }
  }, true);
})();