// モニターから離れても、最後に見ていたページをその画面に表示し続ける。
// 別サイトのページは画像として取り出せないため、ページの要素をそのまま 3D の画面の位置へ射影変換して
// キャンバスの後ろに置き、画面のメッシュは透明な「穴」にして後ろを見せる（手前の物体は正しく画面を隠す）
//
//   frame: ページを入れた要素 / isShown(): モニターのあるエリアを表示しているか / resolution(): 要素の解像度 [幅, 高さ]
import * as THREE from 'three';
import { projectQuad, quadTransform } from 'metaroom/plugins/screen';

export function createLiveScreen({ frame, isShown, resolution }) {
  const SCREEN_HOLE = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending });
  const live = { screen: null, material: null, size: [1, 1] };
  function show(screen) {
    if (!screen) {
      frame.style.display = 'none';
      return;
    }
    live.screen = screen;
    live.material = screen.material;
    live.size = screen.userData.screenSize;
    screen.material = SCREEN_HOLE;
    frame.classList.add('is-live');
    frame.style.opacity = '1';
    frame.style.pointerEvents = 'none';
  }
  // PNG は WebGL のみを保存するため、撮影時は画面の元のテクスチャを描く。
  function renderWithTexture(render) {
    const screen = live.screen;
    if (screen) screen.material = live.material;
    try {
      return render();
    } finally {
      if (screen) screen.material = SCREEN_HOLE;
    }
  }
  function hide() {
    if (live.screen) live.screen.material = live.material;
    live.screen = null;
    // 離れている間に画面外で隠した状態を、モニターを開くときに持ち越さない
    frame.classList.remove('is-live', 'is-offscreen');
  }
  function project(viewCamera) {
    const scr = live.screen;
    if (!scr) return;
    if (!isShown()) {
      frame.classList.add('is-offscreen');
      return;
    }
    // 画面の裏側から見ているときと、画面の一部がカメラの後ろにあるときは表示しない（metaroom の screen プラグインの射影）
    const pts = projectQuad(scr, live.size, viewCamera);
    frame.classList.toggle('is-offscreen', !pts);
    if (!pts) return;
    // offsetWidth を読むと毎フレームレイアウトが再計算されるため、保持している解像度を使用する
    frame.style.transform = quadTransform(...resolution(), pts);
  }
  return { show, hide, project, renderWithTexture };
}
