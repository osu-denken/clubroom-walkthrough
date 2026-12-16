import * as THREE from 'three';
import { monitorConfig, normalizeUrl, youtubeEmbedUrl } from 'metaroom/plugins/monitor';
import { projectQuad, quadTransform, safeUrl } from 'metaroom/plugins/screen';
import { VIEW, createElement } from 'metaroom';
import { monitorScreens } from '../furniture/types.js';

// 部室のモニター（座った状態で右クリック）。3D のモニター画面の位置にブラウザの画面要素を重ね、カメラを画面の正面へ寄せる。
//
// options（config/monitor.json）: metaroom の monitor プラグインの設定（homeUrl など）に加え、
//   area: モニターのあるエリアの ID（表示されている間だけ画面を映す）/ shared: 開いている URL を参加者と共有する状態のキー
// 画面は、furniture プラグインの机が作るモニターの画面（monitorScreens）を使う
// API: isOpen()・open()・close()・placeScreenFrame()・projectLiveScreen(camera)・renderWithMonitorTexture(render)
export default function monitor(options = {}) {
  const { area, shared: sharedKey } = options;
  const screens = monitorScreens;
  return {
    id: 'monitor',
    requires: ['furniture'],
    optional: ['multiplayer', 'collect'],
    setup(context) {
      const { hooks, modal, showToast, camera } = context;
      const multiplayer = () => context.plugin('multiplayer', { optional: true });
      const isShown = () => context.player.areas.get(area)?.group?.visible ?? true;
      // ==========================================
      // 8. モニター（座った状態で右クリック）
      // 3D のモニター画面の位置にブラウザの画面要素を重ね（CSS3DRenderer）、カメラを画面の正面へ寄せる
      // ==========================================
      // 設定は metaroom の monitor プラグインの既定値に config/monitor.json を重ねたもの
      const config = monitorConfig(options);
      const SITE_URL = config.homeUrl;
      const CODE_URL = config.editorUrl;
      const CODE_ORIGIN = new URL(CODE_URL).origin;
      const SCREEN_PX_W = config.screenWidthPx; // 画面要素の解像度（横）。3D の画面幅に合わせて縮小して重ねる
      let screenPxH = 720; // 画面要素の解像度（縦）。毎フレームのレイアウト計算を避けるため、画面を開くときに求めて保持する
      let monitorOpen = false;
      // 画面の中身を入れる枠。カメラが画面の正面に来るため、3D の画面の4隅を画面座標へ変換した
      // 長方形にそのまま重ねる（3D 変形を使わないので、クリックや入力が通常のページと同じく効く）
      const screenFrame = createElement('div', 'monitor-frame');
      document.body.appendChild(screenFrame);

      // 画面の中身（サイト・コード・デスクトップ）
      const screenEl = createElement('div', 'monitor-screen');
      screenEl.style.width = `${SCREEN_PX_W}px`;
      screenEl.innerHTML = `
            <div data-pane="site" style="width:100%;height:100%;display:flex;flex-direction:column;background:#e2e8f0;">
              <div data-browser-tabs style="display:flex;gap:4px;align-items:flex-end;padding:8px 8px 0;background:#cbd5e1;font-size:18px;"></div>
              <form data-browser-address style="display:flex;gap:8px;padding:8px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
                <button type="button" data-browser-reload title="再読み込み" aria-label="再読み込み" style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:999px;color:#334155;" onmouseenter="this.style.background='#e2e8f0'" onmouseleave="this.style.background='transparent'"><i class="fa-solid fa-rotate-right" style="font-size:18px" aria-hidden="true"></i></button>
                <input name="url" style="flex:1;min-width:0;padding:6px 12px;border-radius:999px;border:1px solid #cbd5e1;font-size:18px;user-select:text;-webkit-user-select:text;" />
                <button type="button" class="browser-zoom-button" data-browser-zoom-out title="縮小" aria-label="縮小">−</button>
                <output class="browser-zoom-level" data-browser-zoom-level aria-label="ページのズーム倍率">100%</output>
                <button type="button" class="browser-zoom-button" data-browser-zoom-in title="拡大" aria-label="拡大">＋</button>
                <a data-browser-open-editor href="${CODE_URL}" target="_blank" rel="noopener noreferrer" hidden style="align-self:center;white-space:nowrap;padding:0 8px;color:#1d4ed8;font-size:16px;">別タブで開く</a>
              </form>
              <div data-browser-views style="flex:1;position:relative;background:#fff;"></div>
            </div>
            <div data-pane="desktop" style="width:100%;height:100%;display:none;align-items:center;justify-content:center;flex-direction:column;background:linear-gradient(135deg,#e0e7ff,#f8fafc);color:#1e3a8a;">
              <div style="font-size:44px;font-weight:700;color:#475569;">大阪産業大学</div>
              <div style="font-size:84px;font-weight:800;">電子計算研究部</div>
            </div>
            <div data-pane="capture" style="width:100%;height:100%;display:none;align-items:center;justify-content:center;background:#020617;">
              <video data-screen-capture autoplay playsinline style="width:100%;height:100%;object-fit:contain;"></video>
            </div>`;
      screenFrame.appendChild(screenEl);

      // 画面の下に出す操作バー（通常の UI として表示）
      const monitorBar = createElement('div', 'monitor-bar center-x');
      monitorBar.innerHTML = `
            <button data-tab="site">部のサイト</button>
            <button data-tab="code">コード</button>
            <button data-tab="desktop">デスクトップ</button>
            <button data-screen-share>画面共有</button>
            <button data-newtab>モニター内で新しいタブ</button>
            <button data-fullscreen>全画面</button>
            <button data-close>戻る<span class="key-hint"> [ESC]</span></button>`;
      document.body.appendChild(monitorBar);
      ['pointerdown', 'wheel', 'touchstart'].forEach((ev) => {
        monitorBar.addEventListener(ev, (e) => e.stopPropagation());
        screenEl.addEventListener(ev, (e) => e.stopPropagation());
      });
      function setMonitorTab(tab) {
        if (tab !== 'capture' && screenCaptureStream) stopScreenCapture(false);
        activeMonitorTab = tab;
        const pane = tab === 'code' ? 'site' : tab;
        screenEl.querySelectorAll('[data-pane]').forEach((el) => {
          el.style.display = el.dataset.pane === pane ? 'flex' : 'none';
        });
        if (tab === 'code') {
          const editorTab = browserTabs.find((t) => t.url === CODE_URL);
          if (editorTab) activateBrowserTab(editorTab);
          else openBrowserTab(CODE_URL);
        } else if (tab === 'site' && (!activeBrowserTab || activeBrowserTab.url === CODE_URL)) {
          const siteTab = browserTabs.find((t) => t.url !== CODE_URL);
          if (siteTab) activateBrowserTab(siteTab);
          else openBrowserTab(SITE_URL);
        }
        updateMonitorTabButtons();
      }

      async function startScreenCapture() {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          showToast('このブラウザーでは画面共有を利用できません');
          return;
        }
        previousMonitorTab = activeMonitorTab;
        try {
          const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
          if (!monitorOpen) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          screenCaptureStream = stream;
          remoteScreenId = null;
          captureVideo.srcObject = stream;
          await captureVideo.play();
          stream.getVideoTracks()[0]?.addEventListener('ended', () => stopScreenCapture(true), { once: true });
          setMonitorTab('capture');
          multiplayer()?.shareScreen(stream);
          refreshScreenSelector();
        } catch (error) {
          if (screenCaptureStream) stopScreenCapture(false);
          console.warn('画面共有を開始できませんでした', error);
          showToast('画面共有を開始できませんでした。許可とブラウザー設定を確認してください');
        }
      }

      // ルームに入るときと出るときは共有を終える（前のルームで選んだ画面を、別のルームの参加者に送らないため）
      hooks.on('multiplayer:leave', () => {
        if (!screenCaptureStream) return;
        stopScreenCapture(true);
        showToast('ルームの接続が変わったため、画面共有を終了しました');
      });

      function stopScreenCapture(restoreTab) {
        const stream = screenCaptureStream;
        if (!stream) return;
        screenCaptureStream = null;
        multiplayer()?.shareScreen(null);
        remoteScreenId = null;
        refreshScreenSelector();
        captureVideo.pause();
        captureVideo.srcObject = null;
        stream.getTracks().forEach((track) => track.stop());
        if (restoreTab && activeMonitorTab === 'capture') setMonitorTab(previousMonitorTab);
        else updateMonitorTabButtons();
      }

      // ------------------------------------------
      // モニター内の小さなブラウザ（タブ・アドレス欄）
      // ------------------------------------------
      const browserTabsEl = screenEl.querySelector('[data-browser-tabs]');
      const browserViewsEl = screenEl.querySelector('[data-browser-views]');
      const captureVideo = screenEl.querySelector('[data-screen-capture]');
      captureVideo.muted = true;
      const screenShareButton = monitorBar.querySelector('[data-screen-share]');
      const addressForm = screenEl.querySelector('[data-browser-address]');
      const zoomOutButton = addressForm.querySelector('[data-browser-zoom-out]');
      const zoomInButton = addressForm.querySelector('[data-browser-zoom-in]');
      const zoomLevel = addressForm.querySelector('[data-browser-zoom-level]');
      const openEditorLink = addressForm.querySelector('[data-browser-open-editor]');
      const { min: MIN_ZOOM, max: MAX_ZOOM, step: ZOOM_STEP } = config.zoom;
      const browserTabs = [];
      let activeBrowserTab = null;
      let activeMonitorTab = 'site';
      let previousMonitorTab = 'site';
      let screenCaptureStream = null;

      function updateMonitorTabButtons() {
        const desktopVisible = screenEl.querySelector('[data-pane="desktop"]').style.display !== 'none';
        const editorActive = activeBrowserTab?.url === CODE_URL;
        openEditorLink.hidden = !editorActive;
        const captureVisible = screenEl.querySelector('[data-pane="capture"]').style.display !== 'none';
        const tab = captureVisible ? 'capture' : desktopVisible ? 'desktop' : editorActive ? 'code' : 'site';
        monitorBar.querySelectorAll('[data-tab]').forEach((button) => {
          button.style.background = button.dataset.tab === tab ? '#2563eb' : '#334155';
        });
        screenShareButton.textContent = captureVisible ? '共有を終了' : '画面共有';
        screenShareButton.style.background = captureVisible ? '#2563eb' : '#334155';
      }

      function updateBrowserZoom() {
        const zoom = activeBrowserTab?.zoom ?? 100;
        zoomLevel.value = `${zoom}%`;
        zoomOutButton.disabled = !activeBrowserTab || zoom <= MIN_ZOOM;
        zoomInButton.disabled = !activeBrowserTab || zoom >= MAX_ZOOM;
      }

      function changeBrowserZoom(step) {
        if (!activeBrowserTab) return;
        activeBrowserTab.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, activeBrowserTab.zoom + step));
        activeBrowserTab.frame.style.setProperty('--browser-zoom', activeBrowserTab.zoom / 100);
        updateBrowserZoom();
      }

      zoomOutButton.addEventListener('click', () => changeBrowserZoom(-ZOOM_STEP));
      zoomInButton.addEventListener('click', () => changeBrowserZoom(ZOOM_STEP));
      function loadFrame(tab, url) {
        const { frame } = tab;
        const embed = youtubeEmbedUrl(url);
        // YouTube のプレーヤーは、埋め込み元のドメインが分からないと再生を拒否する
        frame.referrerPolicy = embed ? 'strict-origin-when-cross-origin' : 'no-referrer';
        frame.src = embed || url;
      }
      function renderBrowserTabs() {
        updateMonitorTabButtons();
        browserTabsEl.innerHTML = '';
        browserTabs.forEach((tab) => {
          const el = createElement('div', tab === activeBrowserTab ? 'browser-tab is-active' : 'browser-tab');
          const label = createElement('span', 'browser-tab-title', {
            textContent: tab.title || (tab.url === CODE_URL ? 'VS Code Web' : tab.url)
          });
          const close = createElement('span', 'browser-tab-close', { textContent: '×' });
          close.addEventListener('click', (e) => {
            e.stopPropagation();
            closeBrowserTab(tab);
          });
          el.append(label, close);
          el.addEventListener('click', () => activateBrowserTab(tab));
          browserTabsEl.appendChild(el);
        });
        const plus = createElement('div', 'browser-tab-new', { textContent: '＋', title: '新しいタブ' });
        plus.addEventListener('click', () => openBrowserTab(SITE_URL));
        browserTabsEl.appendChild(plus);
      }
      function activateBrowserTab(tab) {
        if (tab !== activeBrowserTab) endPageFullscreen();
        activeBrowserTab = tab;
        browserTabs.forEach((t) => {
          t.frame.style.display = t === tab ? 'block' : 'none';
        });
        addressForm.url.value = tab ? tab.url : '';
        updateBrowserZoom();
        renderBrowserTabs();
      }
      // 同じドメインのページなら、別タブで開くリンクと window.open をモニター内のタブへ振り向ける。
      // 別ドメインのページはブラウザの制限で中身に触れられないため、そのまま（別タブで開く）
      // 公開するパスはルートの monitor-fullscreen.js（中身は fullscreen.js。vite.config.js の STATIC_FILES）
      const FULLSCREEN_SCRIPT = new URL('monitor-fullscreen.js', document.baseURI).href;
      function hookFrame(tab) {
        try {
          const win = tab.frame.contentWindow;
          const doc = tab.frame.contentDocument;
          if (!win || !doc) return;
          tab.url = win.location.href;
          tab.title = doc.title || tab.url;
          doc.head.append(Object.assign(doc.createElement('script'), { src: FULLSCREEN_SCRIPT }));
          win.open = (url) => {
            if (url) openBrowserTab(new URL(url, win.location.href).href);
            return null;
          };
          doc.addEventListener(
            'click',
            (e) => {
              const a = e.target.closest && e.target.closest('a[href]');
              if (a && (a.target === '_blank' || e.ctrlKey || e.metaKey || e.button === 1)) {
                e.preventDefault();
                openBrowserTab(a.href);
              }
            },
            true
          );
        } catch {
          // 別ドメイン
        }
        if (tab === activeBrowserTab) addressForm.url.value = tab.url;
        renderBrowserTabs();
      }
      function openBrowserTab(url) {
        const frame = createElement('iframe', 'browser-frame');
        // 全画面表示と、VS Code Web のコピー・貼り付けを許可する
        frame.setAttribute('allow', `fullscreen; clipboard-read ${CODE_ORIGIN}; clipboard-write ${CODE_ORIGIN}`);
        frame.setAttribute('allowfullscreen', '');
        // ブラウザゲームがマウスを固定（ポインターロック）できるよう許可する
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-pointer-lock');
        const tab = { frame, url, title: '', zoom: 100 };
        frame.name = 'clubroom-monitor'; // monitor-fullscreen.js が、モニター内かどうかを見分けるための名前
        frame.addEventListener('load', () => {
          tab.emulatesFullscreen = false;
          if (tab === activeBrowserTab) endPageFullscreen();
          hookFrame(tab);
        });
        loadFrame(tab, url);
        browserViewsEl.appendChild(frame);
        browserTabs.push(tab);
        activateBrowserTab(tab);
      }
      function closeBrowserTab(tab) {
        const i = browserTabs.indexOf(tab);
        if (i < 0) return;
        if (tab === activeBrowserTab) endPageFullscreen();
        tab.frame.remove();
        browserTabs.splice(i, 1);
        activateBrowserTab(browserTabs[Math.min(i, browserTabs.length - 1)] || null);
      }
      // サイト側から「この URL を新しいタブで開きたい」と知らされたら、モニター内のタブで開く。
      // 別ドメインのページの中身には触れられないため、サイト側に送信用のスクリプトを入れてもらう方式にしている
      // （送信側のスクリプトは README を参照）
      window.addEventListener('message', (e) => {
        const data = e.data;
        if (!data || data.type !== 'clubroom:open' || typeof data.url !== 'string') return;
        if (!browserTabs.some((t) => t.frame.contentWindow === e.source)) return; // モニター内のページからだけ受け付ける
        try {
          const url = new URL(data.url, e.origin).href;
          if (!/^https?:/i.test(url)) return;
          openBrowserTab(url);
        } catch {}
      });
      // monitor-fullscreen.js を入れたページからの、全画面の開始・終了の知らせ
      window.addEventListener('message', (e) => {
        if (e.data?.type !== 'clubroom:fullscreen') return;
        const tab = browserTabs.find((t) => t.frame.contentWindow === e.source);
        if (!tab) return;
        tab.emulatesFullscreen = e.data.on === true;
        setPageFullscreen(tab, e.data.on === true);
      });
      addressForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const url = normalizeUrl(addressForm.url.value);
        if (!url) return;
        if (!activeBrowserTab) {
          openBrowserTab(url);
          return;
        }
        activeBrowserTab.url = url;
        activeBrowserTab.title = '';
        loadFrame(activeBrowserTab, url);
        renderBrowserTabs();
      });
      screenEl.querySelector('[data-browser-reload]').addEventListener('click', () => {
        if (activeBrowserTab) activeBrowserTab.frame.src = activeBrowserTab.frame.src;
      });
      // アドレス欄の入力中は、部屋の操作キー（WASD・E など）を反応させない
      screenEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') e.stopPropagation();
      });
      screenEl.addEventListener('keyup', (e) => e.stopPropagation());
      monitorBar
        .querySelectorAll('[data-tab]')
        .forEach((b) => b.addEventListener('click', () => setMonitorTab(b.dataset.tab)));
      screenShareButton.addEventListener('click', () => {
        if (screenCaptureStream) stopScreenCapture(true);
        else void startScreenCapture();
      });
      monitorBar.querySelector('[data-close]').addEventListener('click', () => closeMonitor());
      // 全画面: タブとアドレス欄を隠し、ページをモニター画面いっぱいに表示する
      let monitorFullscreen = false;
      const fullscreenBtn = monitorBar.querySelector('[data-fullscreen]');
      let fullscreenByPage = false; // ページからの要求による全画面か（「全画面」ボタンではなく）
      function setMonitorFullscreen(on, requestedByPage = false) {
        const byPage = on ? requestedByPage : fullscreenByPage;
        monitorFullscreen = on;
        fullscreenByPage = on && byPage;
        // ページ側の全画面も一緒に終える
        if (!on && activeBrowserTab?.frame.contentWindow) {
          activeBrowserTab.frame.contentWindow.postMessage({ type: 'clubroom:exit-fullscreen' }, '*');
        }
        fullscreenBtn.textContent = on ? '全画面を終了' : '全画面';
        fullscreenBtn.style.background = on ? '#2563eb' : '#334155';
        browserTabsEl.style.display = on ? 'none' : 'flex';
        addressForm.style.display = on ? 'none' : 'flex';
        // ページからの要求では、ブラウザ自体は全画面にしない
        if (byPage) {
          if (!on && shrunkTab) document.exitFullscreen().catch(() => {});
          return;
        }
        if (on) {
          // 入力がページ側へ移ると ESC がこちらに届かない。ブラウザの全画面表示は ESC で必ず解除されるため、
          // ページ全体を全画面にしておき、その解除をきっかけに元へ戻す
          // Keyboard Lock API に対応したブラウザ（Chrome・Edge）では ESC を確保し、短押しはページ（ゲーム）へ渡す。
          // この状態では ESC の長押しだけが全画面の解除になる
          const canLockEsc = !!(navigator.keyboard && navigator.keyboard.lock);
          const req = document.documentElement.requestFullscreen
            ? document.documentElement.requestFullscreen()
            : Promise.reject(new Error('fullscreen unsupported'));
          req.then(() => (canLockEsc ? navigator.keyboard.lock(['Escape']) : null)).catch(() => {});
          // マウスとキーボードの入力をページ（ゲームなど）へ移す
          if (activeBrowserTab) activeBrowserTab.frame.focus();
          showToast(
            canLockEsc
              ? '全画面中は入力がモニター内のページに入ります。ESC を長押しすると戻ります'
              : '全画面中は入力がモニター内のページに入ります。ESC で戻ります',
            4500
          );
        } else {
          if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
          if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
          window.focus();
        }
      }
      // monitor-fullscreen.js のないページが全画面を求めると、ブラウザが全画面になる。解除するとページ側の表示も
      // 元に戻ってしまうため、全画面のまま、中身だけをモニターの画面の位置に縮めて表示する（部屋も見えたままになる）
      let shrunkTab = null;
      document.addEventListener('fullscreenchange', () => {
        const el = document.fullscreenElement;
        const tab = browserTabs.find((t) => t.frame === el);
        if (tab && !monitorOpen) {
          document.exitFullscreen().catch(() => {});
          return;
        }
        if (tab) {
          shrunkTab = tab;
          if (!monitorFullscreen) setMonitorFullscreen(true, true);
          return;
        }
        const left = shrunkTab;
        shrunkTab = null;
        if (left) {
          left.frame.style.translate = '';
          left.frame.style.scale = '';
        }
        if (el || !monitorFullscreen) return;
        // monitor-fullscreen.js がモニター内の全画面に切り替えたときは、そのまま続ける
        if (fullscreenByPage && (!left || left.emulatesFullscreen)) return;
        setMonitorFullscreen(false);
      });
      // ページの全画面中は、ブラウザがほかの要素を操作できない状態にするため、クリックの位置から操作バーのボタンを押す
      document.addEventListener('click', (e) => {
        if (!shrunkTab || !e.isTrusted || monitorBar.contains(e.target)) return;
        const button = [...monitorBar.querySelectorAll('button')].find((b) => {
          const r = b.getBoundingClientRect();
          return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        });
        if (button) button.click();
      });

      // ------------------------------------------
      // 入力先（モニター内のページ／部屋）。クリックした側に移り、Esc の働きが変わる
      // - ページ: ページへ渡す（ページの全画面を終える）
      // - 部屋: モニターから離れる
      // ------------------------------------------
      let pageFocused = false;
      let escLocked = false;
      function focusRoom() {
        if (activeBrowserTab) activeBrowserTab.frame.blur();
        window.focus();
      }
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (monitorOpen && !screenFrame.contains(e.target)) focusRoom();
        },
        true
      );
      function updatePageFocus() {
        const focused = Boolean(activeBrowserTab) && document.activeElement === activeBrowserTab.frame;
        const lockEsc = Boolean(shrunkTab) && !focused;
        if (focused !== pageFocused) {
          pageFocused = focused;
          screenFrame.classList.toggle('is-focused', focused);
        }
        // ブラウザの全画面中の Esc は必ず全画面の解除に使われるため、部屋側にいる間だけ確保する
        if (lockEsc === escLocked) return;
        escLocked = lockEsc;
        // 「全画面」ボタンによる全画面では、setMonitorFullscreen が確保と解放を行う
        if (!navigator.keyboard?.lock || (monitorFullscreen && !fullscreenByPage)) return;
        if (lockEsc) navigator.keyboard.lock(['Escape']).catch(() => {});
        else navigator.keyboard.unlock();
      }
      // 縦横比を保ち、モニターの画面（x, y, w, h）の中央に収める
      function placeShrunkPage(x, y, w, h) {
        const { frame } = shrunkTab;
        const k = Math.min(w / window.innerWidth, h / window.innerHeight);
        frame.style.scale = `${k}`;
        frame.style.translate = `${x + (w - window.innerWidth * k) / 2}px ${y + (h - window.innerHeight * k) / 2}px`;
      }
      // モニター内のページが全画面を求めた・終えたとき
      function setPageFullscreen(tab, on) {
        if (on && (!monitorOpen || tab !== activeBrowserTab)) {
          tab.frame.contentWindow?.postMessage({ type: 'clubroom:exit-fullscreen' }, '*');
          return;
        }
        // 「全画面」ボタンで全画面にしている間は、そのままにする
        if (tab !== activeBrowserTab || on === monitorFullscreen || (monitorFullscreen && !fullscreenByPage)) return;
        setMonitorFullscreen(on, true);
      }
      // ページの全画面を終える（ページが移動した・別のタブに切り替えたときなど）
      function endPageFullscreen() {
        if (monitorFullscreen && fullscreenByPage) setMonitorFullscreen(false);
      }
      fullscreenBtn.addEventListener('click', () => setMonitorFullscreen(!monitorFullscreen));
      monitorBar.querySelector('[data-newtab]').addEventListener('click', () => {
        setMonitorTab('site');
        openBrowserTab(SITE_URL);
      });

      // カメラの移動先（画面の正面）
      const monitorView = {
        screen: null,
        camPos: new THREE.Vector3(),
        target: new THREE.Vector3(),
        normal: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        size: [1, 1]
      };
      const tmpCorner = new THREE.Vector3();
      const tmpScreenQuat = new THREE.Quaternion();
      const tmpScreenNormal = new THREE.Vector3();
      // モニター席に座っている間は「モニターを見る」を出す（手の届くアイテムがあれば、先に拾える）
      const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: () => openMonitor() };
      hooks.filter(
        'action:select',
        (best) =>
          context.player.sitState.active &&
          context.player.sitState.seat.hasMonitor &&
          (!area || context.player.areas.currentId() === area)
            ? context.plugin('collect', { optional: true })?.findNearbyPickup(false) || MONITOR_ACTION
            : best,
        { priority: 30 }
      );
      function openMonitor() {
        if (!context.player.sitState.active) return;
        // 座っている椅子に一番近い画面を使う
        const seatPos = new THREE.Vector3(context.player.sitState.seat.x, 1, context.player.sitState.seat.wz);
        let best = null;
        let bestD = Infinity;
        const wp = new THREE.Vector3();
        for (const scr of screens) {
          scr.getWorldPosition(wp);
          const d = wp.distanceTo(seatPos);
          if (d < bestD) {
            bestD = d;
            best = scr;
          }
        }
        if (!best) return;
        if (document.pointerLockElement) document.exitPointerLock();
        const [sw, sh] = best.userData.screenSize;
        best.getWorldPosition(monitorView.target);
        best.getWorldQuaternion(tmpScreenQuat);
        tmpScreenNormal.set(0, 0, 1).applyQuaternion(tmpScreenQuat);
        // 画面の縦横比に合わせた解像度で中身を作る
        screenPxH = Math.round((SCREEN_PX_W * sh) / sw);
        screenEl.style.height = `${screenPxH}px`;
        monitorView.size = [sw, sh];
        monitorView.quat.copy(tmpScreenQuat);
        screenFrame.style.display = 'block';
        screenFrame.style.opacity = '0';
        monitorView.normal.copy(tmpScreenNormal);
        monitorView.screen = best;
        hideLiveScreen();
        monitorOpen = true;
        modal.open('monitor');
        monitorBar.style.display = 'flex';
        document.body.classList.add('monitor-open');
        if (context.player.avatar.root) context.player.avatar.root.visible = false;
        setMonitorTab(screenCaptureStream ? 'capture' : 'site');
      }
      function closeMonitor() {
        // ページがモニター内だけで全画面になっているときは、離れてもそのまま映しておく
        if (monitorFullscreen && (shrunkTab || !fullscreenByPage)) setMonitorFullscreen(false);
        focusRoom();
        // 画面共有は部屋に戻った後もモニターへ映し続ける
        screenFrame.classList.remove('is-focused');
        pageFocused = false;
        monitorOpen = false;
        modal.close('monitor');
        monitorBar.style.display = 'none';
        document.body.classList.remove('monitor-open');
        showLiveScreen(monitorView.screen);
        if (context.player.avatar.root)
          context.player.avatar.root.visible = context.player.view.state.mode !== VIEW.FIRST;
      }
      // ------------------------------------------
      // モニターから離れても、最後に見ていたページをその画面に表示し続ける。
      // 別サイトのページは画像として取り出せないため、ページの要素をそのまま 3D の画面の位置へ射影変換して
      // キャンバスの後ろに置き、画面のメッシュは透明な「穴」にして後ろを見せる（手前の物体は正しく画面を隠す）
      // ------------------------------------------
      const SCREEN_HOLE = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending });
      const live = { screen: null, material: null, size: [1, 1] };
      function showLiveScreen(screen) {
        if (!screen) {
          screenFrame.style.display = 'none';
          return;
        }
        live.screen = screen;
        live.material = screen.material;
        live.size = screen.userData.screenSize;
        screen.material = SCREEN_HOLE;
        screenFrame.classList.add('is-live');
        screenFrame.style.opacity = '1';
        screenFrame.style.pointerEvents = 'none';
      }
      // PNG は WebGL のみを保存するため、撮影時は画面の元のテクスチャを描く。
      function renderWithMonitorTexture(render) {
        const screen = live.screen;
        if (screen) screen.material = live.material;
        try {
          return render();
        } finally {
          if (screen) screen.material = SCREEN_HOLE;
        }
      }
      function hideLiveScreen() {
        if (live.screen) live.screen.material = live.material;
        live.screen = null;
        // 離れている間に画面外で隠した状態を、モニターを開くときに持ち越さない
        screenFrame.classList.remove('is-live', 'is-offscreen');
      }
      function projectLiveScreen(viewCamera = camera) {
        const scr = live.screen;
        if (!scr) return;
        if (!isShown()) {
          screenFrame.classList.add('is-offscreen');
          return;
        }
        // 画面の裏側から見ているときと、画面の一部がカメラの後ろにあるときは表示しない（metaroom の screen プラグインの射影）
        const pts = projectQuad(scr, live.size, viewCamera);
        screenFrame.classList.toggle('is-offscreen', !pts);
        if (!pts) return;
        // offsetWidth を読むと毎フレームレイアウトが再計算されるため、保持している解像度を使用する
        screenFrame.style.transform = quadTransform(SCREEN_PX_W, screenPxH, pts);
      }

      // 開いている間は、カメラを画面の正面へ滑らかに寄せる
      function updateMonitorCamera(dt) {
        // 画面の高さが視野の約8割、幅が約9割に収まる距離。画面の回転や大きさの変更に合わせて毎回求める
        const [sw, sh] = monitorView.size;
        const tanV = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
        // 横長のスマホなど高さが足りないときは、下の操作バーに重ならない大きさにする
        const free = 1 - (2 * (monitorBar.offsetHeight + 32)) / window.innerHeight;
        const dist = Math.max(
          sh / 2 / tanV / THREE.MathUtils.clamp(free, 0.4, 0.8),
          sw / 2 / (tanV * camera.aspect) / 0.9
        );
        monitorView.camPos.copy(monitorView.target).addScaledVector(monitorView.normal, dist);
        const k = 1 - Math.exp(-8 * dt);
        camera.position.lerp(monitorView.camPos, k);
        camera.lookAt(monitorView.target);
      }
      // 3D の画面の4隅を画面座標へ変換し、その外接長方形に中身を重ねる
      function placeScreenFrame() {
        const [sw, sh] = monitorView.size;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [cx, cy] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1]
        ]) {
          tmpCorner
            .set((cx * sw) / 2, (cy * sh) / 2, 0)
            .applyQuaternion(monitorView.quat)
            .add(monitorView.target)
            .project(camera);
          const x = ((tmpCorner.x + 1) / 2) * window.innerWidth;
          const y = ((1 - tmpCorner.y) / 2) * window.innerHeight;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
        const scale = (maxX - minX) / SCREEN_PX_W;
        screenFrame.style.transform = `translate(${minX}px, ${minY}px) scale(${scale}, ${(maxY - minY) / screenPxH})`;
        updatePageFocus();
        if (shrunkTab) placeShrunkPage(minX, minY, maxX - minX, maxY - minY);
        // カメラが寄り切ってから表示する（移動中は 3D の画面と形がずれるため）
        const settled = camera.position.distanceTo(monitorView.camPos) < 0.01;
        screenFrame.style.opacity = settled ? '1' : '0';
        screenFrame.style.pointerEvents = settled ? 'auto' : 'none';
      }

      // Incoming streams are retained only for the current session.
      let remoteScreenId = null;
      const remoteScreens = new Map();
      const screenSelector = document.createElement('select');
      screenSelector.setAttribute('aria-label', '共有画面の選択');
      screenSelector.style.maxWidth = '160px';
      monitorBar.append(screenSelector);
      function refreshScreenSelector() {
        screenSelector.replaceChildren(new Option('共有画面を選択', ''));
        if (screenCaptureStream) screenSelector.add(new Option('自分の画面', 'local'));
        for (const id of remoteScreens.keys()) screenSelector.add(new Option(multiplayer()?.memberLabel(id), id));
        screenSelector.value = remoteScreenId || (screenCaptureStream ? 'local' : '');
        screenSelector.hidden = !remoteScreens.size;
      }
      function selectSharedScreen(id) {
        const stream = id === 'local' ? screenCaptureStream : remoteScreens.get(id);
        if (!stream) {
          remoteScreenId = null;
          captureVideo.pause();
          captureVideo.srcObject = null;
          setMonitorTab('site');
          refreshScreenSelector();
          return;
        }
        remoteScreenId = id === 'local' ? null : id;
        captureVideo.srcObject = stream;
        captureVideo.play().catch(() => {});
        setMonitorTab('capture');
        refreshScreenSelector();
      }
      screenSelector.onchange = () => selectSharedScreen(screenSelector.value);
      hooks.on('multiplayer:names', refreshScreenSelector);
      hooks.on('multiplayer:screen', ({ stream, id }) => {
        if (stream) {
          remoteScreens.set(id, stream);
          refreshScreenSelector();
          return;
        }
        remoteScreens.delete(id);
        if (remoteScreenId === id) selectSharedScreen(screenCaptureStream ? 'local' : '');
        refreshScreenSelector();
      });
      refreshScreenSelector();
      const shareUrlButton = document.createElement('button');
      shareUrlButton.textContent = 'URL共有';
      monitorBar.append(shareUrlButton);
      shareUrlButton.onclick = () => {
        if (
          !activeBrowserTab ||
          !window.confirm('現在のURLを参加者に共有する？（クエリ・フラグメント付きURLは共有不可）')
        )
          return;
        const result = shareDisplayUrl(activeBrowserTab.url);
        if (result === 'offline') showToast('ルームに接続していないため共有できません');
        else if (result === 'invalid') showToast('このURLは共有できません（https のみ、クエリ・フラグメントなし）');
      };
      // モニターで開いている URL を参加者と共有する（共有されたら、モニターに開くか確かめる）
      let sharedDisplay = null;
      if (sharedKey) {
        context.shared.define(sharedKey, {
          read: () => sharedDisplay,
          apply: (value) => {
            sharedDisplay = value;
            if (value && window.confirm('共有URLを開く？\n' + value)) openBrowserTab(value);
          },
          validate: (v) => v === null || safeUrl(v) === v
        });
        hooks.on('multiplayer:leave', () => {
          sharedDisplay = null;
        });
      }
      // 共有したときは 'ok'、未接続のときは 'offline'、共有できない URL のときは 'invalid' を返す
      function shareDisplayUrl(url) {
        if (!multiplayer()?.isConnected()) return 'offline';
        const safe = safeUrl(url);
        if (!safe) return 'invalid';
        sharedDisplay = safe;
        return 'ok';
      }

      // モニターを見ている間は、アバターと1人称の腕を隠し、カメラをモニターの前に置く（createPlayer の view）
      hooks.filter('view:override', (done, dt) => {
        if (done || !monitorOpen) return done;
        updateMonitorCamera(dt);
        return true;
      });
      hooks.guard('view:avatar', () => !monitorOpen);
      hooks.guard('view:arms', () => !monitorOpen);

      // モニターを開いている間は、視点を回さず、右クリックで近くの物を操作しない。
      // Esc は全画面を戻し、全画面でなければモニターを閉じる（家具を持つ操作より後、調べる画面より先）
      hooks.guard('look:enabled', () => !monitorOpen);
      hooks.guard('input:interact-click', () => !monitorOpen);
      hooks.filter(
        'escape',
        (done) => {
          if (done || !monitorOpen) return done;
          if (monitorFullscreen && !fullscreenByPage) setMonitorFullscreen(false);
          else closeMonitor();
          return true;
        },
        { priority: 30 }
      );
      // 写真を撮るときは、モニターの画面を映した状態で描画する
      hooks.filter('photo:render', (draw) => () => renderWithMonitorTexture(draw));
      return {
        isOpen: () => monitorOpen,
        open: openMonitor,
        close: closeMonitor,
        placeScreenFrame,
        projectLiveScreen,
        renderWithMonitorTexture
      };
    }
  };
}
