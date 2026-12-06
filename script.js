    import * as THREE from 'three';
    import { initAvatarLoader, restoreAvatarSession, defaultAvatarParts, currentAvatarRoot, currentVrm, riggedBones, browOverlays, avatarHeight } from './avatar-loader.js';
    import { roomGroup, seats, monitorScreens, wallSides, ROOM_H, ROOM_Z_OFFSET, FURNITURE_SHIFT_Z, halfW, halfD, worldMinZ, worldMaxZ } from './room.js';

    // ==========================================
    // 1. 基本シーン・レンダラー・ライティング
    // ==========================================
    const container = document.getElementById('canvas-container');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe2e8f0);

    // 近距離まで寄っても欠けないよう near を小さくし、far は部屋の大きさに合わせて精度を確保する
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.02, 30);
    // 視点モード。値は index.html の視点ボタンの data-view と対応する
    const VIEW = { FIRST: 1, SECOND: 2, THIRD: 3 };
    // 視点ごとの垂直視野角。広角ほど顔の中央（鼻先）が大きく写り、輪郭が引き伸ばされる。
    // ポートレート撮影で好まれる中望遠（35mm判 85mm 前後 ≒ 垂直16°）に寄せるほど顔の歪みが減るが、
    // 狭い部室では引きが取れないため、顔を見る2人称は35°、追従する3人称は45°とし、
    // 視野角を狭めた分だけカメラを離して写る大きさを保つ。
    const VIEW_VFOV = { [VIEW.FIRST]: 60, [VIEW.SECOND]: 35, [VIEW.THIRD]: 45 };
    const REFERENCE_VFOV = 60; // camDist はこの視野角での距離として扱う
    let viewVfov = VIEW_VFOV[VIEW.THIRD]; // 現在の視点の垂直視野角
    // 縦長画面でも水平視野角がこの値を下回らないよう、垂直視野角を広げる（上限90°）
    const MIN_HFOV = 60;
    let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）
    function updateCameraFov() {
      const aspect = window.innerWidth / window.innerHeight;
      const vFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV / 2)) / aspect));
      const baseFov = Math.min(90, Math.max(viewVfov, vFromH));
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

    scene.add(roomGroup);

    // ==========================================
    // 2. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
    // ==========================================
    const playerGroup = new THREE.Group();
    playerGroup.position.set(0.0, 0, 3.0 + ROOM_Z_OFFSET);
    playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
    scene.add(playerGroup);

    let browOverlayEnabled = false; // 透け眉（前髪越しに眉毛を見せる）。既定はオフで、[B] で切り替える
    const toastBox = document.getElementById('toast-box');
    let toastTimer = null;
    function showToast(msg, duration = 3500) {
      toastBox.textContent = msg;
      toastBox.classList.remove('hidden');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastBox.classList.add('hidden'), duration);
    }

    initAvatarLoader({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast });

    // ==========================================
    // 3. 移動・視点操作（1人称・2人称・3人称）
    // ==========================================
    let viewMode = VIEW.THIRD;
    let camYaw = Math.PI; // 部屋の奥(-Z)を見る初期向き
    let camPitch = 0.08;
    let camDist = 2.45;

    const viewBtns = document.querySelectorAll('.view-btn');
    function setViewMode(mode) {
      if (mode !== VIEW.FIRST) zoomFovScale = 1;
      viewVfov = VIEW_VFOV[mode];
      updateCameraFov();
      // 2人称は正面から、ほかは背後から見るため、2人称への出入りではカメラの向きをアバターの向きに合わせ直す
      if ((mode === VIEW.SECOND) !== (viewMode === VIEW.SECOND)) camYaw = playerGroup.rotation.y;
      viewMode = mode;
      viewBtns.forEach((btn) => {
        const active = Number(btn.dataset.view) === mode;
        btn.className = active
          ? 'view-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white shadow transition'
          : 'view-btn px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white transition';
      });
      // 1人称時は自分の頭部が視界を遮らないよう非表示
      if (currentAvatarRoot) {
        currentAvatarRoot.visible = mode !== VIEW.FIRST;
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

    // 押下中のキー（移動入力用）。キーごとの操作は「キー操作」にまとめる
    const keys = {};
    window.addEventListener('keydown', (e) => {
      keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      keys[e.code] = false;
    });

    // マウスドラッグ＆ポインターロック視点操作
    const LOOK_SENSITIVITY_LOCKED = 0.003; // ポインターロック中（1 px あたりのラジアン）
    const LOOK_SENSITIVITY_DRAG = 0.0055; // ドラッグ・タッチ操作中
    const PITCH_MIN = -1.15; // 見上げる限度
    const PITCH_MAX = 1.25; // 見下ろす限度
    function rotateLook(dx, dy, sensitivity) {
      camYaw -= dx * sensitivity;
      camPitch = THREE.MathUtils.clamp(camPitch + dy * sensitivity, PITCH_MIN, PITCH_MAX);
    }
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
      const describeHit = (h) => {
        const obj = h.object;
        const m = Array.isArray(obj.material) ? (h.face ? obj.material[h.face.materialIndex] : obj.material[0]) : obj.material;
        const prefix = obj.userData.isBrowOverlay ? '[透け眉] ' : '';
        const mode = m && m.transparent ? '半透明' : (m && m.alphaTest ? '切り抜き' : '不透明');
        const noImage = m && m.map ? '' : ', 画像なし';
        const uv = h.uv ? `${h.uv.x.toFixed(3)},${h.uv.y.toFixed(3)}` : '-';
        return `${prefix}${obj.name} / ${m ? m.name : '?'} (${mode}${noImage}) uv=${uv}`;
      };
      const list = hits.slice(0, 4).map(describeHit);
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
      crosshair.style.display = locked && viewMode === VIEW.FIRST ? 'block' : 'none';
      isDraggingLook = false;
      // ロック直後ははっきり表示し、3秒後に薄くする
      if (locked) {
        mouseLookHint.style.opacity = '1';
        setTimeout(() => { mouseLookHint.style.opacity = '0.45'; }, 3000);
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === renderer.domElement) {
        rotateLook(e.movementX, e.movementY, LOOK_SENSITIVITY_LOCKED);
        return;
      }
      if (!isDraggingLook) return;
      rotateLook(e.clientX - lastPointerX, e.clientY - lastPointerY, LOOK_SENSITIVITY_DRAG);
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      isDraggingLook = false;
    });
    // ズーム: 2・3人称はカメラ距離（ドリー）、1人称は視野角で拡大する
    const CAM_DIST_MIN = 0.35;
    const CAM_DIST_MAX = 4.2;
    function applyZoom(factor) {
      if (viewMode === VIEW.FIRST) {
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
    const touchDistance = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    renderer.domElement.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        pinchStartDist = touchDistance(e.touches);
        isDraggingLook = false;
      }
    }, { passive: true });
    renderer.domElement.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || pinchStartDist <= 0) return;
      const d = touchDistance(e.touches);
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
      { minX: 1.25, maxX: 1.9, minZ: -2.6, maxZ: -0.4 }    // 機材ラック＋本棚
    ];
    // 家具自体は縮めず、部屋と同じ量だけ当たり判定を奥行き方向へ移動
    colliders.forEach((c) => {
      c.minZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
      c.maxZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
    });

    const PLAYER_RADIUS = 0.26;
    // 壁と什器にめり込んだ位置を、めり込みの最も浅い方向へ押し戻す
    function resolveCollisions(pos) {
      const r = PLAYER_RADIUS;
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
    // 4. 歩行・着座ポーズ
    // 角度は歩行の関節角度の文献値を目安にしている
    // （股関節: 屈曲約30°・伸展約10°、膝: 遊脚期に最大約60°、腕振り: 約±15°）
    // ==========================================
    const DEG = Math.PI / 180;
    const tmpSwingQuat = new THREE.Quaternion();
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
        const d = distToPlayer(seat);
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
        seat.wz - Math.cos(seat.faceYaw) * back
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
        seat.wz + Math.cos(seat.faceYaw) * 0.45
      );
      resolveCollisions(sitState.to);
    }
    // ==========================================
    // 5. インタラクト（[E]: 調べる・拾う・座る・モニター、[C]: 座る/立つ）
    // ==========================================
    let uiModal = false; // モニター・写真モード表示中
    const toWorldZ = (localZ) => localZ + FURNITURE_SHIFT_Z + ROOM_Z_OFFSET;
    // 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
    seats.forEach((seat) => { seat.wz = seat.z + ROOM_Z_OFFSET; });
    // x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
    const distToPlayer = (target) => Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);
    // 角度の差を -π〜π に収める
    const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;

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
    // [E] で実行できる操作の候補。毎フレーム探すため、候補は先に作っておく。
    // margin は物の大きさの分だけ距離を縮める値で、同じ距離なら先に並んだ候補を優先する
    const actionTargets = [
      ...COLLECTIBLES.map((c) => ({ target: c, margin: 0.3, label: `拾う：${c.name}`, run: () => collectItem(c), available: () => c.group.visible })),
      ...seats.map((seat) => ({ target: seat, margin: 0.1, label: `座る：${seat.label}`, run: () => sitDown(seat) })),
      ...inspectables.map((it) => ({ target: it, margin: 0.15, label: `調べる：${it.title}`, run: () => (inspecting === it ? hideInspect() : showInspect(it)) }))
    ];
    const MONITOR_ACTION = { label: 'モニターを見る', run: openMonitor };
    function findAction() {
      if (sitState.active) return sitState.seat.hasMonitor ? MONITOR_ACTION : null;
      let best = null;
      let bestD = ACTION_RANGE;
      for (const action of actionTargets) {
        if (action.available && !action.available()) continue;
        const d = distToPlayer(action.target) - action.margin;
        if (d < bestD) {
          bestD = d;
          best = action;
        }
      }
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
      if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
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

    // キー操作（移動の WASD・矢印・Shift は animate() で keys を参照する）
    function onEscape() {
      if (monitorOpen && monitorFullscreen) setMonitorFullscreen(false);
      else if (monitorOpen) closeMonitor();
      else if (photoMode) togglePhotoMode();
      else hideInspect();
    }
    const KEY_ACTIONS = {
      Digit1: () => setViewMode(VIEW.FIRST),
      Digit2: () => setViewMode(VIEW.SECOND),
      Digit3: () => setViewMode(VIEW.THIRD),
      KeyV: () => setViewMode((viewMode % 3) + 1), // 1人称 → 2人称 → 3人称 の順に切り替える
      KeyH: () => helpCard.classList.toggle('hidden'),
      KeyE: runAction,
      KeyC: toggleSitKey,
      KeyP: togglePhotoMode,
      KeyB: () => {
        browOverlayEnabled = !browOverlayEnabled;
        showToast(browOverlayEnabled ? '透け眉: オン' : '透け眉: オフ');
      },
      Escape: onEscape
    };
    window.addEventListener('keydown', (e) => {
      // 押しっぱなしによる繰り返し入力では、切り替え操作を連続で実行しない
      if (e.repeat) return;
      const action = KEY_ACTIONS[e.code];
      if (action) action();
    });

    // ==========================================
    // 6. モニター（座った状態で [E]）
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
      const seatPos = new THREE.Vector3(sitState.seat.x, 1, sitState.seat.wz);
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
      if (currentAvatarRoot) currentAvatarRoot.visible = viewMode !== VIEW.FIRST;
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
    // 7. 写真モード（[P]: UI を隠して撮影し、PNG で保存）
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

    // ==========================================
    // 8. メインループ（移動・着座・カメラ・描画）
    // ==========================================
    const clock = new THREE.Clock();
    const tmpForward = new THREE.Vector3();
    const tmpRight = new THREE.Vector3();
    const tmpMove = new THREE.Vector3();
    const tmpHeadPos = new THREE.Vector3();
    const tmpCamPos = new THREE.Vector3();
    let walkCycle = 0; // 歩行の位相（ラジアン）
    let walkBlend = 0; // 歩行ポーズの強さ（0: 静止 〜 1: 歩行）

    // 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
    function fovDistanceScale() {
      const half = (deg) => Math.tan(THREE.MathUtils.degToRad(deg / 2));
      return half(REFERENCE_VFOV) / half(viewVfov);
    }
    // カメラがどれだけ寄っているか（距離 1.2 m 以上で 0、0.35 m で 1）。寄るほど注視点を顔へ近づける
    const closeUpAmount = () => THREE.MathUtils.clamp((1.2 - camDist) / 0.85, 0, 1);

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
          playerGroup.rotation.y += wrapAngle(sitState.seat.faceYaw - playerGroup.rotation.y) * Math.min(1, dt * 10);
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

    // キーボードとジョイスティックから、画面基準の前後・左右の入力量を求める
    function readMoveInput() {
      // モニターや写真モードの操作中は移動しない
      if (uiModal) return { forward: 0, right: 0 };
      let forward = 0;
      let right = 0;
      if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
      if (keys['KeyS'] || keys['ArrowDown']) forward -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) right += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) right -= 1;
      if (Math.abs(joyVec.x) > 0.08 || Math.abs(joyVec.y) > 0.08) {
        forward -= joyVec.y;
        right += joyVec.x;
      }
      return { forward, right };
    }

    // プレイヤーを移動・回転させる。移動したかどうかを返す
    function updatePlayerMovement(dt, input) {
      // 移動は画面基準。2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
      const viewSign = viewMode === VIEW.SECOND ? -1 : 1;
      tmpForward.set(Math.sin(camYaw) * viewSign, 0, Math.cos(camYaw) * viewSign);
      tmpRight.set(Math.cos(camYaw) * viewSign, 0, -Math.sin(camYaw) * viewSign);
      tmpMove.set(0, 0, 0)
        .addScaledVector(tmpForward, input.forward)
        .addScaledVector(tmpRight, -input.right);

      const moveLen = tmpMove.length();
      const isMoving = moveLen > 0.01;
      if (isMoving && !sitState.active) {
        tmpMove.divideScalar(Math.max(moveLen, 1));
        const speed = (keys['ShiftLeft'] ? 3.4 : 2.15) * Math.min(moveLen, 1);
        playerGroup.position.addScaledVector(tmpMove, speed * dt);
        resolveCollisions(playerGroup.position);

        // アバターの向きを移動方向へスムーズに回転（1人称時はカメラ向きに追従）
        const targetRot = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
        playerGroup.rotation.y += wrapAngle(targetRot - playerGroup.rotation.y) * Math.min(1, dt * 12);

        // 歩幅約1.4 m で1周期とし、移動速度に合わせて足を運ぶ
        walkCycle += dt * speed * (Math.PI * 2 / 1.4);
      } else if (viewMode === VIEW.FIRST && !sitState.active) {
        playerGroup.rotation.y = camYaw;
      }
      return isMoving;
    }

    // 1人称：アバター目線から前を見る
    function updateFirstPersonCamera(headPos) {
      camera.position.copy(headPos);
      camera.lookAt(
        headPos.x + Math.sin(camYaw) * Math.cos(camPitch),
        headPos.y - Math.sin(camPitch),
        headPos.z + Math.cos(camYaw) * Math.cos(camPitch)
      );
    }

    // 2人称：アバターの正面側から顔・全身を見る
    // カメラ位置はアバターの向きではなく視点操作（camYaw）で決める。
    // アバターの向きに追従させると、歩いて向きが変わるたびにカメラが回り込んで操作が狂う
    function updateSecondPersonCamera(headPos) {
      const dist = Math.min(camDist, 1.8) * fovDistanceScale();
      const near = closeUpAmount();
      tmpCamPos.set(
        headPos.x + Math.sin(camYaw) * dist,
        THREE.MathUtils.clamp(headPos.y + 0.12, 0.35, ROOM_H - 0.2),
        headPos.z + Math.cos(camYaw) * dist
      );
      clampCamera(tmpCamPos);
      camera.position.copy(tmpCamPos);
      camera.lookAt(headPos.x, playerGroup.position.y + avatarHeight * THREE.MathUtils.lerp(0.62, 0.9, near), headPos.z);
    }

    // 3人称：背後から追従（全身と部屋が見やすい高さに注視）
    function updateThirdPersonCamera(headPos) {
      const viewDist = camDist * fovDistanceScale();
      const horizDist = viewDist * Math.cos(camPitch);
      const vertOffset = viewDist * Math.sin(camPitch);
      const near = closeUpAmount();
      const targetY = playerGroup.position.y + avatarHeight * THREE.MathUtils.lerp(0.68, 0.9, near);
      tmpCamPos.set(
        headPos.x - Math.sin(camYaw) * horizDist,
        THREE.MathUtils.clamp(targetY + 0.25 * (1 - near) + vertOffset, 0.2, ROOM_H - 0.22),
        headPos.z - Math.cos(camYaw) * horizDist
      );
      clampCamera(tmpCamPos);
      camera.position.copy(tmpCamPos);
      camera.lookAt(playerGroup.position.x, targetY, playerGroup.position.z);
    }

    function updateCamera(dt) {
      const eyeY = avatarHeight * 0.90;
      tmpHeadPos.set(playerGroup.position.x, playerGroup.position.y + eyeY, playerGroup.position.z);
      if (monitorOpen) updateMonitorCamera(dt);
      else if (viewMode === VIEW.FIRST) updateFirstPersonCamera(tmpHeadPos);
      else if (viewMode === VIEW.SECOND) updateSecondPersonCamera(tmpHeadPos);
      else updateThirdPersonCamera(tmpHeadPos);
    }

    // 透け眉は顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）
    function updateBrowOverlays() {
      if (browOverlays.length === 0) return;
      const toCamX = camera.position.x - playerGroup.position.x;
      const toCamZ = camera.position.z - playerGroup.position.z;
      const front = Math.sin(playerGroup.rotation.y) * toCamX + Math.cos(playerGroup.rotation.y) * toCamZ;
      const show = front > 0.15 && viewMode !== VIEW.FIRST;
      for (const o of browOverlays) o.visible = show && browOverlayEnabled;
    }

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);

      const isMoving = updatePlayerMovement(dt, readMoveInput());
      updateSitting(dt, isMoving);
      updateCollectibles(clock.elapsedTime);

      // 歩行の振り幅は急に0へ戻さず、滑らかに増減させる
      walkBlend = THREE.MathUtils.damp(walkBlend, isMoving ? 1 : 0, 10, dt);
      applyBodyPose(walkCycle, walkBlend, sitState.blend);
      if (currentVrm) currentVrm.update(dt);

      updateCamera(dt);
      updateWallCutaway(camera.position);
      updateBrowOverlays();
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
