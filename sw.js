/* 旧版 hexo-offline-popup 的 Service Worker（sw.js）已下线。
   这里保留一个“自毁”版本：浏览器下次检查更新时会拿到这份脚本，
   安装后立即接管，清掉旧缓存并注销自身，避免旧 SW 继续返回过期页面，
   也避免右上角那个“已更新最新版本（刷新生效）”的弹窗反复出现。 */

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      try {
        var keys = await caches.keys();
        await Promise.all(
          keys.map(function (key) {
            return caches.delete(key);
          })
        );
      } catch (err) {
        /* 清理失败不影响注销 */
      }
      try {
        await self.registration.unregister();
      } catch (err) {
        /* 忽略 */
      }
    })()
  );
});
