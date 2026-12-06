// 部室のモニター内に表示されたページの全画面表示を、ブラウザ全体ではなくモニターの中で行う。
// 表示されるサイト側で、ほかのスクリプトより先に読み込む（README を参照）。
// モニターの外で開いたときは何もしない
(() => {
  if (window.parent === window || window.name !== 'clubroom-monitor' || window.clubroomFullscreen) return;
  window.clubroomFullscreen = true;

  const FILL = {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    'min-width': '0',
    'min-height': '0',
    'max-width': 'none',
    'max-height': 'none',
    margin: '0',
    padding: '0',
    border: '0',
    'box-sizing': 'border-box',
    transform: 'none',
    'z-index': '2147483647'
  };
  const nativeElement = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement')?.get;
  const nativeExit = Document.prototype.exitFullscreen;
  const stack = []; // { el, restore }。最後の要素が、いま全画面の要素
  const current = () => stack[stack.length - 1]?.el || null;

  // 親要素の transform や overflow の影響を受けないよう、popover の仕組みで最前面に出す
  function fill(el) {
    if (el === document.documentElement) return () => {};
    const saved = Object.keys(FILL).map((k) => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
    // inset は個別の値に分かれて保存されるため、一緒に控える
    ['top', 'right', 'bottom', 'left'].forEach((k) => {
      saved.push([k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
    });
    for (const k in FILL) el.style.setProperty(k, FILL[k], 'important');
    const usePopover = typeof el.showPopover === 'function' && !el.hasAttribute('popover');
    if (usePopover) {
      el.setAttribute('popover', 'manual');
      try {
        el.showPopover();
      } catch {
        el.removeAttribute('popover');
      }
    }
    return () => {
      if (usePopover) el.removeAttribute('popover');
      saved.forEach(([k]) => {
        el.style.removeProperty(k);
      });
      saved.forEach(([k, value, priority]) => {
        if (value) el.style.setProperty(k, value, priority);
      });
    };
  }

  // 部室側がタブとアドレス欄を切り替え、ページの大きさが変わるのを待ってから知らせる
  function notify(el) {
    window.parent.postMessage({ type: 'clubroom:fullscreen', on: stack.length > 0 }, '*');
    return new Promise((resolve) => {
      setTimeout(() => {
        const target = el.isConnected ? el : document;
        ['fullscreenchange', 'webkitfullscreenchange'].forEach((type) => {
          target.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
        });
        resolve();
      }, 60);
    });
  }
  function enter(el) {
    if (current() === el) return Promise.resolve();
    stack.push({ el, restore: fill(el) });
    return notify(el);
  }
  function exit() {
    if (!stack.length) return Promise.reject(new TypeError('Not in fullscreen mode'));
    const { el, restore } = stack.pop();
    restore();
    return notify(el);
  }
  function exitAll() {
    if (!stack.length) return;
    while (stack.length > 1) stack.pop().restore();
    exit();
  }

  function request() {
    // 本来の全画面と同じく、クリックなどの操作がきっかけのときだけ受け付ける
    if (!this.isConnected || (navigator.userActivation && !navigator.userActivation.isActive)) {
      return Promise.reject(new TypeError('Permissions check failed'));
    }
    return enter(this);
  }
  ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen'].forEach((name) => {
    Element.prototype[name] = request;
  });
  ['webkitEnterFullscreen', 'webkitEnterFullScreen'].forEach((name) => {
    HTMLVideoElement.prototype[name] = request;
  });
  ['exitFullscreen', 'webkitExitFullscreen', 'webkitCancelFullScreen'].forEach((name) => {
    Document.prototype[name] = exit;
  });
  const define = (names, get) => {
    names.forEach((name) => {
      Object.defineProperty(Document.prototype, name, { configurable: true, get });
    });
  };
  define(['fullscreenElement', 'webkitFullscreenElement', 'webkitCurrentFullScreenElement'], current);
  define(['fullscreenEnabled', 'webkitFullscreenEnabled'], () => true);
  define(['fullscreen', 'webkitIsFullScreen'], () => stack.length > 0);

  // 動画の標準の操作ボタンは、上の置き換えを通らずに全画面になる。
  // その場合はすぐに解除し、同じ要素をモニター内の全画面に切り替える（もう一度押すと戻す）
  const onNativeChange = (e) => {
    if (!e.isTrusted) return;
    e.stopImmediatePropagation();
    const el = nativeElement?.call(document);
    if (!el || e.type !== 'fullscreenchange') return;
    // 埋め込みの動画（iframe）は、解除すると中の表示も戻るため、部室側の縮小表示に任せる
    if (el.tagName === 'IFRAME') return;
    // ブラウザの全画面になっている要素は最前面に出し直せないため、解除が終わってから切り替える
    const toggle = () => (current() === el ? exit() : enter(el));
    nativeExit.call(document).then(toggle, toggle);
  };
  window.addEventListener('fullscreenchange', onNativeChange, true);
  window.addEventListener('webkitfullscreenchange', onNativeChange, true);

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !stack.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      exitAll();
    },
    true
  );
  window.addEventListener('message', (e) => {
    if (e.source === window.parent && e.data?.type === 'clubroom:exit-fullscreen') exitAll();
  });
})();
