/* 只为让浏览器把本站视为可安装的应用（PWA）。
   故意不做任何缓存：页面和脚本始终走网络，避免更新后看到旧版本。 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  /* 空实现：拦截后交给浏览器默认行为 */
});