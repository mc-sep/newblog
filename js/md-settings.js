/* ============================================================
 * Android 16 风格「设置」面板
 * ------------------------------------------------------------
 * 个性化：壁纸库（多张图片 / mp4 / 链接，可点击切换与按间隔轮换）
 *         + 壁纸不透明度 + 视频渲染帧率
 *         + 主题色（6 套强调色调）+ 界面圆角
 * 显示：深色模式、电子书模式、网页亮度、页面缩放、减少动效、隐藏滚动条
 * 界面：导航栏不透明度 / 毛玻璃强度、文章目录与侧边栏显隐、屏蔽粒子与星空
 * 阅读：正文字号、行高、段落间距、字体、阅读进度条
 * 性能：省电模式、FPS 限制、页面音量
 * 系统：本地存储占用、恢复全部默认
 *
 * 持久化：sessionStorage（分多个 key，避免每次改性能项都序列化大图）
 *   - F5 / pjax        → 保留
 *   - 关闭标签页重开   → 会话结束，恢复默认
 *   - Ctrl+F5 等硬刷新 → 主动清空，恢复默认
 * 任何设置都只存在于本机浏览器，不会上传到服务器。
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
  var APPEAR_KEY = "md-settings:appearance";
  var READ_KEY = "md-settings:reading";

  var MAX_FILE_SIZE = 20 * 1024 * 1024;
  var MAX_VIDEO_SIZE = 120 * 1024 * 1024;
  var MAX_SIDE = 1920;
  var RAW_KEEP_LIMIT = 1.2 * 1024 * 1024;

  /* 本地文件（图片 / 视频）统一存 IndexedDB：sessionStorage 只有 5MB，
     多张壁纸的 base64 很容易撑爆 */
  var IDB_NAME = "md-settings-db";
  var IDB_STORE = "files";
  var IDB_VIDEO_KEY = "wallpaper-video"; /* 旧版本单视频记录，读取时兼容 */
  var WALL_FILE_PREFIX = "wall-file-";
  var VIDEO_EXT = /\.(mp4|webm|ogv|mov)(\?|#|$)/i;

  /* 壁纸库：最多几张、轮换间隔范围 */
  var WALL_MAX = 12;
  var WALL_ROT_MIN = 10;
  var WALL_ROT_MAX = 1800;
  var WALL_ROT_STEP = 10;
  var WALL_ROT_DEFAULT = 300;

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

  /* 界面圆角（作用在 --md-shape-* 与主题 --radius 上） */
  var RADIUS_MIN = 0;
  var RADIUS_MAX = 28;
  var RADIUS_STEP = 2;
  var RADIUS_DEFAULT = 24;

  /* 导航栏玻璃：底色不透明度（0 = 全透明，100 = 不透明）与背后模糊强度 */
  var NAV_ALPHA_MIN = 0;
  var NAV_ALPHA_MAX = 100;
  var NAV_ALPHA_DEFAULT = 75;
  var NAV_BLUR_MIN = 0;
  var NAV_BLUR_MAX = 30;
  var NAV_BLUR_DEFAULT = 20;

  /* 阅读：正文排版 */
  var READ_SIZE_MIN = 14;
  var READ_SIZE_MAX = 22;
  var READ_SIZE_DEFAULT = 16;
  var READ_LH_MIN = 1.4;
  var READ_LH_MAX = 2.4;
  var READ_LH_DEFAULT = 1.75;
  var READ_GAP_MIN = 8;
  var READ_GAP_MAX = 36;
  var READ_GAP_DEFAULT = 16;

  /* 字体族（键名与按钮 data-md-font 对应） */
  var READ_FONTS = {
    serif: 'Georgia, "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif',
    kai: '"Kaiti SC", "STKaiti", KaiTi, "Noto Serif SC", serif',
    mono: '"JetBrains Mono", "Cascadia Code", Menlo, Consolas, "Noto Sans Mono CJK SC", monospace'
  };

  /* 主题色：每套给浅色 / 深色两套取值，改自适应主题
     main       强调色（--efu-theme）
     on         强调色上的文字色（--efu-nav-hover-text）
     container  强调色调容器（卡片高亮、面板选中态）
     onContainer容器上的文字色 */
  var ACCENTS = {
    green: {
      label: "森林绿",
      light: { main: "#2E7D32", on: "#FFFFFF", container: "#E4F2D9", onContainer: "#1B3D0F" },
      dark: { main: "#81C784", on: "#0B1F0D", container: "#2A3826", onContainer: "#C3E6B8" }
    },
    blue: {
      label: "湖蓝",
      light: { main: "#1A6BC0", on: "#FFFFFF", container: "#DCE9FA", onContainer: "#0C2B4A" },
      dark: { main: "#90C4F8", on: "#06131F", container: "#1E2E3E", onContainer: "#CFE3F8" }
    },
    purple: {
      label: "紫罗兰",
      light: { main: "#6B4BC4", on: "#FFFFFF", container: "#E9E1F9", onContainer: "#221046" },
      dark: { main: "#C2B0EE", on: "#120A24", container: "#2C2440", onContainer: "#DDD2F8" }
    },
    orange: {
      label: "落日橙",
      light: { main: "#B45309", on: "#FFFFFF", container: "#FBE8D3", onContainer: "#401D02" },
      dark: { main: "#F0B37E", on: "#1F1206", container: "#3A2A1B", onContainer: "#F6DCC2" }
    },
    pink: {
      label: "樱花粉",
      light: { main: "#B02D6B", on: "#FFFFFF", container: "#FADCE8", onContainer: "#3E0A22" },
      dark: { main: "#F0A0C0", on: "#24060F", container: "#3B2030", onContainer: "#F7D3E2" }
    },
    teal: {
      label: "靛青",
      light: { main: "#0F766E", on: "#FFFFFF", container: "#D5EEE9", onContainer: "#062C28" },
      dark: { main: "#7FD4C8", on: "#041A17", container: "#1B3630", onContainer: "#C6EBE3" }
    }
  };

  var ACCENT_PROPS = [
    "--efu-theme",
    "--efu-theme-op",
    "--efu-theme-op-deep",
    "--efu-theme-op-light",
    "--efu-theme-none",
    "--efu-nav-hover-text",
    "--md-container",
    "--md-container-text",
    "--md-state-layer",
    "--md-state-pressed"
  ];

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
    /* 个性化 · 壁纸库 */
    walls: [], /* [{mode,kind,name,key,url}] mode: image|video  kind: idb|remote|data|volatile */
    wallIndex: 0, /* 当前生效的壁纸序号 */
    wallRotate: WALL_ROT_DEFAULT, /* 轮换间隔（秒），0 = 不轮换 */
    wallpaper: "", /* 派生：当前壁纸地址（dataURL / blob URL / 远程 URL） */
    wallMode: "", /* 派生："" | "image" | "video" */
    wallKind: "", /* 派生："data" | "idb" | "remote" | "volatile" */
    wallName: "",
    opacity: 100,
    videoFps: 0, /* 0 = 无限制，只对视频壁纸生效 */
    /* 显示 */
    zoom: ZOOM_DEFAULT,
    theme: "", /* "" = 跟随主题 / 系统，另有 "dark" | "light" */
    ebook: false, /* 电子书模式：全站黑白 */
    brightness: BRIGHT_DEFAULT, /* 仅网页亮度 */
    reduceMotion: false, /* 减少动效 */
    hideScrollbar: false, /* 隐藏滚动条 */
    /* 个性化 · 外观 */
    accent: "", /* "" = 站点默认绿色 */
    radius: RADIUS_DEFAULT,
    navAlpha: NAV_ALPHA_DEFAULT, /* 导航栏底色不透明度 */
    navBlur: NAV_BLUR_DEFAULT, /* 导航栏毛玻璃模糊半径 */
    /* 界面 · 布局与特效 */
    toc: true, /* 文章目录 */
    sidebar: true, /* 右侧栏 */
    effects: true, /* 粒子与星空背景 */
    /* 阅读 */
    readSize: READ_SIZE_DEFAULT,
    readLh: READ_LH_DEFAULT,
    readGap: READ_GAP_DEFAULT,
    readFont: "", /* "" | "serif" | "kai" | "mono" */
    progress: false, /* 阅读进度条 */
    /* 性能 */
    fpsLimit: 0, /* 0 = 无限制 */
    volume: 80,
    volumeTouched: false,
    power: false /* 省电模式 */
  };

  var wallTimer = 0; /* 轮换定时器 */
  var wallSeq = 0; /* 本地文件 key 后缀，避免同一毫秒重复 */
  var panelVisible = false; /* 面板没打开时不渲染缩略图，省内存 */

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
    '          <span class="md-nav-sub">壁纸与主题色</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="interface">',
    '        <span class="md-nav-icon"><i class="fas fa-sliders"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">界面</span>',
    '          <span class="md-nav-sub">导航、侧栏与特效</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="display">',
    '        <span class="md-nav-icon"><i class="fas fa-display"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">显示</span>',
    '          <span class="md-nav-sub">明暗、亮度与缩放</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="reading">',
    '        <span class="md-nav-icon"><i class="fas fa-book-open"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">阅读</span>',
    '          <span class="md-nav-sub">字号、行距与字体</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="performance">',
    '        <span class="md-nav-icon"><i class="fas fa-gauge-high"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">性能</span>',
    '          <span class="md-nav-sub">省电、帧率与音量</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '      <button type="button" class="md-nav-item" data-md-target="system">',
    '        <span class="md-nav-icon"><i class="fas fa-database"></i></span>',
    '        <span class="md-nav-text">',
    '          <span class="md-nav-title">系统</span>',
    '          <span class="md-nav-sub">存储与恢复默认</span>',
    '        </span>',
    '        <i class="fas fa-chevron-right md-nav-arrow"></i>',
    '      </button>',
    '    </nav>',

    '    <section class="md-panel-pane">',

    /* ---- 分类一：个性化 ---- */
    '      <div class="md-pane" data-md-pane="personalize">',
    '        <div class="md-item">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">添加壁纸</h3>',
    '            <p class="md-item-desc">可以放多张壁纸，点一下切换；两张以上还能自动轮换。只保存在本地。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-btn md-btn-filled" id="md-pick-wallpaper">',
    '              <i class="fas fa-plus"></i><span>添加</span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <form class="md-url-row" id="md-wall-url-form" autocomplete="off">',
    '          <label class="md-textfield" for="md-wall-url">',
    '            <i class="fas fa-link"></i>',
    '            <input type="url" id="md-wall-url" class="md-input" placeholder="粘贴图片 / 视频链接" inputmode="url" spellcheck="false" autocomplete="off" />',
    '          </label>',
    '          <button type="submit" class="md-btn md-btn-tonal">加入</button>',
    '        </form>',
    '        <p class="md-url-hint">链接以 .jpg / .png / .gif / .webp / .mp4 / .webm 结尾即可识别；也支持站内相对路径，如 /img/bg.jpg。</p>',
    '        <div class="md-wall-card" id="md-wall-card">',
    '          <div class="md-wall-head">',
    '            <span class="md-wall-label" id="md-wall-count">壁纸库</span>',
    '            <button type="button" class="md-btn md-btn-text" id="md-reset-wallpaper">清空</button>',
    '          </div>',
    '          <div class="md-wall-grid" id="md-wall-grid"></div>',
    '          <div class="md-wall-empty" id="md-wall-empty">',
    '            <i class="fas fa-image"></i>',
    '            <span>还没有壁纸，点「添加」选一张，或把文件拖到这里</span>',
    '          </div>',
    '        </div>',
    '        <div class="md-slider-item" id="md-wall-rotate-item" hidden>',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">壁纸轮换</span>',
    '            <span class="md-slider-value" id="md-wall-rotate-value">5 分钟</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-wall-rotate" min="10" max="1800" step="10" value="300" aria-label="壁纸轮换间隔" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">10 秒</span>',
    '            <button type="button" class="md-chip" id="md-wall-rotate-off">关闭轮换</button>',
    '            <span class="md-scale">30 分钟</span>',
    '          </div>',
    '          <p class="md-slider-hint">壁纸满 2 张后可按间隔自动切到下一张；桌面端右键菜单里也能手动「下一个壁纸」。</p>',
    '        </div>',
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
    '        <h3 class="md-section-title">主题色</h3>',
    '        <div class="md-swatch-row" id="md-accent-row" role="radiogroup" aria-label="主题色">',
    '          <button type="button" class="md-swatch" data-md-accent="green" role="radio" aria-checked="false" title="森林绿" aria-label="森林绿" style="--sw:#2E7D32"><i class="fas fa-check"></i></button>',
    '          <button type="button" class="md-swatch" data-md-accent="blue" role="radio" aria-checked="false" title="湖蓝" aria-label="湖蓝" style="--sw:#1A6BC0"><i class="fas fa-check"></i></button>',
    '          <button type="button" class="md-swatch" data-md-accent="purple" role="radio" aria-checked="false" title="紫罗兰" aria-label="紫罗兰" style="--sw:#6B4BC4"><i class="fas fa-check"></i></button>',
    '          <button type="button" class="md-swatch" data-md-accent="orange" role="radio" aria-checked="false" title="落日橙" aria-label="落日橙" style="--sw:#B45309"><i class="fas fa-check"></i></button>',
    '          <button type="button" class="md-swatch" data-md-accent="pink" role="radio" aria-checked="false" title="樱花粉" aria-label="樱花粉" style="--sw:#B02D6B"><i class="fas fa-check"></i></button>',
    '          <button type="button" class="md-swatch" data-md-accent="teal" role="radio" aria-checked="false" title="靛青" aria-label="靛青" style="--sw:#0F766E"><i class="fas fa-check"></i></button>',
    '        </div>',
    '        <p class="md-slider-hint">只改变本站的按钮、链接与强调色，不改动其他网站。</p>',
    '        <h3 class="md-section-title">形状</h3>',
    '        <div class="md-slider-item" id="md-radius-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">界面圆角</span>',
    '            <span class="md-slider-value" id="md-radius-value">24px</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-radius" min="0" max="28" step="2" value="24" aria-label="界面圆角" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">直角</span>',
    '            <button type="button" class="md-chip is-on" id="md-radius-reset">默认</button>',
    '            <span class="md-scale">大圆角</span>',
    '          </div>',
    '          <p class="md-slider-hint">调整卡片、面板等圆角大小，0 为直角。</p>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>壁纸与外观都保存在当前浏览会话中，普通刷新会保留；按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    /* ---- 分类二：界面 ---- */
    '      <div class="md-pane" data-md-pane="interface" hidden>',
    '        <h3 class="md-section-title">导航栏</h3>',
    '        <div class="md-slider-item" id="md-nav-alpha-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">导航栏不透明度</span>',
    '            <span class="md-slider-value" id="md-nav-alpha-value">75%</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-nav-alpha" min="0" max="100" step="1" value="75" aria-label="导航栏不透明度" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">全透明</span>',
    '            <button type="button" class="md-chip is-on" id="md-nav-alpha-reset">默认</button>',
    '            <span class="md-scale">不透明</span>',
    '          </div>',
    '          <p class="md-slider-hint">页面滚动后导航栏会变成悬浮胶囊，这里控制它的底色浓度。0% 时只剩毛玻璃，完全透出背后内容。</p>',
    '        </div>',
    '        <div class="md-slider-item" id="md-nav-blur-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">毛玻璃强度</span>',
    '            <span class="md-slider-value" id="md-nav-blur-value">20px</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-nav-blur" min="0" max="30" step="1" value="20" aria-label="导航栏毛玻璃强度" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">关闭</span>',
    '            <button type="button" class="md-chip is-on" id="md-nav-blur-reset">默认</button>',
    '            <span class="md-scale">最强</span>',
    '          </div>',
    '          <p class="md-slider-hint">模糊导航栏背后的内容。数值越低越清晰、越省性能，0 即关闭模糊。</p>',
    '        </div>',
    '        <h3 class="md-section-title">布局</h3>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">文章目录</h3>',
    '            <p class="md-item-desc">显示右侧跟随滚动的目录卡片，手机端同样生效。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch is-on" id="md-toc-switch" role="switch" aria-checked="true" aria-label="文章目录">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">侧边栏</h3>',
    '            <p class="md-item-desc">显示整列右侧栏（名片、公告、最新文章等）。关闭后正文自动占满整个版心。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch is-on" id="md-aside-switch" role="switch" aria-checked="true" aria-label="侧边栏">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <h3 class="md-section-title">背景特效</h3>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">粒子与星空背景</h3>',
    '            <p class="md-item-desc">关闭后屏蔽深色模式的星空画布与站点上的粒子特效，滚动手感更稳、也更省电。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch is-on" id="md-fx-switch" role="switch" aria-checked="true" aria-label="粒子与星空背景">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>界面设置同样保存在当前浏览会话中，按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    /* ---- 分类三：性能 ---- */
    '      <div class="md-pane" data-md-pane="performance" hidden>',
    '        <h3 class="md-section-title">省电</h3>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">省电模式</h3>',
    '            <p class="md-item-desc">把帧率压到 30 FPS、停止视频壁纸播放并关闭动效，适合移动网络或电量紧张时使用。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-power-switch" role="switch" aria-checked="false" aria-label="省电模式">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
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
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">减少动效</h3>',
    '            <p class="md-item-desc">关闭进场、悬浮与滚动动画，界面切换更干脆，也更省电。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-motion-switch" role="switch" aria-checked="false" aria-label="减少动效">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">隐藏滚动条</h3>',
    '            <p class="md-item-desc">滚动时不再显示滚动条，画面更完整（仍可用滚轮或手指滑动）。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-scrollbar-switch" role="switch" aria-checked="false" aria-label="隐藏滚动条">',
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

    /* ---- 分类四：阅读 ---- */
    '      <div class="md-pane" data-md-pane="reading" hidden>',
    '        <h3 class="md-section-title">正文</h3>',
    '        <div class="md-slider-item" id="md-read-size-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">正文字号</span>',
    '            <span class="md-slider-value" id="md-read-size-value">16px</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-read-size" min="14" max="22" step="1" value="16" aria-label="正文字号" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">14</span>',
    '            <button type="button" class="md-chip is-on" id="md-read-size-reset">默认</button>',
    '            <span class="md-scale">22</span>',
    '          </div>',
    '        </div>',
    '        <div class="md-slider-item" id="md-read-lh-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">行高</span>',
    '            <span class="md-slider-value" id="md-read-lh-value">1.75</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-read-lh" min="1.4" max="2.4" step="0.05" value="1.75" aria-label="行高" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">紧凑</span>',
    '            <button type="button" class="md-chip is-on" id="md-read-lh-reset">默认</button>',
    '            <span class="md-scale">宽松</span>',
    '          </div>',
    '        </div>',
    '        <div class="md-slider-item" id="md-read-gap-item">',
    '          <div class="md-slider-head">',
    '            <span class="md-slider-title">段落间距</span>',
    '            <span class="md-slider-value" id="md-read-gap-value">16px</span>',
    '          </div>',
    '          <input type="range" class="md-slider" id="md-read-gap" min="8" max="36" step="2" value="16" aria-label="段落间距" />',
    '          <div class="md-slider-foot">',
    '            <span class="md-scale">8</span>',
    '            <button type="button" class="md-chip is-on" id="md-read-gap-reset">默认</button>',
    '            <span class="md-scale">36</span>',
    '          </div>',
    '        </div>',
    '        <h3 class="md-section-title">字体</h3>',
    '        <div class="md-seg" id="md-font-seg" role="radiogroup" aria-label="正文字体">',
    '          <button type="button" class="md-seg-btn is-on" data-md-font="" role="radio" aria-checked="true">默认</button>',
    '          <button type="button" class="md-seg-btn" data-md-font="serif" role="radio" aria-checked="false">宋体</button>',
    '          <button type="button" class="md-seg-btn" data-md-font="kai" role="radio" aria-checked="false">楷体</button>',
    '          <button type="button" class="md-seg-btn" data-md-font="mono" role="radio" aria-checked="false">等宽</button>',
    '        </div>',
    '        <div class="md-read-preview" id="md-read-preview">',
    '          <p>春风又绿江南岸，明月何时照我还。阅读设置只影响文章正文，不改动导航与卡片。</p>',
    '        </div>',
    '        <h3 class="md-section-title">辅助</h3>',
    '        <div class="md-item md-item-switch">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">阅读进度条</h3>',
    '            <p class="md-item-desc">在页面顶部用一条细线显示当前读到哪里。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-switch" id="md-progress-switch" role="switch" aria-checked="false" aria-label="阅读进度条">',
    '              <span class="md-switch-thumb"></span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-circle-info"></i>',
    '          <span>阅读设置保存在当前浏览会话中，按 Ctrl+F5 硬刷新即恢复默认。</span>',
    '        </p>',
    '      </div>',

    /* ---- 分类五：系统 ---- */
    '      <div class="md-pane" data-md-pane="system" hidden>',
    '        <h3 class="md-section-title">本地存储</h3>',
    '        <div class="md-item">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">设置数据</h3>',
    '            <p class="md-item-desc" id="md-storage">正在统计…</p>',
    '          </div>',
    '        </div>',
    '        <h3 class="md-section-title">恢复</h3>',
    '        <div class="md-item">',
    '          <div class="md-item-main">',
    '            <h3 class="md-item-title">恢复全部默认</h3>',
    '            <p class="md-item-desc">清空壁纸、主题色、排版、性能等所有本地设置，回到站点原始外观。</p>',
    '          </div>',
    '          <div class="md-item-action">',
    '            <button type="button" class="md-btn md-btn-tonal" id="md-reset-all">',
    '              <i class="fas fa-rotate-left"></i><span>全部重置</span>',
    '            </button>',
    '          </div>',
    '        </div>',
    '        <p class="md-foot-note">',
    '          <i class="fas fa-lock"></i>',
    '          <span>所有设置都只保存在这台设备的浏览器里，不会上传到服务器；按 Ctrl+F5 也能一次清空。</span>',
    '        </p>',
    '      </div>',

    '    </section>',
    '  </div>',
    '</div>',
    '<input type="file" id="' + INPUT_ID + '" accept="image/*,video/mp4,video/webm,video/quicktime" multiple hidden />'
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

  function idbPut(key, blob, done) {
    withStore("readwrite", function (store) {
      if (!store) {
        done(false);
        return;
      }
      try {
        var req = store.put(blob, key);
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

  function idbGet(key, done) {
    withStore("readonly", function (store) {
      if (!store) {
        done(null);
        return;
      }
      try {
        var req = store.get(key);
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

  function idbDelete(key, done) {
    withStore("readwrite", function (store) {
      if (!store) {
        if (done) done(false);
        return;
      }
      try {
        var req = store.delete(key);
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

  /* 清空整个文件仓库（里面只放壁纸文件） */
  function idbClear(done) {
    withStore("readwrite", function (store) {
      if (!store) {
        if (done) done(false);
        return;
      }
      try {
        var req = store.clear();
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
      if (!state.walls.length) {
        sessionStorage.removeItem(WALL_KEY);
        syncWallMenu();
        return true;
      }
      var items = [];
      for (var i = 0; i < state.walls.length; i++) {
        var w = state.walls[i];
        items.push({
          mode: w.mode,
          kind: w.kind,
          name: w.name || "",
          key: w.key || "",
          /* 本地文件在 IndexedDB 里，地址是临时 blob，不写进会话存储 */
          url: w.kind === "idb" ? "" : w.url || ""
        });
      }
      var payload = {
        v: 2,
        index: state.wallIndex,
        rotate: state.wallRotate,
        opacity: state.opacity,
        videoFps: state.videoFps,
        walls: items
      };
      sessionStorage.setItem(WALL_KEY, JSON.stringify(payload));
      syncWallMenu();
      return true;
    } catch (err) {
      /* 配额不足：本次会话可用，刷新后不保留 */
      return false;
    }
  }

  function savePerfState() {
    try {
      sessionStorage.setItem(
        PERF_KEY,
        JSON.stringify({
          fpsLimit: state.fpsLimit,
          volume: state.volume,
          volumeTouched: state.volumeTouched,
          power: state.power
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
          brightness: state.brightness,
          reduceMotion: state.reduceMotion,
          hideScrollbar: state.hideScrollbar,
          toc: state.toc,
          sidebar: state.sidebar,
          effects: state.effects
        })
      );
    } catch (err) {
      /* 忽略 */
    }
  }

  function saveAppearState() {
    try {
      sessionStorage.setItem(
        APPEAR_KEY,
        JSON.stringify({
          accent: state.accent,
          radius: state.radius,
          navAlpha: state.navAlpha,
          navBlur: state.navBlur
        })
      );
    } catch (err) {
      /* 忽略 */
    }
  }

  function saveReadState() {
    try {
      sessionStorage.setItem(
        READ_KEY,
        JSON.stringify({
          size: state.readSize,
          lh: state.readLh,
          gap: state.readGap,
          font: state.readFont,
          progress: state.progress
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
      sessionStorage.removeItem(APPEAR_KEY);
      sessionStorage.removeItem(READ_KEY);
    } catch (err) {
      /* 隐私模式忽略 */
    }
    idbClear(function () {});
  }

  function loadState() {
    var rawWall;
    var rawPerf;
    var rawDisplay;
    var rawAppear;
    var rawRead;
    try {
      rawWall = sessionStorage.getItem(WALL_KEY);
      rawPerf = sessionStorage.getItem(PERF_KEY);
      rawDisplay = sessionStorage.getItem(DISPLAY_KEY);
      rawAppear = sessionStorage.getItem(APPEAR_KEY);
      rawRead = sessionStorage.getItem(READ_KEY);
    } catch (err) {
      return;
    }

    if (rawAppear) {
      try {
        var appear = JSON.parse(rawAppear);
        if (appear && typeof appear === "object") {
          if (typeof appear.accent === "string" && ACCENTS[appear.accent] && appear.accent !== "green") {
            state.accent = appear.accent;
          }
          var radius = parseInt(appear.radius, 10);
          if (!isNaN(radius)) {
            state.radius = clamp(Math.round(radius / RADIUS_STEP) * RADIUS_STEP, RADIUS_MIN, RADIUS_MAX);
          }
          var navAlpha = parseInt(appear.navAlpha, 10);
          if (!isNaN(navAlpha)) state.navAlpha = clamp(navAlpha, NAV_ALPHA_MIN, NAV_ALPHA_MAX);
          var navBlur = parseInt(appear.navBlur, 10);
          if (!isNaN(navBlur)) state.navBlur = clamp(navBlur, NAV_BLUR_MIN, NAV_BLUR_MAX);
        }
      } catch (errAppear) {
        /* 忽略 */
      }
    }

    if (rawRead) {
      try {
        var read = JSON.parse(rawRead);
        if (read && typeof read === "object") {
          var size = parseInt(read.size, 10);
          if (!isNaN(size)) state.readSize = clamp(size, READ_SIZE_MIN, READ_SIZE_MAX);
          var lh = parseFloat(read.lh);
          if (!isNaN(lh)) state.readLh = clamp(Math.round(lh * 20) / 20, READ_LH_MIN, READ_LH_MAX);
          var gap = parseInt(read.gap, 10);
          if (!isNaN(gap)) state.readGap = clamp(gap, READ_GAP_MIN, READ_GAP_MAX);
          if (typeof read.font === "string" && READ_FONTS[read.font]) state.readFont = read.font;
          state.progress = !!read.progress;
        }
      } catch (errRead) {
        /* 忽略 */
      }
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
        state.reduceMotion = !!(display && display.reduceMotion);
        state.hideScrollbar = !!(display && display.hideScrollbar);
        if (display && typeof display.toc === "boolean") state.toc = display.toc;
        if (display && typeof display.sidebar === "boolean") state.sidebar = display.sidebar;
        if (display && typeof display.effects === "boolean") state.effects = display.effects;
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

          if (wall.v === 2 && wall.walls && wall.walls.length) {
            /* 新版：壁纸库 */
            var list = [];
            for (var wi = 0; wi < wall.walls.length && list.length < WALL_MAX; wi++) {
              var rec = wall.walls[wi];
              if (!rec || typeof rec !== "object") continue;
              var kind = rec.kind;
              var mode = rec.mode === "video" ? "video" : "image";
              if (kind === "idb" && typeof rec.key === "string" && rec.key) {
                list.push({ mode: mode, kind: "idb", name: rec.name || "", key: rec.key, url: "" });
              } else if (kind === "remote" && typeof rec.url === "string" && rec.url) {
                list.push({ mode: mode, kind: "remote", name: rec.name || "", key: "", url: rec.url });
              } else if (kind === "data" && typeof rec.url === "string" && rec.url.indexOf("data:") === 0) {
                list.push({ mode: "image", kind: "data", name: rec.name || "", key: "", url: rec.url });
              }
              /* volatile（刷新即失效）直接丢弃 */
            }
            state.walls = list;
            var idx = parseInt(wall.index, 10);
            state.wallIndex = isNaN(idx) ? 0 : clamp(idx, 0, Math.max(0, list.length - 1));
            var rot = parseInt(wall.rotate, 10);
            state.wallRotate = isNaN(rot) ? WALL_ROT_DEFAULT : clamp(rot, 0, WALL_ROT_MAX);
          } else if (wall.kind === "idb") {
            /* 旧版：单个本地视频 */
            state.walls = [{ mode: "video", kind: "idb", name: state.wallName, key: IDB_VIDEO_KEY, url: "" }];
            state.wallIndex = 0;
            state.wallRotate = WALL_ROT_DEFAULT;
          } else if (wall.kind === "remote" && typeof wall.url === "string" && wall.url) {
            state.walls = [
              { mode: wall.mode === "video" ? "video" : "image", kind: "remote", name: state.wallName, key: "", url: wall.url }
            ];
            state.wallIndex = 0;
            state.wallRotate = WALL_ROT_DEFAULT;
          } else if (typeof wall.url === "string" && wall.url.indexOf("data:image/") === 0) {
            state.walls = [{ mode: "image", kind: "data", name: state.wallName, key: "", url: wall.url }];
            state.wallIndex = 0;
            state.wallRotate = WALL_ROT_DEFAULT;
          }
          syncActiveWall();
        }
      } catch (err) {
        /* 数据损坏就忽略 */
      }
    } else {
      /* 没有会话记录却留着文件：清掉，避免占空间 */
      idbClear(function () {});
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
          state.power = !!perf.power;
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

  /* ============================================================
   * 壁纸库：多张壁纸 + 自动轮换
   * walls[i] = { mode, kind, name, key, url }
   *   kind: idb（本地文件，在 IndexedDB）/ remote（链接）/ data（退化用 dataURL）/ volatile
   * ============================================================ */
  function currentWall() {
    return state.walls[state.wallIndex] || null;
  }

  /* 把当前记录同步到派生字段，applyWallpaper 只认这几个 */
  function syncActiveWall() {
    var wall = currentWall();
    var ok = !!(wall && wall.url);
    state.wallpaper = ok ? wall.url : "";
    state.wallMode = ok ? wall.mode : "";
    state.wallKind = ok ? wall.kind : "";
    state.wallName = ok ? wall.name || "" : "";
  }

  function revokeWallUrl(url) {
    if (!url || url.indexOf("blob:") !== 0) return;
    setTimeout(function () {
      try {
        URL.revokeObjectURL(url);
      } catch (err) {
        /* 忽略 */
      }
    }, 1500);
  }

  function canAddWall() {
    if (state.walls.length >= WALL_MAX) {
      toast("最多放 " + WALL_MAX + " 张壁纸，先删掉一张吧");
      return false;
    }
    return true;
  }

  function afterWallChange() {
    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    armWallRotation();
  }

  function pushWall(rec) {
    state.walls.push(rec);
    state.wallIndex = state.walls.length - 1;
    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    var saved = saveWallState();
    armWallRotation();
    if (!saved) {
      toast("壁纸太多了，浏览器存不下，删掉几张吧");
      return;
    }
    toast((rec.mode === "video" ? "视频壁纸已加入" : "壁纸已加入") + " · 共 " + state.walls.length + " 张");
  }

  function addWallFile(blob, mode, name) {
    if (!canAddWall()) return;

    var key = WALL_FILE_PREFIX + Date.now().toString(36) + "-" + ++wallSeq;
    var rec = { mode: mode, kind: "idb", name: name || "", key: key, url: "" };
    try {
      rec.url = URL.createObjectURL(blob);
    } catch (err) {
      rec.url = "";
    }
    if (!rec.url) {
      toast("这个文件读不出来，换一个试试");
      return;
    }

    pushWall(rec);

    idbPut(key, blob, function (ok) {
      if (ok) return;
      /* IndexedDB 不可用（隐私模式等）：降级，尽量让这张壁纸本页可用 */
      if (mode === "image" && blob.size <= RAW_KEEP_LIMIT) {
        blobToDataUrl(blob, function (dataUrl) {
          if (!dataUrl) {
            removeWall(state.walls.indexOf(rec));
            return;
          }
          revokeWallUrl(rec.url);
          rec.url = dataUrl;
          rec.kind = "data";
          rec.key = "";
          afterWallChange();
          toast("浏览器不允许本地存储，这张壁纸只在本次会话有效");
        });
        return;
      }
      rec.kind = "volatile";
      rec.key = "";
      saveWallState();
      toast("浏览器不允许本地存储，这张壁纸刷新后会消失");
    });
  }

  function blobToDataUrl(blob, done) {
    var reader = new FileReader();
    reader.onload = function () {
      done(String(reader.result || ""));
    };
    reader.onerror = function () {
      done("");
    };
    reader.readAsDataURL(blob);
  }

  function readWallpaper(file) {
    if (!file) return false;

    var isVideo = /^video\//i.test(file.type || "") || VIDEO_EXT.test(file.name || "");
    if (isVideo) {
      if (file.size > MAX_VIDEO_SIZE) {
        toast("视频超过 120MB，换一个短一点的吧");
        return false;
      }
      addWallFile(file, "video", file.name || "本地视频");
      return true;
    }

    if (!/^image\//i.test(file.type || "")) {
      toast("请选择图片或 mp4 视频");
      return false;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast("图片超过 20MB，换一张小一点的吧");
      return false;
    }

    /* 小图原样入库：GIF 动图不会被压成静态 JPEG */
    if (file.size <= RAW_KEEP_LIMIT) {
      addWallFile(file, "image", file.name || "本地图片");
      return true;
    }

    compressImageToBlob(file, function (blob) {
      if (blob) {
        addWallFile(blob, "image", file.name || "本地图片");
      } else {
        toast("这张图片处理失败了，换一张试试");
      }
    });
    return true;
  }

  /* 网络壁纸：图片或视频，按扩展名判断，加入壁纸库并立即生效 */
  function addWallUrl(raw) {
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
    if (!canAddWall()) return false;

    var mode = VIDEO_EXT.test(url) ? "video" : "image";
    state.walls.push({ mode: mode, kind: "remote", name: url, key: "", url: url });
    state.wallIndex = state.walls.length - 1;
    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    armWallRotation();
    toast((mode === "video" ? "已加入网络视频壁纸" : "已加入网络图片壁纸") + " · 共 " + state.walls.length + " 张");
    return true;
  }

  /* 压缩大图：转成 jpeg blob 再入 IndexedDB */
  function compressImageToBlob(file, done) {
    var objectUrl = "";
    try {
      objectUrl = URL.createObjectURL(file);
    } catch (err) {
      done(null);
      return;
    }

    var img = new Image();
    var finish = function (blob) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch (err) {
        /* 忽略 */
      }
      done(blob);
    };

    img.onload = function () {
      var width = img.naturalWidth || img.width;
      var height = img.naturalHeight || img.height;
      if (!width || !height) {
        finish(null);
        return;
      }

      var scale = Math.min(1, MAX_SIDE / Math.max(width, height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));

      var ctx = canvas.getContext("2d");
      if (!ctx) {
        finish(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      if (typeof canvas.toBlob !== "function") {
        finish(null);
        return;
      }
      canvas.toBlob(
        function (blob) {
          finish(blob && blob.size ? blob : null);
        },
        "image/jpeg",
        0.82
      );
    };
    img.onerror = function () {
      finish(null);
    };
    img.src = objectUrl;
  }

  function activateWall(index) {
    if (!state.walls[index]) return;
    state.wallIndex = index;
    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    armWallRotation();
  }

  function nextWall(quiet) {
    if (state.walls.length < 2) return false;
    state.wallIndex = (state.wallIndex + 1) % state.walls.length;
    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    armWallRotation();
    if (!quiet) toast("已切换壁纸 " + (state.wallIndex + 1) + " / " + state.walls.length);
    return true;
  }

  function removeWall(index) {
    var rec = state.walls[index];
    if (!rec) return;

    if (rec.kind === "idb" && rec.key) idbDelete(rec.key, function () {});
    revokeWallUrl(rec.url);
    state.walls.splice(index, 1);

    if (!state.walls.length) {
      clearWalls();
      toast("壁纸库已清空");
      return;
    }

    if (state.wallIndex > index) {
      state.wallIndex--;
    } else if (state.wallIndex === index) {
      state.wallIndex = index % state.walls.length;
    }
    state.wallIndex = clamp(state.wallIndex, 0, state.walls.length - 1);

    syncActiveWall();
    applyWallpaper();
    renderWallPreview();
    saveWallState();
    armWallRotation();
    toast("已删除，还剩 " + state.walls.length + " 张");
  }

  /* 只把状态归零并刷新，不动 IndexedDB（要不要清理由调用方决定） */
  function clearWalls() {
    stopWallRotation();
    state.walls = [];
    state.wallIndex = 0;
    state.wallpaper = "";
    state.wallMode = "";
    state.wallKind = "";
    state.wallName = "";
    state.opacity = 100;
    state.videoFps = 0;
    applyWallpaper();
    renderWallPreview();
    saveWallState();
  }

  function resetWallpaper() {
    var i;
    for (i = 0; i < state.walls.length; i++) {
      revokeWallUrl(state.walls[i].url);
    }
    idbClear(function () {});
    clearWalls();
  }

  /* ---------- 轮换 ---------- */
  function stopWallRotation() {
    if (wallTimer) {
      clearInterval(wallTimer);
      wallTimer = 0;
    }
  }

  function armWallRotation() {
    stopWallRotation();
    if (state.walls.length < 2 || state.wallRotate <= 0) return;
    wallTimer = setInterval(function () {
      if (document.hidden) return;
      nextWall(true);
    }, state.wallRotate * 1000);
  }

  function formatDuration(seconds) {
    if (seconds < 60) return seconds + " 秒";
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return s ? m + " 分 " + s + " 秒" : m + " 分钟";
  }

  function syncWallRotateUi() {
    var item = byId("md-wall-rotate-item");
    var slider = byId("md-wall-rotate");
    var label = byId("md-wall-rotate-value");
    var chip = byId("md-wall-rotate-off");
    var enough = state.walls.length >= 2;
    var off = state.wallRotate <= 0;

    if (item) item.hidden = !enough;
    if (slider) {
      slider.disabled = off;
      var shown = off ? WALL_ROT_DEFAULT : state.wallRotate;
      slider.value = String(shown);
      slider.style.setProperty("--md-fill", fillPercent(shown, WALL_ROT_MIN, WALL_ROT_MAX) + "%");
    }
    if (label) label.textContent = off ? "已关闭" : formatDuration(state.wallRotate);
    if (chip) chip.classList.toggle("is-on", off);
  }

  function setWallRotate(value, persist) {
    state.wallRotate = value > 0 ? clamp(Math.round(value / WALL_ROT_STEP) * WALL_ROT_STEP, WALL_ROT_MIN, WALL_ROT_MAX) : 0;
    syncWallRotateUi();
    armWallRotation();
    if (persist) saveWallState();
  }

  function onWallRotateInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || WALL_ROT_DEFAULT, WALL_ROT_MIN, WALL_ROT_MAX);
    event.target.style.setProperty("--md-fill", fillPercent(value, WALL_ROT_MIN, WALL_ROT_MAX) + "%");
    setWallRotate(value, false);
  }

  /* ---------- 壁纸库网格 ---------- */
  function buildWallTile(rec, index) {
    var tile = document.createElement("div");
    tile.className = "md-wall-tile" + (index === state.wallIndex ? " is-active" : "");
    tile.setAttribute("data-md-wall", String(index));
    tile.setAttribute("role", "button");
    tile.setAttribute("tabindex", "0");
    tile.setAttribute("aria-label", "第 " + (index + 1) + " 张壁纸");
    tile.title = rec.mode === "video" ? "视频壁纸" : "点击切换到这张";

    var media;
    if (rec.mode === "video") {
      media = document.createElement("video");
      media.muted = true;
      media.playsInline = true;
      media.preload = "metadata";
      media.setAttribute("muted", "");
      media.setAttribute("playsinline", "");
      media.setAttribute("aria-hidden", "true");
    } else {
      media = document.createElement("img");
      media.alt = "";
      media.loading = "lazy";
    }
    media.src = rec.url || "";
    tile.appendChild(media);

    var badge = document.createElement("span");
    badge.className = "md-wall-badge";
    badge.textContent = index === state.wallIndex ? "使用中" : String(index + 1);
    tile.appendChild(badge);

    if (rec.mode === "video") {
      var play = document.createElement("i");
      play.className = "fas fa-play md-wall-play";
      tile.appendChild(play);
    }

    if (state.walls.length > 1) {
      var del = document.createElement("button");
      del.type = "button";
      del.className = "md-wall-del";
      del.setAttribute("data-md-wall-del", String(index));
      del.setAttribute("aria-label", "删除第 " + (index + 1) + " 张壁纸");
      del.innerHTML = '<i class="fas fa-xmark"></i>';
      tile.appendChild(del);
    }
    return tile;
  }

  function renderWallPreview() {
    var grid = byId("md-wall-grid");
    var empty = byId("md-wall-empty");
    var count = byId("md-wall-count");
    var opacityItem = byId("md-opacity-item");
    var urlInput = byId("md-wall-url");
    var hasWall = state.walls.length > 0;

    if (count) count.textContent = hasWall ? "壁纸库 · " + state.walls.length + " 张" : "壁纸库";
    if (empty) empty.hidden = hasWall;
    if (opacityItem) opacityItem.hidden = !hasWall;
    if (urlInput && document.activeElement !== urlInput) urlInput.value = "";

    if (grid && panelVisible) {
      grid.innerHTML = "";
      for (var i = 0; i < state.walls.length; i++) {
        grid.appendChild(buildWallTile(state.walls[i], i));
      }
    }

    syncOpacityUi();
    syncVideoFpsUi();
    syncWallRotateUi();
    syncWallMenu();
  }

  /* 启动时把 IndexedDB 里的本地文件取回来变成可用的 blob 地址 */
  function restoreWallFiles(done) {
    var pending = 0;
    var list = state.walls.slice();
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      if (rec.kind !== "idb" || rec.url) continue;
      pending++;
      (function (item) {
        idbGet(item.key, function (blob) {
          if (blob) {
            try {
              item.url = URL.createObjectURL(blob);
            } catch (err) {
              item.url = "";
            }
          }
          pending--;
          if (pending === 0) finish();
        });
      })(rec);
    }

    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      /* 文件已经不在的条目直接丢掉，避免空卡片 */
      state.walls = state.walls.filter(function (w) {
        return !!w.url;
      });
      state.wallIndex = clamp(state.wallIndex, 0, Math.max(0, state.walls.length - 1));
      syncActiveWall();
      applyWallpaper();
      renderWallPreview();
      armWallRotation();
      done();
    }

    if (!pending) finish();
  }

  /* ---------- 右键菜单：下一个壁纸 ---------- */
  function buildWallMenuItem() {
    var menu = byId("rightMenu");
    if (!menu || byId("md-wall-menu-group")) return;

    var group = document.createElement("div");
    group.className = "rightMenu-group rightMenu-line";
    group.id = "md-wall-menu-group";
    group.style.display = "none";
    group.innerHTML =
      '<div class="rightMenu-item" id="md-wall-next" title="下一个壁纸" heotip="下一个壁纸">' +
      '<i class="solitude fas fa-images"></i>' +
      "<span>下一个壁纸</span>" +
      "</div>";

    menu.appendChild(group);

    var item = byId("md-wall-next");
    if (item) {
      item.addEventListener("click", function (event) {
        event.stopPropagation();
        if (!nextWall()) {
          toast("至少要有 2 张壁纸才能切换");
        }
        try {
          if (window.Solitude && window.Solitude.hideRightMenu) window.Solitude.hideRightMenu();
        } catch (err) {
          /* 忽略 */
        }
      });
    }
  }

  function syncWallMenu() {
    buildWallMenuItem();
    var group = byId("md-wall-menu-group");
    if (group) group.style.display = state.walls.length >= 2 ? "" : "none";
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
    applyAccent();
    applyRadius();
    applyNavGlass();
    applyChrome();
    applyTheme();
    applyEbook();
    applyBrightness();
    applyZoom();
    applyReduceMotion();
    applyHideScrollbar();
    applyReading();
    applyProgress();
  }

  function setTheme(mode, persist) {
    state.theme = mode === "dark" || mode === "light" ? mode : "";
    applyTheme();
    /* 深浅切换后主题色要换一套取值（同一色相在不同底色上亮度需求相反） */
    applyAccent();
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

    var motionSwitch = byId("md-motion-switch");
    if (motionSwitch) {
      motionSwitch.classList.toggle("is-on", !!state.reduceMotion);
      motionSwitch.setAttribute("aria-checked", state.reduceMotion ? "true" : "false");
    }

    var scrollSwitch = byId("md-scrollbar-switch");
    if (scrollSwitch) {
      scrollSwitch.classList.toggle("is-on", !!state.hideScrollbar);
      scrollSwitch.setAttribute("aria-checked", state.hideScrollbar ? "true" : "false");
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
   * 主题色
   * 直接覆盖 <html> 上的 --efu-theme* 系列变量（内联优先级最高），
   * 换浅/深色时按当前模式重新取一套，保证对比度。
   * ============================================================ */
  function hexToRgb(hex) {
    var value = String(hex || "").replace("#", "");
    if (value.length === 3) {
      value = value.charAt(0) + value.charAt(0) + value.charAt(1) + value.charAt(1) + value.charAt(2) + value.charAt(2);
    }
    if (value.length !== 6) return null;
    return {
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16)
    };
  }

  function alphaColor(hex, alpha) {
    var rgb = hexToRgb(hex);
    if (!rgb) return "transparent";
    return "rgba(" + rgb.r + ", " + rgb.g + ", " + rgb.b + ", " + alpha + ")";
  }

  /* 用一段注入的样式而不是内联变量：
     主题的「封面取色」会在文章页把 --efu-main 内联写死（shared.js），
     只有带 !important 的样式表规则才能压住它。 */
  function applyAccent() {
    var styleEl = byId("md-accent-style");
    var accent = state.accent && ACCENTS[state.accent] ? ACCENTS[state.accent] : null;

    /* 清掉早期版本写下的内联覆盖 */
    var root = document.documentElement;
    if (root) {
      for (var i = 0; i < ACCENT_PROPS.length; i++) {
        root.style.removeProperty(ACCENT_PROPS[i]);
      }
    }

    if (!accent) {
      if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
      return;
    }

    var p = currentDark() ? accent.dark : accent.light;
    var main = p.main;
    var decls = [
      ["--efu-theme", main],
      ["--efu-main", main],
      ["--efu-theme-op", alphaColor(main, 0.2)],
      ["--efu-theme-op-deep", alphaColor(main, 0.55)],
      ["--efu-theme-op-light", alphaColor(main, 0.07)],
      ["--efu-theme-none", alphaColor(main, 0)],
      ["--efu-main-op", alphaColor(main, 0.2)],
      ["--efu-main-op-deep", alphaColor(main, 0.55)],
      ["--efu-main-op-light", alphaColor(main, 0.07)],
      ["--efu-main-none", alphaColor(main, 0)],
      ["--efu-shadow-main", "0 6px 18px -6px " + alphaColor(main, 0.42)],
      ["--efu-nav-hover-text", p.on],
      ["--md-container", p.container],
      ["--md-container-text", p.onContainer],
      ["--md-state-layer", alphaColor(main, 0.08)],
      ["--md-state-pressed", alphaColor(main, 0.12)]
    ];

    var css = ":root{";
    for (var j = 0; j < decls.length; j++) {
      css += decls[j][0] + ":" + decls[j][1] + " !important;";
    }
    css += "}";

    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "md-accent-style";
      (document.head || root).appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  function syncAccentUi() {
    var row = byId("md-accent-row");
    if (!row) return;
    var buttons = row.querySelectorAll("[data-md-accent]");
    var active = state.accent || "green";
    for (var i = 0; i < buttons.length; i++) {
      var isOn = buttons[i].getAttribute("data-md-accent") === active;
      buttons[i].classList.toggle("is-on", isOn);
      buttons[i].setAttribute("aria-checked", isOn ? "true" : "false");
    }
  }

  function setAccent(id, persist) {
    state.accent = id && ACCENTS[id] && id !== "green" ? id : "";
    applyAccent();
    syncAccentUi();
    if (persist) saveAppearState();
  }

  /* ============================================================
   * 界面圆角
   * 统一改 --md-shape-lg / -md / -xl 与主题 --radius，卡片与面板一起变
   * ============================================================ */
  function applyRadius() {
    var root = document.documentElement;
    if (!root) return;
    var r = clamp(Math.round(state.radius), RADIUS_MIN, RADIUS_MAX);

    if (r === RADIUS_DEFAULT) {
      root.style.removeProperty("--md-shape-lg");
      root.style.removeProperty("--md-shape-md");
      root.style.removeProperty("--md-shape-xl");
      root.style.removeProperty("--radius");
      return;
    }
    root.style.setProperty("--md-shape-lg", r + "px");
    root.style.setProperty("--md-shape-md", Math.max(0, r - 8) + "px");
    root.style.setProperty("--md-shape-xl", Math.min(40, r + 4) + "px");
    root.style.setProperty("--radius", r + "px");
  }

  function syncRadiusUi() {
    var slider = byId("md-radius");
    var label = byId("md-radius-value");
    var chip = byId("md-radius-reset");
    if (slider) {
      slider.value = String(state.radius);
      slider.style.setProperty("--md-fill", fillPercent(state.radius, RADIUS_MIN, RADIUS_MAX) + "%");
    }
    if (label) label.textContent = state.radius + "px";
    if (chip) chip.classList.toggle("is-on", state.radius === RADIUS_DEFAULT);
  }

  function onRadiusInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, RADIUS_MIN, RADIUS_MAX);
    state.radius = value;
    event.target.style.setProperty("--md-fill", fillPercent(value, RADIUS_MIN, RADIUS_MAX) + "%");
    var label = byId("md-radius-value");
    if (label) label.textContent = value + "px";
    var chip = byId("md-radius-reset");
    if (chip) chip.classList.toggle("is-on", value === RADIUS_DEFAULT);
    applyRadius();
  }

  function setRadius(value, persist) {
    state.radius = clamp(Math.round(value), RADIUS_MIN, RADIUS_MAX);
    applyRadius();
    syncRadiusUi();
    if (persist) saveAppearState();
  }

  /* ============================================================
   * 导航栏：底色不透明度 + 毛玻璃强度
   * 只写两个 CSS 变量，真正生效的是 custom.css 里对
   * #blog_name / #nav-right / #page-name / .menus_items 的覆盖
   * ============================================================ */
  function applyNavGlass() {
    var root = document.documentElement;
    if (!root) return;
    root.style.setProperty(
      "--md-nav-alpha",
      clamp(state.navAlpha, NAV_ALPHA_MIN, NAV_ALPHA_MAX) + "%"
    );
    root.style.setProperty(
      "--md-nav-blur",
      clamp(state.navBlur, NAV_BLUR_MIN, NAV_BLUR_MAX) + "px"
    );
  }

  function syncNavGlassUi() {
    var alpha = byId("md-nav-alpha");
    var alphaLabel = byId("md-nav-alpha-value");
    var alphaChip = byId("md-nav-alpha-reset");
    if (alpha) {
      alpha.value = String(state.navAlpha);
      alpha.style.setProperty("--md-fill", fillPercent(state.navAlpha, NAV_ALPHA_MIN, NAV_ALPHA_MAX) + "%");
    }
    if (alphaLabel) alphaLabel.textContent = state.navAlpha + "%";
    if (alphaChip) alphaChip.classList.toggle("is-on", state.navAlpha === NAV_ALPHA_DEFAULT);

    var blur = byId("md-nav-blur");
    var blurLabel = byId("md-nav-blur-value");
    var blurChip = byId("md-nav-blur-reset");
    if (blur) {
      blur.value = String(state.navBlur);
      blur.style.setProperty("--md-fill", fillPercent(state.navBlur, NAV_BLUR_MIN, NAV_BLUR_MAX) + "%");
    }
    if (blurLabel) blurLabel.textContent = state.navBlur + "px";
    if (blurChip) blurChip.classList.toggle("is-on", state.navBlur === NAV_BLUR_DEFAULT);
  }

  function onNavAlphaInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, NAV_ALPHA_MIN, NAV_ALPHA_MAX);
    state.navAlpha = value;
    event.target.style.setProperty("--md-fill", fillPercent(value, NAV_ALPHA_MIN, NAV_ALPHA_MAX) + "%");
    var label = byId("md-nav-alpha-value");
    if (label) label.textContent = value + "%";
    var chip = byId("md-nav-alpha-reset");
    if (chip) chip.classList.toggle("is-on", value === NAV_ALPHA_DEFAULT);
    applyNavGlass();
  }

  function setNavAlpha(value, persist) {
    state.navAlpha = clamp(Math.round(value), NAV_ALPHA_MIN, NAV_ALPHA_MAX);
    applyNavGlass();
    syncNavGlassUi();
    if (persist) saveAppearState();
  }

  function onNavBlurInput(event) {
    var value = clamp(parseInt(event.target.value, 10) || 0, NAV_BLUR_MIN, NAV_BLUR_MAX);
    state.navBlur = value;
    event.target.style.setProperty("--md-fill", fillPercent(value, NAV_BLUR_MIN, NAV_BLUR_MAX) + "%");
    var label = byId("md-nav-blur-value");
    if (label) label.textContent = value + "px";
    var chip = byId("md-nav-blur-reset");
    if (chip) chip.classList.toggle("is-on", value === NAV_BLUR_DEFAULT);
    applyNavGlass();
  }

  function setNavBlur(value, persist) {
    state.navBlur = clamp(Math.round(value), NAV_BLUR_MIN, NAV_BLUR_MAX);
    applyNavGlass();
    syncNavGlassUi();
    if (persist) saveAppearState();
  }

  /* ============================================================
   * 界面：文章目录 / 侧边栏 / 背景特效
   * 统一用 html 上的 md-* 类，不改主题自己的 hide-aside 状态，
   * 免得与控制台里的「隐藏侧边栏」互相覆盖
   * ============================================================ */
  function applyChrome() {
    var root = document.documentElement;
    if (!root) return;
    root.classList.toggle("md-no-toc", !state.toc);
    root.classList.toggle("md-no-aside", !state.sidebar);
    root.classList.toggle("md-no-fx", !state.effects);
  }

  function syncChromeUi() {
    var tocSwitch = byId("md-toc-switch");
    if (tocSwitch) {
      tocSwitch.classList.toggle("is-on", !!state.toc);
      tocSwitch.setAttribute("aria-checked", state.toc ? "true" : "false");
    }
    var asideSwitch = byId("md-aside-switch");
    if (asideSwitch) {
      asideSwitch.classList.toggle("is-on", !!state.sidebar);
      asideSwitch.setAttribute("aria-checked", state.sidebar ? "true" : "false");
    }
    var fxSwitch = byId("md-fx-switch");
    if (fxSwitch) {
      fxSwitch.classList.toggle("is-on", !!state.effects);
      fxSwitch.setAttribute("aria-checked", state.effects ? "true" : "false");
    }
  }

  function setToc(on, persist) {
    state.toc = !!on;
    applyChrome();
    syncChromeUi();
    if (persist) saveDisplayState();
  }

  function setSidebar(on, persist) {
    state.sidebar = !!on;
    applyChrome();
    syncChromeUi();
    if (persist) saveDisplayState();
  }

  function setEffects(on, persist) {
    state.effects = !!on;
    applyChrome();
    syncChromeUi();
    if (persist) saveDisplayState();
  }

  /* ============================================================
   * 减少动效 / 隐藏滚动条
   * ============================================================ */
  function applyReduceMotion() {
    var root = document.documentElement;
    if (!root) return;
    root.classList.toggle("md-reduce-motion", !!state.reduceMotion);
  }

  function setReduceMotion(on, persist) {
    state.reduceMotion = !!on;
    applyReduceMotion();
    syncDisplayUi();
    if (persist) saveDisplayState();
  }

  function applyHideScrollbar() {
    var root = document.documentElement;
    if (!root) return;
    root.classList.toggle("md-hide-scrollbar", !!state.hideScrollbar);
  }

  function setHideScrollbar(on, persist) {
    state.hideScrollbar = !!on;
    applyHideScrollbar();
    syncDisplayUi();
    if (persist) saveDisplayState();
  }

  /* ============================================================
   * 阅读：字号 / 行高 / 段距 / 字体
   * 只在用户改过默认值时才挂 .md-read-custom，避免无意覆盖主题自己的排版
   * ============================================================ */
  function applyReading() {
    var root = document.documentElement;
    if (!root) return;

    var custom =
      state.readSize !== READ_SIZE_DEFAULT ||
      Math.abs(state.readLh - READ_LH_DEFAULT) > 0.001 ||
      state.readGap !== READ_GAP_DEFAULT;

    if (custom) {
      root.style.setProperty("--md-read-size", state.readSize + "px");
      root.style.setProperty("--md-read-lh", String(state.readLh));
      root.style.setProperty("--md-read-gap", state.readGap + "px");
      root.classList.add("md-read-custom");
    } else {
      root.style.removeProperty("--md-read-size");
      root.style.removeProperty("--md-read-lh");
      root.style.removeProperty("--md-read-gap");
      root.classList.remove("md-read-custom");
    }

    if (state.readFont && READ_FONTS[state.readFont]) {
      root.style.setProperty("--md-read-font", READ_FONTS[state.readFont]);
      root.classList.add("md-read-font");
    } else {
      root.style.removeProperty("--md-read-font");
      root.classList.remove("md-read-font");
    }
  }

  function syncReadingUi() {
    var size = byId("md-read-size");
    if (size) {
      size.value = String(state.readSize);
      size.style.setProperty("--md-fill", fillPercent(state.readSize, READ_SIZE_MIN, READ_SIZE_MAX) + "%");
    }
    var sizeLabel = byId("md-read-size-value");
    if (sizeLabel) sizeLabel.textContent = state.readSize + "px";
    var sizeChip = byId("md-read-size-reset");
    if (sizeChip) sizeChip.classList.toggle("is-on", state.readSize === READ_SIZE_DEFAULT);

    var lh = byId("md-read-lh");
    if (lh) {
      lh.value = String(state.readLh);
      lh.style.setProperty("--md-fill", fillPercent(state.readLh, READ_LH_MIN, READ_LH_MAX) + "%");
    }
    var lhLabel = byId("md-read-lh-value");
    if (lhLabel) lhLabel.textContent = state.readLh.toFixed(2);
    var lhChip = byId("md-read-lh-reset");
    if (lhChip) lhChip.classList.toggle("is-on", Math.abs(state.readLh - READ_LH_DEFAULT) < 0.001);

    var gap = byId("md-read-gap");
    if (gap) {
      gap.value = String(state.readGap);
      gap.style.setProperty("--md-fill", fillPercent(state.readGap, READ_GAP_MIN, READ_GAP_MAX) + "%");
    }
    var gapLabel = byId("md-read-gap-value");
    if (gapLabel) gapLabel.textContent = state.readGap + "px";
    var gapChip = byId("md-read-gap-reset");
    if (gapChip) gapChip.classList.toggle("is-on", state.readGap === READ_GAP_DEFAULT);

    var seg = byId("md-font-seg");
    if (seg) {
      var buttons = seg.querySelectorAll("[data-md-font]");
      var active = state.readFont || "";
      for (var i = 0; i < buttons.length; i++) {
        var isOn = (buttons[i].getAttribute("data-md-font") || "") === active;
        buttons[i].classList.toggle("is-on", isOn);
        buttons[i].setAttribute("aria-checked", isOn ? "true" : "false");
      }
    }

    var preview = byId("md-read-preview");
    if (preview) {
      preview.style.fontSize = state.readSize + "px";
      preview.style.lineHeight = String(state.readLh);
      preview.style.fontFamily = state.readFont && READ_FONTS[state.readFont] ? READ_FONTS[state.readFont] : "";
    }

    var progressSwitch = byId("md-progress-switch");
    if (progressSwitch) {
      progressSwitch.classList.toggle("is-on", !!state.progress);
      progressSwitch.setAttribute("aria-checked", state.progress ? "true" : "false");
    }
  }

  function onReadInput(kind, event) {
    var target = event.target;
    var label;

    if (kind === "size") {
      state.readSize = clamp(parseInt(target.value, 10) || READ_SIZE_DEFAULT, READ_SIZE_MIN, READ_SIZE_MAX);
      target.style.setProperty("--md-fill", fillPercent(state.readSize, READ_SIZE_MIN, READ_SIZE_MAX) + "%");
      label = byId("md-read-size-value");
      if (label) label.textContent = state.readSize + "px";
    } else if (kind === "lh") {
      var lh = parseFloat(target.value);
      state.readLh = clamp(isNaN(lh) ? READ_LH_DEFAULT : Math.round(lh * 20) / 20, READ_LH_MIN, READ_LH_MAX);
      target.style.setProperty("--md-fill", fillPercent(state.readLh, READ_LH_MIN, READ_LH_MAX) + "%");
      label = byId("md-read-lh-value");
      if (label) label.textContent = state.readLh.toFixed(2);
    } else {
      state.readGap = clamp(parseInt(target.value, 10) || READ_GAP_DEFAULT, READ_GAP_MIN, READ_GAP_MAX);
      target.style.setProperty("--md-fill", fillPercent(state.readGap, READ_GAP_MIN, READ_GAP_MAX) + "%");
      label = byId("md-read-gap-value");
      if (label) label.textContent = state.readGap + "px";
    }

    applyReading();
    /* 预览块要跟着动，滑块拖动时才看得出差别 */
    var preview = byId("md-read-preview");
    if (preview) {
      preview.style.fontSize = state.readSize + "px";
      preview.style.lineHeight = String(state.readLh);
    }
  }

  function setReadFont(font, persist) {
    state.readFont = font && READ_FONTS[font] ? font : "";
    applyReading();
    syncReadingUi();
    if (persist) saveReadState();
  }

  /* ============================================================
   * 阅读进度条
   * ============================================================ */
  var progressEl = null;
  var progressBound = false;

  function progressDocHeight() {
    var doc = document.documentElement;
    return Math.max(1, (doc.scrollHeight || 0) - window.innerHeight);
  }

  function updateProgress() {
    if (!progressEl) return;
    var ratio = clamp((window.pageYOffset || document.documentElement.scrollTop || 0) / progressDocHeight(), 0, 1);
    progressEl.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
  }

  function ensureProgressEl() {
    if (progressEl && document.body.contains(progressEl)) return progressEl;
    if (!document.body) return null;
    progressEl = byId("md-progress");
    if (!progressEl) {
      progressEl = document.createElement("div");
      progressEl.id = "md-progress";
      progressEl.className = "md-progress";
      progressEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(progressEl);
    }
    return progressEl;
  }

  function applyProgress() {
    var root = document.documentElement;
    if (!root) return;

    if (!state.progress) {
      root.classList.remove("md-progress-on");
      if (progressBound) {
        window.removeEventListener("scroll", updateProgress);
        window.removeEventListener("resize", updateProgress);
        progressBound = false;
      }
      return;
    }

    ensureProgressEl();
    root.classList.add("md-progress-on");
    if (!progressBound) {
      window.addEventListener("scroll", updateProgress, { passive: true });
      window.addEventListener("resize", updateProgress);
      progressBound = true;
    }
    updateProgress();
  }

  function setProgress(on, persist) {
    state.progress = !!on;
    applyProgress();
    syncReadingUi();
    if (persist) saveReadState();
  }

  /* ============================================================
   * 省电模式：一组设置的快捷开关
   * 打开时记住原来的帧率 / 动效状态，关掉再还原
   * ============================================================ */
  function setPower(on, persist) {
    var next = !!on;
    if (next === state.power) {
      syncPowerUi();
      return;
    }

    if (next) {
      state.__powerSnap = { fpsLimit: state.fpsLimit, reduceMotion: state.reduceMotion };
      state.power = true;
      setFpsLimit(30, false);
      state.reduceMotion = true;
      applyReduceMotion();
      pauseWallVideo(true);
    } else {
      state.power = false;
      var snap = state.__powerSnap || { fpsLimit: 0, reduceMotion: false };
      setFpsLimit(snap.fpsLimit, false);
      state.reduceMotion = snap.reduceMotion;
      applyReduceMotion();
      state.__powerSnap = null;
      pauseWallVideo(false);
    }

    syncDisplayUi();
    syncFpsUi();
    /* 放在 syncFpsUi 之后：省电模式要接管帧率滑块的可用状态 */
    syncPowerUi();
    if (persist) {
      savePerfState();
      saveDisplayState();
    }
  }

  function pauseWallVideo(paused) {
    var layer = byId(LAYER_ID);
    if (!layer || state.wallMode !== "video") return;
    var video = layer.querySelector("video");
    if (!video) return;
    if (paused) {
      video.pause();
    } else {
      tryPlayVideo(video);
    }
  }

  function syncPowerUi() {
    var sw = byId("md-power-switch");
    if (!sw) return;
    sw.classList.toggle("is-on", !!state.power);
    sw.setAttribute("aria-checked", state.power ? "true" : "false");
    /* 省电模式接管了帧率，手动滑块暂时锁住免得两边打架 */
    var slider = byId("md-fps");
    if (slider) slider.disabled = !!state.power || state.fpsLimit <= 0;
    var chip = byId("md-fps-unlimited");
    if (chip) chip.disabled = !!state.power;
  }

  /* ============================================================
   * 系统：存储统计 / 恢复默认
   * ============================================================ */
  function updateStorageInfo() {
    var el = byId("md-storage");
    if (!el) return;

    var keys = [WALL_KEY, PERF_KEY, DISPLAY_KEY, APPEAR_KEY, READ_KEY];
    var total = 0;
    var count = 0;
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = sessionStorage.getItem(keys[i]);
        if (raw) {
          count++;
          total += raw.length;
        }
      } catch (err) {
        /* 忽略 */
      }
    }

    if (!count) {
      el.textContent = "当前没有保存任何自定义设置，页面正使用站点默认外观。";
      return;
    }
    var kb = total / 1024;
    var sizeText = kb >= 1024 ? (kb / 1024).toFixed(1) + " MB" : kb.toFixed(1) + " KB";
    el.textContent =
      "已保存 " + count + " 组设置，约 " + sizeText + "。数据仅存在当前浏览会话，关闭标签页或按 Ctrl+F5 后清空。";
  }

  function resetAll() {
    clearStored();

    var wallBackup = state.walls.slice();
    for (var wi = 0; wi < wallBackup.length; wi++) {
      revokeWallUrl(wallBackup[wi].url);
    }
    stopWallRotation();
    state.walls = [];
    state.wallIndex = 0;
    state.wallRotate = WALL_ROT_DEFAULT;
    state.wallpaper = "";
    state.wallMode = "";
    state.wallKind = "";
    state.wallName = "";
    state.opacity = 100;
    state.videoFps = 0;
    state.zoom = ZOOM_DEFAULT;
    state.theme = "";
    state.ebook = false;
    state.brightness = BRIGHT_DEFAULT;
    state.reduceMotion = false;
    state.hideScrollbar = false;
    state.accent = "";
    state.radius = RADIUS_DEFAULT;
    state.navAlpha = NAV_ALPHA_DEFAULT;
    state.navBlur = NAV_BLUR_DEFAULT;
    state.toc = true;
    state.sidebar = true;
    state.effects = true;
    state.readSize = READ_SIZE_DEFAULT;
    state.readLh = READ_LH_DEFAULT;
    state.readGap = READ_GAP_DEFAULT;
    state.readFont = "";
    state.progress = false;
    state.fpsLimit = 0;
    state.volume = 80;
    state.volumeTouched = false;
    state.power = false;
    state.__powerSnap = null;

    removeRafThrottle();
    /* 站点 display_mode 是 auto，重置后回到跟随系统 */
    if (document.documentElement.getAttribute("data-theme")) {
      var prefersDark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      var mode = prefersDark ? "dark" : "light";
      if (document.documentElement.getAttribute("data-theme") !== mode) {
        document.documentElement.setAttribute("data-theme", mode);
        syncRightMenuMode(prefersDark);
        notifyThemeChange(mode);
      }
    }

    applyDisplay();
    applyWallpaper();
    applyVolume();
    renderWallPreview();
    syncFpsUi();
    syncVolumeUi();
    syncDisplayUi();
    syncReadingUi();
    syncPowerUi();
    syncNavGlassUi();
    syncChromeUi();
    updateStorageInfo();
    toast("已恢复全部默认设置");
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

  /* 手机端分类是横向滚动的，切到靠后的分类时把它滚到可视区中间 */
  function scrollNavIntoView(panel, item) {
    var nav = panel.querySelector(".md-panel-nav");
    if (!nav || nav.scrollWidth <= nav.clientWidth + 2) return;
    var navRect = nav.getBoundingClientRect();
    var itemRect = item.getBoundingClientRect();
    var delta = itemRect.left - navRect.left - (nav.clientWidth - itemRect.width) / 2;
    if (Math.abs(delta) > 4) {
      if (typeof nav.scrollBy === "function") {
        nav.scrollBy({ left: delta, behavior: "smooth" });
      } else {
        nav.scrollLeft += delta;
      }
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
        scrollNavIntoView(panel, items[i]);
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

    /* 存储统计每次进「系统」都重新算，否则会显示打开面板时的旧值 */
    if (target === "system") updateStorageInfo();
  }

  function openPanel() {
    buildPanel();
    var panel = byId(PANEL_ID);
    if (!panel) return;

    closeThemeConsole();
    panelVisible = true;
    renderWallPreview();
    syncZoomUi();
    syncFpsUi();
    syncVolumeUi();
    reconcileTheme();
    syncDisplayUi();
    syncAccentUi();
    syncRadiusUi();
    syncNavGlassUi();
    syncChromeUi();
    syncReadingUi();
    syncPowerUi();
    updateStorageInfo();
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
    panelVisible = false;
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
        if (addWallUrl(input ? input.value : "") && input) {
          input.value = "";
          input.blur();
        }
      });
    }

    var reset = byId("md-reset-wallpaper");
    if (reset) {
      reset.addEventListener("click", function () {
        if (!state.walls.length) {
          toast("壁纸库本来就是空的");
          return;
        }
        resetWallpaper();
        toast("壁纸库已清空，恢复默认背景");
      });
    }

    var fileInput = byId(INPUT_ID);
    if (fileInput) {
      fileInput.addEventListener("change", function (event) {
        var files = event.target.files;
        if (files && files.length) {
          for (var fi = 0; fi < files.length; fi++) {
            if (state.walls.length >= WALL_MAX) {
              toast("最多放 " + WALL_MAX + " 张壁纸，剩下的没加入");
              break;
            }
            readWallpaper(files[fi]);
          }
        }
        event.target.value = "";
      });
    }

    /* 壁纸库：点卡片切换，点 × 删除 */
    var grid = byId("md-wall-grid");
    if (grid) {
      grid.addEventListener("click", function (event) {
        var del = event.target.closest("[data-md-wall-del]");
        if (del) {
          event.stopPropagation();
          removeWall(parseInt(del.getAttribute("data-md-wall-del"), 10));
          return;
        }
        var tile = event.target.closest("[data-md-wall]");
        if (tile) activateWall(parseInt(tile.getAttribute("data-md-wall"), 10));
      });
      grid.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        var tile = event.target.closest("[data-md-wall]");
        if (!tile) return;
        event.preventDefault();
        activateWall(parseInt(tile.getAttribute("data-md-wall"), 10));
      });
    }

    /* 壁纸轮换间隔 */
    var rotate = byId("md-wall-rotate");
    if (rotate) {
      rotate.addEventListener("input", onWallRotateInput);
      rotate.addEventListener("change", function () {
        saveWallState();
      });
    }

    var rotateChip = byId("md-wall-rotate-off");
    if (rotateChip) {
      rotateChip.addEventListener("click", function () {
        if (state.wallRotate > 0) {
          setWallRotate(0, true);
          toast("已关闭壁纸轮换");
        } else {
          setWallRotate(WALL_ROT_DEFAULT, true);
          toast("每 " + formatDuration(WALL_ROT_DEFAULT) + "自动换一张");
        }
      });
    }

    var opacity = byId("md-opacity");
    if (opacity) {
      opacity.addEventListener("input", onOpacityInput);
      opacity.addEventListener("change", function () {
        saveWallState();
      });
    }

    /* 视频壁纸帧率限制 */
    var vidFps = byId("md-video-fps");
    if (vidFps) {
      vidFps.addEventListener("input", onVideoFpsInput);
      vidFps.addEventListener("change", function () {
        saveWallState();
      });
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

    var drop = byId("md-wall-card");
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
        var files = event.dataTransfer && event.dataTransfer.files;
        if (!files || !files.length) return;
        for (var di = 0; di < files.length; di++) {
          if (state.walls.length >= WALL_MAX) {
            toast("最多放 " + WALL_MAX + " 张壁纸，剩下的没加入");
            break;
          }
          readWallpaper(files[di]);
        }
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

    /* 性能：省电模式 */
    var powerSwitch = byId("md-power-switch");
    if (powerSwitch) {
      powerSwitch.addEventListener("click", function () {
        setPower(!state.power, true);
        toast(state.power ? "省电模式已开启 · 帧率 30、动效关闭" : "省电模式已关闭 · 恢复原有设置");
      });
    }

    /* 显示：减少动效 / 隐藏滚动条 */
    var motionSwitch = byId("md-motion-switch");
    if (motionSwitch) {
      motionSwitch.addEventListener("click", function () {
        setReduceMotion(!state.reduceMotion, true);
        toast(state.reduceMotion ? "已减少动效" : "已恢复完整动效");
      });
    }

    var scrollSwitch = byId("md-scrollbar-switch");
    if (scrollSwitch) {
      scrollSwitch.addEventListener("click", function () {
        setHideScrollbar(!state.hideScrollbar, true);
        toast(state.hideScrollbar ? "已隐藏滚动条" : "已显示滚动条");
      });
    }

    /* 个性化：主题色 */
    var accentRow = byId("md-accent-row");
    if (accentRow) {
      accentRow.addEventListener("click", function (event) {
        var btn = event.target.closest("[data-md-accent]");
        if (!btn) return;
        var id = btn.getAttribute("data-md-accent");
        setAccent(id, true);
        var label = ACCENTS[id] ? ACCENTS[id].label : "默认";
        toast("主题色已切换为「" + label + "」");
      });
    }

    /* 个性化：圆角 */
    var radiusSlider = byId("md-radius");
    if (radiusSlider) {
      radiusSlider.addEventListener("input", onRadiusInput);
      radiusSlider.addEventListener("change", function () {
        saveAppearState();
      });
    }

    var radiusChip = byId("md-radius-reset");
    if (radiusChip) {
      radiusChip.addEventListener("click", function () {
        setRadius(RADIUS_DEFAULT, true);
        toast("已恢复默认圆角");
      });
    }

    /* 界面：导航栏不透明度 */
    var navAlpha = byId("md-nav-alpha");
    if (navAlpha) {
      navAlpha.addEventListener("input", onNavAlphaInput);
      navAlpha.addEventListener("change", saveAppearState);
    }

    var navAlphaChip = byId("md-nav-alpha-reset");
    if (navAlphaChip) {
      navAlphaChip.addEventListener("click", function () {
        setNavAlpha(NAV_ALPHA_DEFAULT, true);
        toast("导航栏不透明度已恢复默认");
      });
    }

    /* 界面：毛玻璃强度 */
    var navBlur = byId("md-nav-blur");
    if (navBlur) {
      navBlur.addEventListener("input", onNavBlurInput);
      navBlur.addEventListener("change", saveAppearState);
    }

    var navBlurChip = byId("md-nav-blur-reset");
    if (navBlurChip) {
      navBlurChip.addEventListener("click", function () {
        setNavBlur(NAV_BLUR_DEFAULT, true);
        toast("毛玻璃强度已恢复默认");
      });
    }

    /* 界面：文章目录 / 侧边栏 / 背景特效 */
    var tocSwitch = byId("md-toc-switch");
    if (tocSwitch) {
      tocSwitch.addEventListener("click", function () {
        setToc(!state.toc, true);
        toast(state.toc ? "已显示文章目录" : "已隐藏文章目录");
      });
    }

    var asideSwitch = byId("md-aside-switch");
    if (asideSwitch) {
      asideSwitch.addEventListener("click", function () {
        setSidebar(!state.sidebar, true);
        toast(state.sidebar ? "已显示侧边栏" : "已隐藏侧边栏 · 正文占满");
      });
    }

    var fxSwitch = byId("md-fx-switch");
    if (fxSwitch) {
      fxSwitch.addEventListener("click", function () {
        setEffects(!state.effects, true);
        toast(state.effects ? "已显示背景特效" : "已屏蔽粒子与星空背景");
      });
    }

    /* 阅读：字号 / 行高 / 段距 */
    var readSize = byId("md-read-size");
    if (readSize) {
      readSize.addEventListener("input", function (event) {
        onReadInput("size", event);
      });
      readSize.addEventListener("change", saveReadState);
    }

    var readSizeChip = byId("md-read-size-reset");
    if (readSizeChip) {
      readSizeChip.addEventListener("click", function () {
        state.readSize = READ_SIZE_DEFAULT;
        applyReading();
        syncReadingUi();
        saveReadState();
        toast("正文字号已恢复默认");
      });
    }

    var readLh = byId("md-read-lh");
    if (readLh) {
      readLh.addEventListener("input", function (event) {
        onReadInput("lh", event);
      });
      readLh.addEventListener("change", saveReadState);
    }

    var readLhChip = byId("md-read-lh-reset");
    if (readLhChip) {
      readLhChip.addEventListener("click", function () {
        state.readLh = READ_LH_DEFAULT;
        applyReading();
        syncReadingUi();
        saveReadState();
        toast("行高已恢复默认");
      });
    }

    var readGap = byId("md-read-gap");
    if (readGap) {
      readGap.addEventListener("input", function (event) {
        onReadInput("gap", event);
      });
      readGap.addEventListener("change", saveReadState);
    }

    var readGapChip = byId("md-read-gap-reset");
    if (readGapChip) {
      readGapChip.addEventListener("click", function () {
        state.readGap = READ_GAP_DEFAULT;
        applyReading();
        syncReadingUi();
        saveReadState();
        toast("段落间距已恢复默认");
      });
    }

    /* 阅读：字体 */
    var fontSeg = byId("md-font-seg");
    if (fontSeg) {
      fontSeg.addEventListener("click", function (event) {
        var btn = event.target.closest("[data-md-font]");
        if (!btn) return;
        setReadFont(btn.getAttribute("data-md-font"), true);
        toast(state.readFont ? "正文字体已更换" : "已恢复默认字体");
      });
    }

    /* 阅读：进度条 */
    var progressSwitch = byId("md-progress-switch");
    if (progressSwitch) {
      progressSwitch.addEventListener("click", function () {
        setProgress(!state.progress, true);
        toast(state.progress ? "阅读进度条已开启" : "阅读进度条已关闭");
      });
    }

    /* 系统：全部重置 */
    var resetAllBtn = byId("md-reset-all");
    if (resetAllBtn) {
      resetAllBtn.addEventListener("click", resetAll);
    }

    renderWallPreview();
    syncZoomUi();
    syncFpsUi();
    syncVolumeUi();
    syncDisplayUi();
    syncAccentUi();
    syncRadiusUi();
    syncNavGlassUi();
    syncChromeUi();
    syncReadingUi();
    syncPowerUi();
    updateStorageInfo();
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

    /* 本地文件在 IndexedDB，异步取回来；取完再铺图层、开轮换 */
    restoreWallFiles(function () {
      applyWallpaper();
      renderWallPreview();
    });
    syncWallMenu();

    if (state.fpsLimit > 0) installRafThrottle(state.fpsLimit);
    if (state.volumeTouched) applyVolume();
    if (state.power) {
      /* 省电模式在会话里被记着，恢复时把视频壁纸停住 */
      setTimeout(function () {
        pauseWallVideo(true);
      }, 600);
    }
  }

  document.addEventListener("keydown", onKeyDown, true);

  /* 主题自己（或系统）改了 data-theme 时，主题色要换一套取值、开关状态也要对齐 */
  if (window.MutationObserver) {
    var themeObserver = new MutationObserver(function () {
      applyAccent();
      syncDisplayUi();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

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
    restoreWallFiles(function () {
      applyWallpaper();
    });
    syncWallMenu();
    applyVolume();
    closePanel();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
