// オフラインでも部室を開けるようにする Service Worker
// - 部室のファイル: 常に通信を優先し、つながらないときだけ保存した内容を使う（更新がすぐ反映される）
// - CDN のライブラリ: URL にバージョンが入っていて中身が変わらないため、保存した内容を優先する
// 保存する内容の形式を変えたときは、CACHE の番号を上げる
const CACHE_PREFIX = 'clubroom-walkthrough-';
const CACHE = `${CACHE_PREFIX}v2`;
const SCOPE = self.registration.scope;
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

const isApp = (url) => url.href.startsWith(SCOPE);
const isCdn = (url) => url.protocol === 'https:' && CDN_HOSTS.includes(url.hostname);

async function save(key, response) {
  // 206（Range 要求への部分応答）などは Cache API に保存できないため、完全な応答だけを保存する
  if (response.status !== 200) return;
  const cache = await caches.open(CACHE);
  await cache.put(key, response);
}
// ?debug などの付いたページも、同じ1つのページとして保存する
const keyOf = (request) => (request.mode === 'navigate' ? SCOPE : request.url);
const lookup = async (key) => (await caches.open(CACHE)).match(key, { ignoreVary: true });
// script タグからの読み込みも中身を確認して保存できるよう、CDN には CORS で要求する
const fetchCdn = (url) => fetch(url, { mode: 'cors', credentials: 'omit' });

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch(SCOPE, { cache: 'no-cache' })
      .then((res) => save(SCOPE, res))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

// 初回の表示では Service Worker が動く前に読み込みが終わるため、ページから受け取った一覧を保存する
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-urls') return;
  event.waitUntil(
    Promise.allSettled(
      event.data.urls.map(async (href) => {
        const url = new URL(href);
        if ((!isApp(url) && !isCdn(url)) || (await lookup(href))) return;
        await save(href, await (isCdn(url) ? fetchCdn(href) : fetch(href)));
      })
    )
  );
});

async function networkFirst(event) {
  const key = keyOf(event.request);
  try {
    const response = await fetch(event.request, { cache: 'no-cache' });
    if (!response.ok) {
      const saved = await lookup(key);
      if (saved && response.status >= 500) return saved;
    }
    event.waitUntil(save(key, response.clone()).catch(() => {}));
    return response;
  } catch (err) {
    const saved = await lookup(key);
    if (saved) return saved;
    throw err;
  }
}

async function cacheFirst(event) {
  const key = event.request.url;
  const saved = await lookup(key);
  if (saved) return saved;
  const response = await fetchCdn(key);
  event.waitUntil(save(key, response.clone()).catch(() => {}));
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (isCdn(url)) event.respondWith(cacheFirst(event));
  else if (isApp(url)) event.respondWith(networkFirst(event));
});
