/* ============================================================
 * Android 16 风格「设置」面板
 * ------------------------------------------------------------
 * 分类一 · 个性化：本地壁纸 + 壁纸不透明度
 * 分类二 · 性能：FPS 限制（15~120 / 无限制）、页面音量（0~100）
 * 分类三 · 显示：深色模式、电子书模式（黑白）、网页亮度（0~100）、页面缩放（80%~150%）
 *
 * 持久化：sessionStorage（分三个 key，避免每次改性能项都序列化大图）
 *   - F5 / pjax        → 保留
 *   - 关闭标签页重开   → 会话结束，恢复默认
 *   - Ctrl+F5 等硬刷新 → 主动清空，恢复默认
 * ============================================================ */
(function () {
  "use strict";

  if (window.__mdSettingsBooted) return;
  window.__mdSettingsBooted = true;

  var BTN_ID = "nav-settings";
  var PANEL_ID = "md-settings";
  var INPUT_ID = "md-wallpaper-input";
  var LAYER_ID = "md-wall-layer";
  var WALL_KEY = "md-settings:wallpaper";
  var PERF_KEY = "md-settings:performance";
  var DISPLAY_KEY = "md-settings:display";

  var MAX_FILE_SIZE = 20 * 1024 * 1024;
  var MAX_VIDEO_SIZE = 120 * 1024 * 1024;
  var MAX_SIDE = 1920;
  var RAW_KEEP_LIMIT = 1.2 * 1024 * 1024;

  /* 本地视频存 IndexedDB（sessionStorage 只有 5MB，装不下 mp4） */
  var IDB_NAME = "md-settings-db";
  var IDB_STORE = "files";
  var IDB_VIDEO_KEY = "wallpaper-video";
  var VIDEO_EXT = /\.(mp4|webm|ogv|mov)(\?|#|$)/i;

  var FPS_MIN = 15;
  var FPS_MAX = 120;
  var FPS_DEFAULT = 60;

  var ZOOM_MIN = 80;
  var ZOOM_MAX = 150;
  var ZOOM_DEFAULT = 100;
  var ZOOM_STEP = 5;

  /* 网页亮度：0 = 最暗（留一点余量，避免黑屏看不见设置面板），100 = 原始亮度 */
  var BRIGHT_MIN = 0;
  var BRIGHT_MAX = 100;
  var BRIGHT_DEFAULT = 100;
  var DIM_MAX_ALPHA = 0.88;

  /* 覆盖层（电子书灰化 / 亮度压暗） */
  var EBOOK_LAYER_ID = "md-ebook-layer";
  var DIM_LAYER_ID = "md-dim-layer";

  /* 视频壁纸帧率限制 */
  var VID_FPS_MIN = 1;
  var VID_FPS_MAX = 120;
  var VID_FPS_DIRECT = 60; /* 源多为 24/30fps，≥60 直接放行，不做 canvas 中转 */
  var CANVAS_MAX_WIDTH = 1280;

  /* zoom 属性兼容性探测（Firefox 126+ / Chrome / Safari 均支持） */
  var supportsZoom = (function () {
    var probe = document.createElement("div");
    probe.style.zoom = "1.5";
    return probe.style.zoom !== "";
  })();

  var state = {
    /* 个性化 */
    wallpaper: "", /* 可直接使用的地址：dataURL / blob URL / 远程 URL */
    wallMode: "", /* "" | "image" | "video" */
    wallKind: "", /* "data" | "idb" | "remote" */
    wallName: "",
    opacity: 100,
    videoFps: 0, /* 0 = 无限制，只对视频壁纸生效 */
    /* 显示 */
    zoom: ZOOM_DEFAULT,
    theme: "", /* "" = 跟随主题 / 系统，另有 "dark" | "light" */
    ebook: false, /* 电子书模式：全站黑白 */
    brightness: BRIGHT_DEFAULT, /* 仅网页亮度 */
    /* 性能 */
    fpsLimit: 0, /* 0 = 无限制 */
    volume: 80,
    volumeTouched: false
  };

  var restoreVideoPending = false;
  var objectUrl = ""; /* 当前由 createObjectURL 生成的 blob 地址 */

  /* ============================================================
   * 面板模板
   * ============================================================ */
  var PANEL_TEMPLATE = [
    '<div class="md-panel-scrim" data-md-close></div>',
    '<div class="md-panel-sheet" role="dialog" aria-modal="true" aria-labelledby="md-panel-title">',
    '  <header class="md-panel-bar">',
    '    <button type="button" class="md-icon-btn" data-md-close aria-label="返回">',
    '      <i class="fas fa-arrow-left"></i>',
    '    </button>',
    '    <h2 id="md-panel-title">设置</h2>',
    '    <button type="button" class="md-icon-btn" data-md-close aria-label="关闭设置">',
    '      <i class="fas fa-xmark"></i>',
    '    </button>',
    '  </header>',
    '  <div class="md-panel-body">',

    /* ---- 左栏：主分类 ---- */
    '    <nav class="md-panel-nav" aria-label="设置分类">',
    '      <button type="button" class="md-nav-item is-active" data-md-target="personalize" aria-current="page">',
    '        <span class="md-nav-icon"><i class="fas fa-palette"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">个性化</span>',
    '          <span class="md-nav-sub">壁纸</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="performance">',
    '        <span class="md-nav-icon"><i class="fas fa-gauge-high"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">性能</span>',
    '          <span class="md-nav-sub">帧率与音量</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="display">',
    '        <span class="md-nav-icon"><i class="fas fa-display"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">显示</span>',
    '          <span class="md-nav-sub">深色、黑白与亮度</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '    </nav>',

    '    <section class="md-panel-pane">',

    /* ---- 分类一：个性化 ---- */
    '      <div class="md-pane" data-md-pane="personalize">',
    '        <div class="md-item">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">更改壁纸</h3>',
    '            <p class="md-item-desc">更换为你喜爱的壁纸，只保存在本地。支持图片与 mp4 视频。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-btn md-btn-filled" id="md-pick-wallpaper">',
    '              <i class="fas fa-image"></i><span>选择本地文件</span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <form class="md-url-row" id="md-wall-url-form" autocomplete="off">',
    '          <label class="md-textfield" for="md-wall-url">',
    '            <i class="fas fa-link"></i>',
    '            <input type="url" id="md-wall-url" class="md-input" placeholder="粘贴图片 / 视频链接" inputmode="url" spellcheck="false" autocomplete="off" />',
    '          </label>',
    '          <button type="submit" class="md-btn md-btn-tonal">应用</button>',
    '        </form>',
    '        <p class="md-url-hint">链接以 .jpg / .png / .gif / .webp / .mp4 / .webm 结尾即可识别；也支持站内相对路径，如 /img/bg.jpg。</p>',
    '        <div class="md-slider-item" id="md-opacity-item" hidden>',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">壁纸不透明度</span>',
    '            <span class="md-slider-value" id="md-opacity-value">100%</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-opacity" min="0" max="100" step="1" value="100" aria-label="壁纸不透明度" />',
    '          <p class="md-slider-hint">0% 完全隐藏壁纸，100% 完整显示。</p>',
    '        </div>',
    '        <div class="md-slider-item" id="md-video-fps-item" hidden>',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">视频渲染帧率</span>',
    '            <span class="md-slider-value" id="md-video-fps-value">无限制</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-video-fps" min="1" max="120" step="1" value="60" aria-label="视频壁纸最大帧率" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">1</span>',
    '            <button type="button" class="md-chip" id="md-video-fps-unlimited">无限制</button>',
    '            <span class="md-scale">120</span>',
    '          </div>',
    '          <p class="md-slider-hint">限制视频壁纸的绘制帧率，数值越低越省电。视频多为 24/30fps，设到 60 及以上等同不限制；限制时画面会略微跳跃，播放速度不变。</p>',
    '        </div>',
    '        <div class="md-wall-card">',
    '          <div class="md-wall-head">',
    '            <span class="md-wall-label">当前预览</span>',
    '            <button type="button" class="md-btn md-btn-text" id="md-reset-wallpaper">恢复默认</button>',
    '          </div>',
    '          <div class="md-wall-preview" id="md-wall-preview">',
    '            <img id="md-wall-img" alt="当前壁纸预览" hidden />',
    '            <video id="md-wall-vid" class="md-wall-vid" muted loop playsinline preload="metadata" hidden></video>',
    '            <div class="md-wall-empty" id="md-wall-empty">',
    '              <i class="fas fa-image"></i>',
    '              <span id="md-wall-empty-text">默认背景</span>',
    '            </div>',
    '          </div>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>壁纸保存在当前浏览会话中，普通刷新会保留；按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    /* ---- 分类二：性能 ---- */
    '      <div class="md-pane" data-md-pane="performance" hidden>',
    '        <h3 class="md-section-title">帧率</h3>',
    '        <div class="md-slider-item" id="md-fps-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">FPS 限制</span>',
    '            <span class="md-slider-value" id="md-fps-value">无限制</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-fps" min="15" max="120" step="1" value="60" aria-label="最大帧率" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">15</span>',
    '            <button type="button" class="md-chip" id="md-fps-unlimited">无限制</button>',
    '            <span class="md-scale">120</span>',
    '          </div>',
    '          <p class="md-slider-hint">限制页面脚本动画与重绘的刷新频率，数值越低越省电。部分纯 CSS 动画由浏览器合成器驱动，不受此项影响。</p>',
    '        </div>',
    '        <h3 class="md-section-title">声音</h3>',
    '        <div class="md-slider-item" id="md-volume-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">页面音量</span>',
    '            <span class="md-slider-value" id="md-volume-value">80%</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-volume" min="0" max="100" step="1" value="80" aria-label="页面音量" />',
    '          <p class="md-slider-hint">控制站内播放器（胶囊播放器、音乐页等）的音量，不会改动你设备的系统音量。</p>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>性能设置同样保存在当前浏览会话中，按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    /* ---- 分类三：显示 ---- */
    '      <div class="md-pane" data-md-pane="display" hidden>',
    '        <h3 class="md-section-title">外观</h3>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">深色模式</h3>',
    '            <p class="md-item-desc">在浅色与深色外观之间切换。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-dark-switch" role="switch" aria-checked="false" aria-label="深色模式">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">电子书模式</h3>',
    '            <p class="md-item-desc">提供彩色和黑白两种阅读体验。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-ebook-switch" role="switch" aria-checked="false" aria-label="电子书模式">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <h3 class="md-section-title">亮度</h3>',
    '        <div class="md-slider-item" id="md-bright-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">网页亮度</span>',
    '            <span class="md-slider-value" id="md-bright-value">100%</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-bright" min="0" max="100" step="1" value="100" aria-label="网页亮度" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">0%</span>',
    '            <button type="button" class="md-chip is-on" id="md-bright-reset">默认</button>',
    '            <span class="md-scale">100%</span>',
    '          </div>',
    '          <p class="md-slider-hint">仅调整这个网页的亮度，不会改变你设备的屏幕亮度。</p>',
    '        </div>',
    '        <h3 class="md-section-title">缩放</h3>',
    '        <div class="md-slider-item" id="md-zoom-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">页面缩放</span>',
    '            <span class="md-slider-value" id="md-zoom-value">100%</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-zoom" min="80" max="150" step="5" value="100" aria-label="页面缩放" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">80%</span>',
    '            <button type="button" class="md-chip is-on" id="md-zoom-reset">默认</button>',
    '            <span class="md-scale">150%</span>',
    '          </div>',
    '          <p class="md-slider-hint">按比例放大或缩小整个页面，150% 更易阅读，80% 一屏能看到更多内容。拖动时预览数值，松手后生效。</p>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>显示设置保存在当前浏览会话中，按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    '    </section>',
    '  </div>',
    '</div>',
    '<input type="file" id="' + INPUT_ID + '" accept="image/*,video/mp4,video/webm,video/quicktime" hidden />'
  ].join("");

  /* ============================================================
   * 工具
   * ============================================================ */
  function byId(id) {
    return document.getElementById(id);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function fillPercent(value, min, max) {
    return ((value - min) / (max - min)) * 100;
  }

  /* 缩放值对齐到步长（80 / 85 / … / 150） */
  function snapZoom(value) {
    return clamp(Math.round(value / ZOOM_STEP) * ZOOM_STEP, ZOOM_MIN, ZOOM_MAX);
  }

  function toast(text) {
    var node = byId("md-toast");
    if (!node) {
      node = document.createElement("div");
      node.id = "md-toast";
      node.className = "md-toast";
      node.setAttribute("role", "status");
      document.body.appendChild(node);
    }
    node.textContent = text;
    node.classList.add("is-show");
    clearTimeout(node.__mdTimer);
    node.__mdTimer = setTimeout(function () {
      node.classList.remove("is-show");
    }, 2400);
  }

  /* ============================================================
   * IndexedDB：存放本地视频壁纸（sessionStorage 5MB 配额装不下 mp4）
   * ============================================================ */
  function withStore(mode, handler) {
    if (!window.indexedDB) {
      handler(null);
      return;
    }
    var req;
    try {
      req = indexedDB.open(IDB_NAME, 1);
    } catch (err) {
      handler(null);
      return;
    }
    req.onupgradeneeded = function () {
      try {
        req.result.createObjectStore(IDB_STORE);
      } catch (errCreate) {
        /* 已存在 */
      }
    };
    req.onerror = function () {
      handler(null);
    };
    req.onsuccess = function () {
      var store;
      try {
        store = req.result.transaction(IDB_STORE, mode).objectStore(IDB_STORE);
      } catch (errTx) {
        handler(null);
        return;
      }
      handler(store);
    };
  }

  function idbPutVideo(blob, done) {
    withStore("readwrite", function (store) {
      if (!store) {
        done(false);
        return;
      }
      try {
        var req = store.put(blob, IDB_VIDEO_KEY);
        req.onsuccess = function () {
          done(true);
        };
        req.onerror = function () {
          done(false);
        };
      } catch (err) {
        done(false);
      }
    });
  }

  function idbGetVideo(done) {
    withStore("readonly", function (store) {
      if (!store) {
        done(null);
        return;
      }
      try {
        var req = store.get(IDB_VIDEO_KEY);
        req.onsuccess = function () {
          done(req.result || null);
        };
        req.onerror = function () {
          done(null);
        };
      } catch (err) {
        done(null);
      }
    });
  }

  function idbDeleteVideo(done) {
    withStore("readwrite", function (store) {
      if (!store) {
        if (done) done(false);
        return;
      }
      try {
        var req = store.delete(IDB_VIDEO_KEY);
        req.onsuccess = function () {
          if (done) done(true);
        };
        req.onerror = function () {
          if (done) done(false);
        };
      } catch (err) {
        if (done) done(false);
      }
    });
  }

  /* ============================================================
   * 会话存储
   * ============================================================ */
  function saveWallState() {
    try {
      if (!state.wallpaper) {
        sessionStorage.removeItem(WALL_KEY);
        return;
      }
      /* 存不进 IndexedDB 的视频只在当前页面有效，不留残留记录 */
      if (state.wallKind === "volatile") {
        sessionStorage.removeItem(WALL_KEY);
        return;
      }
      var payload = {
        mode: state.wallMode,
        kind: state.wallKind,
        name: state.wallName,
        opacity: state.opacity,
        videoFps: state.videoFps
      };
      /* idb 类型（本地视频）留在 IndexedDB，sessionStorage 只记录它的存在 */
      if (state.wallKind !== "idb") payload.url = state.wallpaper;
      sessionStorage.setItem(WALL_KEY, JSON.stringify(payload));
    } catch (err) {
      /* 配额不足时降级：本次会话可用，刷新后不保留 */
    }
  }

  function savePerfState() {
    try {
      sessionStorage.setItem(
        PERF_KEY,
        JSON.stringify({
          fpsLimit: state.fpsLimit,
          volume: state.volume,
          volumeTouched: state.volumeTouched
        })
      );
    } catch (err) {
      /* 忽略 */
    }
  }

  function saveDisplayState() {
    try {
      sessionStorage.setItem(
        DISPLAY_KEY,
        JSON.stringify({
          zoom: state.zoom,
          theme: state.theme,
          ebook: state.ebook,
          brightness: state.brightness
        })
      );
    } catch (err) {
      /* 忽略 */
    }
  }

  function clearStored() {
    try {
      sessionStorage.removeItem(WALL_KEY);
      sessionStorage.removeItem(PERF_KEY);
      sessionStorage.removeItem(DISPLAY_KEY);
    } catch (err) {
      /* 隐私模式忽略 */
    }
    idbDeleteVideo(function () {});
  }

  function loadState() {
    var rawWall;
    var rawPerf;
    var rawDisplay;
    try {
      rawWall = sessionStorage.getItem(WALL_KEY);
      rawPerf = sessionStorage.getItem(PERF_KEY);
      rawDisplay = sessionStorage.getItem(DISPLAY_KEY);
    } catch (err) {
      return;
    }

    if (rawDisplay) {
      try {
        var display = JSON.parse(rawDisplay);
        var zoom = parseInt(display && display.zoom, 10);
        if (!isNaN(zoom)) {
          state.zoom = snapZoom(clamp(zoom, ZOOM_MIN, ZOOM_MAX));
        }
        if (display && (display.theme === "dark" || display.theme === "light")) {
          state.theme = display.theme;
        }
        state.ebook = !!(display && display.ebook);
        var bright = parseInt(display && display.brightness, 10);
        state.brightness = isNaN(bright) ? BRIGHT_DEFAULT : clamp(bright, BRIGHT_MIN, BRIGHT_MAX);
      } catch (errDisplay) {
        /* 忽略 */
      }
    }

    if (rawWall) {
      try {
        var wall = JSON.parse(rawWall);
        if (wall && typeof wall === "object") {
          state.opacity = typeof wall.opacity === "number" ? clamp(Math.round(wall.opacity), 0, 100) : 100;
          state.wallName = typeof wall.name === "string" ? wall.name : "";
          var vidFps = parseInt(wall.videoFps, 10);
          state.videoFps = isNaN(vidFps) || vidFps <= 0 ? 0 : clamp(vidFps, VID_FPS_MIN, VID_FPS_MAX);

          if (wall.kind === "idb") {
            /* 本地视频：稍后从 IndexedDB 取回 blob */
            state.wallMode = "video";
            state.wallKind = "idb";
            restoreVideoPending = true;
          } else if (wall.kind === "remote" && typeof wall.url === "string" && wall.url) {
            state.wallpaper = wall.url;
            state.wallMode = wall.mode === "video" ? "video" : "image";
            state.wallKind = "remote";
          } else if (typeof wall.url === "string" && wall.url.indexOf("data:image/") === 0) {
            state.wallpaper = wall.url;
            state.wallMode = "image";
            state.wallKind = "data";
          }
        }
      } catch (err) {
        /* 数据损坏就忽略 */
      }
    } else {
      /* 没有会话记录却留着视频 blob：清掉，避免占空间 */
      idbDeleteVideo(function () {});
    }

    if (rawPerf) {
      try {
        var perf = JSON.parse(rawPerf);
        if (perf && typeof perf === "object") {
          var limit = parseInt(perf.fpsLimit, 10);
          state.fpsLimit = isNaN(limit) || limit <= 0 ? 0 : clamp(limit, FPS_MIN, FPS_MAX);
          var vol = parseInt(perf.volume, 10);
          state.volume = isNaN(vol) ? 80 : clamp(vol, 0, 100);
          state.volumeTouched = !!perf.volumeTouched;
        }
      } catch (err) {
        /* 忽略 */
      }
    }
  }

  /* ============================================================
   * FPS 限制：劫持 requestAnimationFrame 做节流
   * 只在「有上限」时接管，无限制时还原原生实现
   * ============================================================ */
  var rafGuard = {
    active: false,
    limit: 0,
    nativeRAF: window.requestAnimationFrame
      ? window.requestAnimationFrame.bind(window)
      : function (cb) {
          return setTimeout(function () {
            cb(Date.now());
          }, 16);
        },
    nativeCAF: window.cancelAnimationFrame
      ? window.cancelAnimationFrame.bind(window)
      : function (id) {
          clearTimeout(id);
        },
    pending: {},
    queue: [],
    seq: 1000000000,
    scheduled: null,
    lastTs: 0,
    flushing: false
  };

  function flushFrame(ts) {
    if (!rafGuard.active) {
      rafGuard.scheduled = null;
      return;
    }
    rafGuard.scheduled = null;

    var interval = 1000 / rafGuard.limit;
    if (ts - rafGuard.lastTs >= interval - 1) {
      rafGuard.lastTs = ts;
      var batch = rafGuard.queue;
      rafGuard.queue = [];
      rafGuard.flushing = true;

      for (var i = 0; i < batch.length; i++) {
        var id = batch[i];
        var cb = rafGuard.pending[id];
        if (typeof cb !== "function") continue;
        delete rafGuard.pending[id];
        try {
          cb(ts);
        } catch (err) {
          if (window.console && console.error) console.error(err);
        }
      }
      rafGuard.flushing = false;
    }

    if (rafGuard.active && rafGuard.queue.length && rafGuard.scheduled === null) {
      rafGuard.scheduled = rafGuard.nativeRAF(flushFrame);
    }
  }

  function installRafThrottle(limit) {
    rafGuard.limit = limit;

    if (!rafGuard.active) {
      window.requestAnimationFrame = function (callback) {
        if (typeof callback !== "function") return 0;
        var id = rafGuard.seq++;
        rafGuard.pending[id] = callback;
        rafGuard.queue.push(id);
        if (!rafGuard.flushing && rafGuard.scheduled === null) {
          rafGuard.scheduled = rafGuard.nativeRAF(flushFrame);
        }
        return id;
      };
      window.cancelAnimationFrame = function (id) {
        if (rafGuard.pending[id]) {
          delete rafGuard.pending[id];
          return;
        }
        rafGuard.nativeCAF(id);
      };
      rafGuard.active = true;
    }
  }

  function removeRafThrottle() {
    if (!rafGuard.active) return;

    rafGuard.active = false;
    window.requestAnimationFrame = rafGuard.nativeRAF;
    window.cancelAnimationFrame = rafGuard.nativeCAF;

    if (rafGuard.scheduled !== null) {
      rafGuard.nativeCAF(rafGuard.scheduled);
      rafGuard.scheduled = null;
    }

    /* 把还在排队的回调交还给原生调度，避免动画卡死 */
    var rest = rafGuard.queue.slice();
    rafGuard.queue = [];
    for (var i = 0; i < rest.length; i++) {
      var cb = rafGuard.pending[rest[i]];
      if (typeof cb === "function") rafGuard.nativeRAF(cb);
    }
    rafGuard.pending = {};
  }

  function setFpsLimit(limit, persist) {
    state.fpsLimit = limit > 0 ? clamp(Math.round(limit), FPS_MIN, FPS_MAX) : 0;
    if (state.fpsLimit > 0) {
      installRafThrottle(state.fpsLimit);
    } else {
      removeRafThrottle();
    }
    syncFpsUi();
    if (persist) savePerfState();
  }

  function syncFpsUi() {
    var slider = byId("md-fps");
    var label = byId("md-fps-value");
    var chip = byId("md-fps-unlimited");
    var unlimited = state.fpsLimit <= 0;

    if (slider) {
      slider.disabled = unlimited;
      var shown = unlimited ? FPS_DEFAULT : state.fpsLimit;
      slider.value = String(shown);
      slider.style.setProperty("--md-fill", fillPercent(shown, FPS_MIN, FPS_MAX) + "%");
    }
    if (label) label.textContent = unlimited ? "无限制" : state.fpsLimit + " FPS";
    if (chip) chip.classList.toggle("is-on", unlimited);
  }

  function onFpsInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || FPS_DEFAULT, FPS_MIN, FPS_MAX);
    event.target.style.setProperty("--md-fill", fillPercent(value, FPS_MIN, FPS_MAX) + "%");
    setFpsLimit(value, false);
  }

  /* ============================================================
   * 页面音量：统一接管站内 audio / APlayer
   * ============================================================ */
  function applyVolume() {
    if (!state.volumeTouched) return;
    var ratio = state.volume / 100;

    var medias = document.querySelectorAll("audio, video");
    for (var i = 0; i < medias.length; i++) {
      try {
        medias[i].volume = ratio;
      } catch (err) {
        /* 某些元素不允许设置音量 */
      }
    }

    /* MetingJS 把 APlayer 实例挂在 <meting-js> 元素上 */
    var hosts = document.querySelectorAll("meting-js");
    for (var j = 0; j < hosts.length; j++) {
      setPlayerVolume(hosts[j].aplayer, ratio);
    }
  }

  function setPlayerVolume(player, ratio) {
    if (!player) return;
    try {
      if (typeof player.volume === "number") {
        player.volume = ratio;
        return;
      }
    } catch (err) {
      /* 继续尝试下一种方式 */
    }
    try {
      if (typeof player.volume === "function") {
        player.volume(ratio);
        return;
      }
    } catch (err2) {
      /* 继续 */
    }
    try {
      if (player.audio) player.audio.volume = ratio;
    } catch (err3) {
      /* 放弃这个实例 */
    }
  }

  function syncVolumeUi() {
    var slider = byId("md-volume");
    var label = byId("md-volume-value");
    if (slider) {
      slider.value = String(state.volume);
      slider.style.setProperty("--md-fill", state.volume + "%");
    }
    if (label) label.textContent = state.volume + "%";
  }

  function onVolumeInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, 0, 100);
    state.volume = value;
    state.volumeTouched = true;
    event.target.style.setProperty("--md-fill", value + "%");
    var label = byId("md-volume-value");
    if (label) label.textContent = value + "%";
    applyVolume();
  }

  /* ============================================================
   * 视频壁纸帧率限制
   * 做法：视频照常播放（不暂停，避免时间轴错乱），
   *      按上限把当前帧画到盖在上面的 canvas 上。
   *      canvas 不透明，合成器只按受限帧率更新一次，视频层被遮挡不再重绘。
   * ============================================================ */
  var vidThrottle = { timer: 0, lastTs: 0 };

  function ensureCanvas(layer) {
    var canvas = layer.querySelector("canvas.md-wall-canvas");
    if (canvas) return canvas;

    canvas = document.createElement("canvas");
    canvas.className = "md-wall-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.hidden = true;
    layer.appendChild(canvas);
    return canvas;
  }

  function syncCanvasSize(canvas, layer) {
    var width = Math.max(1, layer.clientWidth || window.innerWidth);
    var height = Math.max(1, layer.clientHeight || window.innerHeight);
    /* 限一下背板分辨率：背景不需要全分辨率，纹理上传便宜很多 */
    var ratio = Math.min(1, CANVAS_MAX_WIDTH / width);
    var cw = Math.max(1, Math.round(width * ratio));
    var ch = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  function drawCoverFrame(ctx, canvas, video) {
    var vw = video.videoWidth;
    var vh = video.videoHeight;
    if (!vw || !vh) return;
    var cw = canvas.width;
    var ch = canvas.height;
    var scale = Math.max(cw / vw, ch / vh);
    var dw = vw * scale;
    var dh = vh * scale;
    try {
      ctx.drawImage(video, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    } catch (err) {
      /* 跨域视频或解码未就绪时跳过这一帧 */
    }
  }

  function stopVideoThrottle() {
    if (vidThrottle.timer) {
      clearInterval(vidThrottle.timer);
      vidThrottle.timer = 0;
    }
    var layer = byId(LAYER_ID);
    var canvas = layer && layer.querySelector("canvas.md-wall-canvas");
    if (canvas) canvas.hidden = true;
  }

  function applyVideoThrottle() {
    stopVideoThrottle();

    var layer = byId(LAYER_ID);
    if (!layer || !state.wallpaper || state.wallMode !== "video") return;
    /* 无限制，或上限高于常见片源帧率：直接让视频自己合成，不做中转 */
    if (state.videoFps <= 0 || state.videoFps >= VID_FPS_DIRECT) return;

    var video = layer.querySelector("video");
    if (!video) return;

    var canvas = ensureCanvas(layer);
    syncCanvasSize(canvas, layer);
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.hidden = false;
    var interval = 1000 / state.videoFps;
    vidThrottle.lastTs = 0;

    vidThrottle.timer = setInterval(function () {
      if (document.hidden) return;
      var now = Date.now();
      if (now - vidThrottle.lastTs < interval - 1) return;
      vidThrottle.lastTs = now;
      drawCoverFrame(ctx, canvas, video);
    }, Math.max(8, Math.floor(interval / 2)));
  }

  function syncVideoFpsUi() {
    var item = byId("md-video-fps-item");
    var slider = byId("md-video-fps");
    var label = byId("md-video-fps-value");
    var chip = byId("md-video-fps-unlimited");

    var isVideo = !!state.wallpaper && state.wallMode === "video";
    var unlimited = state.videoFps <= 0;

    if (item) item.hidden = !isVideo;
    if (slider) {
      slider.disabled = unlimited;
      var shown = unlimited ? VID_FPS_DIRECT : state.videoFps;
      slider.value = String(shown);
      slider.style.setProperty("--md-fill", fillPercent(shown, VID_FPS_MIN, VID_FPS_MAX) + "%");
    }
    if (label) label.textContent = unlimited ? "无限制" : state.videoFps + " FPS";
    if (chip) chip.classList.toggle("is-on", unlimited);
  }

  function setVideoFps(limit, persist) {
    state.videoFps = limit > 0 ? clamp(Math.round(limit), VID_FPS_MIN, VID_FPS_MAX) : 0;
    syncVideoFpsUi();
    applyVideoThrottle();
    if (persist) saveWallState();
  }

  function onVideoFpsInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || VID_FPS_MIN, VID_FPS_MIN, VID_FPS_MAX);
    event.target.style.setProperty("--md-fill", fillPercent(value, VID_FPS_MIN, VID_FPS_MAX) + "%");
    setVideoFps(value, false);
  }

  /* ============================================================
   * 壁纸
   * ============================================================ */
  function ensureLayer() {
    var layer = byId(LAYER_ID);
    if (layer) return layer;
    if (!document.body) return null;

    layer = document.createElement("div");
    layer.id = LAYER_ID;
    layer.className = "md-wall-layer";
    layer.setAttribute("aria-hidden", "true");
    document.body.insertBefore(layer, document.body.firstChild);
    return layer;
  }

  function applyWallpaper() {
    var root = document.documentElement;
    var layer = ensureLayer();
    if (!layer) return;

    var video = layer.querySelector("video");

    if (!state.wallpaper) {
      layer.style.backgroundImage = "";
      layer.style.opacity = "1";
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.hidden = true;
      }
      stopVideoThrottle();
      root.classList.remove("has-wallpaper");
      return;
    }

    layer.style.opacity = String(state.opacity / 100);

    if (state.wallMode === "video") {
      layer.style.backgroundImage = "none";
      video = ensureVideoEl(layer);
      video.hidden = false;
      if (video.getAttribute("src") !== state.wallpaper) {
        video.setAttribute("src", state.wallpaper);
        video.load();
      }
      tryPlayVideo(video);
    } else {
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.hidden = true;
      }
      layer.style.backgroundImage = 'url("' + state.wallpaper + '")';
    }

    applyVideoThrottle();
    root.classList.add("has-wallpaper");
  }

  function ensureVideoEl(layer) {
    var video = layer.querySelector("video");
    if (video) return video;

    video = document.createElement("video");
    video.className = "md-wall-vid";
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute("muted", "");
    video.setAttribute("loop", "");
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.setAttribute("aria-hidden", "true");
    video.addEventListener("error", function () {
      if (state.wallMode === "video" && state.wallpaper) {
        toast("视频加载失败，链接可能无法访问或格式不支持");
      }
    });
    layer.appendChild(video);
    return video;
  }

  function tryPlayVideo(video) {
    if (!video) return;
    try {
      var promise = video.play();
      if (promise && typeof promise.catch === "function") promise.catch(function () {});
    } catch (err) {
      /* 自动播放被拦截时保留首帧 */
    }
  }

  /* blob 地址用完要回收，否则一次会话里连换几段视频会一直占内存 */
  function releaseObjectUrl() {
    if (!objectUrl) return;
    var dead = objectUrl;
    objectUrl = "";
    setTimeout(function () {
      try {
        URL.revokeObjectURL(dead);
      } catch (err) {
        /* 忽略 */
      }
    }, 2000);
  }

  function readWallpaper(file) {
    if (!file) return;

    var isVideo = /^video\//i.test(file.type || "") || VIDEO_EXT.test(file.name || "");
    if (isVideo) {
      if (file.size > MAX_VIDEO_SIZE) {
        toast("视频超过 120MB，换一个短一点的吧");
        return;
      }
      var url;
      try {
        url = URL.createObjectURL(file);
      } catch (err) {
        toast("无法读取这个视频文件");
        return;
      }
      commitVideoFile(file, url);
      return;
    }

    if (!/^image\//i.test(file.type || "")) {
      toast("请选择图片或 mp4 视频");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast("图片超过 20MB，换一张小一点的吧");
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      var raw = String(reader.result || "");
      if (!raw) {
        toast("读取图片失败，请重试");
        return;
      }
      if (raw.length <= RAW_KEEP_LIMIT) {
        commitWallpaper(raw);
        return;
      }
      compressImage(raw, function (output) {
        commitWallpaper(output || raw);
      });
    };
    reader.onerror = function () {
      toast("读取图片失败，请重试");
    };
    reader.readAsDataURL(file);
  }

  /* 本地视频：blob 立即生效，同时写进 IndexedDB 以便 F5 后还能还原 */
  function commitVideoFile(file, url) {
    releaseObjectUrl();
    objectUrl = url;
    state.wallpaper = url;
    state.wallMode = "video";
    state.wallKind = "idb";
    state.wallName = file.name || "本地视频";
    applyWallpaper();
    renderWallPreview();

    idbPutVideo(file, function (ok) {
      if (ok) {
        saveWallState();
        toast("视频壁纸已应用 · 按 Ctrl+F5 可恢复默认");
        return;
      }
      state.wallKind = "volatile";
      saveWallState();
      toast("视频壁纸已应用（本页有效，刷新后需重新选择）");
    });
  }

  /* 网络壁纸：图片或视频，按扩展名判断 */
  function applyWallpaperUrl(raw) {
    var url = String(raw || "").trim();
    if (!url) {
      toast("先粘贴一个链接吧");
      return false;
    }
    if (/^\/\//.test(url)) url = location.protocol + url;
    if (!/^(https?:\/\/|\/)/i.test(url)) {
      toast("链接需要以 http(s):// 开头");
      return false;
    }

    releaseObjectUrl();
    idbDeleteVideo(function () {});
    state.wallpaper = url;
    state.wallMode = VIDEO_EXT.test(url) ? "video" : "image";
    state.wallKind = "remote";
    state.wallName = url;
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    toast(state.wallMode === "video" ? "已应用网络视频壁纸" : "已应用网络图片壁纸");
    return true;
  }

  function compressImage(dataUrl, done) {
    var img = new Image();
    img.onload = function () {
      var width = img.naturalWidth || img.width;
      var height = img.naturalHeight || img.height;
      if (!width || !height) {
        done("");
        return;
      }

      var scale = Math.min(1, MAX_SIDE / Math.max(width, height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));

      var ctx = canvas.getContext("2d");
      if (!ctx) {
        done("");
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      var output = "";
      try {
        output = canvas.toDataURL("image/jpeg", 0.82);
      } catch (err) {
        output = "";
      }
      if (!output) {
        done("");
        return;
      }
      if (output.length > 1.6 * 1024 * 1024) {
        try {
          output = canvas.toDataURL("image/jpeg", 0.6);
        } catch (err2) {
          /* 用 0.82 版本 */
        }
      }
      done(output);
    };
    img.onerror = function () {
      done("");
    };
    img.src = dataUrl;
  }

  function commitWallpaper(dataUrl) {
    releaseObjectUrl();
    idbDeleteVideo(function () {});
    state.wallpaper = dataUrl;
    state.wallMode = "image";
    state.wallKind = "data";
    state.wallName = "";
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    toast("壁纸已应用 · 按 Ctrl+F5 可恢复默认");
  }

  function resetWallpaper() {
    state.wallpaper = "";
    state.wallMode = "";
    state.wallKind = "";
    state.wallName = "";
    state.opacity = 100;
    state.videoFps = 0;
    releaseObjectUrl();
    idbDeleteVideo(function () {});
    applyWallpaper();
    renderWallPreview();
    saveWallState();
  }

  function renderWallPreview() {
    var img = byId("md-wall-img");
    var vid = byId("md-wall-vid");
    var empty = byId("md-wall-empty");
    var opacityItem = byId("md-opacity-item");
    var urlInput = byId("md-wall-url");
    if (!img || !empty) return;

    var hasWallpaper = !!state.wallpaper;
    var isVideo = hasWallpaper && state.wallMode === "video";

    if (hasWallpaper && isVideo) {
      if (vid) {
        if (vid.getAttribute("src") !== state.wallpaper) {
          vid.setAttribute("src", state.wallpaper);
          vid.load();
        }
        vid.hidden = false;
        tryPlayVideo(vid);
      }
      img.removeAttribute("src");
      img.hidden = true;
    } else if (hasWallpaper) {
      img.src = state.wallpaper;
      img.hidden = false;
      if (vid) {
        vid.pause();
        vid.removeAttribute("src");
        vid.hidden = true;
      }
    } else {
      img.removeAttribute("src");
      img.hidden = true;
      if (vid) {
        vid.pause();
        vid.removeAttribute("src");
        vid.hidden = true;
      }
      empty.hidden = false;
    }

    if (hasWallpaper) empty.hidden = true;

    if (opacityItem) opacityItem.hidden = !hasWallpaper;
    if (urlInput && document.activeElement !== urlInput) {
      urlInput.value = state.wallKind === "remote" ? state.wallpaper : "";
    }
    syncOpacityUi();
    syncVideoFpsUi();
  }

  function syncOpacityUi() {
    var slider = byId("md-opacity");
    var label = byId("md-opacity-value");
    if (slider) {
      slider.value = String(state.opacity);
      slider.style.setProperty("--md-fill", state.opacity + "%");
    }
    if (label) label.textContent = state.opacity + "%";
  }

  function onOpacityInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, 0, 100);
    state.opacity = value;
    event.target.style.setProperty("--md-fill", value + "%");
    var label = byId("md-opacity-value");
    if (label) label.textContent = value + "%";
    var layer = byId(LAYER_ID);
    if (layer) layer.style.opacity = String(value / 100);
  }

  /* ============================================================
   * 页面缩放：写在 <html> 的 zoom 上
   * 不用 transform：transform 会把 fixed 导航变成随页滚动的相对容器
   * ============================================================ */
  /* ============================================================
   * 显示：深色模式 / 电子书模式 / 网页亮度
   * 三者都用「合成层」实现，不碰 filter，避免破坏 position: fixed
   * ============================================================ */
  function currentDark() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  /* 主题自带的深浅色回调，部分第三方组件靠它重建 */
  function notifyThemeChange(mode) {
    var hooks = window.globalFn && window.globalFn.themeChange;
    if (hooks) {
      Object.keys(hooks).forEach(function (key) {
        try {
          hooks[key](mode);
        } catch (err) {
          /* 第三方回调异常不影响主流程 */
        }
      });
    }
    try {
      document.dispatchEvent(new CustomEvent("solitude:themeChange", { detail: { mode: mode } }));
    } catch (err) {
      /* 忽略 */
    }
  }

  function syncRightMenuMode(isDark) {
    try {
      var menu = window.Solitude && window.Solitude.rightMenu;
      if (menu && typeof menu.mode === "function") menu.mode(isDark);
    } catch (err) {
      /* 忽略 */
    }
  }

  function applyTheme() {
    /* state.theme 为空 = 完全交给主题（跟随系统或主题自身的缓存） */
    if (!state.theme) return;
    var root = document.documentElement;
    if (root.getAttribute("data-theme") === state.theme) return;
    root.setAttribute("data-theme", state.theme);
    syncRightMenuMode(state.theme === "dark");
    notifyThemeChange(state.theme);
  }

  function ensureOverlay(id, cls) {
    var el = byId(id);
    if (!el && document.body) {
      el = document.createElement("div");
      el.id = id;
      el.className = cls;
      el.setAttribute("aria-hidden", "true");
      document.body.appendChild(el);
    }
    return el;
  }

  function applyEbook() {
    var root = document.documentElement;
    if (state.ebook) {
      root.classList.add("md-ebook");
    } else {
      root.classList.remove("md-ebook");
    }
    ensureOverlay(EBOOK_LAYER_ID, "md-ebook-layer");
  }

  function applyBrightness() {
    var layer = ensureOverlay(DIM_LAYER_ID, "md-dim-layer");
    if (!layer) return;
    var ratio = clamp(state.brightness, BRIGHT_MIN, BRIGHT_MAX) / 100;
    var alpha = (1 - ratio) * DIM_MAX_ALPHA;
    layer.style.opacity = String(alpha);
    /* 满亮度时彻底移除绘制，避免常驻一层全屏合成 */
    layer.style.display = alpha > 0.004 ? "block" : "none";
  }

  function applyDisplay() {
    applyTheme();
    applyEbook();
    applyBrightness();
    applyZoom();
  }

  function setTheme(mode, persist) {
    state.theme = mode === "dark" || mode === "light" ? mode : "";
    applyTheme();
    syncDisplayUi();
    if (persist) saveDisplayState();
  }

  function setEbook(on, persist) {
    state.ebook = !!on;
    applyEbook();
    syncDisplayUi();
    if (persist) saveDisplayState();
  }

  function setBrightness(value, persist) {
    state.brightness = clamp(Math.round(value) || 0, BRIGHT_MIN, BRIGHT_MAX);
    applyBrightness();
    syncDisplayUi();
    if (persist) saveDisplayState();
  }

  /* 用户可能用主题自带的按钮切过深浅色，打开面板时以实际状态为准 */
  function reconcileTheme() {
    if (!state.theme) return;
    var actual = currentDark() ? "dark" : "light";
    if (actual !== state.theme) state.theme = actual;
  }

  function syncDisplayUi() {
    var darkSwitch = byId("md-dark-switch");
    if (darkSwitch) {
      var isDark = state.theme ? state.theme === "dark" : currentDark();
      darkSwitch.classList.toggle("is-on", isDark);
      darkSwitch.setAttribute("aria-checked", isDark ? "true" : "false");
    }

    var ebookSwitch = byId("md-ebook-switch");
    if (ebookSwitch) {
      ebookSwitch.classList.toggle("is-on", !!state.ebook);
      ebookSwitch.setAttribute("aria-checked", state.ebook ? "true" : "false");
    }

    var bright = byId("md-bright");
    var brightLabel = byId("md-bright-value");
    var brightChip = byId("md-bright-reset");
    if (bright) {
      bright.value = String(state.brightness);
      bright.style.setProperty("--md-fill", fillPercent(state.brightness, BRIGHT_MIN, BRIGHT_MAX) + "%");
    }
    if (brightLabel) brightLabel.textContent = state.brightness + "%";
    if (brightChip) brightChip.classList.toggle("is-on", state.brightness === BRIGHT_DEFAULT);
  }

  function onBrightInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, BRIGHT_MIN, BRIGHT_MAX);
    state.brightness = value;
    event.target.style.setProperty("--md-fill", fillPercent(value, BRIGHT_MIN, BRIGHT_MAX) + "%");
    var label = byId("md-bright-value");
    if (label) label.textContent = value + "%";
    var chip = byId("md-bright-reset");
    if (chip) chip.classList.toggle("is-on", value === BRIGHT_DEFAULT);
    applyBrightness();
  }

  function applyZoom() {
    var root = document.documentElement;
    if (!root) return;
    var scale = state.zoom / 100;
    if (!supportsZoom || scale === 1) {
      root.style.removeProperty("zoom");
      return;
    }
    root.style.zoom = String(scale);
  }

  function syncZoomUi() {
    var slider = byId("md-zoom");
    var label = byId("md-zoom-value");
    var chip = byId("md-zoom-reset");
    if (slider) {
      slider.disabled = !supportsZoom;
      slider.value = String(state.zoom);
      slider.style.setProperty("--md-fill", fillPercent(state.zoom, ZOOM_MIN, ZOOM_MAX) + "%");
    }
    if (label) label.textContent = state.zoom + "%";
    if (chip) chip.classList.toggle("is-on", state.zoom === ZOOM_DEFAULT);
  }

  /* 拖动过程中只更新数字，松手才真正缩放，
     否则面板会跟着变大，滑块在指针下跳动 */
  function onZoomInput(event) {
    var value = snapZoom(parseInt(event.target.value, 10) || ZOOM_DEFAULT);
    state.zoom = value;
    event.target.style.setProperty("--md-fill", fillPercent(value, ZOOM_MIN, ZOOM_MAX) + "%");
    var label = byId("md-zoom-value");
    if (label) label.textContent = value + "%";
  }

  function commitZoom(persist) {
    applyZoom();
    /* 缩放会改变视口逻辑尺寸，canvas 背板要跟着重算，否则画面被拉伸 */
    if (vidThrottle.timer) {
      var layer = byId(LAYER_ID);
      var canvas = layer && layer.querySelector("canvas.md-wall-canvas");
      if (canvas && layer) syncCanvasSize(canvas, layer);
    }
    syncZoomUi();
    if (persist) saveDisplayState();
  }

  function onZoomChange() {
    commitZoom(true);
    toast(state.zoom === ZOOM_DEFAULT ? "已恢复默认缩放 100%" : "页面缩放 " + state.zoom + "%");
  }

  /* ============================================================
   * 面板开合 / 分类切换
   * ============================================================ */
  function closeThemeConsole() {
    var consoleEl = byId("console");
    if (!consoleEl || !consoleEl.classList.contains("show")) return;
    var trigger = document.querySelector("#nav-console .console_switchbutton");
    if (trigger) {
      trigger.click();
    } else {
      consoleEl.classList.remove("show");
      var header = byId("page-header");
      if (header) header.classList.remove("console-open");
    }
  }

  function lockScroll(locked) {
    var root = document.documentElement;
    var body = document.body;
    if (locked) {
      if (root) root.classList.add("md-panel-lock");
      if (body) body.classList.add("md-panel-lock");
    } else {
      if (root) root.classList.remove("md-panel-lock");
      if (body) body.classList.remove("md-panel-lock");
    }
  }

  function switchPane(target) {
    var panel = byId(PANEL_ID);
    if (!panel) return;

    var items = panel.querySelectorAll(".md-nav-item");
    for (var i = 0; i < items.length; i++) {
      var isActive = items[i].getAttribute("data-md-target") === target;
      items[i].classList.toggle("is-active", isActive);
      if (isActive) {
        items[i].setAttribute("aria-current", "page");
      } else {
        items[i].removeAttribute("aria-current");
      }
    }

    var panes = panel.querySelectorAll(".md-pane");
    for (var j = 0; j < panes.length; j++) {
      panes[j].hidden = panes[j].getAttribute("data-md-pane") !== target;
    }

    var scroller = panel.querySelector(".md-panel-pane");
    if (scroller) scroller.scrollTop = 0;
  }

  function openPanel() {
    buildPanel();
    var panel = byId(PANEL_ID);
    if (!panel) return;

    closeThemeConsole();
    renderWallPreview();
    syncZoomUi();
    syncFpsUi();
    syncVolumeUi();
    reconcileTheme();
    syncDisplayUi();
    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    lockScroll(true);

    var focusTarget = panel.querySelector(".md-panel-bar .md-icon-btn");
    if (focusTarget) {
      setTimeout(function () {
        try {
          focusTarget.focus({ preventScroll: true });
        } catch (err) {
          /* 旧浏览器不支持参数 */
        }
      }, 80);
    }
  }

  function closePanel() {
    var panel = byId(PANEL_ID);
    if (!panel || !panel.classList.contains("is-open")) {
      lockScroll(false);
      return;
    }
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    lockScroll(false);
  }

  function pickWallpaper() {
    var input = byId(INPUT_ID);
    if (!input) return;
    input.value = "";
    input.click();
  }

  /* ============================================================
   * 面板构建
   * ============================================================ */
  function buildPanel() {
    if (byId(PANEL_ID) || !document.body) return;

    var panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.className = "md-panel";
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = PANEL_TEMPLATE;
    document.body.appendChild(panel);

    panel.addEventListener("click", function (event) {
      if (event.target.closest("[data-md-close]")) {
        closePanel();
        return;
      }
      if (event.target === panel) closePanel();
    });

    /* 分类切换 */
    var navItems = panel.querySelectorAll(".md-nav-item");
    for (var i = 0; i < navItems.length; i++) {
      navItems[i].addEventListener("click", function () {
        switchPane(this.getAttribute("data-md-target"));
      });
    }

    /* 个性化 */
    var pick = byId("md-pick-wallpaper");
    if (pick) pick.addEventListener("click", pickWallpaper);

    var urlForm = byId("md-wall-url-form");
    if (urlForm) {
      urlForm.addEventListener("submit", function (event) {
        event.preventDefault();
        var input = byId("md-wall-url");
        if (applyWallpaperUrl(input ? input.value : "") && input) {
          input.blur();
        }
      });
    }

    var reset = byId("md-reset-wallpaper");
    if (reset) {
      reset.addEventListener("click", function () {
        if (!state.wallpaper) {
          toast("当前已是默认背景");
          return;
        }
        resetWallpaper();
        toast("已恢复默认背景");
      });
    }

    var fileInput = byId(INPUT_ID);
    if (fileInput) {
      fileInput.addEventListener("change", function (event) {
        var file = event.target.files && event.target.files[0];
        readWallpaper(file);
        event.target.value = "";
      });
    }

    var opacity = byId("md-opacity");
    if (opacity) {
      opacity.addEventListener("input", onOpacityInput);
      opacity.addEventListener("change", saveWallState);
    }

    /* 视频壁纸帧率限制 */
    var vidFps = byId("md-video-fps");
    if (vidFps) {
      vidFps.addEventListener("input", onVideoFpsInput);
      vidFps.addEventListener("change", saveWallState);
    }

    var vidFpsChip = byId("md-video-fps-unlimited");
    if (vidFpsChip) {
      vidFpsChip.addEventListener("click", function () {
        if (state.videoFps > 0) {
          setVideoFps(0, true);
          toast("视频渲染已取消帧率限制");
        } else {
          setVideoFps(15, true);
          toast("视频渲染限制为 15 FPS");
        }
      });
    }

    /* 显示：深色模式 / 电子书模式 / 亮度 */
    var darkSwitch = byId("md-dark-switch");
    if (darkSwitch) {
      darkSwitch.addEventListener("click", function () {
        var next = !(state.theme ? state.theme === "dark" : currentDark());
        setTheme(next ? "dark" : "light", true);
        toast(next ? "已切换至深色模式" : "已切换至浅色模式");
      });
    }

    var ebookSwitch = byId("md-ebook-switch");
    if (ebookSwitch) {
      ebookSwitch.addEventListener("click", function () {
        setEbook(!state.ebook, true);
        toast(state.ebook ? "电子书模式已开启 · 全站黑白" : "电子书模式已关闭 · 恢复彩色");
      });
    }

    var brightSlider = byId("md-bright");
    if (brightSlider) {
      brightSlider.addEventListener("input", onBrightInput);
      brightSlider.addEventListener("change", saveDisplayState);
    }

    var brightChip = byId("md-bright-reset");
    if (brightChip) {
      brightChip.addEventListener("click", function () {
        setBrightness(BRIGHT_DEFAULT, true);
        toast("网页亮度已恢复 100%");
      });
    }

    /* 显示：页面缩放 */
    var zoomSlider = byId("md-zoom");
    if (zoomSlider) {
      zoomSlider.addEventListener("input", onZoomInput);
      zoomSlider.addEventListener("change", onZoomChange);
    }

    var zoomChip = byId("md-zoom-reset");
    if (zoomChip) {
      zoomChip.addEventListener("click", function () {
        state.zoom = ZOOM_DEFAULT;
        commitZoom(true);
        toast("已恢复默认缩放 100%");
      });
    }

    var drop = byId("md-wall-preview");
    if (drop) {
      drop.addEventListener("dragover", function (event) {
        event.preventDefault();
        drop.classList.add("is-drop");
      });
      drop.addEventListener("dragleave", function () {
        drop.classList.remove("is-drop");
      });
      drop.addEventListener("drop", function (event) {
        event.preventDefault();
        drop.classList.remove("is-drop");
        var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        readWallpaper(file);
      });
    }

    /* 性能：FPS */
    var fpsSlider = byId("md-fps");
    if (fpsSlider) {
      fpsSlider.addEventListener("input", onFpsInput);
      fpsSlider.addEventListener("change", savePerfState);
    }

    var fpsChip = byId("md-fps-unlimited");
    if (fpsChip) {
      fpsChip.addEventListener("click", function () {
        if (state.fpsLimit > 0) {
          setFpsLimit(0, true);
          toast("已取消帧率限制");
        } else {
          setFpsLimit(FPS_DEFAULT, true);
          toast("已限制为 " + FPS_DEFAULT + " FPS");
        }
      });
    }

    /* 性能：音量 */
    var volumeSlider = byId("md-volume");
    if (volumeSlider) {
      volumeSlider.addEventListener("input", onVolumeInput);
      volumeSlider.addEventListener("change", savePerfState);
    }

    renderWallPreview();
    syncZoomUi();
    syncFpsUi();
    syncVolumeUi();
    syncDisplayUi();
  }

  /* ============================================================
   * 导航按钮
   * ============================================================ */
  function injectButton() {
    if (byId(BTN_ID)) return;
    var host = byId("nav-right");
    if (!host) return;

    var button = document.createElement("div");
    button.className = "nav-button";
    button.id = BTN_ID;
    button.innerHTML =
      '<a class="site-page" href="javascript:void(0);" role="button" aria-label="设置" title="设置" heotip="设置">' +
      '<i class="solitude fas fa-gear"></i>' +
      "</a>";

    var consoleBtn = host.querySelector("#nav-console");
    if (consoleBtn && consoleBtn.parentNode === host) {
      host.insertBefore(button, consoleBtn);
    } else {
      host.appendChild(button);
    }

    var link = button.querySelector("a");
    if (link) {
      link.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openPanel();
      });
    }
  }

  /* ============================================================
   * 硬刷新识别：Ctrl+F5 / Cmd+Shift+R / Shift+F5
   * ============================================================ */
  function onKeyDown(event) {
    if (event.code !== "F5" && event.key !== "F5" && !(event.key === "r" || event.key === "R")) {
      return;
    }

    var hardReload = false;

    if (event.code === "F5" || event.key === "F5") {
      hardReload = event.ctrlKey || event.metaKey || event.shiftKey;
    } else {
      hardReload =
        (event.shiftKey && (event.ctrlKey || event.metaKey)) ||
        (event.metaKey && event.altKey);
    }

    if (hardReload) clearStored();
  }

  /* ============================================================
   * 启动
   * ============================================================ */
  function boot() {
    loadState();
    if (!supportsZoom) state.zoom = ZOOM_DEFAULT;
    applyDisplay();
    injectButton();
    buildPanel();
    ensureLayer();

    if (restoreVideoPending) {
      /* 本地视频存在 IndexedDB，异步取回来再铺到图层上 */
      idbGetVideo(function (blob) {
        restoreVideoPending = false;
        if (blob) {
          objectUrl = URL.createObjectURL(blob);
          state.wallpaper = objectUrl;
          state.wallMode = "video";
          state.wallKind = "idb";
        } else {
          state.wallpaper = "";
          state.wallMode = "";
          state.wallKind = "";
        }
        applyWallpaper();
        renderWallPreview();
      });
    } else {
      applyWallpaper();
    }

    if (state.fpsLimit > 0) installRafThrottle(state.fpsLimit);
    if (state.volumeTouched) applyVolume();
  }

  document.addEventListener("keydown", onKeyDown, true);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" || event.key === "Esc") closePanel();
  });

  /* 播放器开始播放时补上音量（覆盖 APlayer 初始化后写死的配置音量） */
  document.addEventListener(
    "play",
    function (event) {
      if (!state.volumeTouched) return;
      var el = event.target;
      if (el && (el.tagName === "AUDIO" || el.tagName === "VIDEO")) {
        try {
          el.volume = state.volume / 100;
        } catch (err) {
          /* 忽略 */
        }
      }
    },
    true
  );

  /* 切到后台暂停视频壁纸，回来再播，省一点 GPU */
  document.addEventListener("visibilitychange", function () {
    var layer = byId(LAYER_ID);
    var video = layer && layer.querySelector("video");
    if (!video || !state.wallpaper || state.wallMode !== "video") return;
    if (document.hidden) {
      video.pause();
    } else {
      tryPlayVideo(video);
    }
  });

  /* 窗口尺寸变了要重设 canvas 背板，否则画面会被拉伸 */
  window.addEventListener("resize", function () {
    if (!vidThrottle.timer) return;
    var layer = byId(LAYER_ID);
    var canvas = layer && layer.querySelector("canvas.md-wall-canvas");
    if (canvas && layer) syncCanvasSize(canvas, layer);
  });

  document.addEventListener("pjax:complete", function () {
    injectButton();
    buildPanel();
    ensureLayer();
    applyDisplay();
    applyWallpaper();
    applyVolume();
    closePanel();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
