// アプリとしてのインストールとオフライン表示（metaroom の Service Worker を使用する）
import { registerPwa } from 'metaroom/pwa/register.js';

// キャッシュの名前は以前の版と同じにする
registerPwa({ name: 'clubroom-walkthrough' });
