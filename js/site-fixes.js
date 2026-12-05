/* ============================================================
 * 站点补丁集（不依赖主题内部实现，改主题版本也不会丢）
 * ------------------------------------------------------------
 * 1. 音乐胶囊跨 pjax 保活：切页不再重置歌曲与进度
 * 2. twikoo 评论加载失败兜底 + 手动「重载评论」
 * 3. 封面取色失败时的补救（跨域封面走 CORS 代理再取色）
 * 4. 随机文章：只有 1 篇时给出明确反馈，不再“点了没反应”
 * 5. Service Worker 更新检查（PWA 离线内容及时刷新）
 * ============================================================ */
(function () {
  "use strict";

  var TWIKOO_ENV = "https://twikoo.mc-sep.top/.netlify/functions/twikoo";
  var TWIKOO_REGION = "ap-shanghai";
  var TWIKOO_CDN = "https://fastly.jsdelivr.net/npm/twikoo@1.6.44/dist/twikoo.all.min.js";

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  /* ============================================================
   * 1. 音乐胶囊：pjax 换页时不要重置
   *    #nav-music 渲染在 body 末尾，大多数 pjax 换页根本不会动它；
   *    真正导致“重置”的是 pjax 校验失败后整页重载（例如各页面 meta
   *    description 数量不一致），已在站点配置里补齐。
   *    这里再兜一层：换页前记下引用，换页后如果它被新 DOM 顶掉，
   *    就把原节点（连同 aplayer 的播放进度）插回去。
   * ============================================================ */
  var musicRef = null;
  var musicAnchor = null; /* 原来的父节点与后一个兄弟，便于原位插回 */
  var musicNext = null;

  function rememberMusic() {
    var host = document.getElementById("nav-music");
    if (!host) return;
    var meting = host.querySelector("meting-js");
    if (!meting || !meting.aplayer) return;
    musicRef = host;
    musicAnchor = host.parentNode;
    musicNext = host.nextSibling;
  }

  function tryRestore() {
    if (!musicRef) return;
    if (musicRef.isConnected) return;

    var host = document.getElementById("nav-music");
    if (host && host !== musicRef && host.parentNode) {
      host.parentNode.replaceChild(musicRef, host);
    } else if (musicAnchor && musicAnchor.isConnected) {
      if (musicNext && musicNext.parentNode === musicAnchor) {
        musicAnchor.insertBefore(musicRef, musicNext);
      } else {
        musicAnchor.appendChild(musicRef);
      }
    } else {
      var right = document.getElementById("nav-right");
      (right || document.body).appendChild(musicRef);
    }

    try {
      var ap = musicRef.querySelector("meting-js") && musicRef.querySelector("meting-js").aplayer;
      var playing = !!(ap && ap.audio && !ap.audio.paused);
      musicRef.classList.toggle("playing", playing);
      musicRef.classList.toggle("stretch", playing);
      if (window.Solitude && typeof Solitude.musicBind === "function") {
        Solitude.musicBind();
      }
    } catch (err) {
      /* 主题结构变化时静默降级 */
    }
  }

  /* pjax 各事件触发时机在不同版本里略有差异：complete 可能早于 DOM 替换，
     所以多挂几个事件 + 几次延时重试 */
  function scheduleRestore() {
    if (!musicRef) return;
    tryRestore();
    setTimeout(tryRestore, 30);
    setTimeout(tryRestore, 120);
    setTimeout(tryRestore, 360);
    setTimeout(tryRestore, 900);
  }

  document.addEventListener("pjax:start", rememberMusic);
  document.addEventListener("pjax:send", rememberMusic);
  document.addEventListener("pjax:complete", scheduleRestore);
  document.addEventListener("pjax:success", scheduleRestore);
  document.addEventListener("pjax:end", scheduleRestore);
  document.addEventListener("pjax:error", scheduleRestore);
  document.addEventListener("pjax:timeout", scheduleRestore);

  /* ============================================================
   * 2. 评论模块：失败提示 + 手动重载
   * ============================================================ */
  var commentTimer = 0;
  var commentTries = 0;
  var reloading = false;

  function commentReady() {
    /* twikoo 初始化成功后会把 #twikoo-wrap 换成 #twikoo，所以两种结构都要认 */
    if (document.querySelector("#post-comment .twikoo, #twikoo .tk-submit, #twikoo .tk-comments")) return true;
    var wrap = document.getElementById("twikoo-wrap");
    if (!wrap) return true;
    return !!wrap.querySelector(".twikoo, .tk-comments, .el-loading-mask");
  }

  function removeReloadBar() {
    var bar = document.getElementById("md-comment-reload");
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
  }

  function showReloadBar(failed) {
    var wrap = document.getElementById("twikoo-wrap");
    if (!wrap || $("#md-comment-reload")) return;
    var bar = document.createElement("div");
    bar.id = "md-comment-reload";
    bar.className = "md-comment-reload";
    bar.innerHTML =
      '<i class="fas fa-circle-exclamation"></i>' +
      "<span>" +
      (failed ? "评论加载失败，可能是网络或 CDN 问题。" : "评论模块加载较慢。") +
      "</span>" +
      '<button type="button" class="md-comment-reload-btn">' +
      '<i class="fas fa-rotate-right"></i><span>重载评论</span></button>';
    bar.querySelector("button").addEventListener("click", function () {
      reloadComments(bar);
    });
    wrap.parentNode.insertBefore(bar, wrap);
  }

  function reloadComments(bar) {
    if (reloading) return;
    reloading = true;
    var btn = bar ? bar.querySelector("button") : null;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i><span>正在重载</span>';
    }

    var old = document.querySelectorAll('script[src*="twikoo"]');
    for (var i = 0; i < old.length; i++) {
      old[i].parentNode.removeChild(old[i]);
    }
    try {
      window.twikoo = undefined;
    } catch (err) {}

    var script = document.createElement("script");
    script.src = TWIKOO_CDN + (TWIKOO_CDN.indexOf("?") === -1 ? "?" : "&") + "t=" + Date.now();
    script.onload = function () {
      try {
        if (window.twikoo && typeof window.twikoo.init === "function") {
          var wrap = document.getElementById("twikoo-wrap");
          var root = document.getElementById("twikoo");
          var target = wrap || root;
          if (target) target.innerHTML = "";
          if (window.Solitude && typeof Solitude.owoBig !== "function") {
            Solitude.owoBig = function () {};
          }
          window.twikoo.init({
            el: target && target.id === "twikoo" ? "#twikoo" : "#twikoo-wrap",
            envId: TWIKOO_ENV,
            region: TWIKOO_REGION,
            path: window.location.pathname
          });
        }
      } catch (err) {
        console.error(err);
      }
      reloading = false;
      setTimeout(function () {
        if (commentReady()) removeReloadBar();
        else if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<i class="fas fa-rotate-right"></i><span>再试一次</span>';
        }
      }, 2500);
    };
    script.onerror = function () {
      reloading = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-rotate-right"></i><span>再试一次</span>';
      }
    };
    document.head.appendChild(script);
  }

  function watchComments() {
    clearTimeout(commentTimer);
    /* 只有文章页才有评论区；twikoo 初始化后 wrap 会变成 #twikoo，所以两者都算 */
    if (!document.getElementById("twikoo-wrap") && !document.querySelector("#post-comment .twikoo")) {
      removeReloadBar();
      return;
    }
    commentTries = 0;
    var tick = function () {
      if (commentReady()) {
        removeReloadBar();
        return;
      }
      commentTries++;
      /* 6 秒还空着就先给个温和提示，12 秒仍空则判定失败 */
      if (commentTries === 6) showReloadBar(false);
      if (commentTries >= 12) {
        showReloadBar(true);
        return;
      }
      commentTimer = setTimeout(tick, 1000);
    };
    commentTimer = setTimeout(tick, 1000);
  }

  document.addEventListener("pjax:complete", function () {
    setTimeout(watchComments, 300);
  });

  /* ============================================================
   * 3. 封面取色兜底
   *    主题用 canvas + crossOrigin 取色，跨域封面没有 CORS 头就失败，
   *    这里通过 images.weserv.nl 代理拿一张带 CORS 的缩略图再取主色
   * ============================================================ */
  function coverSource() {
    var img = document.getElementById("post-cover");
    if (img && img.currentSrc) return img.currentSrc;
    if (img && img.src) return img.src;
    var bg = document.querySelector(".post-bg");
    if (bg) {
      var m = /url\(["']?([^"')]+)["']?\)/.exec(bg.style.backgroundImage || "");
      if (m) return m[1];
    }
    return "";
  }

  function dominantColor(img) {
    var canvas = document.createElement("canvas");
    var size = 48;
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(img, 0, 0, size, size);
    var data;
    try {
      data = ctx.getImageData(0, 0, size, size).data;
    } catch (err) {
      return "";
    }
    var buckets = {};
    var best = "";
    var bestScore = -1;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i];
      var g = data[i + 1];
      var b = data[i + 2];
      var a = data[i + 3];
      if (a < 125) continue;
      var max = Math.max(r, g, b);
      var min = Math.min(r, g, b);
      var lum = (r * 299 + g * 587 + b * 114) / 1000;
      if (lum > 244 || lum < 16) continue;
      var sat = max === 0 ? 0 : (max - min) / max;
      var key = (r >> 4) + "," + (g >> 4) + "," + (b >> 4);
      var item = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0, sat: sat });
      item.n++;
      item.r += r;
      item.g += g;
      item.b += b;
    }
    for (var k in buckets) {
      if (!Object.prototype.hasOwnProperty.call(buckets, k)) continue;
      var it = buckets[k];
      var score = it.n * (0.35 + it.sat);
      if (score > bestScore) {
        bestScore = score;
        best =
          "#" +
          [it.r / it.n, it.g / it.n, it.b / it.n]
            .map(function (v) {
              var n = Math.max(0, Math.min(255, Math.round(v)));
              return (n < 16 ? "0" : "") + n.toString(16);
            })
            .join("");
      }
    }
    return best;
  }

  function applyColor(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    var root = document.documentElement;
    root.style.setProperty("--efu-main", hex);
    root.style.setProperty("--efu-main-op", hex + "23");
    root.style.setProperty("--efu-main-op-deep", hex + "dd");
    root.style.setProperty("--efu-main-none", hex + "00");
    if (window.Solitude && typeof Solitude.initThemeColor === "function") {
      Solitude.initThemeColor();
    }
  }

  function coverColorFallback() {
    if (!document.getElementById("post-cover") && !document.querySelector(".post-bg")) return;
    var current = document.documentElement.style.getPropertyValue("--efu-main").trim();
    if (current && current.indexOf("var(") !== 0) return; /* 主题已经取到色了 */

    var src = coverSource();
    if (!src) return;
    /* 站内图片同源，主题本来就能取色；走到这里说明是跨域封面 */
    if (src.indexOf(location.origin) === 0) return;

    var proxied = "https://images.weserv.nl/?url=" + encodeURIComponent(src.replace(/^https?:\/\//, "")) + "&w=64&output=jpg";
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
      var hex = dominantColor(img);
      if (hex) applyColor(hex);
    };
    img.src = proxied;
  }

  /* ============================================================
   * 4. 随机文章：只有一篇时给出反馈
   * ============================================================ */
  function patchRandomPost() {
    if (!window.Solitude || typeof Solitude.randomPost !== "function" || Solitude.__mdRandomPatched) return;
    Solitude.__mdRandomPatched = true;
    var original = Solitude.randomPost.bind(Solitude);
    Solitude.randomPost = function () {
      var posts = (Solitude.config && Solitude.config.random_posts) || [];
      if (posts.length > 1) return original();
      if (posts.length === 1) {
        var root = (Solitude.config && Solitude.config.root) || "/";
        if (window.pjax && typeof pjax.loadUrl === "function") {
          pjax.loadUrl(root + posts[0]);
        } else {
          window.location.href = root + posts[0];
        }
        return;
      }
      /* 一篇文章都没有：什么也不做，避免跳到空页面 */
    };
  }

  /* ============================================================
   * 5. Service Worker 更新检查
   * ============================================================ */
  function watchServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).then(function (reg) {
      try {
        reg.update();
      } catch (err) {}
      reg.addEventListener("updatefound", function () {
        var sw = reg.installing;
        if (!sw) return;
        sw.addEventListener("statechange", function () {
          if (sw.state === "installed" && navigator.serviceWorker.controller) {
            sw.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
    }).catch(function () {});
  }

  /* ============================================================
   * 6. busuanzi 兜底：脚本偶尔会被 CDN / JSONP 卡住，
   *    5 秒后还是空数字就自己再拉一次
   * ============================================================ */
  function busuanziFallback() {
    var pv = document.getElementById("busuanzi_value_site_pv");
    if (!pv || (pv.textContent || "").trim()) return;

    var cb = "mdBsz" + Date.now();
    window[cb] = function (data) {
      if (data) {
        ["site_pv", "site_uv", "page_pv"].forEach(function (key) {
          var el = document.getElementById("busuanzi_value_" + key);
          if (el && data[key] != null) el.textContent = data[key];
        });
      }
      try {
        delete window[cb];
      } catch (err) {}
    };

    var s = document.createElement("script");
    s.src = "https://busuanzi.ibruce.info/busuanzi?jsonpCallback=" + cb;
    s.onerror = function () {
      try {
        delete window[cb];
      } catch (err) {}
    };
    document.head.appendChild(s);
  }

  /* 主题的 twikoo 内联脚本会调用 Solitude.owoBig，但主体脚本挂载较晚时
     这个方法还不存在，会抛错把后面的热评初始化一起中断。提前补个空实现，
     主体脚本加载完会用真正的实现覆盖。 */
  function shimOwoBig() {
    if (window.Solitude && typeof Solitude.owoBig !== "function") {
      try {
        Solitude.owoBig = function () {};
      } catch (err) {}
    }
  }

  function boot() {
    patchRandomPost();
    shimOwoBig();
    watchComments();
    setTimeout(coverColorFallback, 2600);
    setTimeout(coverColorFallback, 5200);
    setTimeout(busuanziFallback, 4800);
    setTimeout(busuanziFallback, 9000);
    watchServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  document.addEventListener("pjax:complete", function () {
    patchRandomPost();
    setTimeout(coverColorFallback, 2600);
  });
})();
