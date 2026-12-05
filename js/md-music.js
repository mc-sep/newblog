/* ============================================================
 * 音乐播放器升级版（md-music.js）
 * ------------------------------------------------------------
 * 左下角胶囊保持不变，点击胶囊打开「仿黑胶」浮动面板：
 *   · 黑胶唱片（封面当唱片标签，播放时旋转，唱臂落下）
 *   · 曲名 / 歌手 / 实时进度（可拖动）
 *   · 上一首 / 播放暂停 / 下一首
 *   · 循环模式：列表循环 → 单曲循环 → 随机播放 → 顺序播放
 *   · 音量滑块（独立于设置面板的页面音量，仅作用于播放器）
 *   · 播放列表
 *
 * 面板沿用设置面板（中控台）的 M3 卡片语言：圆角、玻璃、留白，
 * 但只占右下角一小块，不铺满屏幕。
 * ============================================================ */
(function () {
  "use strict";

  var PANEL_ID = "md-mp";
  var VOL_KEY = "md-music:volume";
  var MODE_KEY = "md-music:mode";
  var COVER_FALLBACK = "/img/brand/avatar-anim.webp";

  var MODES = [
    { id: "list", title: "列表循环", icon: "fa-repeat", loop: "all", order: "list" },
    { id: "one", title: "单曲循环", icon: "fa-repeat", badge: "1", loop: "one", order: "list" },
    { id: "shuffle", title: "随机播放", icon: "fa-shuffle", loop: "all", order: "random" },
    { id: "none", title: "顺序播放", icon: "fa-arrow-right-long", loop: "none", order: "list" }
  ];

  var ap = null;
  var panel = null;
  var ui = {};
  var seeking = false;
  var draggingVol = false;
  var modeIndex = 0;
  var toastTimer = null;

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function store() {
    try {
      return window.localStorage;
    } catch (e) {
      return { getItem: function () { return null; }, setItem: function () {} };
    }
  }

  function readVol() {
    var raw = store().getItem(VOL_KEY);
    if (raw === null || raw === "") return null;
    var n = parseFloat(raw);
    if (isNaN(n)) return null;
    /* 存的是 0-100 的百分数，兼容偶尔写进来的 0-1 小数 */
    if (n > 1) n = n / 100;
    return Math.min(1, Math.max(0, n));
  }

  function readMode() {
    var raw = store().getItem(MODE_KEY);
    for (var i = 0; i < MODES.length; i++) {
      if (MODES[i].id === raw) return i;
    }
    return 0;
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* ---------------- 面板骨架 ---------------- */
  function build() {
    if (panel) return panel;
    panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.className = "md-mp";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "音乐播放器");
    panel.hidden = true;
    panel.innerHTML =
      '<div class="md-mp-head">' +
      '<span class="md-mp-kicker">NOW PLAYING</span>' +
      '<span class="md-mp-badge" data-mp-state>已暂停</span>' +
      '<button type="button" class="md-mp-icon md-mp-close" data-mp-close aria-label="收起播放器"><i class="fas fa-xmark"></i></button>' +
      "</div>" +
      '<div class="md-mp-stage">' +
      '<div class="md-mp-disc" data-mp-disc>' +
      '<div class="md-mp-platter">' +
      '<div class="md-mp-vinyl"></div>' +
      '<div class="md-mp-label"><img data-mp-cover alt="" decoding="async"><i class="fas fa-music"></i></div>' +
      '<span class="md-mp-spindle"></span>' +
      "</div>" +
      "</div>" +
      '<div class="md-mp-arm" data-mp-arm><span class="md-mp-arm-base"></span><span class="md-mp-arm-bar"></span></div>' +
      "</div>" +
      '<div class="md-mp-meta">' +
      '<b data-mp-title>尚未开始播放</b>' +
      '<span data-mp-artist>点击播放按钮开始</span>' +
      "</div>" +
      '<div class="md-mp-progress">' +
      '<span class="md-mp-time" data-mp-cur>0:00</span>' +
      '<input type="range" class="md-mp-range" data-mp-seek min="0" max="1000" step="1" value="0" aria-label="播放进度">' +
      '<span class="md-mp-time" data-mp-dur>0:00</span>' +
      "</div>" +
      '<div class="md-mp-ctrl">' +
      '<button type="button" class="md-mp-icon md-mp-mode" data-mp-mode aria-label="循环模式"></button>' +
      '<button type="button" class="md-mp-icon" data-mp-prev aria-label="上一首"><i class="fas fa-backward-step"></i></button>' +
      '<button type="button" class="md-mp-icon md-mp-play" data-mp-play aria-label="播放"><i class="fas fa-play"></i></button>' +
      '<button type="button" class="md-mp-icon" data-mp-next aria-label="下一首"><i class="fas fa-forward-step"></i></button>' +
      '<button type="button" class="md-mp-icon" data-mp-list aria-label="播放列表"><i class="fas fa-list-ul"></i></button>' +
      "</div>" +
      '<div class="md-mp-volrow">' +
      '<button type="button" class="md-mp-icon md-mp-mute" data-mp-mute aria-label="静音"><i class="fas fa-volume-high"></i></button>' +
      '<input type="range" class="md-mp-range md-mp-vrange" data-mp-vol min="0" max="100" step="1" value="80" aria-label="音量">' +
      '<span class="md-mp-volnum" data-mp-volnum>80%</span>' +
      "</div>" +
      '<div class="md-mp-listwrap" data-mp-listwrap hidden>' +
      '<ul class="md-mp-list" data-mp-tracks></ul>' +
      "</div>" +
      '<div class="md-mp-toast" data-mp-toast></div>';

    document.body.appendChild(panel);

    ui = {
      state: $("[data-mp-state]", panel),
      disc: $("[data-mp-disc]", panel),
      arm: $("[data-mp-arm]", panel),
      cover: $("[data-mp-cover]", panel),
      title: $("[data-mp-title]", panel),
      artist: $("[data-mp-artist]", panel),
      cur: $("[data-mp-cur]", panel),
      dur: $("[data-mp-dur]", panel),
      seek: $("[data-mp-seek]", panel),
      mode: $("[data-mp-mode]", panel),
      play: $("[data-mp-play]", panel),
      prev: $("[data-mp-prev]", panel),
      next: $("[data-mp-next]", panel),
      listBtn: $("[data-mp-list]", panel),
      listWrap: $("[data-mp-listwrap]", panel),
      list: $("[data-mp-tracks]", panel),
      mute: $("[data-mp-mute]", panel),
      vol: $("[data-mp-vol]", panel),
      volnum: $("[data-mp-volnum]", panel),
      toast: $("[data-mp-toast]", panel)
    };

    bindUi();
    renderMode(readMode(), true);
    return panel;
  }

  function toast(text) {
    if (!ui.toast) return;
    ui.toast.textContent = text;
    ui.toast.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      ui.toast.classList.remove("is-on");
    }, 1300);
  }

  /* ---------------- 面板交互 ---------------- */
  function bindUi() {
    ui.play.addEventListener("click", function () {
      if (!ap) return;
      if (ap.audio && ap.audio.paused) ap.play();
      else ap.pause();
    });

    ui.prev.addEventListener("click", function () {
      if (ap) ap.skipBack();
    });

    ui.next.addEventListener("click", function () {
      if (ap) ap.skipForward();
    });

    ui.mode.addEventListener("click", function () {
      renderMode((modeIndex + 1) % MODES.length);
      toast(MODES[modeIndex].title);
    });

    ui.listBtn.addEventListener("click", function () {
      var open = ui.listWrap.hidden;
      ui.listWrap.hidden = !open;
      ui.listBtn.classList.toggle("is-on", open);
      if (open) renderList();
    });

    ui.seek.addEventListener("input", function () {
      seeking = true;
      var dur = ap && ap.audio ? ap.audio.duration : 0;
      var t = (parseInt(ui.seek.value, 10) / 1000) * (isFinite(dur) ? dur : 0);
      ui.cur.textContent = fmt(t);
      ui.seek.style.setProperty("--mp-fill", (parseInt(ui.seek.value, 10) / 10) + "%");
    });

    ui.seek.addEventListener("change", function () {
      var dur = ap && ap.audio ? ap.audio.duration : 0;
      var t = (parseInt(ui.seek.value, 10) / 1000) * (isFinite(dur) ? dur : 0);
      if (ap) ap.seek(t);
      seeking = false;
    });

    ui.vol.addEventListener("input", function () {
      draggingVol = true;
      applyVol(parseInt(ui.vol.value, 10) / 100, true);
      ui.volnum.textContent = ui.vol.value + "%";
      ui.vol.style.setProperty("--mp-fill", ui.vol.value + "%");
    });

    ui.vol.addEventListener("change", function () {
      draggingVol = false;
    });

    ui.mute.addEventListener("click", function () {
      if (!ap || !ap.audio) return;
      var muted = !ap.audio.muted && ap.audio.volume > 0;
      ap.audio.muted = muted;
      if (!muted && ap.audio.volume === 0) applyVol(0.6, true);
      syncVolume();
    });

    ui.cover.addEventListener("error", function () {
      ui.cover.removeAttribute("src");
      ui.cover.classList.add("is-void");
    });

    $("[data-mp-close]", panel).addEventListener("click", close);
  }

  function applyVol(v, silent) {
    if (!ap) return;
    v = Math.min(1, Math.max(0, v));
    try {
      ap.volume(v, true);
    } catch (e) {
      if (ap.audio) ap.audio.volume = v;
    }
    if (ap.audio) ap.audio.muted = false;
    store().setItem(VOL_KEY, String(Math.round(v * 100)));
    if (!silent) syncVolume();
  }

  function syncVolume() {
    if (!ui.vol || !ap || !ap.audio) return;
    var v = ap.audio.muted ? 0 : ap.audio.volume;
    if (!draggingVol) {
      ui.vol.value = String(Math.round(v * 100));
      ui.vol.style.setProperty("--mp-fill", Math.round(v * 100) + "%");
    }
    ui.volnum.textContent = Math.round(v * 100) + "%";
    var icon = "fa-volume-high";
    if (v === 0) icon = "fa-volume-xmark";
    else if (v < 0.45) icon = "fa-volume-low";
    var el = ui.mute.querySelector("i");
    if (el) el.className = "fas " + icon;
  }

  function renderMode(index, silent) {
    modeIndex = index;
    var m = MODES[index];
    ui.mode.innerHTML =
      '<i class="fas ' + m.icon + '"></i>' +
      (m.badge ? '<b class="md-mp-mode-badge">' + m.badge + "</b>" : "");
    ui.mode.title = m.title;
    ui.mode.setAttribute("aria-label", "循环模式：" + m.title);
    ui.mode.classList.toggle("is-on", m.id !== "list");
    store().setItem(MODE_KEY, m.id);
    if (ap) {
      /* APlayer 在 ended 时直接读 options.loop / options.order */
      ap.options.loop = m.loop;
      ap.options.order = m.order;
      if (typeof ap.volume === "function") {
        /* 切换 order 后 randomOrder 需要重建，长度不变时仍可用 */
        if (!ap.randomOrder || ap.randomOrder.length !== (ap.list.audios || []).length) {
          ap.randomOrder = (ap.list.audios || []).map(function (_, i) { return i; });
        }
      }
    }
    if (!silent) store().setItem(MODE_KEY, m.id);
  }

  /* ---------------- 播放器同步 ---------------- */
  function currentAudios() {
    return (ap && ap.list && ap.list.audios) || [];
  }

  function currentIndex() {
    return (ap && ap.list && typeof ap.list.index === "number") ? ap.list.index : 0;
  }

  function paintMeta() {
    var audios = currentAudios();
    var audio = audios[currentIndex()] || null;
    if (!audio) {
      ui.title.textContent = "尚未开始播放";
      ui.artist.textContent = "点击播放按钮开始";
      return;
    }
    ui.title.textContent = audio.name || "未知曲目";
    ui.title.title = audio.name || "";
    ui.artist.textContent = audio.artist || "未知歌手";
    ui.artist.title = audio.artist || "";
    var cover = audio.cover || COVER_FALLBACK;
    if (ui.cover.getAttribute("src") !== cover) {
      ui.cover.classList.remove("is-void");
      ui.cover.setAttribute("src", cover);
    }
  }

  function paintTime() {
    if (!ap || !ap.audio) return;
    var dur = ap.audio.duration;
    var cur = ap.audio.currentTime;
    ui.dur.textContent = fmt(dur);
    if (!seeking) {
      ui.cur.textContent = fmt(cur);
      var p = isFinite(dur) && dur > 0 ? (cur / dur) * 1000 : 0;
      ui.seek.value = String(Math.round(p));
      ui.seek.style.setProperty("--mp-fill", (p / 10) + "%");
    }
  }

  function paintPlayState() {
    var playing = !!(ap && ap.audio && !ap.audio.paused);
    ui.play.innerHTML = '<i class="fas ' + (playing ? "fa-pause" : "fa-play") + '"></i>';
    ui.play.setAttribute("aria-label", playing ? "暂停" : "播放");
    ui.disc.classList.toggle("is-spin", playing);
    ui.arm.classList.toggle("is-on", playing);
    ui.state.textContent = playing ? "播放中" : "已暂停";
    ui.state.classList.toggle("is-live", playing);
  }

  function renderList() {
    if (!ui.list) return;
    var audios = currentAudios();
    if (!audios.length) {
      ui.list.innerHTML = '<li class="md-mp-li is-empty">播放列表尚未加载</li>';
      return;
    }
    var idx = currentIndex();
    var html = "";
    for (var i = 0; i < audios.length; i++) {
      html +=
        '<li class="md-mp-li' + (i === idx ? " is-active" : "") + '" data-mp-track="' + i + '">' +
        '<span class="md-mp-li-no">' + (i + 1) + "</span>" +
        '<span class="md-mp-li-txt"><b>' + esc(audios[i].name || "未知曲目") + "</b><i>" +
        esc(audios[i].artist || "") + "</i></span>" +
        (i === idx ? '<span class="md-mp-li-wave"><b></b><b></b><b></b></span>' : "") +
        "</li>";
    }
    ui.list.innerHTML = html;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function bindListDelegate() {
    if (!ui.list || ui.list.__bound) return;
    ui.list.__bound = true;
    ui.list.addEventListener("click", function (e) {
      var li = e.target.closest("[data-mp-track]");
      if (!li || !ap) return;
      var i = parseInt(li.getAttribute("data-mp-track"), 10);
      if (isNaN(i)) return;
      ap.list.switch(i);
      ap.play();
    });
  }

  function bindPlayer() {
    if (!ap || ap.__mdMpBound) {
      syncAll();
      return;
    }
    ap.__mdMpBound = true;

    ["play", "pause", "ended", "canplay"].forEach(function (ev) {
      ap.on(ev, function () {
        paintPlayState();
      });
    });

    ap.on("timeupdate", function () {
      paintTime();
    });

    ap.on("durationchange", function () {
      paintTime();
    });

    ap.on("loadedmetadata", function () {
      paintTime();
      paintPlayState();
    });

    ap.on("listswitch", function () {
      paintMeta();
      paintTime();
      paintPlayState();
      if (ui.listWrap && !ui.listWrap.hidden) renderList();
    });

    if (ap.audio) {
      ap.audio.addEventListener("volumechange", function () {
        syncVolume();
      });
      ap.audio.addEventListener("waiting", function () {
        ui.state.textContent = "缓冲中";
        ui.state.classList.remove("is-live");
      });
      ap.audio.addEventListener("playing", function () {
        paintPlayState();
      });
      ap.audio.addEventListener("seeked", function () {
        paintTime();
      });
    }

    if (ap.list && typeof ap.list.switch === "function" && !ap.list.__mdMpHooked) {
      ap.list.__mdMpHooked = true;
      var rawSwitch = ap.list.switch.bind(ap.list);
      ap.list.switch = function () {
        var r = rawSwitch.apply(null, arguments);
        setTimeout(function () {
          paintMeta();
          paintTime();
          if (ui.listWrap && !ui.listWrap.hidden) renderList();
        }, 0);
        return r;
      };
    }

    var saved = readVol();
    if (saved !== null) applyVol(saved, true);
    else syncVolume();
    renderMode(readMode(), true);
    syncAll();
  }

  function syncAll() {
    if (!ui.title) return;
    paintMeta();
    paintTime();
    paintPlayState();
    syncVolume();
    bindListDelegate();
    if (ui.listWrap && !ui.listWrap.hidden) renderList();
  }

  function findPlayer() {
    var meting = document.querySelector("#nav-music meting-js");
    return meting && meting.aplayer ? meting.aplayer : null;
  }

  function waitPlayer() {
    var tries = 0;
    (function tick() {
      ap = findPlayer();
      if (ap) {
        bindPlayer();
        return;
      }
      if (++tries > 200) return;
      setTimeout(tick, 300);
    })();
  }

  /* ---------------- 开合 ---------------- */
  function open() {
    build();
    if (!ap) ap = findPlayer();
    if (ap) bindPlayer();
    panel.hidden = false;
    /* 强制重排，让入场动画每次都播 */
    void panel.offsetWidth;
    panel.classList.add("is-on");
    syncAll();
    bindListDelegate();
  }

  function close() {
    if (!panel) return;
    panel.classList.remove("is-on");
    setTimeout(function () {
      if (panel && !panel.classList.contains("is-on")) panel.hidden = true;
    }, 220);
  }

  function toggle() {
    build();
    if (panel.hidden || !panel.classList.contains("is-on")) open();
    else close();
  }

  /* 点击胶囊打开面板；控制按钮保持原行为 */
  document.addEventListener(
    "click",
    function (e) {
      var capsule = e.target.closest ? e.target.closest("#nav-music") : null;
      if (capsule) {
        if (e.target.closest(".music-control-btn")) return;
        e.stopPropagation();
        e.preventDefault();
        toggle();
        return;
      }
      if (panel && !panel.hidden && !e.target.closest("#" + PANEL_ID)) {
        /* 站内跳转（链接）时不收起面板：音乐继续放，面板也跟着走 */
        if (e.target.closest && e.target.closest("a[href]")) return;
        close();
      }
    },
    true
  );

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel && !panel.hidden && panel.classList.contains("is-on")) {
      close();
    }
  });

  /* ---------------- 启动 ---------------- */
  function boot() {
    build();
    waitPlayer();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  document.addEventListener("pjax:complete", function () {
    ap = findPlayer();
    if (ap) bindPlayer();
    if (panel && !panel.hidden) syncAll();
  });
})();
