    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
    import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
    import { TGALoader } from 'three/addons/loaders/TGALoader.js';
    import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

    // ==========================================
    // 1. 基本シーン・レンダラー・ライティング
    // ==========================================
    const container = document.getElementById('canvas-container');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe2e8f0);

    // 近距離まで寄っても欠けないよう near を小さくし、far は部屋の大きさに合わせて精度を確保する
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.02, 30);
    // 視野角: 横長画面は垂直60°、縦長画面は水平60°を下回らないよう垂直視野角を広げる（上限90°）
    // 視点ごとの垂直視野角。広角ほど顔の中央（鼻先）が大きく写り、輪郭が引き伸ばされる。
    // ポートレート撮影で好まれる中望遠（35mm判 85mm 前後 ≒ 垂直16°）に寄せるほど顔の歪みが減るが、
    // 狭い部室では引きが取れないため、顔を見る2人称は35°、追従する3人称は45°とし、
    // 視野角を狭めた分だけカメラを離して写る大きさを保つ。
    const VIEW_VFOV = { 1: 60, 2: 35, 3: 45 };
    const REFERENCE_VFOV = 60; // camDist はこの視野角での距離として扱う
    let BASE_VFOV = VIEW_VFOV[3];
    const MIN_HFOV = 60;
    let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）
    function updateCameraFov() {
      const aspect = window.innerWidth / window.innerHeight;
      const vFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV / 2)) / aspect));
      const baseFov = Math.min(90, Math.max(BASE_VFOV, vFromH));
      camera.aspect = aspect;
      camera.fov = baseFov * zoomFovScale;
      camera.updateProjectionMatrix();
    }
    updateCameraFov();

    // ==========================================
    // デバッグ表示（URL に ?debug または #debug を付けると有効）
    // ==========================================
    const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
    const debugEntries = [];
    let debugTextArea = null;
    let debugRefreshQueued = false;
    function debugLog(kind, data) {
      if (!DEBUG) return;
      debugEntries.push({ kind, ...data });
      console.log('[debug]', kind, data);
      // 大量に記録してもまとめて1回だけ書き換える
      if (debugTextArea && !debugRefreshQueued) {
        debugRefreshQueued = true;
        requestAnimationFrame(() => {
          debugRefreshQueued = false;
          debugTextArea.value = buildDebugSummary();
        });
      }
    }
    function buildDebugText() {
      const env = {
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
        three: THREE.REVISION,
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy()
      };
      return ['```json', JSON.stringify({ env, entries: debugEntries }, null, 2), '```'].join(String.fromCharCode(10));
    }
    // 貼り付けやすい要約（1材質1行）
    function buildDebugSummary() {
      const NL = String.fromCharCode(10);
      const lines = [`env: three r${THREE.REVISION} / ${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`];
      for (const e of debugEntries) {
        if (e.kind === 'files') {
          lines.push(`files: ${e.files.length}件 / images: ${[...new Set(e.images)].join(', ')}`);
          lines.push('mat: ' + Object.entries(e.matFiles).map(([k, v]) => `${k}(${v.tex || '?'},${v.renderMode || '?'}${v.cull != null ? ',cull' + v.cull : ''}${v.cutoff != null ? ',cut' + v.cutoff : ''})`).join(', '));
        } else if (e.kind === 'material') {
          lines.push(`M ${e.mesh} / ${e.material} -> ${e.texture || 'なし'} [${e.textureSource}] ${e.renderMode}${e.originalTransparent ? ' 元透過' : ''}${e.originalMaps.length ? ' 元:' + e.originalMaps.map((m) => m.split('=')[0]).join('+') : ''}`);
        } else if (e.kind === 'meshes') {
          lines.push('meshes: ' + e.list.join(', '));
        } else if (e.kind === 'loaded') {
          lines.push(`loaded: ${e.file} / pool: ${e.texturePool.join(', ')}`);
        } else if (e.kind === 'error' || e.kind === 'textureError') {
          lines.push(`ERROR ${e.message || ''} ${e.at || e.url || ''}`);
        } else {
          lines.push(`${e.kind}: ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'kind')))}`);
        }
      }
      return ['```', ...lines, '```'].join(NL);
    }
    function setupDebugPanel() {
      if (!DEBUG) return;
      const panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;top:64px;right:12px;z-index:50;width:min(460px,calc(100vw - 32px));background:rgba(15,23,42,.92);color:#e2e8f0;border-radius:12px;padding:10px;font:12px/1.4 monospace;display:flex;flex-direction:column;gap:6px;';
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;gap:6px;align-items:center;';
      const title = document.createElement('span');
      title.textContent = 'デバッグログ';
      title.style.flex = '1';
      const mkBtn = (label, fn) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.style.cssText = 'background:#2563eb;color:#fff;border-radius:8px;padding:3px 10px;';
        b.addEventListener('click', fn);
        return b;
      };
      debugTextArea = document.createElement('textarea');
      debugTextArea.readOnly = true;
      debugTextArea.style.cssText = 'width:100%;height:40vh;background:#020617;color:#e2e8f0;border-radius:8px;padding:6px;font:11px/1.35 monospace;';
      const copyBtn = mkBtn('コピー', async () => {
        debugTextArea.value = buildDebugSummary();
        try {
          await navigator.clipboard.writeText(debugTextArea.value);
        } catch (e) {
          debugTextArea.select();
          document.execCommand('copy');
        }
        copyBtn.textContent = 'コピー済み';
        setTimeout(() => { copyBtn.textContent = 'コピー'; }, 1500);
      });
      const hideBtn = mkBtn('閉じる', () => {
        const hidden = debugTextArea.style.display === 'none';
        debugTextArea.style.display = hidden ? '' : 'none';
        hideBtn.textContent = hidden ? '閉じる' : '開く';
      });
      // パネル上の操作で視点やキー操作が反応しないようにする
      ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));
      // 詳細（JSON 全体）はコンソールとこのボタンから取得する
      const fullBtn = mkBtn('詳細', async () => {
        debugTextArea.value = buildDebugText();
        try { await navigator.clipboard.writeText(debugTextArea.value); } catch (e) {}
        fullBtn.textContent = '詳細コピー済み';
        setTimeout(() => { fullBtn.textContent = '詳細'; }, 1500);
      });
      bar.append(title, copyBtn, fullBtn, hideBtn);
      panel.append(bar, debugTextArea);
      document.body.appendChild(panel);
      window.addEventListener('error', (e) => debugLog('error', { message: e.message, at: `${e.filename}:${e.lineno}:${e.colno}` }));
      debugTextArea.value = buildDebugSummary();
    }

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    // 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
    renderer.shadowMap.enabled = false;
    container.appendChild(renderer.domElement);
    setupDebugPanel();

    // 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
    dirLight.position.set(1.6, 4.8, 2.4);
    scene.add(dirLight);

    // ==========================================
    // 2. プロシージャルテクスチャ生成ユーティリティ
    // ==========================================
    function makeCanvasTexture(w, h, drawFn, repeatX = 1, repeatY = 1) {
      const cvs = document.createElement('canvas');
      cvs.width = w;
      cvs.height = h;
      const ctx = cvs.getContext('2d');
      drawFn(ctx, w, h);
      const tex = new THREE.CanvasTexture(cvs);
      tex.colorSpace = THREE.SRGBColorSpace;
      if (repeatX !== 1 || repeatY !== 1) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
      }
      return tex;
    }

    // タイルカーペット床
    const carpetTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#5a606c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#505662';
      ctx.fillRect(0, 0, w / 2, h / 2);
      ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
      ctx.strokeStyle = '#424752';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, w / 2, h / 2);
      ctx.strokeRect(w / 2, 0, w / 2, h / 2);
      ctx.strokeRect(0, h / 2, w / 2, h / 2);
      ctx.strokeRect(w / 2, h / 2, w / 2, h / 2);
    }, 8, 22);

    // 天井ジプトーン模様（明るい白ベース）
    const ceilingTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = '#94a3b8';
      for (let i = 0; i < 45; i++) {
        ctx.fillRect((i * 53) % w, (i * 97) % h, 2, 2);
      }
    }, 6, 16);

    // 木目デスク天板
    const woodTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#c59b6d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(130, 88, 48, 0.16)';
      for (let y = 0; y < h; y += 6) {
        ctx.fillRect(0, y, w, 2 + (y % 3));
      }
    });

    // デスクトップ画面（大学名・部名）
    const kodeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, w, 22);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(16, 6, 80, 10);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
      ctx.fillText('大阪産業大学', w / 2, h / 2 - 14);
      ctx.fillStyle = '#1d4ed8';
      ctx.font = 'bold 40px "Noto Sans JP", sans-serif';
      ctx.fillText('電子計算研究部', w / 2, h / 2 + 34);
    });

    // サブPC画面（エディタ・Web）
    const codeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, 95, h);
      const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(112 + (i % 3) * 14, 24 + i * 16, 80 + ((i * 37) % 180), 7);
      }
    });

    // サーバーラックの黄色い掲示紙
    const yellowPosterTex = makeCanvasTexture(256, 320, (ctx, w, h) => {
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#854d0e';
      ctx.fillRect(24, 28, w - 48, 12);
      ctx.fillStyle = '#713f12';
      for (let y = 62; y < h - 30; y += 22) {
        ctx.fillRect(24, y, w - 60 - (y % 40), 7);
      }
    });

    // ドアの「カギを閉めましょう！」掲示紙
    const doorNoticeTex = makeCanvasTexture(256, 340, (ctx, w, h) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('カギを閉めましょう！', w / 2, 38);
      ctx.strokeStyle = '#475569';
      ctx.strokeRect(24, 58, 92, 74);
      ctx.strokeRect(140, 58, 92, 74);
      ctx.fillStyle = '#64748b';
      for (let y = 158; y < h - 24; y += 22) {
        ctx.fillRect(24, y, w - 48, 8);
      }
    });

    // ホワイトボード手書き風テクスチャ
    const whiteboardTex = makeCanvasTexture(256, 340, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 40, 120, 75);
      ctx.strokeRect(110, 135, 115, 85);
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 20px "Noto Sans JP", sans-serif';
      ctx.fillText('電子計算研究部', 28, 265);
      ctx.fillStyle = '#475569';
      ctx.fillRect(28, 285, 160, 6);
      ctx.fillRect(28, 302, 130, 6);
    });

    // ==========================================
    // 3. 縦長の部室建築＆什器レイアウト（幅3.8m × 奥行き10.6m）
    // ==========================================
    const ROOM_W = 3.8;
    const ROOM_D = 7.95;
    const ROOM_H = 2.85;
    const halfW = ROOM_W / 2;
    const halfD = ROOM_D / 2;
    // 入口側の位置は維持し、奥の壁だけを本棚のすぐ後ろまで近づける
    const ROOM_Z_OFFSET = (10.6 - ROOM_D) / 2;
    // 家具の座標は奥行き10.6 m の部屋で決めたため、入口側の家具が手前壁の外へはみ出していた。
    // 家具全体を奥へずらして、入口側のはみ出しと窓側の空きを解消する（入口横のメタルラックは除く）
    const FURNITURE_SHIFT_Z = -0.9;
    const worldMinZ = -halfD + ROOM_Z_OFFSET;
    const worldMaxZ = halfD + ROOM_Z_OFFSET;

    const roomGroup = new THREE.Group();
    roomGroup.position.z = ROOM_Z_OFFSET;
    scene.add(roomGroup);

    // 床・天井・4面壁
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_W, ROOM_D),
      new THREE.MeshLambertMaterial({ map: carpetTex })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    roomGroup.add(floorMesh);

    const ceilMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_W, ROOM_D),
      new THREE.MeshLambertMaterial({ map: ceilingTex, emissive: 0xdbe2ea, emissiveIntensity: 0.32 })
    );
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.y = ROOM_H;
    roomGroup.add(ceilMesh);

    const wallMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 0.14 });
    // カメラが壁の外側に出たとき、壁と壁に付いた物をまとめて非表示にするためのグループ
    const wallSides = {
      left: new THREE.Group(),
      right: new THREE.Group(),
      front: new THREE.Group(),
      back: new THREE.Group()
    };
    Object.values(wallSides).forEach((g) => roomGroup.add(g));

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-halfW, ROOM_H / 2, 0);
    wallSides.left.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(halfW, ROOM_H / 2, 0);
    wallSides.right.add(rightWall);

    // 入口側の壁は、ドア1枚分の開口を空けて左右と上部に分割する
    const doorCenterX = -0.25;
    const doorWidth = 1.52;
    const doorHeight = 2.12;
    const leftWallWidth = doorCenterX - doorWidth / 2 + halfW;
    const rightWallWidth = halfW - (doorCenterX + doorWidth / 2);
    const frontWallParts = [
      { width: leftWallWidth, x: -halfW + leftWallWidth / 2, height: ROOM_H, y: ROOM_H / 2 },
      { width: rightWallWidth, x: doorCenterX + doorWidth / 2 + rightWallWidth / 2, height: ROOM_H, y: ROOM_H / 2 },
      { width: doorWidth, x: doorCenterX, height: ROOM_H - doorHeight, y: doorHeight + (ROOM_H - doorHeight) / 2 }
    ];
    frontWallParts.forEach(({ width, x, height, y }) => {
      const segment = new THREE.Mesh(new THREE.PlaneGeometry(width, height), wallMat);
      segment.rotation.y = Math.PI;
      segment.position.set(x, y, halfD);
      wallSides.front.add(segment);
    });

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
    backWall.position.set(0, ROOM_H / 2, -halfD);
    wallSides.back.add(backWall);

    // 巾木（黒ライン）
    const baseMat = new THREE.MeshLambertMaterial({ color: 0x1e2026 });
    [
      [0.03, 0.08, ROOM_D, -halfW + 0.015, 0.04, 0, 'left'],
      [0.03, 0.08, ROOM_D, halfW - 0.015, 0.04, 0, 'right'],
      [leftWallWidth, 0.08, 0.03, -halfW + leftWallWidth / 2, 0.04, halfD - 0.015, 'front'],
      [rightWallWidth, 0.08, 0.03, doorCenterX + doorWidth / 2 + rightWallWidth / 2, 0.04, halfD - 0.015, 'front'],
      [ROOM_W, 0.08, 0.03, 0, 0.04, -halfD + 0.015, 'back']
    ].forEach(([w, h, d, x, y, z, side]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), baseMat);
      m.position.set(x, y, z);
      wallSides[side].add(m);
    });

    // 天井蛍光灯（縦に3本）＆カセットエアコン（2基）
    const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    [-3.2, 0.0, 3.2].forEach((zPos) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.35), lightBarMat);
      bar.position.set(0, ROOM_H - 0.03, zPos);
      roomGroup.add(bar);
    });
    [-2.0, 2.1].forEach((zPos) => {
      const ac = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 0.06, 0.88),
        new THREE.MeshLambertMaterial({ color: 0xe2e8f0 })
      );
      ac.position.set(0, ROOM_H - 0.03, zPos);
      roomGroup.add(ac);
    });

    // 簡易ボックス生成ヘルパー
    // 同じ色のマテリアルと同じ寸法のジオメトリは使い回す
    const boxMatCache = new Map();
    const boxGeoCache = new Map();
    function addBox(w, h, d, colorOrMat, x, y, z, parent = roomGroup) {
      let mat = colorOrMat;
      if (!(colorOrMat instanceof THREE.Material)) {
        mat = boxMatCache.get(colorOrMat);
        if (!mat) {
          mat = new THREE.MeshLambertMaterial({ color: colorOrMat });
          boxMatCache.set(colorOrMat, mat);
        }
      }
      const geoKey = `${w},${h},${d}`;
      let geo = boxGeoCache.get(geoKey);
      if (!geo) {
        geo = new THREE.BoxGeometry(w, h, d);
        boxGeoCache.set(geoKey, geo);
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    }

    const furnitureStartIndex = roomGroup.children.length;

    // --- A. 入口側（手前壁 Z = +halfD） ---
    const doorGroup = new THREE.Group();
    doorGroup.position.set(-0.25, 0, halfD - 0.03);
    wallSides.front.add(doorGroup);
    addBox(doorWidth, doorHeight, 0.06, 0xdbe0e6, 0, doorHeight / 2, 0, doorGroup);
    addBox(0.02, 2.10, 0.07, 0x94a3b8, 0.14, 1.05, 0, doorGroup); // 扉合わせ目
    addBox(0.14, 1.25, 0.07, 0x1e293b, 0.34, 1.15, 0, doorGroup); // 縦長スリット窓
    addBox(0.04, 0.16, 0.08, 0x334155, 0.22, 1.02, -0.02, doorGroup); // ドアノブ
    addBox(0.28, 0.08, 0.08, 0x475569, 0.48, 2.02, -0.03, doorGroup); // ドアクローザー
    const noticeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.32),
      new THREE.MeshLambertMaterial({ map: doorNoticeTex })
    );
    noticeMesh.rotation.y = Math.PI;
    noticeMesh.position.set(-0.34, 1.48, -0.035);
    doorGroup.add(noticeMesh);
    // 左横スイッチプレート
    addBox(0.12, 0.18, 0.02, 0xffffff, 0.92, 1.25, -0.01, doorGroup);

    // ドア右横（南東角）：Amazon段ボール2箱＆青い袋付きメタルラック＋赤い収納ケース
    const entryRack = new THREE.Group();
    // 右壁に沿う向きに90度回転し、背面を壁側へ寄せる
    entryRack.position.set(1.66, 0, 3.455); // roomGroupの移動分を差し引き、室内に戻す
    entryRack.rotation.y = Math.PI / 2;
    roomGroup.add(entryRack);
    const steelMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8 });
    [0.06, 0.55, 1.02, 1.48].forEach((sy) => addBox(0.95, 0.03, 0.46, steelMat, 0, sy, 0, entryRack));
    [[-0.45, -0.21], [0.45, -0.21], [-0.45, 0.21], [0.45, 0.21]].forEach(([px, pz]) => {
      addBox(0.03, 1.52, 0.03, steelMat, px, 0.76, pz, entryRack);
    });
    addBox(0.44, 0.38, 0.38, 0xb88b58, -0.22, 1.68, 0, entryRack); // Amazon段ボール左
    addBox(0.40, 0.34, 0.36, 0xc49764, 0.22, 1.66, 0, entryRack);  // Amazon段ボール右
    addBox(0.36, 0.24, 0.32, 0x1d4ed8, 0.22, 1.92, 0, entryRack);  // 青い袋
    addBox(0.36, 0.42, 0.38, 0xdc2626, 0.68, 0.21, 0.04, entryRack); // 赤い収納ケース

    // --- B. 左側の長い壁（X = -halfW：手前から奥へ一列） ---
    // 1. カラフル引き出し棚・青いゴミ箱・手書きホワイトボード (Z = +4.45)
    const drawerGroup = new THREE.Group();
    drawerGroup.position.set(-1.55, 0, 4.55);
    roomGroup.add(drawerGroup);
    addBox(0.42, 0.55, 0.48, 0xd6d3d1, 0, 0.275, 0, drawerGroup);
    const drawerColors = [0xef4444, 0x3b82f6, 0x22c55e, 0xeab308, 0xa855f7];
    drawerColors.forEach((col, i) => {
      addBox(0.34, 0.08, 0.42, col, 0, 0.60 + i * 0.09, 0, drawerGroup);
    });
    // 青いゴミ箱
    addBox(0.28, 0.46, 0.36, 0x60a5fa, 0.04, 0.23, -0.50, drawerGroup);
    // 手書きホワイトボード
    const wbGroup = new THREE.Group();
    wbGroup.position.set(-1.42, 0, 3.45);
    wbGroup.rotation.y = 0.22;
    roomGroup.add(wbGroup);
    addBox(0.04, 1.38, 0.04, 0x1e293b, 0, 0.69, -0.34, wbGroup);
    addBox(0.04, 1.38, 0.04, 0x1e293b, 0, 0.69, 0.34, wbGroup);
    const wbBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.92, 0.66),
      new THREE.MeshLambertMaterial({ map: whiteboardTex })
    );
    wbBoard.position.set(0, 0.78, 0);
    wbGroup.add(wbBoard);

    // 2. 2連モニターPCデスク (Z = +2.25)
    const deskWoodMat = new THREE.MeshLambertMaterial({ map: woodTex });
    function createDesk(w, d, x, z) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      roomGroup.add(g);
      addBox(d, 0.035, w, deskWoodMat, 0, 0.72, 0, g);
      const legMat = 0x1e293b;
      [[-d / 2 + 0.04, -w / 2 + 0.04], [d / 2 - 0.04, -w / 2 + 0.04], [-d / 2 + 0.04, w / 2 - 0.04], [d / 2 - 0.04, w / 2 - 0.04]].forEach(([lx, lz]) => {
        addBox(0.04, 0.70, 0.04, legMat, lx, 0.35, lz, g);
      });
      return g;
    }
    const monitorScreens = []; // 実際に画面を表示できるモニターの画面メッシュ
    function addMonitor(parent, x, z, rotY, w, h, screenTex = null) {
      const mg = new THREE.Group();
      mg.position.set(x, 0.738, z);
      mg.rotation.y = rotY;
      parent.add(mg);
      addBox(0.18, 0.015, 0.16, 0x1e293b, 0, 0.008, 0, mg);
      addBox(0.04, 0.16, 0.03, 0x1e293b, -0.02, 0.08, 0, mg);
      addBox(0.03, h, w, 0x111827, 0.01, 0.14 + h / 2, 0, mg);
      const scrMat = screenTex
        ? new THREE.MeshBasicMaterial({ map: screenTex })
        : new THREE.MeshLambertMaterial({ color: 0x090d16 });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, h - 0.03), scrMat);
      scr.rotation.y = Math.PI / 2;
      scr.position.set(0.027, 0.14 + h / 2, 0);
      scr.userData.screenSize = [w - 0.03, h - 0.03];
      mg.add(scr);
      monitorScreens.push(scr);
    }
    // 座れる椅子の一覧（座面中心・座面の高さ・座る向き）
    const seats = [];
    function addChair(x, z, rotY, backColor = 0x1e293b, label = '椅子', hasMonitor = false) {
      // 机（-X 側）に向かって座れるよう、背もたれをローカル +X 側に置き、座る人はローカル -X を向く
      seats.push({ x, z: z + FURNITURE_SHIFT_Z, seatY: 0.47, faceYaw: Math.atan2(-Math.cos(rotY), Math.sin(rotY)), label, hasMonitor });
      const cg = new THREE.Group();
      cg.position.set(x, 0, z);
      cg.rotation.y = rotY;
      roomGroup.add(cg);
      addBox(0.42, 0.03, 0.42, 0x111827, 0, 0.02, 0, cg);
      addBox(0.05, 0.40, 0.05, 0x111827, 0, 0.22, 0, cg);
      addBox(0.46, 0.06, 0.44, 0x1f2937, 0, 0.44, 0, cg);
      addBox(0.06, 0.46, 0.42, backColor, 0.20, 0.70, 0, cg);
    }

    const deskSub = createDesk(1.40, 0.72, -1.52, 2.25);
    addMonitor(deskSub, -0.14, 0.30, -0.12, 0.56, 0.34, codeScreenTex);
    addMonitor(deskSub, -0.14, -0.32, 0.12, 0.56, 0.34, codeScreenTex);
    addBox(0.14, 0.24, 0.12, 0x92400e, -0.16, 0.86, 0.64, deskSub); // 木製スピーカー
    addChair(-0.82, 2.20, 0.2, 0x1e293b, '2連モニターの席', true);

    // 2つのPCデスクの間にある低いネットワーク機器用テーブル
    // 机同士の隙間に収まるよう奥行きを抑え、天板は濃いグレーにする
    const networkTable = new THREE.Group();
    networkTable.position.set(-1.48, 0, 1.4125);
    roomGroup.add(networkTable);
    const networkTableMat = new THREE.MeshLambertMaterial({ color: 0x374151 });
    addBox(0.58, 0.035, 0.22, networkTableMat, 0, 0.48, 0, networkTable);
    const networkLegMat = new THREE.MeshLambertMaterial({ color: 0x475569 });
    [[-0.24, -0.085], [0.24, -0.085], [-0.24, 0.085], [0.24, 0.085]].forEach(([x, z]) => {
      addBox(0.035, 0.46, 0.035, networkLegMat, x, 0.23, z, networkTable);
    });
    // ルーターとスイッチングハブ
    addBox(0.22, 0.055, 0.12, 0x334155, -0.12, 0.525, -0.035, networkTable);
    addBox(0.012, 0.14, 0.012, 0x1e293b, -0.20, 0.62, -0.07, networkTable);
    addBox(0.012, 0.14, 0.012, 0x1e293b, -0.04, 0.62, -0.07, networkTable);
    addBox(0.24, 0.045, 0.09, 0x64748b, 0.14, 0.525, 0.045, networkTable);
    for (let i = 0; i < 8; i++) {
      addBox(0.012, 0.012, 0.012, 0x1e293b, 0.055 + i * 0.024, 0.55, 0.005, networkTable);
      addBox(0.009, 0.009, 0.009, i % 3 === 0 ? 0x22c55e : 0xeab308, 0.055 + i * 0.024, 0.55, -0.012, networkTable);
    }

    // 3. 3連モニターのメインデスク (Z = +0.20)
    const deskMain = createDesk(2.15, 0.78, -1.49, 0.20);
    // 奥側：大学名・部名のデスクトップ画面＋Webカメラ
    addMonitor(deskMain, -0.14, -0.68, 0.14, 0.62, 0.36, kodeScreenTex);
    addBox(0.04, 0.03, 0.09, 0x1e293b, -0.12, 1.25, -0.68, deskMain);
    // 中央：湾曲モニター
    addMonitor(deskMain, -0.15, 0.02, 0.0, 0.58, 0.34, null);
    // 手前：大型モニター
    addMonitor(deskMain, -0.12, 0.70, -0.16, 0.68, 0.38, null);
    // キーボード・書類・白い小型PCタワー
    addBox(0.14, 0.02, 0.42, 0x1e293b, 0.14, 0.75, -0.58, deskMain);
    addBox(0.14, 0.02, 0.42, 0x1e293b, 0.14, 0.75, 0.56, deskMain);
    addBox(0.28, 0.02, 0.22, 0xf8fafc, 0.18, 0.75, -0.94, deskMain);
    addBox(0.42, 0.42, 0.20, 0xf1f5f9, -0.14, 0.21, -1.18, deskMain);
    // 壁のA4横向き掲示紙
    const wallA4 = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.22),
      new THREE.MeshLambertMaterial({ color: 0xf8fafc })
    );
    wallA4.rotation.y = Math.PI / 2;
    wallA4.position.set(-halfW + 0.01, 1.56, -0.45);
    wallSides.left.add(wallA4);
    addChair(-0.78, -0.35, -0.25, 0x1e293b, '3連モニターの席', true);

    // 4. サーバーラック（黄色い掲示紙2枚・上の白い箱・オリーブ色ジャケット掛けチェア）(Z = -1.75)
    const lockerGroup = new THREE.Group();
    lockerGroup.position.set(-1.55, 0, -1.75);
    roomGroup.add(lockerGroup);
    addBox(0.56, 1.82, 0.90, 0xcbd5e1, 0, 0.91, 0, lockerGroup);
    addBox(0.02, 1.76, 0.02, 0x64748b, 0.285, 0.91, 0, lockerGroup); // 前扉の合わせ目
    // 機器のランプ
    [0x22c55e, 0x22c55e, 0xf59e0b, 0x3b82f6].forEach((col, i) => {
      addBox(0.012, 0.018, 0.018, col, 0.288, 1.62, -0.36 + i * 0.05, lockerGroup);
    });
    addBox(0.38, 0.22, 0.34, 0xf8fafc, 0.04, 1.93, -0.20, lockerGroup); // 上の白い箱
    const poster1 = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.30),
      new THREE.MeshLambertMaterial({ map: yellowPosterTex })
    );
    poster1.rotation.y = Math.PI / 2;
    poster1.position.set(0.286, 1.42, 0.22);
    lockerGroup.add(poster1);
    const poster2 = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.36),
      new THREE.MeshLambertMaterial({ map: yellowPosterTex })
    );
    poster2.rotation.y = Math.PI / 2;
    poster2.position.set(0.286, 0.94, 0.22);
    lockerGroup.add(poster2);
    // オリーブ色ジャケットが掛かったチェア
    addChair(-0.95, -1.32, 0.55, 0x4d5d32, 'ジャケットの掛かった椅子');

    // 5. サーバーラックの奥：白い扇風機・ネットワークラック・ロールスクリーン窓 (Z = -2.85)
    const fanGroup = new THREE.Group();
    fanGroup.position.set(-1.62, 0, -2.52);
    roomGroup.add(fanGroup);
    addBox(0.32, 0.04, 0.32, 0xe2e8f0, 0, 0.02, 0, fanGroup);
    addBox(0.05, 0.72, 0.05, 0xe2e8f0, 0, 0.38, 0, fanGroup);
    const fanHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.10, 16),
      new THREE.MeshLambertMaterial({ color: 0xf8fafc })
    );
    fanHead.rotation.z = Math.PI / 2;
    fanHead.position.set(0.03, 0.76, 0);
    fanGroup.add(fanHead);

    // --- C. 右側の長い壁（X = +halfW：手前から奥へ一列） ---
    // 1. 白い折りたたみテーブル（ノートPC・緑LANケーブル束）(Z = +2.45)
    const whiteTable = new THREE.Group();
    whiteTable.position.set(1.52, 0, 2.45);
    roomGroup.add(whiteTable);
    addBox(0.68, 0.035, 1.55, 0xf8fafc, 0, 0.71, 0, whiteTable);
    [[-0.28, -0.68], [0.28, -0.68], [-0.28, 0.68], [0.28, 0.68]].forEach(([lx, lz]) => {
      addBox(0.035, 0.69, 0.035, 0x94a3b8, lx, 0.345, lz, whiteTable);
    });
    // ノートPC＆緑色LANケーブル束
    addBox(0.24, 0.02, 0.34, 0x334155, -0.05, 0.74, 0.32, whiteTable);
    addBox(0.28, 0.14, 0.28, 0x22c55e, 0.05, 0.80, -0.35, whiteTable);

    // 2. 白い2ドア冷蔵庫＋電子レンジ＋電気ケトル (Z = +0.55)
    const fridgeGroup = new THREE.Group();
    fridgeGroup.position.set(1.56, 0, 0.55);
    roomGroup.add(fridgeGroup);
    addBox(0.56, 1.24, 0.52, 0xf8fafc, 0, 0.62, 0, fridgeGroup);
    addBox(0.02, 0.02, 0.50, 0x94a3b8, -0.285, 0.48, 0, fridgeGroup); // 冷凍・冷蔵境界
    // 電子レンジ
    addBox(0.36, 0.26, 0.44, 0xf1f5f9, -0.02, 1.37, 0.02, fridgeGroup);
    addBox(0.02, 0.16, 0.24, 0x1e293b, -0.205, 1.38, 0.06, fridgeGroup);
    // 電気ケトル
    addBox(0.16, 0.20, 0.16, 0xffffff, 0.02, 1.60, -0.10, fridgeGroup);

    // 3. 機材メタルラック（箱型モニター・AV機材・足元の緑コンテナ）(Z = -0.95)
    const gearRack = new THREE.Group();
    gearRack.position.set(1.58, 0, -0.95);
    roomGroup.add(gearRack);
    [0.06, 0.55, 1.05, 1.56].forEach((sy) => addBox(0.52, 0.03, 1.05, steelMat, 0, sy, 0, gearRack));
    [[-0.24, -0.50], [0.24, -0.50], [-0.24, 0.50], [0.24, 0.50]].forEach(([px, pz]) => {
      addBox(0.03, 1.62, 0.03, steelMat, px, 0.81, pz, gearRack);
    });
    addBox(0.38, 0.34, 0.38, 0x94a3b8, -0.02, 0.74, 0.24, gearRack); // 箱型モニター
    addBox(0.36, 0.18, 0.42, 0x1e293b, 0, 1.16, -0.18, gearRack);     // AV機器
    addBox(0.42, 0.28, 0.46, 0x16a34a, -0.12, 0.14, 0.62, gearRack); // 足元の緑コンテナ

    // 4. 背の高い黒い木製本棚（PCパーツ外箱・書籍・緑フィギュア）(Z = -2.15)
    const bookshelf = new THREE.Group();
    bookshelf.position.set(1.62, 0, -2.15);
    roomGroup.add(bookshelf);
    // 本が見えるように、背板・側板・棚板で構成した開放型の本棚にする
    const shelfWoodMat = new THREE.MeshLambertMaterial({ color: 0x261c16 });
    addBox(0.025, 1.78, 0.80, shelfWoodMat, 0.17, 0.89, 0, bookshelf); // 背板
    addBox(0.38, 1.78, 0.035, shelfWoodMat, 0, 0.89, -0.40, bookshelf); // 左側板
    addBox(0.38, 1.78, 0.035, shelfWoodMat, 0, 0.89, 0.40, bookshelf); // 右側板
    [0.12, 0.36, 0.74, 1.12, 1.48].forEach((sy) => {
      addBox(0.36, 0.03, 0.80, 0x3b2b22, -0.01, sy, 0, bookshelf);
    });
    // 本・バインダー
    const bookCols = [0xef4444, 0x3b82f6, 0xf8fafc, 0x10b981, 0xf59e0b, 0x6366f1];
    for (let s = 0; s < 3; s++) {
      for (let b = 0; b < 8; b++) {
        addBox(0.22, 0.24, 0.05, bookCols[(s + b) % bookCols.length], -0.05, 0.50 + s * 0.38, -0.32 + b * 0.07, bookshelf);
      }
    }
    // 緑フィギュア＆最上段のPCパーツ箱
    addBox(0.10, 0.18, 0.10, 0x22c55e, -0.06, 1.23, 0.26, bookshelf);
    addBox(0.34, 0.28, 0.38, 0x1e293b, 0, 1.92, 0.18, bookshelf);
    addBox(0.34, 0.32, 0.36, 0x2563eb, 0, 1.94, -0.20, bookshelf);

    // --- D. 突き当たり奥壁側（Z = -halfD：奥のPC作業エリア＆窓） ---
    // 奥側には机を置かない（写真にないため削除）
    // 奥窓ロールスクリーン
    addBox(1.50, 1.35, 0.04, 0xf8fafc, -0.45, 1.75, -halfD + 0.03, wallSides.back);

    roomGroup.children.slice(furnitureStartIndex).forEach((obj) => {
      if (obj === entryRack || Object.values(wallSides).includes(obj)) return;
      obj.position.z += FURNITURE_SHIFT_Z;
    });
    wallA4.position.z += FURNITURE_SHIFT_Z;

    // ==========================================
    // 4. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
    // ==========================================
    const playerGroup = new THREE.Group();
    playerGroup.position.set(0.0, 0, 3.0 + ROOM_Z_OFFSET);
    playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
    scene.add(playerGroup);

    let defaultAvatarParts = null;
    function buildDefaultAvatar() {
      const g = new THREE.Group();
      const skinMat = new THREE.MeshLambertMaterial({ color: 0xfde2d2 });
      const hairMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
      const shirtMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc });
      const pantsMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });

      // 胴体
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.48, 0.20), shirtMat);
      torso.position.y = 1.02;
      g.add(torso);

      // 頭＆髪
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), skinMat);
      head.position.y = 1.40;
      g.add(head);
      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.26), hairMat);
      hair.position.y = 1.48;
      g.add(hair);

      // 肩・肘・股・膝のピボット（歩行と着座のポーズ用）
      const makeLimb = (x, y, upperLen, lowerLen, w, mat) => {
        const upper = new THREE.Group();
        upper.position.set(x, y, 0);
        const upperMesh = new THREE.Mesh(new THREE.BoxGeometry(w, upperLen, w), mat);
        upperMesh.position.y = -upperLen / 2;
        upper.add(upperMesh);
        const lower = new THREE.Group();
        lower.position.y = -upperLen;
        const lowerMesh = new THREE.Mesh(new THREE.BoxGeometry(w * 0.95, lowerLen, w * 0.95), mat);
        lowerMesh.position.y = -lowerLen / 2;
        lower.add(lowerMesh);
        upper.add(lower);
        g.add(upper);
        return { upper, lower };
      };
      const leftArm = makeLimb(-0.22, 1.22, 0.22, 0.22, 0.10, shirtMat);
      const rightArm = makeLimb(0.22, 1.22, 0.22, 0.22, 0.10, shirtMat);
      const leftLeg = makeLimb(-0.10, 0.78, 0.38, 0.38, 0.13, pantsMat);
      const rightLeg = makeLimb(0.10, 0.78, 0.38, 0.38, 0.13, pantsMat);

      const entry = (obj) => ({ bone: obj, baseQuat: obj.quaternion.clone(), axis: new THREE.Vector3(1, 0, 0) });
      defaultAvatarParts = {
        leftUpperArm: entry(leftArm.upper), rightUpperArm: entry(rightArm.upper),
        leftLowerArm: entry(leftArm.lower), rightLowerArm: entry(rightArm.lower),
        leftUpperLeg: entry(leftLeg.upper), rightUpperLeg: entry(rightLeg.upper),
        leftLowerLeg: entry(leftLeg.lower), rightLowerLeg: entry(rightLeg.lower),
        hipY: 0.78
      };
      return g;
    }

    let currentAvatarRoot = buildDefaultAvatar();
    playerGroup.add(currentAvatarRoot);

    let currentVrm = null;
    let riggedBones = null;
    let browOverlays = [];
    let browOverlayEnabled = false; // 透け眉（前髪越しに眉毛を見せる）。既定はオフで、[B] で切り替える // 透け眉の重ね描きメッシュ（正面から見ているときだけ表示）
    let avatarHeight = 1.56;
    let loadedTexturePool = [];
    let clothTextureIndex = 0;
    let clothMaterialTargets = [];

    const avatarNameLabel = document.getElementById('avatar-name-label');
    const btnResetAvatar = document.getElementById('btn-reset-avatar');
    const btnCycleClothTex = document.getElementById('btn-cycle-cloth-tex');
    const toastBox = document.getElementById('toast-box');
    let toastTimer = null;

    function showToast(msg, duration = 3500) {
      toastBox.textContent = msg;
      toastBox.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastBox.classList.add('hidden'), duration);
    }

    function clearCustomModel() {
      if (currentVrm) {
        VRMUtils.deepDispose(currentVrm.scene);
        currentVrm = null;
      }
      if (currentAvatarRoot) {
        playerGroup.remove(currentAvatarRoot);
        // 前のアバターのジオメトリ・マテリアル・テクスチャを GPU から解放する
        currentAvatarRoot.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
          mats.forEach((m) => {
            Object.values(m).forEach((v) => { if (v && v.isTexture) v.dispose(); });
            m.dispose();
          });
        });
        currentAvatarRoot = null;
      }
      sharedTexCache.forEach((t) => t.dispose());
      sharedTexCache.clear();
      // 前のアバターの Blob URL だけを解放する（読み込み中の新しいアバター分は残す）
      staleObjectUrls.forEach((u) => URL.revokeObjectURL(u));
      staleObjectUrls = [];
      riggedBones = null;
      browOverlays = [];
      loadedTexturePool = [];
      clothMaterialTargets = [];
      clothTextureIndex = 0;
      btnCycleClothTex.classList.add('hidden');
    }

    btnResetAvatar.addEventListener('click', () => {
      if (isLoadingAvatar) return;
      staleObjectUrls = staleObjectUrls.concat(avatarObjectUrls);
      avatarObjectUrls = [];
      clearCustomModel();
      currentAvatarRoot = buildDefaultAvatar();
      playerGroup.add(currentAvatarRoot);
      avatarHeight = 1.56;
      avatarNameLabel.textContent = '標準アバター';
      btnResetAvatar.classList.add('hidden');
      clearAvatarSession();
      showToast('標準アバターに戻しました');
    });

    // ==========================================
    // 5. アバター読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）
    // ==========================================
    const sharedTexLoader = new THREE.TextureLoader();
    const sharedTexCache = new Map();
    function getCachedTexture(dataUrl) {
      if (!sharedTexCache.has(dataUrl)) {
        const t = sharedTexLoader.load(dataUrl, undefined, undefined, () => debugLog('textureError', { url: dataUrl.slice(0, 60) }));
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        sharedTexCache.set(dataUrl, t);
      }
      return sharedTexCache.get(dataUrl);
    }

    // TGAをPNG DataURLへ変換
    async function tgaBlobToPngDataUrl(blob) {
      try {
        const buf = await blob.arrayBuffer();
        const tgaLoader = new TGALoader();
        const dataTex = tgaLoader.parse(buf);
        const { width, height, data } = dataTex.image;
        const cvs = document.createElement('canvas');
        cvs.width = width;
        cvs.height = height;
        const ctx = cvs.getContext('2d');
        const imgData = ctx.createImageData(width, height);
        const rowBytes = width * 4;
        for (let y = 0; y < height; y++) {
          const srcRow = (height - 1 - y) * rowBytes;
          imgData.data.set(data.subarray(srcRow, srcRow + rowBytes), y * rowBytes);
        }
        ctx.putImageData(imgData, 0, 0);
        const out = await new Promise((resolve) => cvs.toBlob(resolve, 'image/png'));
        return out ? trackObjectUrl(out) : '';
      } catch (e) {
        return '';
      }
    }

    function guessMimeType(name) {
      const ext = name.split('.').pop().toLowerCase();
      if (ext === 'png') return 'image/png';
      if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
      if (ext === 'webp') return 'image/webp';
      if (ext === 'bmp') return 'image/bmp';
      return 'image/png';
    }

    // ==========================================
    // 読み込んだアバターの保管（ブラウザを閉じるまで、最長24時間）
    // ファイル本体は IndexedDB に置き、ブラウザ終了で消えるセッション Cookie を目印にする。
    // 起動時に Cookie がなければブラウザが再起動されたとみなし、保管分を削除する
    // ==========================================
    const AVATAR_DB = 'clubroom-walkthrough';
    const AVATAR_STORE = 'avatar';
    const AVATAR_COOKIE = 'clubroom_avatar_session';
    const AVATAR_MAX_AGE_MS = 24 * 60 * 60 * 1000;
    function openAvatarDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(AVATAR_DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(AVATAR_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async function avatarDbRun(mode, fn) {
      const db = await openAvatarDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(AVATAR_STORE, mode);
          const req = fn(tx.objectStore(AVATAR_STORE));
          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    }
    const hasSessionCookie = () => document.cookie.split('; ').some((c) => c.startsWith(AVATAR_COOKIE + '='));
    async function saveAvatarSession(fileEntries) {
      // 同じ名前・サイズ・GUID のファイルは1つにまとめる
      const seen = new Set();
      const entries = fileEntries.filter((f) => {
        const key = `${f.name}:${f.blob.size}:${f.guid}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).map((f) => ({ path: f.path, name: f.name, guid: f.guid, blob: f.blob }));
      await avatarDbRun('readwrite', (st) => st.put({ savedAt: Date.now(), entries }, 'current'));
      // Expires を付けないセッション Cookie（ブラウザを閉じると消える）
      document.cookie = `${AVATAR_COOKIE}=1; path=/; SameSite=Lax`;
    }
    function clearAvatarSession() {
      document.cookie = `${AVATAR_COOKIE}=; path=/; max-age=0`;
      avatarDbRun('readwrite', (st) => st.delete('current')).catch(() => {});
    }
    async function restoreAvatarSession() {
      try {
        if (!window.indexedDB) return;
        if (!hasSessionCookie()) {
          await avatarDbRun('readwrite', (st) => st.delete('current'));
          return;
        }
        const saved = await avatarDbRun('readonly', (st) => st.get('current'));
        if (!saved || !saved.entries || Date.now() - saved.savedAt > AVATAR_MAX_AGE_MS) {
          clearAvatarSession();
          return;
        }
        if (isLoadingAvatar) return;
        isLoadingAvatar = true;
        loadingUI.show();
        loadingUI.set('images', 0, '前回のアバターを復元しています');
        await nextFrame();
        try {
          await loadAvatarEntries(saved.entries, true);
        } finally {
          isLoadingAvatar = false;
          loadingUI.hide();
        }
      } catch (e) {
        console.warn('アバターの復元に失敗しました', e);
      }
    }

    // ==========================================
    // 読み込み進捗の表示（重い処理の合間に描画を挟み、固まって見えないようにする）
    // ==========================================
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const loadingUI = (() => {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:40;width:min(360px,calc(100vw - 32px));background:rgba(15,23,42,.9);color:#f1f5f9;border-radius:14px;padding:12px 14px;font:600 12px/1.4 system-ui,sans-serif;display:none;box-shadow:0 8px 24px rgba(0,0,0,.3);';
      const label = document.createElement('div');
      const detail = document.createElement('div');
      detail.style.cssText = 'font-weight:400;color:#94a3b8;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      const track = document.createElement('div');
      track.style.cssText = 'height:6px;border-radius:3px;background:#334155;margin-top:8px;overflow:hidden;';
      const bar = document.createElement('div');
      bar.style.cssText = 'height:100%;width:0;background:#3b82f6;transition:width .15s;';
      // 処理中であることを示す流れる帯。transform のアニメーションはメインスレッドが
      // 解析で止まっている間も動き続けるため、固まっていないことが分かる
      const shimmer = document.createElement('div');
      shimmer.style.cssText = 'position:absolute;inset:0;width:40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);will-change:transform;';
      shimmer.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(250%)' }], { duration: 1100, iterations: Infinity });
      track.style.position = 'relative';
      track.append(bar, shimmer);
      el.append(label, detail, track);
      document.body.appendChild(el);
      // 工程ごとの全体に占める割合
      const STAGES = { extract: [0, 0.3], images: [0.3, 0.6], parse: [0.6, 0.8], setup: [0.8, 0.9], upload: [0.9, 1] };
      const NAMES = { extract: 'ファイルを展開しています', images: 'テクスチャを準備しています', parse: 'モデルを解析しています', setup: 'マテリアルとボーンを設定しています', upload: 'GPU へ転送しています' };
      return {
        show() { el.style.display = 'block'; bar.style.width = '0'; },
        hide() { el.style.display = 'none'; },
        set(stage, ratio = 0, text = '') {
          const [a, b] = STAGES[stage];
          label.textContent = `${NAMES[stage]}（${Math.round((a + (b - a) * Math.min(1, ratio)) * 100)}%）`;
          detail.textContent = text;
          bar.style.width = `${(a + (b - a) * Math.min(1, ratio)) * 100}%`;
        }
      };
    })();
    let isLoadingAvatar = false;

    // 読み込み中のアバター用に作った Blob URL（差し替え時に解放する）
    let avatarObjectUrls = [];
    let staleObjectUrls = [];
    function trackObjectUrl(blob) {
      const url = URL.createObjectURL(blob);
      avatarObjectUrls.push(url);
      return url;
    }
    // ヘッダーだけ読んで PNG / JPEG の寸法を得る（全体をデコードしない）
    async function readImageSize(blob) {
      const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
      if (head[0] === 0x89 && head[1] === 0x50) {
        const dv = new DataView(head.buffer);
        return { w: dv.getUint32(16), h: dv.getUint32(20) };
      }
      if (head[0] === 0xff && head[1] === 0xd8) {
        let i = 2;
        while (i + 9 < head.length) {
          if (head[i] !== 0xff) { i++; continue; }
          const marker = head[i + 1];
          const len = (head[i + 2] << 8) | head[i + 3];
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { h: (head[i + 5] << 8) | head[i + 6], w: (head[i + 7] << 8) | head[i + 8] };
          }
          i += 2 + len;
        }
      }
      return null;
    }
    // 画像を Blob URL にする。上限を超える大きさのときだけ縮小する（Base64 化しない）
    async function optimizeImageBlobToUrl(blob, mime, maxDim = 2048) {
      try {
        const size = await readImageSize(blob);
        if (size && size.w <= maxDim && size.h <= maxDim) {
          return trackObjectUrl(blob.type ? blob : new Blob([blob], { type: mime }));
        }
        const bmp = await createImageBitmap(blob);
        let w = bmp.width;
        let h = bmp.height;
        if (w <= maxDim && h <= maxDim) {
          bmp.close();
          return trackObjectUrl(blob.type ? blob : new Blob([blob], { type: mime }));
        }
        const scale = maxDim / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
        const cvs = document.createElement('canvas');
        cvs.width = w;
        cvs.height = h;
        cvs.getContext('2d').drawImage(bmp, 0, 0, w, h);
        bmp.close();
        const out = await new Promise((resolve) => cvs.toBlob(resolve, mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92));
        return out ? trackObjectUrl(out) : '';
      } catch (e) {
        return trackObjectUrl(blob);
      }
    }

    // アバター表示に使うファイル（モデル・材質・画像）
    // .prefab・.anim・FBX の .meta は、Unity 側のシェイプキーの既定値（表情パーツの表示・非表示）を読むために使う
    const RELEVANT_FILE_RE = /\.(vrm|glb|gltf|bin|pmx|pmd|fbx|mat|png|jpe?g|bmp|webp|tga|sph|spa|prefab|anim|fbx\.meta)$/i;

    // UnityPackage (tar.gz) 展開
    async function extractUnityPackageEntries(arrayBuffer) {
      const raw = new Uint8Array(arrayBuffer);
      let tarBytes = raw;
      if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b && window.fflate) {
        // 非同期版はワーカーで展開するため、画面が固まらない
        tarBytes = await new Promise((resolve, reject) => {
          window.fflate.gunzip(raw, (err, out) => (err ? reject(err) : resolve(out)));
        });
      }
      let entryCount = 0;
      const assets = new Map();
      let offset = 0;
      const decoder = new TextDecoder('utf-8');
      while (offset + 512 <= tarBytes.length) {
        const header = tarBytes.subarray(offset, offset + 512);
        let isEmpty = true;
        for (let i = 0; i < 512; i++) {
          if (header[i] !== 0) { isEmpty = false; break; }
        }
        if (isEmpty) break;

        const nameRaw = decoder.decode(header.subarray(0, 100)).replace(/\0.*$/, '').trim();
        const sizeStr = decoder.decode(header.subarray(124, 136)).replace(/\0.*$/, '').trim();
        const fileSize = parseInt(sizeStr, 8) || 0;
        offset += 512;
        // コピーせずに参照だけ持つ（必要なものだけ後で Blob にする）
        const fileData = tarBytes.subarray(offset, offset + fileSize);
        if (++entryCount % 200 === 0) await nextFrame();
        offset += Math.ceil(fileSize / 512) * 512;

        const parts = nameRaw.split('/').filter(Boolean);
        if (parts.length >= 2) {
          const guid = parts[0];
          const itemType = parts[1];
          if (!assets.has(guid)) assets.set(guid, {});
          const entry = assets.get(guid);
          if (itemType === 'pathname') {
            entry.pathname = decoder.decode(fileData).replace(/\0.*$/, '').trim();
          } else if (itemType === 'asset') {
            entry.assetData = fileData;
          } else if (itemType === 'asset.meta') {
            entry.metaData = fileData;
          }
        }
      }
      const results = [];
      for (const [guid, info] of assets.entries()) {
        if (info.pathname && info.assetData && RELEVANT_FILE_RE.test(info.pathname)) {
          const cleanPath = info.pathname.replace(/\\/g, '/');
          const fileName = cleanPath.split('/').pop();
          results.push({
            path: cleanPath,
            name: fileName,
            guid,
            blob: new Blob([info.assetData])
          });
          // FBX の .meta（Unity 内部 ID とメッシュ名の対応表）も取り出す
          if (/\.fbx$/i.test(fileName) && info.metaData) {
            results.push({ path: `${cleanPath}.meta`, name: `${fileName}.meta`, guid: '', blob: new Blob([info.metaData]) });
          }
        }
      }
      return results;
    }

    // 自然なAポーズ（腕下ろし）適用＆歩行用ボーン抽出
    function setupNaturalPoseAndBones(root, vrm = null) {
      root.updateMatrixWorld(true);
      const bones = [];
      root.traverse((obj) => {
        if (obj.isBone) bones.push(obj);
      });
      if (bones.length === 0 && !vrm) return null;

      // VRM はヒューマノイド定義の正規化ボーンを使う（軸がモデル間で揃っている）
      const vrmBone = (name) => (vrm && vrm.humanoid ? vrm.humanoid.getNormalizedBoneNode(name) : null);
      const findBone = (patterns, vrmName) => {
        if (vrm) return vrmBone(vrmName);
        for (const p of patterns) {
          const found = bones.find((b) => p.test(b.name));
          if (found) return found;
        }
        return null;
      };

      const leftUpperArm = findBone([
        /^左腕$/, /left.*upper.*arm/i, /upper.*arm.*l\b/i, /upperarm_l/i, /\barm_l\b/i, /l_upperarm/i, /arm\.l/i
      ], 'leftUpperArm');
      const rightUpperArm = findBone([
        /^右腕$/, /right.*upper.*arm/i, /upper.*arm.*r\b/i, /upperarm_r/i, /\barm_r\b/i, /r_upperarm/i, /arm\.r/i
      ], 'rightUpperArm');
      const leftLowerArm = findBone([
        /^左ひじ$/, /left.*lower.*arm/i, /lower.*arm.*l\b/i, /forearm.*l/i, /elbow.*l/i, /lowerarm_l/i, /arm2_l/i
      ], 'leftLowerArm');
      const rightLowerArm = findBone([
        /^右ひじ$/, /right.*lower.*arm/i, /lower.*arm.*r\b/i, /forearm.*r/i, /elbow.*r/i, /lowerarm_r/i, /arm2_r/i
      ], 'rightLowerArm');
      const leftUpperLeg = findBone([
        /^左足$/, /left.*upper.*leg/i, /upper.*leg.*l\b/i, /thigh.*l/i, /\bleg_l\b/i, /upperleg_l/i, /leg\.l/i
      ], 'leftUpperLeg');
      const rightUpperLeg = findBone([
        /^右足$/, /right.*upper.*leg/i, /upper.*leg.*r\b/i, /thigh.*r/i, /\bleg_r\b/i, /upperleg_r/i, /leg\.r/i
      ], 'rightUpperLeg');
      const leftLowerLeg = findBone([
        /^左ひざ$/, /left.*lower.*leg/i, /lower.*leg.*l\b/i, /\bknee.*l/i, /\bcalf.*l/i, /\bshin.*l/i, /lowerleg_l/i, /leg2_l/i
      ], 'leftLowerLeg');
      const rightLowerLeg = findBone([
        /^右ひざ$/, /right.*lower.*leg/i, /lower.*leg.*r\b/i, /\bknee.*r/i, /\bcalf.*r/i, /\bshin.*r/i, /lowerleg_r/i, /leg2_r/i
      ], 'rightLowerLeg');

      // Tポーズ（横向き腕）を検出して体側へ自然に下げる
      const relaxArm = (armBone, lowerArmBone) => {
        if (!armBone || !armBone.parent) return;
        const childTarget = lowerArmBone || armBone.children.find((c) => c.isBone) || armBone.children[0];
        if (!childTarget) return;

        armBone.updateWorldMatrix(true, false);
        childTarget.updateWorldMatrix(true, false);

        const pStart = new THREE.Vector3().setFromMatrixPosition(armBone.matrixWorld);
        const pEnd = new THREE.Vector3().setFromMatrixPosition(childTarget.matrixWorld);
        const curDirWorld = pEnd.clone().sub(pStart);
        if (curDirWorld.lengthSq() < 1e-6) return;
        curDirWorld.normalize();

        const sideSign = curDirWorld.x >= 0 ? 1 : -1;
        if (Math.abs(curDirWorld.y) < 0.65) {
          const desiredWorld = new THREE.Vector3(sideSign * 0.30, -0.94, 0.06).normalize();
          const parentWorldQuat = new THREE.Quaternion();
          armBone.parent.getWorldQuaternion(parentWorldQuat);
          const invParent = parentWorldQuat.clone().invert();

          const curLocal = curDirWorld.clone().applyQuaternion(invParent).normalize();
          const desLocal = desiredWorld.clone().applyQuaternion(invParent).normalize();
          const deltaQ = new THREE.Quaternion().setFromUnitVectors(curLocal, desLocal);
          armBone.quaternion.premultiply(deltaQ);
          armBone.updateMatrixWorld(true);
        }
      };

      relaxArm(leftUpperArm, leftLowerArm);
      relaxArm(rightUpperArm, rightLowerArm);

      // 基準姿勢と、体の左右方向の軸を親ボーン空間へ変換したものを保存する。
      // ボーンのローカル軸はモデルごとに異なるため、ローカルX軸で回すと腕が横に振れる。
      const parentQ = new THREE.Quaternion();
      const storeBase = (b) => {
        if (!b) return null;
        b.parent.getWorldQuaternion(parentQ);
        // アバター空間（ラッパー）の +X（体の左右方向）を親ボーン空間へ
        const axis = new THREE.Vector3(1, 0, 0)
          .applyQuaternion(parentQ.invert())
          .normalize();
        return { bone: b, baseQuat: b.quaternion.clone(), axis };
      };
      return {
        leftUpperArm: storeBase(leftUpperArm),
        rightUpperArm: storeBase(rightUpperArm),
        leftLowerArm: storeBase(leftLowerArm),
        rightLowerArm: storeBase(rightLowerArm),
        leftUpperLeg: storeBase(leftUpperLeg),
        rightUpperLeg: storeBase(rightUpperLeg),
        leftLowerLeg: storeBase(leftLowerLeg),
        rightLowerLeg: storeBase(rightLowerLeg),
        hipY: 0
      };
    }

    // 衣装テクスチャ切替ボタン処理
    btnCycleClothTex.addEventListener('click', () => {
      if (clothMaterialTargets.length === 0) return;
      // 各マテリアルを、それぞれのカラーバリエーションの中で順に切り替える
      clothTextureIndex++;
      const names = new Set();
      clothMaterialTargets.forEach((target) => {
        target.index = (target.index + 1) % target.variants.length;
        const entry = target.variants[target.index];
        target.mat.map = getCachedTexture(entry.dataUrl);
        target.mat.needsUpdate = true;
        names.add(entry.name);
      });
      showToast(`衣装テクスチャ: ${[...names].join(', ')}`);
    });

    // 法線・マスク・影・発光などベースカラー以外の画像（衣装テクスチャ候補から外す）
    const NON_ALBEDO_TEX_RE = /(normal|bump|_n\.|_nrm|mask|shadow|_sdw|emi(ss|t)|emission|matcap|outline|rim|spec|metal|rough|smooth|_ao[._]|occlusion|height|alpha|_msk)/i;
    // 拡張子・色番号などを除いた比較用の語幹
    function texStem(name) {
      // 末尾が色名・番号のときだけ落とす。例: Tops_Black.png → tops、HAOLAN_Body.png → haolan_body
      const parts = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[\s_\-.]+/).filter(Boolean);
      const last = parts[parts.length - 1] || '';
      const isVariantSuffix = /^(\d+|v\d+|[a-z]\d*|black|white|red|blue|green|yellow|pink|purple|gray|grey|brown|orange|navy|beige|cyan|mint|gold|silver|黒|白|赤|青|緑|黄|桃|紫|灰|茶)$/.test(last);
      return (parts.length >= 2 && isVariantSuffix ? parts.slice(0, -1) : parts).join('_');
    }
    // 綴りの差を測る（材質名と .mat 名の表記ゆれ対策）
    function editDistance(a, b) {
      const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= b.length; j++) {
          const tmp = dp[j];
          dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
          prev = tmp;
        }
      }
      return dp[b.length];
    }
    // モデル側の材質名に対応する .mat を探す（完全一致 → 語順違い → 綴りの差2文字以内）
    function findMatInfo(map, name) {
      if (map.has(name)) return map.get(name);
      const sortedKey = (n) => nameTokens(n).sort().join('_');
      const key = sortedKey(name);
      let best = null;
      let bestD = 3;
      for (const [matName, info] of map) {
        if (key && sortedKey(matName) === key) return info;
        const d = editDistance(name, matName);
        if (d < bestD) {
          bestD = d;
          best = info;
        }
      }
      return best;
    }
    // 全 .mat に共通する接頭辞（アバター名など）を除いたうえで、5文字以上の共通部分が最も長い .mat を返す。
    // 眉・目の材質は face / eye / brow を含む .mat を優先する
    function findMatInfoLoose(map, name) {
      const names = [...map.keys()];
      if (names.length === 0) return null;
      let prefix = names[0];
      for (const n of names) {
        while (prefix && !n.startsWith(prefix)) prefix = prefix.slice(0, -1);
      }
      const strip = (n) => (prefix && n.startsWith(prefix) ? n.slice(prefix.length) : n).replace(/[^a-z0-9]/g, '');
      const target = strip(name.toLowerCase());
      const longestCommon = (a, b) => {
        let best = 0;
        for (let i = 0; i < a.length; i++) {
          for (let j = 0; j < b.length; j++) {
            let k = 0;
            while (a[i + k] && a[i + k] === b[j + k]) k++;
            if (k > best) best = k;
          }
        }
        return best;
      };
      const wantsFace = /(brow|eye|lash|mayu)/.test(target);
      let best = null;
      let bestScore = 4;
      for (const n of names) {
        let score = longestCommon(target, strip(n));
        if (score < 5) continue;
        if (wantsFace && /(face|eye|brow)/.test(n)) score += 3;
        if (score > bestScore) {
          bestScore = score;
          best = { name: n, info: map.get(n) };
        }
      }
      return best;
    }
    function nameTokens(name) {
      return name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/).filter((t) => t.length >= 2);
    }

    // マテリアルが参照する画像のデコード完了を待つ
    function waitForTextures(root, timeoutMs = 8000) {
      const pending = [];
      root.traverse((obj) => {
        const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
        mats.forEach((m) => {
          const img = m.map && m.map.image;
          if (img && img instanceof HTMLImageElement && !img.complete) {
            pending.push(new Promise((resolve) => {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
            }));
          } else if (m.map && !img) {
            // TextureLoader の読み込み待ち（image が入るまで待つ）
            pending.push(new Promise((resolve) => {
              const t0 = performance.now();
              const check = () => (m.map.image || performance.now() - t0 > timeoutMs ? resolve() : setTimeout(check, 50));
              check();
            }));
          }
        });
      });
      return Promise.all(pending);
    }

    // 指定した材質グループの三角形を、つながった部分ごとに分け、左右反転した位置に
    // 対になる部分があるものだけを残したジオメトリを作る（頂点データは元と共有する）
    function buildSymmetricBrowGeometry(geo, materialIndices) {
      const pos = geo.attributes.position;
      if (!pos) return null;
      // FBX から読み込んだ形状は頂点番号表（インデックス）を持たないことが多い。その場合は並び順がそのまま番号になる
      const index = geo.index;
      const vertexAt = (i) => (index ? index.getX(i) : i);
      const total = index ? index.count : pos.count;
      const groups = geo.groups.length ? geo.groups : [{ start: 0, count: total, materialIndex: 0 }];
      const tris = [];
      groups.forEach((g) => {
        if (!materialIndices.includes(g.materialIndex)) return;
        for (let i = g.start; i < g.start + g.count; i += 3) tris.push([vertexAt(i), vertexAt(i + 1), vertexAt(i + 2), g.materialIndex]);
      });
      if (tris.length === 0) {
        debugLog('browFilter', { parts: 0, kept: 0, note: '眉の三角形なし' });
        return null;
      }
      // 同じ位置の頂点をまとめて、つながった部分を求める
      const parent = new Map();
      const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
      const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
      const keyOf = (v) => `${pos.getX(v).toFixed(5)},${pos.getY(v).toFixed(5)},${pos.getZ(v).toFixed(5)}`;
      tris.forEach(([a, b, c]) => [a, b, c].forEach((v) => { const k = keyOf(v); if (!parent.has(k)) parent.set(k, k); }));
      tris.forEach(([a, b, c]) => { union(keyOf(a), keyOf(b)); union(keyOf(b), keyOf(c)); });
      const comps = new Map();
      tris.forEach((t) => {
        const root = find(keyOf(t[0]));
        if (!comps.has(root)) comps.set(root, { tris: [], sx: 0, sy: 0, sz: 0, n: 0, minX: Infinity, maxX: -Infinity });
        const c = comps.get(root);
        c.tris.push(t);
        for (let k = 0; k < 3; k++) {
          const x = pos.getX(t[k]);
          c.sx += x; c.sy += pos.getY(t[k]); c.sz += pos.getZ(t[k]); c.n++;
          c.minX = Math.min(c.minX, x); c.maxX = Math.max(c.maxX, x);
        }
      });
      const list = [...comps.values()].map((c) => ({ ...c, cx: c.sx / c.n, cy: c.sy / c.n, cz: c.sz / c.n }));
      if (list.length < 2) {
        debugLog('browFilter', { parts: list.length, kept: list.length, note: '分割できず' });
        return null;
      }
      const spanX = Math.max(...list.map((c) => c.maxX)) - Math.min(...list.map((c) => c.minX));
      const tol = Math.max(spanX * 0.08, 1e-4);
      // 中心線（左右の中央）は、全体の X の中央とする
      const midX = (Math.max(...list.map((c) => c.maxX)) + Math.min(...list.map((c) => c.minX))) / 2;
      const isMirror = (c, o) => o !== c
        && Math.abs((2 * midX - o.cx) - c.cx) < tol && Math.abs(o.cy - c.cy) < tol && Math.abs(o.cz - c.cz) < tol;
      const paired = list.filter((c) => list.some((o) => isMirror(c, o)));
      // 左右の対のうち、眉毛は一番大きい対。表情用の小さな記号の対は除く
      // （眉毛が複数の部品に分かれている場合に備え、最大の対の半分以上の大きさの対は残す）
      const maxTris = paired.reduce((m, c) => Math.max(m, c.tris.length), 0);
      const kept = paired.filter((c) => c.tris.length >= maxTris * 0.5);
      debugLog('browFilter', { parts: list.length, paired: paired.length, kept: kept.length, sizes: list.map((c) => c.tris.length).sort((a, b) => b - a).slice(0, 12) });
      if (kept.length === 0 || kept.length === list.length) return null;
      const out = new THREE.BufferGeometry();
      Object.entries(geo.attributes).forEach(([name, attr]) => out.setAttribute(name, attr));
      // シェイプキー（反映済みの既定値で形が変わる）も元と共有する
      out.morphAttributes = geo.morphAttributes;
      out.morphTargetsRelative = geo.morphTargetsRelative;
      const idx = [];
      kept.forEach((c) => c.tris.forEach((t) => idx.push(t[0], t[1], t[2])));
      out.setIndex(idx);
      out.addGroup(0, idx.length, kept[0].tris[0][3]);
      out.boundingSphere = geo.boundingSphere;
      return out;
    }

    // ==========================================
    // Unity のシェイプキー既定値の読み取り
    // VRChat 向けアバターは、表情用パーツ（怒りマークなど）をシェイプキーで隠している。
    // その値は .prefab（m_BlendShapeWeights）と、既定の表情アニメーション（.anim）に書かれている
    // ==========================================
    let pendingBlendShapeDefaults = null;
    async function readUnityBlendShapeDefaults(fileEntries, targetModel) {
      const result = { byIndex: new Map(), byName: new Map(), sources: [] }; // メッシュ名 → Map(番号|名前 → 0〜1)
      const setIndex = (mesh, idx, value) => {
        if (!result.byIndex.has(mesh)) result.byIndex.set(mesh, new Map());
        result.byIndex.get(mesh).set(idx, value / 100);
      };
      const setName = (mesh, name, value) => {
        if (!result.byName.has(mesh)) result.byName.set(mesh, new Map());
        result.byName.get(mesh).set(name, value / 100);
      };

      // モデルの GUID（.unitypackage なら付いている。フォルダなら .fbx.meta から読む）
      let modelGuid = (targetModel.guid || '').toLowerCase();
      const metaEntry = fileEntries.find((f) => f.name.toLowerCase() === `${targetModel.name.toLowerCase()}.meta`
        && (f.path === `${targetModel.path}.meta` || !fileEntries.some((g) => g !== f && g.name === f.name)));
      const idToName = new Map(); // SkinnedMeshRenderer の内部 ID → メッシュ名
      if (metaEntry) {
        const meta = await metaEntry.blob.text();
        if (!modelGuid) modelGuid = ((meta.match(/^guid:\s*([a-f0-9]{32})/m) || [])[1] || '').toLowerCase();
        // 新しい形式: internalIDToNameTable / 古い形式: fileIDToRecycleName
        for (const m of meta.matchAll(/-\s*first:\s*\r?\n\s*137:\s*(-?\d+)\s*\r?\n\s*second:\s*(.+)/g)) idToName.set(m[1], m[2].trim());
        for (const m of meta.matchAll(/^\s*(137\d{5}):\s*(.+)$/gm)) idToName.set(m[1], m[2].trim());
      }

      // .prefab: 通常のプレハブ（SkinnedMeshRenderer に重みが直接ある）と、モデルを元にしたプレハブ（変更点として書かれる）
      let bestPrefab = null;
      for (const f of fileEntries.filter((e) => /\.prefab$/i.test(e.name))) {
        const txt = await f.blob.text();
        const weights = []; // [mesh, idx, value]
        // 変更点（m_Modifications）
        for (const m of txt.matchAll(/target:\s*\{fileID:\s*(-?\d+),\s*guid:\s*([a-f0-9]{32})[^}]*\}\s*\r?\n\s*propertyPath:\s*m_BlendShapeWeights\.Array\.data\[(\d+)\]\s*\r?\n\s*value:\s*([-\d.eE]+)/g)) {
          if (modelGuid && m[2].toLowerCase() !== modelGuid) continue;
          const mesh = idToName.get(m[1]);
          if (mesh) weights.push([mesh, Number(m[3]), Number(m[4])]);
        }
        // 直接の値（GameObject 名 → SkinnedMeshRenderer）
        const goNames = new Map();
        for (const m of txt.matchAll(/--- !u!1 &(-?\d+)[\s\S]*?m_Name:\s*(.+)/g)) goNames.set(m[1], m[2].trim());
        for (const block of txt.split(/(?=--- !u!137 &)/).filter((b) => b.startsWith('--- !u!137'))) {
          const go = (block.match(/m_GameObject:\s*\{fileID:\s*(-?\d+)/) || [])[1];
          const meshGuid = ((block.match(/m_Mesh:\s*\{[^}]*guid:\s*([a-f0-9]{32})/) || [])[1] || '').toLowerCase();
          if (modelGuid && meshGuid && meshGuid !== modelGuid) continue;
          const list = block.match(/m_BlendShapeWeights:\s*\r?\n((?:\s*-\s*[-\d.eE]+\s*\r?\n)+)/);
          const name = goNames.get(go);
          if (!list || !name) continue;
          list[1].trim().split(/\r?\n/).forEach((line, i) => weights.push([name, i, Number(line.replace(/[-\s]*/, ''))]));
        }
        const nonZero = weights.filter((w) => w[2] !== 0).length;
        if (nonZero > 0 && (!bestPrefab || nonZero > bestPrefab.nonZero)) bestPrefab = { name: f.name, weights, nonZero };
      }
      if (bestPrefab) {
        bestPrefab.weights.forEach(([mesh, idx, v]) => setIndex(mesh, idx, v));
        result.sources.push(`${bestPrefab.name}(${bestPrefab.nonZero})`);
      }

      // 既定の表情アニメーション（名前に default を含むもの）。シェイプキー名で指定されている
      const animFiles = fileEntries.filter((e) => /\.anim$/i.test(e.name) && /default/i.test(e.name));
      // 同名のアニメーションが複数あれば、モデルと同じフォルダ階層に近いものを優先する
      const modelRoot = targetModel.path.split('/').slice(0, 2).join('/');
      animFiles.sort((a, b) => (b.path.startsWith(modelRoot) ? 1 : 0) - (a.path.startsWith(modelRoot) ? 1 : 0));
      const usedAnimNames = new Set();
      for (const f of animFiles) {
        if (usedAnimNames.has(f.name)) continue;
        usedAnimNames.add(f.name);
        const txt = await f.blob.text();
        let count = 0;
        for (const block of txt.split(/\n\s*-\s*curve:/).slice(1)) {
          const attr = (block.match(/attribute:\s*blendShape\.(.+)/) || [])[1];
          if (!attr) continue;
          const path = ((block.match(/path:\s*(.*)/) || [])[1] || '').trim();
          const value = Number((block.match(/value:\s*([-\d.eE]+)/) || [])[1]);
          if (Number.isNaN(value)) continue;
          setName(path.split('/').pop(), attr.trim(), value);
          count++;
        }
        if (count) result.sources.push(`${f.name}(${count})`);
      }
      debugLog('blendShapes', { sources: result.sources, metaMeshes: idToName.size });
      return result.sources.length ? result : null;
    }
    // 読み取った既定値をモデルのシェイプキーへ反映する（メッシュ名で対応付け）
    function applyBlendShapeDefaults(model, defaults) {
      let applied = 0;
      model.traverse((obj) => {
        if (!obj.isMesh || !obj.morphTargetInfluences) return;
        const byIdx = defaults.byIndex.get(obj.name);
        if (byIdx) {
          byIdx.forEach((v, i) => {
            if (i < obj.morphTargetInfluences.length) { obj.morphTargetInfluences[i] = v; applied++; }
          });
        }
        const byName = defaults.byName.get(obj.name);
        if (byName && obj.morphTargetDictionary) {
          byName.forEach((v, name) => {
            const i = obj.morphTargetDictionary[name];
            if (i !== undefined) { obj.morphTargetInfluences[i] = v; applied++; }
          });
        }
      });
      debugLog('blendShapesApplied', { applied });
    }

    // 描画しない材質（重ね描き用メッシュで眉毛以外の部分に使う）
    const HIDDEN_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });

    // 表情用のモーフ（シェイプキー）は使わないため、重みが0のものを捨てて GPU 転送と描画を軽くする。
    // 体型調整などで重みが入っているものだけ残す
    function pruneMorphTargets(root) {
      let removed = 0;
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry || !obj.geometry.morphAttributes) return;
        const g = obj.geometry;
        const keys = Object.keys(g.morphAttributes);
        if (keys.length === 0) return;
        const influences = obj.morphTargetInfluences || [];
        const keep = influences.map((w, i) => (Math.abs(w) > 1e-4 ? i : -1)).filter((i) => i >= 0);
        const total = (g.morphAttributes[keys[0]] || []).length;
        removed += total - keep.length;
        if (keep.length === 0) {
          g.morphAttributes = {};
          obj.morphTargetInfluences = undefined;
          obj.morphTargetDictionary = undefined;
        } else {
          keys.forEach((k) => { g.morphAttributes[k] = keep.map((i) => g.morphAttributes[k][i]); });
          const dict = {};
          Object.entries(obj.morphTargetDictionary || {}).forEach(([name, i]) => {
            const ni = keep.indexOf(i);
            if (ni >= 0) dict[name] = ni;
          });
          obj.morphTargetDictionary = dict;
          obj.morphTargetInfluences = keep.map((i) => influences[i]);
        }
      });
      return removed;
    }

    let mountCount = 0; // 表示に成功したアバターの数（保管の判定に使う）
    async function mountLoadedAvatar(model, fileName, facingPositiveZ = false, imageEntries = [], vrmInstance = null, unityMatTexGuidMap = new Map()) {
      loadingUI.set('setup', 0, fileName);
      await nextFrame();
      // モデル内のテクスチャ参照が読み込まれたかを判定できるよう、先に読み込み完了を待つ（最大1.5秒）
      await waitForTextures(model, 1500);
      // VRM は表情をモーフで動かすため対象外
      if (!vrmInstance) {
        // Unity の既定値を先に反映し、重みが入ったシェイプキーを残す
        if (pendingBlendShapeDefaults) applyBlendShapeDefaults(model, pendingBlendShapeDefaults);
        pendingBlendShapeDefaults = null;
        const removedMorphs = pruneMorphTargets(model);
        debugLog('morphPruned', { removed: removedMorphs });
      }
      clearCustomModel();
      currentVrm = vrmInstance;

      // 法線マップのみ除外し、マスクやシェード含む全画像を候補に保持（顔・瞳系は後半へ）
      const nonNormal = imageEntries.filter((img) => !NON_ALBEDO_TEX_RE.test(img.name));
      const seenPool = new Set();
      const basePool = (nonNormal.length > 0 ? nonNormal : [...imageEntries]).filter((im) => {
        if (seenPool.has(im.dataUrl)) return false;
        seenPool.add(im.dataUrl);
        return true;
      });
      loadedTexturePool = [...basePool].sort((a, b) => {
        const aIsFace = /(face|eye|lash|brow|iris|顔|目|瞳)/i.test(a.name) ? 1 : 0;
        const bIsFace = /(face|eye|lash|brow|iris|顔|目|瞳)/i.test(b.name) ? 1 : 0;
        return aIsFace - bIsFace;
      });

      const wrapper = new THREE.Group();
      wrapper.add(model);
      if (facingPositiveZ) {
        model.rotation.y = Math.PI;
      }

      const browOverlayQueue = [];
      // 輪郭線メッシュ非表示＆頂点カラー除去＆マテリアル自動紐づけ
      model.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.frustumCulled = false;
        const meshNameLower = (obj.name || '').toLowerCase();
        if (/(collider|effect|particle|shadowplane|outline)/i.test(meshNameLower)) {
          debugLog('hiddenMesh', { mesh: obj.name, reason: '名前による除外' });
          obj.visible = false;
          return;
        }
        if (obj.geometry && obj.geometry.attributes && obj.geometry.attributes.color) {
          obj.geometry.deleteAttribute('color');
        }

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const newMats = mats.map((oldMat) => {
          if (!oldMat) return oldMat;
          const mName = (oldMat.name || '').toLowerCase();
          // 輪郭線用の材質は隠す。ただし「EyebrowOutline」のように眉や目の線画は残す
          if (/outline/i.test(mName) && !/(brow|mayu|eye|lash|眉|目)/i.test(mName)) {
            debugLog('hiddenMaterial', { mesh: obj.name, material: oldMat.name, reason: '輪郭線' });
            oldMat.visible = false;
            return oldMat;
          }
          // 涙は表情で表示を切り替える部位のため、通常時は隠す
          if (/(tear|namida|涙)/i.test(mName)) {
            debugLog('hiddenMaterial', { mesh: obj.name, material: oldMat.name, reason: '涙（表情用）' });
            oldMat.visible = false;
            return oldMat;
          }

          // Unity の .mat があればそれを正とし、なければモデル内のテクスチャ参照を使う
          let texToUse = null;
          let texName = '';
          let texSource = 'なし';
          let tint = null;
          const matInfo = findMatInfo(unityMatTexGuidMap, mName);
          if (matInfo) {
            const foundByGuid = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === matInfo.guid);
            if (foundByGuid) {
              texToUse = getCachedTexture(foundByGuid.dataUrl);
              texName = foundByGuid.name;
              texSource = '.mat';
            }
            tint = matInfo.color;
          }
          // 不透明の材質ではテクスチャのアルファ（マスク用途が多い）を無視する。
          // .mat がない場合は、睫毛・髪など切り抜きが多い部位だけ切り抜きにする
          // .mat から判定できない場合は、モデル側の透過設定（アルファマップ等）を使う
          let renderMode = matInfo ? matInfo.renderMode : null;
          // 名前に Transparent を含み、モデル側でも透過指定がある材質は半透明として扱う
          // 名前に Transparent / Alpha を含み、モデル側でも透過指定（アルファマップ等）がある材質は半透明で描く。
          // 表情の記号（怒りマークなど）を透明度で出し入れする材質が多く、不透明で描くと常に見えてしまう
          if ((oldMat.transparent || oldMat.alphaMap || (matInfo && matInfo.cutoff != null && matInfo.cutoff < 0.05))
            && /(transparent|alpha)/i.test(mName)) renderMode = 'transparent';
          // .mat の切り抜き値が既定の0.5から小さく変えてある材質（髪など）は、透明部分を使う設定とみなして切り抜く。
          // 不透明で描くと、画像の透明な領域に残っている色（模様など）が見えてしまう
          if (renderMode !== 'transparent' && matInfo && matInfo.cutoff != null && matInfo.cutoff < 0.05) renderMode = 'cutout';
          if (!renderMode) {
            if (oldMat.transparent || oldMat.alphaMap || /transparent/i.test(mName)) renderMode = 'transparent';
            // 眉毛・睫毛はふちが半透明の画像が多く、切り抜くと細い線ごと消えるため半透明で描く
            else if (/(lash|brow|mayu|matsuge|まつ|眉)/i.test(mName + ' ' + meshNameLower)) renderMode = 'transparent';
            else renderMode = 'opaque';
          }
          // モデル内の参照は、読み込んだ画像と実際に結び付いたときだけ使う。
          // FBX 内部の仮名（base_color_texture など）で画像が見つからない場合は使わない
          const mapImage = oldMat.map && oldMat.map.image;
          const byData = mapImage ? imageEntries.find((im) => im.dataUrl === mapImage.src) : null;
          if (!texToUse && oldMat.map && (byData || (mapImage && mapImage.src && mapImage.src.startsWith('data:')))) {
            texToUse = oldMat.map;
            texToUse.colorSpace = THREE.SRGBColorSpace;
            texToUse.anisotropy = renderer.capabilities.getMaxAnisotropy();
            texName = byData ? byData.name : (texToUse.name || '埋め込み画像');
            texSource = 'モデル内参照';
          }
          // 眉毛は形状そのものが眉の形をしていることが多い。確かな画像がない場合に別の画像を推定で
          // 貼ると模様が出るため、画像を使わず濃い色で塗る
          const isBrowMaterial = /(brow|mayu|眉)/i.test(mName);
          const browSolid = isBrowMaterial && !texToUse;
          if (browSolid) {
            texSource = '単色（眉）';
          }
          // それでも見つからなければ、名前の一部が共通する .mat を探す（例: Hair_Outline → Hair）
          if (!texToUse && !matInfo && !browSolid) {
            const loose = findMatInfoLoose(unityMatTexGuidMap, mName);
            if (loose) {
              const found = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === loose.info.guid);
              if (found) {
                texToUse = getCachedTexture(found.dataUrl);
                texName = found.name;
                texSource = `.mat 類似(${loose.name})`;
              }
            }
          }

          if (!texToUse && !browSolid && loadedTexturePool.length > 0) {
            const isFaceMat = /(face|skin|head|brow|lash|eye|iris|mouth|cheek|顔|肌|目|瞳)/i.test(mName + ' ' + meshNameLower);
            const isHairMat = /(hair|\bears?\b|kemomimi|tail|髪|耳|尻尾)/i.test(mName + ' ' + meshNameLower);

            let bestEntry = null;
            let bestScore = -999;
            const matTokens = nameTokens(mName + ' ' + meshNameLower);
            for (const cand of loadedTexturePool) {
              const cName = cand.name.toLowerCase();
              let score = 0;
              // マテリアル名・メッシュ名と共通する語が多い画像を優先する
              const candTokens = nameTokens(cName);
              for (const t of matTokens) {
                if (candTokens.some((c) => c === t || (t.length >= 4 && (c.includes(t) || t.includes(c))))) score += 15;
              }
              if (isFaceMat && /(face|skin|head|eye|iris|顔|肌|目)/i.test(cName)) score += 30;
              if (!isFaceMat && /(face|eye|lash|brow|iris|顔|目|瞳)/i.test(cName)) score -= 50;
              if (isHairMat && /(hair|髪|耳)/i.test(cName)) score += 25;
              if (!isFaceMat && !isHairMat && /(cloth|costume|wear|body|main|tex|albedo|base|服|衣装)/i.test(cName)) score += 20;
              if (score > bestScore) {
                bestScore = score;
                bestEntry = cand;
              }
            }
            if (bestEntry) {
              texToUse = getCachedTexture(bestEntry.dataUrl);
              texName = bestEntry.name;
              texSource = '名前から推定';
            }
          }

          if (vrmInstance) {
            if (oldMat.emissive) oldMat.emissiveIntensity = Math.min(oldMat.emissiveIntensity || 0, 0.25);
            return oldMat;
          }

          // アニメ調のアバターは陰影を強く付けない方が元の見た目に近く、計算も軽い Lambert を使う
          const stdMat = new THREE.MeshLambertMaterial({
            map: texToUse,
            color: browSolid ? 0x3f3a3a : (tint ? new THREE.Color().setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace) : 0xffffff),
            // .mat で裏面カリングが指定されていれば片面描画にする（描画負荷が半分になる）
            side: matInfo && matInfo.cull === 2 ? THREE.FrontSide : (matInfo && matInfo.cull === 1 ? THREE.BackSide : THREE.DoubleSide),
            // 切り抜き値が極端に小さいと半端な透明部分が残るため、0.1 以上にする
            alphaTest: renderMode === 'cutout' ? Math.max(0.1, matInfo && matInfo.cutoff != null ? matInfo.cutoff : 0.5) : (renderMode === 'transparent' ? 0.01 : 0),
            // 切り抜きの縁のギザギザを、アンチエイリアスで滑らかにする
            alphaToCoverage: renderMode === 'cutout',
            transparent: renderMode === 'transparent',
            depthWrite: renderMode !== 'transparent'
          });
          stdMat.name = oldMat.name;
          debugLog('material', {
            mesh: obj.name,
            material: oldMat.name,
            originalType: oldMat.type,
            originalColor: oldMat.color ? '#' + oldMat.color.getHexString() : null,
            originalOpacity: oldMat.opacity,
            originalTransparent: oldMat.transparent,
            originalAlphaTest: oldMat.alphaTest,
            originalMaps: ['map', 'alphaMap', 'emissiveMap', 'specularMap', 'normalMap', 'bumpMap', 'aoMap']
              .filter((k) => oldMat[k])
              .map((k) => `${k}=${(oldMat[k].name || (oldMat[k].image && oldMat[k].image.src ? oldMat[k].image.src.slice(0, 40) : '?'))}`),
            matFile: matInfo ? { guid: matInfo.guid, renderMode: matInfo.renderMode, cull: matInfo.cull, cutoff: matInfo.cutoff, color: matInfo.color } : null,
            texture: texName || null,
            textureSource: texSource,
            renderMode,
            tint
          });

          // 顔・髪以外のパーツは衣装テクスチャ切替ボタンの対象に登録
          const isFaceOrHair = /(face|skin|head|brow|lash|eye|iris|hair|\bears?\b|顔|肌|目|瞳|髪|耳)/i.test(mName + ' ' + meshNameLower);
          // 切替候補は、元のテクスチャと語幹が同じカラーバリエーションだけに絞る
          if (!isFaceOrHair && texName) {
            const stem = texStem(texName);
            const variants = loadedTexturePool.filter((im) => stem.length >= 3 && texStem(im.name) === stem);
            if (variants.length >= 2) {
              const startIndex = Math.max(0, variants.findIndex((im) => im.name === texName));
              clothMaterialTargets.push({ mat: stdMat, variants, index: startIndex });
            }
          }
          return stdMat;
        });

        obj.material = Array.isArray(obj.material) ? newMats : newMats[0];

        // 透け眉: 眉毛の材質を、前髪に隠れても薄く見えるよう重ね描きする。
        // 顔と同じメッシュに入っている場合は、眉毛以外の材質を描かない複製を重ねる
        const isBrowMat = (m) => m && m.visible !== false && m !== HIDDEN_MATERIAL && /(brow|mayu|眉)/i.test(m.name || '');
        const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
        const singleBrowMesh = !Array.isArray(obj.material) && /(brow|mayu|眉)/i.test(meshNameLower);
        if (matList.some(isBrowMat) || singleBrowMesh) {
          const overlayMat = (m) => {
            if (!(isBrowMat(m) || singleBrowMesh)) return HIDDEN_MATERIAL;
            const c = m.clone();
            c.transparent = true;
            c.opacity = 0.55;
            c.depthWrite = false;
            c.depthFunc = THREE.AlwaysDepth;
            return c;
          };
          const overlay = obj.clone();
          overlay.material = Array.isArray(obj.material) ? obj.material.map(overlayMat) : overlayMat(obj.material);
          // 眉の材質に含まれる表情用の記号（「＊」など）は Unity では表情設定で隠れているため、
          // 左右で対になっている部分（眉毛）だけを重ね描きする
          const browGeo = buildSymmetricBrowGeometry(obj.geometry, Array.isArray(obj.material)
            ? obj.material.map((m, i) => (isBrowMat(m) ? i : -1)).filter((i) => i >= 0)
            : [0]);
          if (browGeo) overlay.geometry = browGeo;
          overlay.renderOrder = 10;
          overlay.userData.isBrowOverlay = true;
          browOverlayQueue.push({ source: obj, overlay });
        }
      });

      if (DEBUG) {
        const list = [];
        model.traverse((o) => {
          if (!o.isMesh) return;
          const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => m && m.name).join('+');
          const morph = o.morphTargetDictionary ? Object.keys(o.morphTargetDictionary).length : 0;
          list.push(`${o.name}${o.visible ? '' : '(非表示)'}[${mats}]${morph ? ' morph' + morph : ''}`);
        });
        debugLog('meshes', { list });
      }
      browOverlayQueue.forEach(({ source, overlay }) => source.parent.add(overlay));
      browOverlays = browOverlayQueue.map((q) => q.overlay);
      debugLog('browOverlay', { meshes: browOverlays.map((o) => o.name) });

      // VRMでない場合は自然なAポーズを適用
      riggedBones = setupNaturalPoseAndBones(model, vrmInstance);

      // SkinnedMeshのボーン変形を含めた実際のワールド表示サイズから身長1.56m・足元Y=0へ正規化
      wrapper.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(wrapper);

      if (!box.isEmpty()) {
        const size = new THREE.Vector3();
        box.getSize(size);
        const h = Math.max(size.y, 0.01);
        const scale = 1.56 / h;
        model.scale.multiplyScalar(scale);
        wrapper.updateMatrixWorld(true);

        const box2 = new THREE.Box3().setFromObject(wrapper);
        const center2 = new THREE.Vector3();
        box2.getCenter(center2);
        model.position.x -= center2.x;
        model.position.z -= center2.z;
        model.position.y -= box2.min.y;
        wrapper.updateMatrixWorld(true);
      }

      // 着座時の腰の沈み量を求めるため、股関節の高さを記録する
      if (riggedBones && riggedBones.leftUpperLeg) {
        const hp = new THREE.Vector3();
        riggedBones.leftUpperLeg.bone.getWorldPosition(hp);
        riggedBones.hipY = hp.y;
      } else if (riggedBones) {
        riggedBones.hipY = 1.56 * 0.5;
      }

      // シェーダーのコンパイルとテクスチャ転送を先に済ませ、表示した瞬間の引っかかりを防ぐ
      loadingUI.set('upload', 0, fileName);
      await nextFrame();
      try {
        await waitForTextures(wrapper);
        playerGroup.add(wrapper);
        wrapper.visible = false;
        if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
        wrapper.traverse((obj) => {
          const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
          mats.forEach((m) => { if (m.map && m.map.image) renderer.initTexture(m.map); });
        });
      } catch (e) {
        console.warn(e);
      }
      wrapper.visible = true;
      loadingUI.set('upload', 1, fileName);

      currentAvatarRoot = wrapper;
      playerGroup.add(currentAvatarRoot);
      avatarHeight = 1.56;
      avatarNameLabel.textContent = fileName;
      btnResetAvatar.classList.remove('hidden');

      if (!vrmInstance && clothMaterialTargets.length > 0) {
        btnCycleClothTex.classList.remove('hidden');
      }

      debugLog('loaded', {
        file: fileName,
        texturePool: loadedTexturePool.map((im) => im.name),
        clothTargets: clothMaterialTargets.map((t) => ({ material: t.mat.name, variants: t.variants.map((v) => v.name) }))
      });
      mountCount++;
      showToast(`${fileName} を読み込みました！`);
    }

    async function handleAvatarFiles(fileList) {
      const files = Array.from(fileList || []);
      // ここから作る URL は新しいアバター用。前のアバター分は表示を差し替えた後に解放する
      staleObjectUrls = staleObjectUrls.concat(avatarObjectUrls);
      avatarObjectUrls = [];
      if (files.length === 0) return;
      if (isLoadingAvatar) {
        showToast('別のモデルを読み込み中です。完了してからもう一度お試しください');
        return;
      }
      isLoadingAvatar = true;
      loadingUI.show();
      loadingUI.set('extract', 0, `${files.length}個のファイル`);
      await nextFrame();
      try {
        await loadAvatarFiles(files);
      } finally {
        isLoadingAvatar = false;
        loadingUI.hide();
      }
    }

    async function loadAvatarFiles(files) {
      const fileEntries = [];
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        const lower = f.name.toLowerCase();
        loadingUI.set('extract', fi / files.length, f.name);
        if (lower.endsWith('.zip') && window.JSZip) {
          const zip = await window.JSZip.loadAsync(await f.arrayBuffer());
          const zipItems = Object.entries(zip.files);
          let zi = 0;
          for (const [relPath, zObj] of zipItems) {
            if (++zi % 20 === 0) loadingUI.set('extract', (fi + zi / zipItems.length) / files.length, relPath);
            if (zObj.dir) continue;
            const baseName = relPath.split('/').pop();
            if (baseName.toLowerCase().endsWith('.unitypackage')) {
              const upEntries = await extractUnityPackageEntries(await zObj.async('arraybuffer'));
              fileEntries.push(...upEntries);
            } else if (RELEVANT_FILE_RE.test(baseName)) {
              // モデル・材質・画像以外（音声やドキュメントなど）は展開しない
              fileEntries.push({
                path: relPath.replace(/\\/g, '/'),
                name: baseName,
                guid: '',
                blob: await zObj.async('blob')
              });
            }
          }
        } else if (lower.endsWith('.unitypackage')) {
          const upEntries = await extractUnityPackageEntries(await f.arrayBuffer());
          fileEntries.push(...upEntries);
        } else if (RELEVANT_FILE_RE.test(f.name)) {
          const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
          fileEntries.push({ path: p, name: f.name, guid: '', blob: f });
        }
      }

      await loadAvatarEntries(fileEntries);
    }

    // 展開済みのファイル一覧からアバターを組み立てる（保管したアバターの復元でも使う）
    async function loadAvatarEntries(fileEntries, restoring = false) {
      const mountBefore = mountCount;
      const urlMapByPath = new Map();
      const urlMapByName = new Map();
      const imageEntries = [];
      const unityMatTexGuidMap = new Map();

      // Unity .mat ファイル解析（マテリアル名 -> _MainTex GUID）
      const matFiles = fileEntries.filter((item) => item.name.toLowerCase().endsWith('.mat'));
      for (const mf of matFiles) {
        try {
          const txt = await mf.blob.text();
          const mNameMatch = txt.match(/m_Name:\s*([^\r\n]+)/);
          const matName = (mNameMatch ? mNameMatch[1] : mf.name.replace(/\.mat$/i, '')).trim().toLowerCase();
          // 直後の m_Texture 行だけを見る（未設定時に次の項目の GUID を拾わないようにする）
          const texMatch = txt.match(/-\s*(?:_MainTex|_BaseMap|_BaseColorMap):\s*\r?\n\s*m_Texture:\s*\{[^}]*guid:\s*([a-f0-9]{32})/i);
          const colMatch = txt.match(/-\s*(?:_Color|_BaseColor):\s*\{r:\s*([\d.eE-]+),\s*g:\s*([\d.eE-]+),\s*b:\s*([\d.eE-]+)/);
          if (texMatch && matName) {
            // 描画モード（lilToon の _TransparentMode、または RenderType / 描画キューから判定）
            const ltMode = txt.match(/-\s*_TransparentMode:\s*(\d+)/);
            const renderType = (txt.match(/RenderType:\s*(\w+)/) || [])[1] || '';
            const queue = Number((txt.match(/m_CustomRenderQueue:\s*(-?\d+)/) || [])[1] || -1);
            let renderMode = null; // 判定材料がなければ null（モデル側の設定に任せる）
            if (ltMode) {
              renderMode = ['opaque', 'cutout', 'transparent'][Number(ltMode[1])] || 'transparent';
            } else if (/TransparentCutout/i.test(renderType) || (queue >= 2450 && queue < 3000)) {
              renderMode = 'cutout';
            } else if (/Transparent/i.test(renderType) || queue >= 3000) {
              renderMode = 'transparent';
            } else if (renderType || queue >= 0) {
              renderMode = 'opaque';
            }
            unityMatTexGuidMap.set(matName, {
              renderMode,
              guid: texMatch[1].toLowerCase(),
              cull: (() => {
                const m = txt.match(/-\s*_Cull:\s*(\d+)/);
                return m ? Number(m[1]) : null;
              })(),
              cutoff: (() => {
                const m = txt.match(/-\s*_Cutoff:\s*([\d.eE-]+)/);
                return m ? Number(m[1]) : null;
              })(),
              color: colMatch ? [Number(colMatch[1]), Number(colMatch[2]), Number(colMatch[3])] : null
            });
          }
        } catch (e) {}
      }

      // 画像ファイルの変換・登録
      const imageFiles = fileEntries.filter((item) => /\.(png|jpg|jpeg|bmp|webp|tga|sph|spa)$/i.test(item.name));
      // 同じ名前・同じサイズの画像（Unity 側と配布フォルダの重複など）は1回だけ変換する
      const imageUrlCache = new Map();
      const pooledImageKeys = new Set();
      let imagesDone = 0;
      loadingUI.set('images', 0, `${imageFiles.length}枚`);
      await Promise.all(
        imageFiles.map(async (item) => {
          const dupKey = `${item.name.toLowerCase()}:${item.blob.size}`;
          let dUrlPromise = imageUrlCache.get(dupKey);
          const isFirst = !dUrlPromise;
          if (isFirst) {
            dUrlPromise = (async () => {
          const isTga = /\.tga$/i.test(item.name);
          const mime = guessMimeType(item.name);
          const dUrl = isTga
            ? await tgaBlobToPngDataUrl(item.blob)
            : await optimizeImageBlobToUrl(item.blob, mime);
          return dUrl;
            })();
            imageUrlCache.set(dupKey, dUrlPromise);
          }
          const dUrl = await dUrlPromise;
          imagesDone++;
          loadingUI.set('images', imagesDone / imageFiles.length, item.name);
          if (!dUrl) return;
          urlMapByPath.set(item.path, dUrl);
          urlMapByName.set(item.name.toLowerCase(), dUrl);
          if (item.guid) {
            urlMapByName.set(item.guid.toLowerCase(), dUrl);
          }
          // GUID 照合用に重複分も登録するが、候補一覧（名前一致での選択や切替）には1枚だけ入れる
          if (/\.(png|jpg|jpeg|bmp|webp|tga)$/i.test(item.name)) {
            if (!item.guid && pooledImageKeys.has(dupKey)) return;
            pooledImageKeys.add(dupKey);
            imageEntries.push({ name: item.name, path: item.path, guid: item.guid || '', dataUrl: dUrl });
          }
        })
      );

      // モデル本体ファイルを検索（優先度: vrm > glb/gltf > pmx/pmd > fbx、最大サイズ選択）
      debugLog('files', {
        files: fileEntries.map((f) => `${f.path}${f.guid ? ' [' + f.guid + ']' : ''} (${f.blob.size} B)`),
        matFiles: Object.fromEntries([...unityMatTexGuidMap].map(([k, v]) => {
          const img = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === v.guid);
          return [k, { ...v, tex: img ? img.name : '(画像なし)' }];
        })),
        images: imageEntries.map((im) => im.name)
      });
      const modelCandidates = fileEntries.filter((item) => /\.(vrm|glb|gltf|pmx|pmd|fbx)$/i.test(item.name));
      if (modelCandidates.length === 0) {
        showToast('対応モデル（.vrm / .pmx / .fbx / .glb）が見つかりませんでした');
        return;
      }

      const priority = (n) => {
        const l = n.toLowerCase();
        if (l.endsWith('.vrm')) return 4;
        if (l.endsWith('.glb') || l.endsWith('.gltf')) return 3;
        if (l.endsWith('.pmx') || l.endsWith('.pmd')) return 2;
        return 1;
      };
      modelCandidates.sort((a, b) => (priority(b.name) - priority(a.name)) || (b.blob.size - a.blob.size));
      const targetModel = modelCandidates[0];
      const ext = targetModel.name.split('.').pop().toLowerCase();
      // Unity 側のシェイプキー既定値を読む（表示時に FBX へ反映する）
      try {
        pendingBlendShapeDefaults = await readUnityBlendShapeDefaults(fileEntries, targetModel);
      } catch (e) {
        console.warn(e);
        pendingBlendShapeDefaults = null;
      }

      // LoadingManager でローカル/アーカイブ内テクスチャ解決
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((url) => {
        if (url.startsWith('data:')) return url;
        const clean = decodeURIComponent(url).replace(/\\/g, '/');
        if (urlMapByPath.has(clean)) return urlMapByPath.get(clean);
        const base = clean.split('/').pop().toLowerCase();
        if (urlMapByName.has(base)) return urlMapByName.get(base);
        return url;
      });

      try {
        if (ext === 'vrm' || ext === 'glb' || ext === 'gltf') {
          const loader = new GLTFLoader(manager);
          if (ext === 'vrm') {
            loader.register((parser) => new VRMLoaderPlugin(parser));
          }
          const buf = await targetModel.blob.arrayBuffer();
          loadingUI.set('parse', 0.1, targetModel.name);
          await nextFrame();
          let gltf;
          try {
            gltf = await loader.parseAsync(buf, '');
          } catch (err) {
            console.error(err);
            showToast('GLTF/VRMの解析に失敗しました');
            return;
          }
          const vrm = gltf.userData.vrm || null;
          if (vrm) {
            VRMUtils.rotateVRM0(vrm);
            await mountLoadedAvatar(vrm.scene, targetModel.name, false, imageEntries, vrm, unityMatTexGuidMap);
          } else {
            await mountLoadedAvatar(gltf.scene, targetModel.name, false, imageEntries, null, unityMatTexGuidMap);
          }
        } else if (ext === 'fbx') {
          const loader = new FBXLoader(manager);
          const buf = await targetModel.blob.arrayBuffer();
          // FBX の解析は分割できないため、直前に進捗表示を描画しておく
          loadingUI.set('parse', 0.1, `${targetModel.name}（${(buf.byteLength / 1048576).toFixed(1)} MB）`);
          await nextFrame();
          const fbxObj = loader.parse(buf, '');
          await mountLoadedAvatar(fbxObj, targetModel.name, false, imageEntries, null, unityMatTexGuidMap);
        } else if (ext === 'pmx' || ext === 'pmd') {
          urlMapByName.set(targetModel.name.toLowerCase(), trackObjectUrl(targetModel.blob));
          const loader = new MMDLoader(manager);
          loadingUI.set('parse', 0.1, targetModel.name);
          await nextFrame();
          let mmdMesh;
          try {
            mmdMesh = await loader.loadAsync(targetModel.name);
          } catch (err) {
            console.error(err);
            showToast('MMDモデルの解析に失敗しました');
            return;
          }
          await mountLoadedAvatar(mmdMesh, targetModel.name, true, imageEntries, null, unityMatTexGuidMap);
        }
      } catch (err) {
        console.error(err);
        showToast('モデルの読み込み中にエラーが発生しました');
      }
      // 表示できたアバターだけを保管する（復元時は保管済みのため不要）
      if (!restoring && mountCount !== mountBefore) {
        saveAvatarSession(fileEntries).catch((e) => console.warn('アバターの保管に失敗しました', e));
      }
    }

    document.getElementById('avatar-file-input').addEventListener('change', (e) => {
      handleAvatarFiles(e.target.files);
      e.target.value = '';
    });
    document.getElementById('avatar-folder-input').addEventListener('change', (e) => {
      handleAvatarFiles(e.target.files);
      e.target.value = '';
    });

    // ドラッグ＆ドロップ
    const dropOverlay = document.getElementById('drop-overlay');
    let dragCounter = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        dropOverlay.classList.add('hidden');
      }
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      dropOverlay.classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files) {
        handleAvatarFiles(e.dataTransfer.files);
      }
    });

    // ==========================================
    // 6. 移動・視点操作（1人称・2人称・3人称）
    // ==========================================
    let viewMode = 3; // 1: 1人称, 2: 2人称, 3: 3人称
    let camYaw = Math.PI; // 部屋の奥(-Z)を見る初期向き
    let camPitch = 0.08;
    let camDist = 2.45;

    const viewBtns = document.querySelectorAll('.view-btn');
    function setViewMode(mode) {
      if (mode !== 1) zoomFovScale = 1;
      BASE_VFOV = VIEW_VFOV[mode];
      updateCameraFov();
      // 2人称へ切り替えたときは、アバターの正面から見る位置で始める
      if (mode === 2 && viewMode !== 2) camYaw = playerGroup.rotation.y;
      if (mode !== 2 && viewMode === 2) camYaw = playerGroup.rotation.y;
      viewMode = mode;
      viewBtns.forEach((btn) => {
        const active = Number(btn.dataset.view) === mode;
        btn.className = active
          ? 'view-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white shadow transition'
          : 'view-btn px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white transition';
      });
      // 1人称時は自分の頭部が視界を遮らないよう非表示
      if (currentAvatarRoot) {
        currentAvatarRoot.visible = mode !== 1;
      }
    }
    viewBtns.forEach((btn) => {
      btn.addEventListener('click', () => setViewMode(Number(btn.dataset.view)));
    });

    // 操作ガイドトグル
    const helpCard = document.getElementById('help-card');
    document.getElementById('btn-toggle-help').addEventListener('click', () => {
      helpCard.classList.toggle('hidden');
    });

    // キーボード入力
    const keys = {};
    window.addEventListener('keydown', (e) => {
      keys[e.code] = true;
      if (e.code === 'Digit1') setViewMode(1);
      if (e.code === 'Digit2') setViewMode(2);
      if (e.code === 'Digit3') setViewMode(3);
      if (e.code === 'KeyV') setViewMode((viewMode % 3) + 1);
      if (e.code === 'KeyH') helpCard.classList.toggle('hidden');
    });
    window.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });

    // マウスドラッグ＆ポインターロック視点操作
    let isDraggingLook = false;
    let lastPointerX = 0;
    let lastPointerY = 0;

    let pointerDownX = 0;
    let pointerDownY = 0;
    renderer.domElement.addEventListener('pointerdown', (e) => {
      isDraggingLook = true;
      lastPointerX = pointerDownX = e.clientX;
      lastPointerY = pointerDownY = e.clientY;
    });

    // マウス操作モード: 画面をクリック（ドラッグせずに離す）するとカーソルを隠して視点を動かせる。
    // ESC キーで解除される（ブラウザ標準の動作）
    const mouseLookHint = document.createElement('div');
    mouseLookHint.textContent = 'マウス操作中　ESC で解除';
    mouseLookHint.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:30;background:rgba(15,23,42,.8);color:#f1f5f9;font:600 12px/1 system-ui,sans-serif;padding:8px 12px;border-radius:999px;pointer-events:none;display:none;';
    document.body.appendChild(mouseLookHint);
    const crosshair = document.createElement('div');
    crosshair.style.cssText = 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.4);z-index:30;pointer-events:none;display:none;';
    document.body.appendChild(crosshair);
    // デバッグ: Alt を押しながらアバターをクリックすると、その位置に描かれている材質をログに出す
    const debugRaycaster = new THREE.Raycaster();
    function debugPickAvatar(e) {
      if (!currentAvatarRoot) return;
      const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      debugRaycaster.setFromCamera(ndc, camera);
      const hits = debugRaycaster.intersectObject(currentAvatarRoot, true).filter((h) => h.object.visible);
      const list = hits.slice(0, 4).map((h) => {
        const mats = Array.isArray(h.object.material) ? h.object.material : [h.object.material];
        const m = h.face && Array.isArray(h.object.material) ? mats[h.face.materialIndex] : mats[0];
        return `${h.object.userData.isBrowOverlay ? '[透け眉] ' : ''}${h.object.name} / ${m ? m.name : '?'} (${m && m.transparent ? '半透明' : m && m.alphaTest ? '切り抜き' : '不透明'}${m && m.map ? '' : ', 画像なし'}) uv=${h.uv ? h.uv.x.toFixed(3) + ',' + h.uv.y.toFixed(3) : '-'}`;
      });
      debugLog('pick', { hits: list.length ? list : ['（アバターに当たりませんでした）'] });
      showToast(list[0] || 'アバターに当たりませんでした');
    }
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (DEBUG && e.altKey) {
        debugPickAvatar(e);
        return;
      }
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) return;
      if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
        const req = renderer.domElement.requestPointerLock();
        if (req && req.catch) req.catch(() => {});
      }
    });
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === renderer.domElement;
      mouseLookHint.style.display = locked ? 'block' : 'none';
      crosshair.style.display = locked && viewMode === 1 ? 'block' : 'none';
      isDraggingLook = false;
      // ロック直後ははっきり表示し、3秒後に薄くする
      if (locked) {
        mouseLookHint.style.opacity = '1';
        setTimeout(() => { mouseLookHint.style.opacity = '0.45'; }, 3000);
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === renderer.domElement) {
        camYaw -= e.movementX * 0.003;
        camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.003, -1.15, 1.25);
        return;
      }
      if (!isDraggingLook) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      camYaw -= dx * 0.0055;
      camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0055, -1.15, 1.25);
    });
    window.addEventListener('pointerup', () => {
      isDraggingLook = false;
    });
    // ズーム: 2・3人称はカメラ距離（ドリー）、1人称は視野角で拡大する
    const CAM_DIST_MIN = 0.35;
    const CAM_DIST_MAX = 4.2;
    function applyZoom(factor) {
      if (viewMode === 1) {
        zoomFovScale = THREE.MathUtils.clamp(zoomFovScale * factor, 0.3, 1);
        updateCameraFov();
      } else {
        camDist = THREE.MathUtils.clamp(camDist * factor, CAM_DIST_MIN, CAM_DIST_MAX);
      }
    }
    renderer.domElement.addEventListener('wheel', (e) => {
      applyZoom(Math.exp(e.deltaY * 0.0012));
    }, { passive: true });
    // 2本指ピンチでズーム
    let pinchStartDist = 0;
    renderer.domElement.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        pinchStartDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        isDraggingLook = false;
      }
    }, { passive: true });
    renderer.domElement.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || pinchStartDist <= 0) return;
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      applyZoom(pinchStartDist / d);
      pinchStartDist = d;
      isDraggingLook = false;
    }, { passive: true });
    renderer.domElement.addEventListener('touchend', () => {
      pinchStartDist = 0;
    }, { passive: true });

    // バーチャルスティック（スマホ・タブレット用）
    const joyBase = document.getElementById('joystick-base');
    const joyKnob = document.getElementById('joystick-knob');
    let joyVec = { x: 0, y: 0 };
    let joyTouchId = null;

    function updateJoystick(clientX, clientY) {
      const rect = joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.36;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      joyVec.x = dx / maxR;
      joyVec.y = dy / maxR;
    }

    joyBase.addEventListener('touchstart', (e) => {
      e.stopPropagation();
      const t = e.changedTouches[0];
      joyTouchId = t.identifier;
      updateJoystick(t.clientX, t.clientY);
    }, { passive: true });

    joyBase.addEventListener('touchmove', (e) => {
      e.stopPropagation();
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          updateJoystick(t.clientX, t.clientY);
        }
      }
    }, { passive: true });

    const resetJoystick = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          joyTouchId = null;
          joyVec = { x: 0, y: 0 };
          joyKnob.style.transform = 'translate(0px, 0px)';
        }
      }
    };
    joyBase.addEventListener('touchend', resetJoystick);
    joyBase.addEventListener('touchcancel', resetJoystick);

    // 簡易当たり判定ボックス（壁＆大型什器）
    const colliders = [
      // 左壁沿いデスク・サーバーラック
      { minX: -1.9, maxX: -1.05, minZ: 1.5, maxZ: 3.0 },   // 入口側PCデスク
      { minX: -1.9, maxX: -1.05, minZ: -0.9, maxZ: 1.0 },  // 奥側PCデスク
      { minX: -1.80, maxX: -1.16, minZ: 1.29, maxZ: 1.54 }, // 低いネットワーク機器テーブル
      { minX: -1.9, maxX: -1.20, minZ: -2.25, maxZ: -1.25 }, // サーバーラック
      // 右壁沿いテーブル・冷蔵庫・ラック・本棚
      { minX: 1.12, maxX: 1.9, minZ: 1.65, maxZ: 3.25 },   // 白テーブル
      { minX: 1.22, maxX: 1.9, minZ: 0.25, maxZ: 0.85 },   // 冷蔵庫
      { minX: 1.25, maxX: 1.9, minZ: -2.6, maxZ: -0.4 },   // 機材ラック＋本棚

    ];
    // 家具自体は縮めず、部屋と同じ量だけ当たり判定を奥行き方向へ移動
    colliders.forEach((c) => {
      c.minZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
      c.maxZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
    });

    function resolveCollisions(pos) {
      const r = 0.26;
      pos.x = THREE.MathUtils.clamp(pos.x, -halfW + r, halfW - r);
      pos.z = THREE.MathUtils.clamp(pos.z, worldMinZ + r, worldMaxZ - r);
      for (const c of colliders) {
        if (pos.x + r > c.minX && pos.x - r < c.maxX && pos.z + r > c.minZ && pos.z - r < c.maxZ) {
          const penLeft = (pos.x + r) - c.minX;
          const penRight = c.maxX - (pos.x - r);
          const penTop = (pos.z + r) - c.minZ;
          const penBottom = c.maxZ - (pos.z - r);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) pos.x = c.minX - r;
          else if (minPen === penRight) pos.x = c.maxX + r;
          else if (minPen === penTop) pos.z = c.minZ - r;
          else pos.z = c.maxZ + r;
        }
      }
    }

    // リサイズ対応
    window.addEventListener('resize', () => {
      updateCameraFov();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // ==========================================
    // 7. メインアニメーションループ
    // ==========================================
    const clock = new THREE.Clock();
    const tmpForward = new THREE.Vector3();
    const tmpRight = new THREE.Vector3();
    const tmpMove = new THREE.Vector3();
    const tmpHeadPos = new THREE.Vector3();
    const tmpCamPos = new THREE.Vector3();
    const tmpSwingQuat = new THREE.Quaternion();
    const AXIS_X = new THREE.Vector3(1, 0, 0);
    let walkCycle = 0;
    // 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
    function fovDistanceScale() {
      const half = (deg) => Math.tan(THREE.MathUtils.degToRad(deg / 2));
      return half(REFERENCE_VFOV) / half(BASE_VFOV);
    }
    let walkBlend = 0;

    // ==========================================
    // 歩行・着座ポーズ
    // 角度は歩行の関節角度の文献値を目安にしている
    // （股関節: 屈曲約30°・伸展約10°、膝: 遊脚期に最大約60°、腕振り: 約±15°）
    // ==========================================
    const DEG = Math.PI / 180;
    function setJoint(entry, angle) {
      if (!entry) return;
      tmpSwingQuat.setFromAxisAngle(entry.axis, angle);
      entry.bone.quaternion.copy(entry.baseQuat).premultiply(tmpSwingQuat);
    }
    // 屈曲（前へ振る）を正とする。体の +X 軸まわりでは前方が負の回転になる
    function applyBodyPose(phase, walkAmt, sitAmt) {
      const rig = riggedBones || (!currentVrm ? defaultAvatarParts : null);
      if (!rig) return;
      const legPhase = (p) => {
        const hip = (10 + 18 * Math.sin(p)) * DEG; // -8°〜+28°
        // 脚が前へ振り出される区間（遊脚期）で膝を大きく曲げる
        const swingPhase = Math.max(0, Math.cos(p - 0.4));
        const knee = (6 + 52 * swingPhase * swingPhase) * DEG;
        return { hip, knee };
      };
      const l = legPhase(phase);
      const r = legPhase(phase + Math.PI);
      // 腕は同じ側の脚と逆位相で前後に振る
      const armL = -14 * DEG * Math.sin(phase);
      const armR = -armL;

      const mix = (walk, sit) => THREE.MathUtils.lerp(walk * walkAmt, sit, sitAmt);
      setJoint(rig.leftUpperLeg, -mix(l.hip, 88 * DEG));
      setJoint(rig.rightUpperLeg, -mix(r.hip, 88 * DEG));
      setJoint(rig.leftLowerLeg, mix(l.knee, 90 * DEG));
      setJoint(rig.rightLowerLeg, mix(r.knee, 90 * DEG));
      setJoint(rig.leftUpperArm, -mix(armL, 22 * DEG));
      setJoint(rig.rightUpperArm, -mix(armR, 22 * DEG));
      // 肘は歩行中も軽く曲げ、座ると手を膝に置く程度に曲げる
      setJoint(rig.leftLowerArm, -mix(12 * DEG + Math.max(0, armL) * 0.8, 45 * DEG) - 6 * DEG * (1 - walkAmt) * (1 - sitAmt));
      setJoint(rig.rightLowerArm, -mix(12 * DEG + Math.max(0, armR) * 0.8, 45 * DEG) - 6 * DEG * (1 - walkAmt) * (1 - sitAmt));

      // 両脚支持期で低く、片脚支持期で高くなる上下動（約1.5 cm）
      if (currentAvatarRoot) {
        currentAvatarRoot.position.y = -0.015 * walkAmt * (1 - sitAmt) * Math.abs(Math.cos(phase));
      }
    }

    const sitState = { active: false, seat: null, blend: 0, from: new THREE.Vector3(), fromYaw: 0, to: new THREE.Vector3() };
    const SIT_RANGE = 0.9;
    const btnSit = document.getElementById('btn-sit');
    const btnSitSub = document.getElementById('btn-sit-sub');

    function nearestSeat() {
      let best = null;
      let bestD = SIT_RANGE;
      for (const seat of seats) {
        const d = Math.hypot(seat.x - playerGroup.position.x, seat.z + ROOM_Z_OFFSET - playerGroup.position.z);
        if (d < bestD) {
          bestD = d;
          best = seat;
        }
      }
      return best;
    }
    function currentHipY() {
      const rig = riggedBones || defaultAvatarParts;
      return rig && rig.hipY ? rig.hipY : avatarHeight * 0.5;
    }
    function sitDown(seat) {
      sitState.active = true;
      sitState.seat = seat;
      sitState.from.copy(playerGroup.position);
      sitState.fromYaw = playerGroup.rotation.y;
      // 股関節を座面中心より少し背もたれ寄りに置き、太ももの厚み分だけ浮かせる
      const back = 0.05;
      sitState.to.set(
        seat.x - Math.sin(seat.faceYaw) * back,
        seat.seatY + 0.07 - currentHipY(),
        seat.z + ROOM_Z_OFFSET - Math.cos(seat.faceYaw) * back
      );
    }
    function standUp() {
      if (!sitState.active) return;
      const seat = sitState.seat;
      sitState.active = false;
      // 椅子の前へ立ち上がる
      sitState.from.copy(playerGroup.position);
      sitState.to.set(
        seat.x + Math.sin(seat.faceYaw) * 0.45,
        0,
        seat.z + ROOM_Z_OFFSET + Math.cos(seat.faceYaw) * 0.45
      );
      resolveCollisions(sitState.to);
    }
    // ==========================================
    // インタラクト（[E]: 調べる・拾う・座る・モニター、[C]: 座る/立つ）
    // ==========================================
    let uiModal = false; // モニター・写真モード表示中
    const toWorldZ = (localZ) => localZ + FURNITURE_SHIFT_Z + ROOM_Z_OFFSET;

    // 調べられる物（座標は部屋のローカル座標で、家具と同じだけ奥へずらす）
    const inspectables = [
      { x: 1.62, z: -2.15, title: '本棚', text: 'PC パーツの外箱や技術書が並ぶ本棚です。部員が持ち寄った本は自由に読めます。' },
      { x: -1.42, z: 3.45, title: 'ホワイトボード', text: '活動予定やアイデアを書き出すホワイトボードです。' },
      { x: -1.48, z: 1.41, title: 'ネットワーク機器', text: '部室のネットワークをまとめるルーターとスイッチングハブです。ランプが点滅していれば正常に動いています。' },
      { x: 1.56, z: 0.55, title: '冷蔵庫と電子レンジ', text: '飲み物を冷やしておく冷蔵庫です。上には電子レンジと電気ケトルがあります。' },
      { x: 1.58, z: -0.95, title: '機材ラック', text: '古いモニターや AV 機器を置いているメタルラックです。足元には緑のコンテナがあります。' },
      { x: -1.55, z: -1.75, title: 'サーバーラック', text: '部のサーバーを収めたラックです。前面のランプで稼働状況が分かります。' },
      { x: 1.52, z: 2.45, title: '作業テーブル', text: 'ノートPCと LAN ケーブルの束が置かれた作業テーブルです。' },
      { x: -1.62, z: -2.52, title: '扇風機', text: '夏場に活躍する扇風機です。' },
      { x: -1.55, z: 4.55, title: '引き出し棚', text: '色分けされた引き出しに、ネジやケーブルなどの小物を分けてしまっています。' }
    ].map((it) => ({ ...it, wz: toWorldZ(it.z) }));

    // 隠しアイテム（y は置く高さ）
    const COLLECTIBLES = [
      { id: 'usb', name: 'USBメモリ', x: 1.42, y: 0.76, z: 2.0, color: 0x2563eb, size: [0.07, 0.02, 0.025] },
      { id: 'resistor', name: '抵抗器', x: -1.30, y: 0.52, z: 1.33, color: 0xd6a35c, size: [0.06, 0.018, 0.018] },
      { id: 'sticker', name: '部のステッカー', x: 1.40, y: 1.25, z: 0.32, color: 0xf43f5e, size: [0.08, 0.008, 0.08] },
      { id: 'raspi', name: 'シングルボードPC', x: 1.42, y: 0.59, z: -1.32, color: 0x16a34a, size: [0.09, 0.02, 0.06] },
      { id: 'cat', name: '猫のフィギュア', x: 1.50, y: 1.53, z: -2.36, color: 0xf8fafc, size: [0.06, 0.08, 0.06] },
      { id: 'battery', name: '乾電池', x: -1.38, y: 0.03, z: -2.72, color: 0xeab308, size: [0.02, 0.05, 0.02] },
      { id: 'iron', name: 'はんだごて', x: -1.20, y: 0.76, z: 0.78, color: 0xef4444, size: [0.16, 0.02, 0.02] },
      { id: 'cable', name: 'LANケーブル', x: -1.15, y: 0.03, z: 4.05, color: 0x22d3ee, size: [0.12, 0.02, 0.12] }
    ];
    const COLLECT_KEY = 'clubroom-walkthrough:collected';
    let collected = new Set();
    try {
      collected = new Set(JSON.parse(localStorage.getItem(COLLECT_KEY) || '[]'));
    } catch (e) {}
    const saveCollected = () => {
      try { localStorage.setItem(COLLECT_KEY, JSON.stringify([...collected])); } catch (e) {}
    };
    // アイテムは浮いて回るため、行列を固定した部屋とは別のグループに置く
    const collectibleGroup = new THREE.Group();
    scene.add(collectibleGroup);
    const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xfff7cc, transparent: true, opacity: 0.55, depthWrite: false });
    const sparkleGeo = new THREE.OctahedronGeometry(0.03);
    COLLECTIBLES.forEach((c) => {
      const g = new THREE.Group();
      g.position.set(c.x, c.y + 0.04, toWorldZ(c.z));
      const body = new THREE.Mesh(new THREE.BoxGeometry(...c.size), new THREE.MeshLambertMaterial({ color: c.color, emissive: c.color, emissiveIntensity: 0.35 }));
      const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
      sparkle.position.y = 0.1;
      g.add(body, sparkle);
      g.visible = !collected.has(c.id);
      collectibleGroup.add(g);
      c.group = g;
      c.baseY = g.position.y;
      c.wz = g.position.z;
    });
    function updateCollectibles(t) {
      COLLECTIBLES.forEach((c, i) => {
        if (!c.group.visible) return;
        c.group.rotation.y = t * 1.6 + i;
        c.group.position.y = c.baseY + Math.sin(t * 2.4 + i) * 0.015;
      });
    }

    // 収集数の表示
    const itemHud = document.createElement('div');
    itemHud.style.cssText = 'position:fixed;bottom:150px;left:16px;z-index:20;padding:6px 10px;border-radius:12px;background:rgba(18,22,30,.78);color:#f1f5f9;font:600 12px/1.2 system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);';
    itemHud.className = 'ui-hud';
    document.body.appendChild(itemHud);
    function refreshItemHud() {
      const done = collected.size >= COLLECTIBLES.length;
      itemHud.textContent = done ? `隠しアイテム ${collected.size}/${COLLECTIBLES.length} コンプリート！` : `隠しアイテム ${collected.size}/${COLLECTIBLES.length}`;
      itemHud.style.color = done ? '#fde047' : '#f1f5f9';
    }
    refreshItemHud();
    function collectItem(c) {
      collected.add(c.id);
      saveCollected();
      c.group.visible = false;
      refreshItemHud();
      if (collected.size >= COLLECTIBLES.length) {
        showToast(`${c.name}を見つけました。隠しアイテムをすべて集めました！`, 5000);
      } else {
        showToast(`${c.name}を見つけました（${collected.size}/${COLLECTIBLES.length}）`);
      }
    }

    // 調べたときの説明カード
    const inspectCard = document.createElement('div');
    inspectCard.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:30;width:min(420px,calc(100vw - 32px));padding:12px 14px;border-radius:14px;background:rgba(15,23,42,.92);color:#e2e8f0;font:13px/1.6 system-ui,sans-serif;display:none;border:1px solid rgba(255,255,255,.14);';
    document.body.appendChild(inspectCard);
    let inspecting = null;
    function showInspect(it) {
      inspecting = it;
      inspectCard.innerHTML = '';
      const h = document.createElement('div');
      h.style.cssText = 'font-weight:700;color:#fff;margin-bottom:4px;';
      h.textContent = it.title;
      const b = document.createElement('div');
      b.textContent = it.text;
      inspectCard.append(h, b);
      inspectCard.style.display = 'block';
    }
    function hideInspect() {
      inspecting = null;
      inspectCard.style.display = 'none';
    }

    // 近くで実行できる操作を1つ選ぶ（近いものを優先し、アイテムは少し優先する）
    const ACTION_RANGE = 1.0;
    function findAction() {
      const px = playerGroup.position.x;
      const pz = playerGroup.position.z;
      if (sitState.active) {
        return sitState.seat.hasMonitor ? { label: 'モニターを見る', run: openMonitor } : null;
      }
      let best = null;
      let bestD = ACTION_RANGE;
      const consider = (d, action) => {
        if (d < bestD) {
          bestD = d;
          best = action;
        }
      };
      COLLECTIBLES.forEach((c) => {
        if (!c.group.visible) return;
        consider(Math.hypot(c.x - px, c.wz - pz) - 0.3, { label: `拾う：${c.name}`, run: () => collectItem(c) });
      });
      seats.forEach((seat) => {
        consider(Math.hypot(seat.x - px, seat.z + ROOM_Z_OFFSET - pz) - 0.1, { label: `座る：${seat.label}`, run: () => sitDown(seat) });
      });
      inspectables.forEach((it) => {
        consider(Math.hypot(it.x - px, it.wz - pz) - 0.15, { label: `調べる：${it.title}`, run: () => (inspecting === it ? hideInspect() : showInspect(it)) });
      });
      return best;
    }
    let currentAction = null;
    let actionLabelShown = '';
    function updateInteraction() {
      currentAction = uiModal ? null : findAction();
      const label = currentAction ? `[E] ${currentAction.label}` : '';
      if (label !== actionLabelShown) {
        actionLabelShown = label;
        btnSit.textContent = label;
        btnSit.classList.toggle('hidden', !label);
      }
      // 座っている間は「立つ」も出す
      const showStand = sitState.active && !uiModal;
      if (btnSitSub.classList.contains('hidden') === showStand) btnSitSub.classList.toggle('hidden', !showStand);
      // 離れたら説明カードを閉じる
      if (inspecting && Math.hypot(inspecting.x - playerGroup.position.x, inspecting.wz - playerGroup.position.z) > 1.6) hideInspect();
    }
    function runAction() {
      if (uiModal) return;
      if (currentAction) currentAction.run();
    }
    function toggleSitKey() {
      if (uiModal) return;
      if (sitState.active) {
        standUp();
        return;
      }
      const seat = nearestSeat();
      if (seat) sitDown(seat);
      else showToast('近くに椅子がありません');
    }
    btnSit.addEventListener('click', runAction);
    btnSitSub.addEventListener('click', () => { if (sitState.active) standUp(); });
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyE') runAction();
      if (e.code === 'KeyC') toggleSitKey();
      if (e.code === 'KeyP') togglePhotoMode();
      if (e.code === 'KeyB') {
        browOverlayEnabled = !browOverlayEnabled;
        showToast(browOverlayEnabled ? '透け眉: オン' : '透け眉: オフ');
      }
      if (e.code === 'Escape') {
        if (monitorOpen && monitorFullscreen) setMonitorFullscreen(false);
        else if (monitorOpen) closeMonitor();
        else if (photoMode) togglePhotoMode();
        else hideInspect();
      }
    });

    // ==========================================
    // モニター（座った状態で [E]）
    // 3D のモニター画面の位置にブラウザの画面要素を重ね（CSS3DRenderer）、カメラを画面の正面へ寄せる
    // ==========================================
    const SITE_URL = 'https://osu-denken.net/';
    const SCREEN_PX_W = 1280; // 画面要素の解像度（横）。3D の画面幅に合わせて縮小して重ねる
    let monitorOpen = false;
    // 画面の中身を入れる枠。カメラが画面の正面に来るため、3D の画面の4隅を画面座標へ変換した
    // 長方形にそのまま重ねる（3D 変形を使わないので、クリックや入力が通常のページと同じく効く）
    const screenFrame = document.createElement('div');
    screenFrame.style.cssText = 'position:fixed;left:0;top:0;z-index:6;transform-origin:0 0;display:none;box-shadow:0 0 0 1px rgba(0,0,0,.4);';
    document.body.appendChild(screenFrame);

    // 画面の中身（サイト・コード・デスクトップ）
    const screenEl = document.createElement('div');
    screenEl.style.cssText = `width:${SCREEN_PX_W}px;background:#fff;overflow:hidden;pointer-events:auto;font:16px/1.5 system-ui,sans-serif;`;
    screenEl.innerHTML = `
      <div data-pane="site" style="width:100%;height:100%;display:flex;flex-direction:column;background:#e2e8f0;">
        <div data-browser-tabs style="display:flex;gap:4px;align-items:flex-end;padding:8px 8px 0;background:#cbd5e1;font-size:18px;"></div>
        <form data-browser-address style="display:flex;gap:8px;padding:8px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
          <button type="button" data-browser-reload title="再読み込み" aria-label="再読み込み" style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:999px;color:#334155;" onmouseenter="this.style.background='#e2e8f0'" onmouseleave="this.style.background='transparent'"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg></button>
          <input name="url" style="flex:1;padding:6px 12px;border-radius:999px;border:1px solid #cbd5e1;font-size:18px;user-select:text;-webkit-user-select:text;" />
        </form>
        <div data-browser-views style="flex:1;position:relative;background:#fff;"></div>
      </div>
      <pre data-pane="code" style="width:100%;height:100%;margin:0;padding:28px;background:#0b1220;color:#cbd5e1;font:22px/1.6 ui-monospace,Consolas,monospace;display:none;box-sizing:border-box;"></pre>
      <div data-pane="desktop" style="width:100%;height:100%;display:none;align-items:center;justify-content:center;flex-direction:column;background:linear-gradient(135deg,#e0e7ff,#f8fafc);color:#1e3a8a;">
        <div style="font-size:44px;font-weight:700;color:#475569;">大阪産業大学</div>
        <div style="font-size:84px;font-weight:800;">電子計算研究部</div>
      </div>`;
    screenEl.querySelector('[data-pane="code"]').textContent = [
      '// 部室ウォークスルーのメインループ（抜粋）',
      'function animate() {',
      '  requestAnimationFrame(animate);',
      '  const dt = Math.min(clock.getDelta(), 0.05);',
      '  updatePlayer(dt);',
      '  updateCamera(dt);',
      '  renderer.render(scene, camera);',
      '}'
    ].join(String.fromCharCode(10));
    screenFrame.appendChild(screenEl);

    // 画面の下に出す操作バー（通常の UI として表示）
    const monitorBar = document.createElement('div');
    monitorBar.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:40;display:none;gap:6px;align-items:center;padding:6px;border-radius:14px;background:rgba(15,23,42,.85);border:1px solid rgba(255,255,255,.14);font:600 12px system-ui,sans-serif;';
    monitorBar.innerHTML = `
      <button data-tab="site">部のサイト</button>
      <button data-tab="code">コード</button>
      <button data-tab="desktop">デスクトップ</button>
      <button data-newtab>モニター内で新しいタブ</button>
      <button data-fullscreen>全画面</button>
      <button data-close>戻る [ESC]</button>`;
    monitorBar.querySelectorAll('button').forEach((b) => {
      b.style.cssText = 'background:#334155;color:#f1f5f9;border-radius:9px;padding:6px 12px;';
    });
    document.body.appendChild(monitorBar);
    ['pointerdown', 'wheel', 'touchstart'].forEach((ev) => {
      monitorBar.addEventListener(ev, (e) => e.stopPropagation());
      screenEl.addEventListener(ev, (e) => e.stopPropagation());
    });
    function setMonitorTab(tab) {
      screenEl.querySelectorAll('[data-pane]').forEach((el) => {
        // サイトとデスクトップは縦並び（flex）の枠なので、block にすると中身の高さが0になる
        el.style.display = el.dataset.pane === tab ? (tab === 'code' ? 'block' : 'flex') : 'none';
      });
      monitorBar.querySelectorAll('[data-tab]').forEach((b) => {
        b.style.background = b.dataset.tab === tab ? '#2563eb' : '#334155';
      });
      // サイトは表示したときに初めて読み込む
      if (tab === 'site' && browserTabs.length === 0) openBrowserTab(SITE_URL);
    }

    // ------------------------------------------
    // モニター内の小さなブラウザ（タブ・アドレス欄）
    // ------------------------------------------
    const browserTabsEl = screenEl.querySelector('[data-browser-tabs]');
    const browserViewsEl = screenEl.querySelector('[data-browser-views]');
    const addressForm = screenEl.querySelector('[data-browser-address]');
    const browserTabs = []; // { frame, url, title }
    let activeBrowserTab = null;
    function normalizeUrl(text) {
      const t = text.trim();
      if (!t) return null;
      if (/^https?:\/\//i.test(t)) return t;
      return `https://${t}`;
    }
    function renderBrowserTabs() {
      browserTabsEl.innerHTML = '';
      browserTabs.forEach((tab) => {
        const el = document.createElement('div');
        const active = tab === activeBrowserTab;
        el.style.cssText = `display:flex;align-items:center;gap:8px;max-width:260px;padding:6px 10px;border-radius:10px 10px 0 0;cursor:pointer;background:${active ? '#f8fafc' : '#e2e8f0'};color:#1e293b;`;
        const label = document.createElement('span');
        label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        label.textContent = tab.title || tab.url;
        const close = document.createElement('span');
        close.textContent = '×';
        close.style.cssText = 'padding:0 4px;color:#64748b;';
        close.addEventListener('click', (e) => { e.stopPropagation(); closeBrowserTab(tab); });
        el.append(label, close);
        el.addEventListener('click', () => activateBrowserTab(tab));
        browserTabsEl.appendChild(el);
      });
      const plus = document.createElement('div');
      plus.textContent = '＋';
      plus.title = '新しいタブ';
      plus.style.cssText = 'padding:6px 12px;cursor:pointer;color:#334155;';
      plus.addEventListener('click', () => openBrowserTab(SITE_URL));
      browserTabsEl.appendChild(plus);
    }
    function activateBrowserTab(tab) {
      activeBrowserTab = tab;
      browserTabs.forEach((t) => { t.frame.style.display = t === tab ? 'block' : 'none'; });
      addressForm.url.value = tab ? tab.url : '';
      renderBrowserTabs();
    }
    // 同じドメインのページなら、別タブで開くリンクと window.open をモニター内のタブへ振り向ける。
    // 別ドメインのページはブラウザの制限で中身に触れられないため、そのまま（別タブで開く）
    function hookFrame(tab) {
      try {
        const win = tab.frame.contentWindow;
        const doc = tab.frame.contentDocument;
        if (!win || !doc) return;
        tab.url = win.location.href;
        tab.title = doc.title || tab.url;
        win.open = (url) => { if (url) openBrowserTab(new URL(url, win.location.href).href); return null; };
        doc.addEventListener('click', (e) => {
          const a = e.target.closest && e.target.closest('a[href]');
          if (a && (a.target === '_blank' || e.ctrlKey || e.metaKey || e.button === 1)) {
            e.preventDefault();
            openBrowserTab(a.href);
          }
        }, true);
      } catch (e) {
        // 別ドメイン
      }
      if (tab === activeBrowserTab) addressForm.url.value = tab.url;
      renderBrowserTabs();
    }
    function openBrowserTab(url) {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;display:none;background:#fff;';
      frame.setAttribute('referrerpolicy', 'no-referrer');
      // サイト内の動画などが使う全画面表示を許可する
      frame.setAttribute('allow', 'fullscreen');
      frame.setAttribute('allowfullscreen', '');
      // ブラウザゲームがマウスを固定（ポインターロック）できるよう許可する
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-pointer-lock');
      const tab = { frame, url, title: '' };
      frame.addEventListener('load', () => hookFrame(tab));
      frame.src = url;
      browserViewsEl.appendChild(frame);
      browserTabs.push(tab);
      activateBrowserTab(tab);
    }
    function closeBrowserTab(tab) {
      const i = browserTabs.indexOf(tab);
      if (i < 0) return;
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
      } catch (err) {}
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
      activeBrowserTab.frame.src = url;
      renderBrowserTabs();
    });
    screenEl.querySelector('[data-browser-reload]').addEventListener('click', () => {
      if (activeBrowserTab) activeBrowserTab.frame.src = activeBrowserTab.frame.src;
    });
    // アドレス欄の入力中は、部屋の操作キー（WASD・E など）を反応させない
    screenEl.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    screenEl.addEventListener('keyup', (e) => e.stopPropagation());
    monitorBar.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setMonitorTab(b.dataset.tab)));
    monitorBar.querySelector('[data-close]').addEventListener('click', () => closeMonitor());
    // 全画面: タブとアドレス欄を隠し、ページをモニター画面いっぱいに表示する
    let monitorFullscreen = false;
    const fullscreenBtn = monitorBar.querySelector('[data-fullscreen]');
    function setMonitorFullscreen(on) {
      monitorFullscreen = on;
      fullscreenBtn.textContent = on ? '全画面を終了' : '全画面';
      fullscreenBtn.style.background = on ? '#2563eb' : '#334155';
      browserTabsEl.style.display = on ? 'none' : 'flex';
      addressForm.style.display = on ? 'none' : 'flex';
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
        showToast(canLockEsc
          ? '全画面中は入力がモニター内のページに入ります。ESC を長押しすると戻ります'
          : '全画面中は入力がモニター内のページに入ります。ESC で戻ります', 4500);
      } else {
        if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
        window.focus();
      }
    }
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && monitorFullscreen) setMonitorFullscreen(false);
    });
    fullscreenBtn.addEventListener('click', () => setMonitorFullscreen(!monitorFullscreen));
    monitorBar.querySelector('[data-newtab]').addEventListener('click', () => {
      setMonitorTab('site');
      openBrowserTab(SITE_URL);
    });

    // カメラの移動先（画面の正面）
    const monitorView = { screen: null, camPos: new THREE.Vector3(), target: new THREE.Vector3(), quat: new THREE.Quaternion(), size: [1, 1] };
    const tmpCorner = new THREE.Vector3();
    const tmpScreenQuat = new THREE.Quaternion();
    const tmpScreenNormal = new THREE.Vector3();
    function openMonitor() {
      if (!sitState.active) return;
      // 座っている椅子に一番近い画面を使う
      const seatPos = new THREE.Vector3(sitState.seat.x, 1, sitState.seat.z + ROOM_Z_OFFSET);
      let best = null;
      let bestD = Infinity;
      const wp = new THREE.Vector3();
      for (const scr of monitorScreens) {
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
      screenEl.style.height = `${Math.round(SCREEN_PX_W * sh / sw)}px`;
      monitorView.size = [sw, sh];
      monitorView.quat.copy(tmpScreenQuat);
      screenFrame.style.display = 'block';
      screenFrame.style.opacity = '0';
      // 画面の高さが視野の約8割になる距離まで寄る
      const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
      const distV = (sh / 2) / Math.tan(halfV) / 0.8;
      const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
      const distH = (sw / 2) / Math.tan(halfH) / 0.9;
      monitorView.camPos.copy(monitorView.target).addScaledVector(tmpScreenNormal, Math.max(distV, distH));
      monitorView.screen = best;
      monitorOpen = true;
      uiModal = true;
      monitorBar.style.display = 'flex';
      if (currentAvatarRoot) currentAvatarRoot.visible = false;
      hideInspect();
      setMonitorTab('site');
    }
    function closeMonitor() {
      if (monitorFullscreen) setMonitorFullscreen(false);
      monitorOpen = false;
      uiModal = photoMode;
      monitorBar.style.display = 'none';
      screenFrame.style.display = 'none';
      if (currentAvatarRoot) currentAvatarRoot.visible = viewMode !== 1;
    }
    // 開いている間は、カメラを画面の正面へ滑らかに寄せる
    function updateMonitorCamera(dt) {
      const k = 1 - Math.exp(-8 * dt);
      camera.position.lerp(monitorView.camPos, k);
      camera.lookAt(monitorView.target);
    }
    // 3D の画面の4隅を画面座標へ変換し、その外接長方形に中身を重ねる
    function placeScreenFrame() {
      const [sw, sh] = monitorView.size;
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        tmpCorner.set(cx * sw / 2, cy * sh / 2, 0).applyQuaternion(monitorView.quat).add(monitorView.target).project(camera);
        const x = (tmpCorner.x + 1) / 2 * window.innerWidth;
        const y = (1 - tmpCorner.y) / 2 * window.innerHeight;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      const scale = (maxX - minX) / SCREEN_PX_W;
      screenFrame.style.transform = `translate(${minX}px, ${minY}px) scale(${scale}, ${(maxY - minY) / (SCREEN_PX_W * sh / sw)})`;
      // カメラが寄り切ってから表示する（移動中は 3D の画面と形がずれるため）
      const settled = camera.position.distanceTo(monitorView.camPos) < 0.01;
      screenFrame.style.opacity = settled ? '1' : '0';
      screenFrame.style.pointerEvents = settled ? 'auto' : 'none';
    }

    // ==========================================
    // 写真モード（[P]: UI を隠して撮影し、PNG で保存）
    // ==========================================
    let photoMode = false;
    const photoBar = document.createElement('div');
    photoBar.id = 'photo-bar';
    photoBar.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;display:none;gap:8px;';
    const mkPhotoBtn = (label, bg) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = `background:${bg};color:#fff;font:700 13px system-ui,sans-serif;padding:10px 18px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.35);`;
      return b;
    };
    const shutterBtn = mkPhotoBtn('撮影', '#2563eb');
    const photoExitBtn = mkPhotoBtn('終了（P）', 'rgba(15,23,42,.85)');
    photoBar.append(shutterBtn, photoExitBtn);
    document.body.appendChild(photoBar);
    ['pointerdown', 'touchstart'].forEach((ev) => photoBar.addEventListener(ev, (e) => e.stopPropagation()));
    function togglePhotoMode() {
      if (monitorOpen) return;
      photoMode = !photoMode;
      uiModal = photoMode;
      document.body.classList.toggle('photo-mode', photoMode);
      photoBar.style.display = photoMode ? 'flex' : 'none';
      if (photoMode) hideInspect();
    }
    function takePhoto() {
      // 描画直後に読み出せば preserveDrawingBuffer なしでも画像を取得できる
      renderer.render(scene, camera);
      renderer.domElement.toBlob((blob) => {
        if (!blob) return;
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `clubroom-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        showToast('写真を保存しました');
      }, 'image/png');
    }
    shutterBtn.addEventListener('click', takePhoto);
    photoExitBtn.addEventListener('click', togglePhotoMode);
    document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);

    function toggleSit() {
      if (sitState.active) {
        standUp();
      } else {
        const seat = nearestSeat();
        if (seat) sitDown(seat);
      }
    }

    function updateSitting(dt, wantsToMove) {
      if (sitState.active && wantsToMove && sitState.blend > 0.95) standUp();
      const target = sitState.active ? 1 : 0;
      const prev = sitState.blend;
      sitState.blend = THREE.MathUtils.damp(sitState.blend, target, 7, dt);
      if (Math.abs(sitState.blend - target) < 0.002) sitState.blend = target;
      if (prev !== sitState.blend || sitState.active) {
        // 座る/立つ動作中は、開始位置から目標位置へ補間する
        const t = sitState.active ? sitState.blend : 1 - sitState.blend;
        if (sitState.active || sitState.blend > 0) {
          playerGroup.position.lerpVectors(sitState.from, sitState.to, Math.min(1, t * 1.15));
        } else {
          playerGroup.position.copy(sitState.to);
        }
        if (sitState.active) {
          let diff = sitState.seat.faceYaw - playerGroup.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          playerGroup.rotation.y += diff * Math.min(1, dt * 10);
        }
      }
      updateInteraction();
    }

    // カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
    const CAM_OUTSIDE_MARGIN = 1.6;
    const roomCenterX = 0;
    const roomCenterZ = ROOM_Z_OFFSET;
    function updateWallCutaway(camPos) {
      wallSides.left.visible = camPos.x > -halfW;
      wallSides.right.visible = camPos.x < halfW;
      wallSides.front.visible = camPos.z < worldMaxZ;
      wallSides.back.visible = camPos.z > worldMinZ;
    }
    function clampCamera(camPos) {
      camPos.x = THREE.MathUtils.clamp(camPos.x, roomCenterX - halfW - CAM_OUTSIDE_MARGIN, roomCenterX + halfW + CAM_OUTSIDE_MARGIN);
      camPos.z = THREE.MathUtils.clamp(camPos.z, roomCenterZ - halfD - CAM_OUTSIDE_MARGIN, roomCenterZ + halfD + CAM_OUTSIDE_MARGIN);
    }

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);

      // 移動入力ベクトル算出
      let forwardInput = 0;
      let rightInput = 0;
      if (keys['KeyW'] || keys['ArrowUp']) forwardInput += 1;
      if (keys['KeyS'] || keys['ArrowDown']) forwardInput -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) rightInput += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) rightInput -= 1;

      if (Math.abs(joyVec.x) > 0.08 || Math.abs(joyVec.y) > 0.08) {
        forwardInput -= joyVec.y;
        rightInput += joyVec.x;
      }
      // モニターや写真モードの操作中は移動しない
      if (uiModal) {
        forwardInput = 0;
        rightInput = 0;
      }

      // 移動は画面基準。2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
      const viewSign = viewMode === 2 ? -1 : 1;
      tmpForward.set(Math.sin(camYaw) * viewSign, 0, Math.cos(camYaw) * viewSign);
      tmpRight.set(Math.cos(camYaw) * viewSign, 0, -Math.sin(camYaw) * viewSign);
      tmpMove.set(0, 0, 0)
        .addScaledVector(tmpForward, forwardInput)
        .addScaledVector(tmpRight, -rightInput);

      const moveLen = tmpMove.length();
      const isMoving = moveLen > 0.01;
      if (isMoving && !sitState.active) {
        tmpMove.divideScalar(Math.max(moveLen, 1));
        const speed = (keys['ShiftLeft'] ? 3.4 : 2.15) * Math.min(moveLen, 1);
        playerGroup.position.addScaledVector(tmpMove, speed * dt);
        resolveCollisions(playerGroup.position);

        // アバターの向きを移動方向へスムーズに回転（1人称時はカメラ向きに追従）
        const targetRot = viewMode === 1 ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
        let diff = targetRot - playerGroup.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        playerGroup.rotation.y += diff * Math.min(1, dt * 12);

        // 歩幅約1.4 m で1周期とし、移動速度に合わせて足を運ぶ
        walkCycle += dt * speed * (Math.PI * 2 / 1.4);
      } else if (viewMode === 1 && !sitState.active) {
        playerGroup.rotation.y = camYaw;
      }

      updateSitting(dt, isMoving);
      updateCollectibles(clock.elapsedTime);

      // 歩行の振り幅は急に0へ戻さず、滑らかに増減させる
      walkBlend = THREE.MathUtils.damp(walkBlend, isMoving ? 1 : 0, 10, dt);
      applyBodyPose(walkCycle, walkBlend, sitState.blend);

      if (currentVrm) {
        currentVrm.update(dt);
      }

      // カメラ位置更新（1人称・2人称・3人称）
      const eyeY = avatarHeight * 0.90;
      tmpHeadPos.set(playerGroup.position.x, playerGroup.position.y + eyeY, playerGroup.position.z);

      if (monitorOpen) {
        updateMonitorCamera(dt);
      } else if (viewMode === 1) {
        // 1人称：アバター目線から前を見る
        camera.position.copy(tmpHeadPos);
        camera.lookAt(
          tmpHeadPos.x + Math.sin(camYaw) * Math.cos(camPitch),
          tmpHeadPos.y - Math.sin(camPitch),
          tmpHeadPos.z + Math.cos(camYaw) * Math.cos(camPitch)
        );
      } else if (viewMode === 2) {
        // 2人称：アバターの正面側から顔・全身を見る
        // カメラ位置はアバターの向きではなく視点操作（camYaw）で決める。
        // アバターの向きに追従させると、歩いて向きが変わるたびにカメラが回り込んで操作が狂う
        const frontYaw = camYaw;
        const dist2 = Math.min(camDist, 1.8) * fovDistanceScale();
        // 寄るほど注視点を顔へ近づける
        const near2 = THREE.MathUtils.clamp((1.2 - camDist) / 0.85, 0, 1);
        tmpCamPos.set(
          tmpHeadPos.x + Math.sin(frontYaw) * dist2,
          THREE.MathUtils.clamp(tmpHeadPos.y + 0.12, 0.35, ROOM_H - 0.2),
          tmpHeadPos.z + Math.cos(frontYaw) * dist2
        );
        clampCamera(tmpCamPos);
        camera.position.copy(tmpCamPos);
        camera.lookAt(tmpHeadPos.x, playerGroup.position.y + avatarHeight * THREE.MathUtils.lerp(0.62, 0.9, near2), tmpHeadPos.z);
      } else {
        // 3人称：背後から追従（全身と部屋が見やすい高さに注視）
        const viewDist = camDist * fovDistanceScale();
        const horizDist = viewDist * Math.cos(camPitch);
        const vertOffset = viewDist * Math.sin(camPitch);
        // 寄るほど注視点を頭の高さへ近づける
        const near3 = THREE.MathUtils.clamp((1.2 - camDist) / 0.85, 0, 1);
        const targetY = playerGroup.position.y + avatarHeight * THREE.MathUtils.lerp(0.68, 0.9, near3);
        tmpCamPos.set(
          tmpHeadPos.x - Math.sin(camYaw) * horizDist,
          THREE.MathUtils.clamp(targetY + 0.25 * (1 - near3) + vertOffset, 0.2, ROOM_H - 0.22),
          tmpHeadPos.z - Math.cos(camYaw) * horizDist
        );
        clampCamera(tmpCamPos);
        camera.position.copy(tmpCamPos);
        camera.lookAt(playerGroup.position.x, targetY, playerGroup.position.z);
      }

      updateWallCutaway(camera.position);
      // 透け眉は顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）
      if (browOverlays.length > 0) {
        const toCamX = camera.position.x - playerGroup.position.x;
        const toCamZ = camera.position.z - playerGroup.position.z;
        const front = Math.sin(playerGroup.rotation.y) * toCamX + Math.cos(playerGroup.rotation.y) * toCamZ;
        const show = front > 0.15 && viewMode !== 1;
        for (const o of browOverlays) o.visible = show && browOverlayEnabled;
      }
      renderer.render(scene, camera);
      if (monitorOpen) placeScreenFrame();
    }

    // 部屋の什器は動かないため、行列の毎フレーム再計算を止める
    roomGroup.updateMatrixWorld(true);
    roomGroup.traverse((obj) => {
      obj.matrixAutoUpdate = false;
    });

    animate();
    restoreAvatarSession();
