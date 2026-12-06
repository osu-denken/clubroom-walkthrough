// アプリとしてのインストールとオフライン表示のため、Service Worker（sw.js）を登録する
async function setupPwa() {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('./sw.js');
  const { active } = await navigator.serviceWorker.ready;
  // 読み込み済みのファイルの一覧を渡し、次回からオフラインでも開けるようにする
  const urls = performance.getEntriesByType('resource').map((entry) => entry.name);
  active.postMessage({ type: 'cache-urls', urls: urls.filter((url) => url.startsWith('http')) });
}
const start = () => setupPwa().catch((err) => console.warn('Service Worker を登録できませんでした', err));
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
