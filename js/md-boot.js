/* ============================================================
 * Full-screen boot loader (takes over the theme #loading-box)
 * ------------------------------------------------------------
 * Layout  : avatar + site name + progress bar / percent
 *           + cmd-style console + skip hint
 * Progress: time curve + real milestones (DOMContentLoaded / load)
 * Console : every line carries a fixed-width STATUS field tag,
 *           and the terminal bar shows the live state machine
 * States  : BOOT -> LOAD -> READY -> DONE  (or OFFLINE / SKIP)
 * Offline : warns in the console and reveals a Retry button
 * Entry   : _config.solitude.yml -> loading.fullpage: true
 * ============================================================ */
(function () {
  "use strict";
  if (window.__mdBootInit) return;
  window.__mdBootInit = 1;

  var MIN_MS = 720; /* min visible duration, avoid a one-frame flash */
  var STEP_MS = 105; /* delay between console lines */
  var MAX_WAIT = 10000; /* hard cap: stop waiting, let the user in */
  var OFFLINE_GRACE = 12000; /* extra wait when offline before letting in */

  /* fixed-width tags so every line lines up in the mono grid */
  var TAGS = {
    cmd: "$",
    ok: "[ OK ]",
    warn: "[WARN]",
    err: "[FAIL]",
    skip: "[SKIP]",
    done: "[DONE]"
  };

  var t0 = window.performance && performance.now ? performance.now() : Date.now();
  function elapsed() {
    return (window.performance && performance.now ? performance.now() : Date.now()) - t0;
  }

  var host = null; /* #loading-box */
  var root = null; /* .md-boot */
  var ui = {};
  var queue = [];
  var draining = false;
  var mounted = false;
  var finished = false;
  var ended = false;
  var skipped = false;
  var loadDone = false;
  var netLogged = false;
  var pct = 0;
  var target = 4;

  /* ---------------- helpers ---------------- */
  function siteName() {
    var t = document.title || "";
    var parts = t.split("|");
    var name = (parts[parts.length - 1] || "").trim();
    return name || t || "site";
  }

  function countRes() {
    var out = { css: 0, js: 0, img: 0, font: 0, total: 0 };
    if (!window.performance || !performance.getEntriesByType) return out;
    var list = performance.getEntriesByType("resource") || [];
    for (var i = 0; i < list.length; i++) {
      var u = (list[i].name || "").split("?")[0].toLowerCase();
      out.total++;
      if (/\.css$/.test(u)) out.css++;
      else if (/\.m?js$/.test(u)) out.js++;
      else if (/\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(u)) out.img++;
      else if (/\.(woff2?|ttf|otf|eot)$/.test(u)) out.font++;
    }
    return out;
  }

  function netUp() {
    return typeof navigator.onLine === "boolean" ? navigator.onLine : true;
  }

  /* ---------------- console ---------------- */
  function line(kind, text, note) {
    if (!ui.log) return;
    var row = document.createElement("div");
    row.className = "md-boot-line ln-" + kind;
    var em = document.createElement("em");
    em.className = "md-ok";
    em.textContent = TAGS[kind] || TAGS.ok;
    var b = document.createElement("b");
    b.className = "md-txt";
    b.textContent = text;
    row.appendChild(em);
    row.appendChild(b);
    if (note) {
      var i = document.createElement("i");
      i.className = "md-note";
      i.textContent = note;
      row.appendChild(i);
    }
    /* the live row always stays last */
    if (liveRow && liveRow.parentNode === ui.log) ui.log.insertBefore(row, liveRow);
    else ui.log.appendChild(row);
    while (ui.log.children.length > 9) ui.log.removeChild(ui.log.firstChild);
    ui.log.scrollTop = ui.log.scrollHeight;
  }

  /* ---------------- live row (refreshed in place) ---------------- */
  var liveRow = null;
  var liveTimer = 0;
  var spinIdx = 0;
  var SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

  function startLive() {
    if (!ui.log || liveRow) return;
    liveRow = document.createElement("div");
    liveRow.className = "md-boot-line ln-live";
    var em = document.createElement("em");
    em.className = "md-ok";
    em.textContent = SPIN.charAt(0);
    var b = document.createElement("b");
    b.className = "md-txt";
    b.textContent = "requesting entry document";
    liveRow.appendChild(em);
    liveRow.appendChild(b);
    ui.log.appendChild(liveRow);
    liveTimer = setInterval(function () {
      if (!liveRow) return;
      spinIdx++;
      var c = countRes();
      var kb = 0;
      try {
        var arr = performance.getEntriesByType("resource") || [];
        for (var i = 0; i < arr.length; i++) kb += arr[i].transferSize || 0;
      } catch (e) {}
      liveRow.querySelector(".md-ok").textContent = SPIN.charAt(spinIdx % SPIN.length);
      liveRow.querySelector(".md-txt").textContent =
        "downloading · " + c.total + " files" + (kb > 0 ? " · " + Math.round(kb / 1024) + " KB" : "");
      if (elapsed() > 400) setStage("正在下载样式与脚本");
    }, 180);
  }

  function stopLive() {
    clearInterval(liveTimer);
    liveTimer = 0;
    if (liveRow && liveRow.parentNode) liveRow.parentNode.removeChild(liveRow);
    liveRow = null;
  }

  function drain() {
    if (draining) return;
    if (!queue.length) {
      maybeFinish();
      return;
    }
    draining = true;
    (function step() {
      var item = queue.shift();
      if (item) line(item[0], item[1], item[2]);
      if (queue.length) setTimeout(step, STEP_MS);
      else {
        draining = false;
        maybeFinish();
      }
    })();
  }

  function push(kind, text, note) {
    if (skipped || ended) return;
    queue.push([kind, text, note]);
    drain();
  }

  function setStage(text) {
    if (ui.stage) ui.stage.textContent = text;
  }

  /* the STATUS field shown on the right of the terminal bar */
  function setState(s) {
    if (ui.state) ui.state.textContent = "STATUS: " + s;
  }

  /* ---------------- network / retry ---------------- */
  function paintNet() {
    if (!ui.net || ended) return;
    if (netUp()) {
      ui.net.classList.remove("is-on");
      if (ui.retry) ui.retry.disabled = false;
      return;
    }
    ui.net.classList.add("is-on");
    if (!finished) setState("OFFLINE");
    if (!netLogged) {
      netLogged = true;
      push("warn", "network offline", "cache only");
    }
  }

  function retry() {
    if (ended) return;
    if (ui.retry) ui.retry.disabled = true;
    setState("RETRY");
    push("warn", "reloading page", "please wait");
    setTimeout(function () {
      location.reload();
    }, 260);
  }

  /* ---------------- progress ---------------- */
  function paint() {
    var v = Math.max(0, Math.min(100, pct));
    if (ui.fill) ui.fill.style.width = v.toFixed(2) + "%";
    if (ui.pct) ui.pct.textContent = Math.round(v) + "%";
    if (root) root.setAttribute("aria-valuenow", String(Math.round(v)));
  }

  function bump(v) {
    if (v > target) target = v;
  }

  function tick() {
    var floor = 5 + Math.min(76, elapsed() / 44); /* ~3.3s to reach 81% */
    if (floor > target) target = floor;
    pct += (target - pct) * 0.085;
    if (target - pct < 0.35) pct = target;
    paint();
    if (finished && pct >= 99.2) {
      pct = 100;
      paint();
      hide();
      return;
    }
    /* a timer, not rAF: background tabs and headless envs freeze rAF,
       which would leave the bar stuck at 0% forever */
    setTimeout(tick, 16);
  }

  function maybeFinish() {
    if (finished || draining || queue.length || !loadDone) return;
    if (elapsed() < MIN_MS) {
      setTimeout(maybeFinish, MIN_MS - elapsed() + 20);
      return;
    }
    finished = true;
    setStage("已就绪");
    setState("DONE");
    /* only hide the offline banner once we are actually back online */
    if (ui.net && netUp()) ui.net.classList.remove("is-on");
    bump(100);
  }

  /* ---------------- teardown ---------------- */
  function hide() {
    if (ended) return;
    ended = true;
    if (host) host.classList.remove("is-booting");
    if (root) root.classList.add("is-out");
    /* fade the theme backdrop first (hidden behind our overlay), then
       drop our own overlay so no light frame flashes between them */
    if (window.Solitude && typeof window.Solitude.endLoading === "function") {
      window.Solitude.endLoading();
    } else if (host) {
      host.classList.add("loaded");
    }
    setTimeout(function () {
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
    }, 320);
  }

  function skip() {
    if (ended || skipped) return;
    skipped = true;
    queue.length = 0;
    draining = false;
    line("skip", "skipped, entering now");
    setState("SKIP");
    finished = true;
    loadDone = true;
    bump(100);
    pct = 100;
    paint();
    setTimeout(hide, 200);
  }

  /* ---------------- mount ---------------- */
  function build() {
    if (mounted || !host) return;
    mounted = true;

    /* 锁住主题那层背景：主题 preloader 会在 window.load（以及 5s 兜底）时
       无条件 endLoading，若它先跑，加载页背景就淡出、页面提前露出来。
       is-booting 期间 CSS 强制 opacity:1，直到我们主动放手。 */
    host.classList.add("is-booting");
    host.classList.remove("loaded");

    root = document.createElement("div");
    root.className = "md-boot";
    root.setAttribute("role", "progressbar");
    root.setAttribute("aria-valuemin", "0");
    root.setAttribute("aria-valuemax", "100");
    root.setAttribute("aria-valuenow", "0");
    root.setAttribute("aria-live", "polite");
    root.innerHTML =
      '<div class="md-boot-card">' +
      '<div class="md-boot-top">' +
      '<span class="md-boot-avatar"><img src="/img/brand/avatar-anim.webp" alt="" width="64" height="64" decoding="async"></span>' +
      '<span class="md-boot-id"><b></b><i data-md-boot-stage>正在解析文档</i></span>' +
      '<span class="md-boot-pct" data-md-boot-pct>0%</span>' +
      "</div>" +
      '<div class="md-boot-track"><span class="md-boot-fill" data-md-boot-fill></span></div>' +
      '<div class="md-boot-term">' +
      '<div class="md-boot-term-bar"><span></span><span></span><span></span><em>boot.log</em><i data-md-boot-state>STATUS: BOOT</i></div>' +
      '<div class="md-boot-log" data-md-boot-log></div>' +
      "</div>" +
      '<div class="md-boot-net" data-md-boot-net>' +
      '<span class="md-boot-net-txt"><i class="fas fa-triangle-exclamation"></i>当前处于离线状态，缓存文件可能不完整。</span>' +
      '<button type="button" class="md-boot-retry" data-md-boot-retry><i class="fas fa-rotate-right"></i>重试</button>' +
      "</div>" +
      '<p class="md-boot-hint"><i class="fas fa-hand-pointer"></i>如果你不想等待，可以点击屏幕跳过。</p>' +
      "</div>";

    host.appendChild(root);

    ui.log = root.querySelector("[data-md-boot-log]");
    ui.fill = root.querySelector("[data-md-boot-fill]");
    ui.pct = root.querySelector("[data-md-boot-pct]");
    ui.stage = root.querySelector("[data-md-boot-stage]");
    ui.state = root.querySelector("[data-md-boot-state]");
    ui.net = root.querySelector("[data-md-boot-net]");
    ui.retry = root.querySelector("[data-md-boot-retry]");
    var nameEl = root.querySelector(".md-boot-id b");
    if (nameEl) nameEl.textContent = siteName();

    root.addEventListener("click", skip, false);
    if (ui.retry) {
      ui.retry.addEventListener(
        "click",
        function (e) {
          e.preventDefault();
          e.stopPropagation(); /* do not trigger the skip handler */
          retry();
        },
        false
      );
    }

    push("cmd", 'hexo boot --site "' + siteName() + '"');
    paintNet();
    startLive();
    paint();
    tick();
  }

  function tryMount() {
    if (mounted) return true;
    host = document.getElementById("loading-box");
    if (!host) return false;
    build();
    return mounted;
  }

  /* ---------------- phases ---------------- */
  function bind() {
    function onDCL() {
      stopLive();
      var c = countRes();
      bump(56);
      setStage("正在加载样式与脚本");
      setState("LOAD");
      push("ok", "DOM parsed", elapsed().toFixed(0) + " ms");
      push("ok", "stylesheets · " + c.css);
      push("ok", "scripts · " + c.js);
      if (c.img) push("ok", "images & icons · " + c.img);
      if (c.font) push("ok", "fonts · " + c.font);
    }

    function onLoad() {
      loadDone = true;
      bump(94);
      setStage("正在准备交互");
      setState("READY");
      push("ok", "all assets ready", (elapsed() / 1000).toFixed(2) + " s");
      push("ok", "init comments / search / player");
      if (!netUp()) {
        push("warn", "loaded from cache", "offline");
        if (ui.net) ui.net.classList.add("is-on");
      }
      setTimeout(function () {
        if (!ended && root) {
          line("done", "Welcome back, ready");
          drain();
        }
      }, STEP_MS * 2);
    }

    var rs = document.readyState;
    if (rs === "loading") {
      document.addEventListener("DOMContentLoaded", onDCL, { once: true });
    } else {
      onDCL();
    }
    if (rs === "complete") {
      onLoad();
    } else {
      window.addEventListener("load", onLoad, { once: true });
    }

    /* in-site navigation: never replay the loader */
    document.addEventListener("pjax:send", function () {
      if (host) {
        host.classList.remove("is-booting");
        host.classList.add("is-pjax");
      }
    });
    document.addEventListener("pjax:complete", function () {
      if (host) host.classList.remove("is-pjax");
    });

    window.addEventListener("online", function () {
      netLogged = false;
      paintNet();
      if (!finished) push("ok", "network back online", "resuming");
    });
    window.addEventListener("offline", function () {
      netLogged = false;
      paintNet();
    });

    setTimeout(function () {
      if (ended) return;
      /* still stalled while offline: hold the loader and offer a Retry */
      if (!netUp() && !loadDone) {
        setState("OFFLINE");
        if (ui.net) ui.net.classList.add("is-on");
        bump(88);
        push("warn", "load stalled", "retry or skip");
        setTimeout(function () {
          if (ended || finished) return;
          loadDone = true;
          bump(100);
          setStage("离线放行");
          drain(); /* 放行后必须把队列推完，否则 finished 永远不会置位 */
        }, OFFLINE_GRACE);
        return;
      }
      loadDone = true;
      bump(100);
      setStage("即将完成");
      /* 兜底放行：外部资源一直挂着时 load 事件不会触发，
         之前这里只改了 loadDone 却没触发收尾，加载页会一直停在 90% 不退场 */
      drain();
    }, MAX_WAIT);

    /* tab back to foreground: recover from frozen timers */
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible" || ended) return;
      if (finished && pct >= 99.2) {
        pct = 100;
        paint();
        hide();
      }
    });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    if (tryMount()) {
      bind();
      return;
    }
    if (window.MutationObserver) {
      var mo = new MutationObserver(function () {
        if (tryMount()) {
          mo.disconnect();
          bind();
        }
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(function () {
        mo.disconnect();
      }, MAX_WAIT);
    } else {
      document.addEventListener("DOMContentLoaded", function () {
        if (tryMount()) bind();
      });
    }
  }

  boot();
})();
