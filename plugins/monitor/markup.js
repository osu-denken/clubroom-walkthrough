// モニターの画面の部品（要素の組み立てだけ。ボタンなどの処理は index.js が付ける）
import { createElement } from 'metaroom';

// 画面の中身（サイト・コード・デスクトップ・画面共有）
export function createScreenElement({ widthPx, editorUrl }) {
  const screenEl = createElement('div', 'monitor-screen');
  screenEl.style.width = `${widthPx}px`;
  screenEl.innerHTML = `
        <div data-pane="site" style="width:100%;height:100%;display:flex;flex-direction:column;background:#e2e8f0;">
          <div data-browser-tabs style="display:flex;gap:4px;align-items:flex-end;padding:8px 8px 0;background:#cbd5e1;font-size:18px;"></div>
          <form data-browser-address style="display:flex;gap:8px;padding:8px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
            <button type="button" data-browser-reload title="再読み込み" aria-label="再読み込み" style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:999px;color:#334155;" onmouseenter="this.style.background='#e2e8f0'" onmouseleave="this.style.background='transparent'"><i class="fa-solid fa-rotate-right" style="font-size:18px" aria-hidden="true"></i></button>
            <input name="url" style="flex:1;min-width:0;padding:6px 12px;border-radius:999px;border:1px solid #cbd5e1;font-size:18px;user-select:text;-webkit-user-select:text;" />
            <button type="button" class="browser-zoom-button" data-browser-zoom-out title="縮小" aria-label="縮小">−</button>
            <output class="browser-zoom-level" data-browser-zoom-level aria-label="ページのズーム倍率">100%</output>
            <button type="button" class="browser-zoom-button" data-browser-zoom-in title="拡大" aria-label="拡大">＋</button>
            <a data-browser-open-editor href="${editorUrl}" target="_blank" rel="noopener noreferrer" hidden style="align-self:center;white-space:nowrap;padding:0 8px;color:#1d4ed8;font-size:16px;">別タブで開く</a>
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
  return screenEl;
}

// 画面の下に出す操作バー（通常の UI として表示）
export function createMonitorBar() {
  const monitorBar = createElement('div', 'monitor-bar center-x');
  monitorBar.innerHTML = `
        <button data-tab="site">部のサイト</button>
        <button data-tab="code">コード</button>
        <button data-tab="desktop">デスクトップ</button>
        <button data-screen-share>画面共有</button>
        <button data-newtab>モニター内で新しいタブ</button>
        <button data-fullscreen>全画面</button>
        <button data-close>戻る<span class="key-hint"> [ESC]</span></button>`;
  return monitorBar;
}
