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
    const BASE_VFOV = 60;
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

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    // 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
    renderer.shadowMap.enabled = false;
    container.appendChild(renderer.domElement);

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

    // KODEモニター画面
    const kodeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, w, 22);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(16, 6, 80, 10);
      ctx.fillStyle = '#1d4ed8';
      ctx.font = 'bold 54px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('KODE', w / 2, h / 2 + 12);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2 + 52, 16, 0, Math.PI * 2);
      ctx.stroke();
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

    // ロッカーの黄色い掲示紙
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
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('モノや', 36, 265);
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
      mg.add(scr);
    }
    // 座れる椅子の一覧（座面中心・座面の高さ・座る向き）
    const seats = [];
    function addChair(x, z, rotY, backColor = 0x1e293b) {
      // 背もたれはローカル -X 側にあるため、座る人はローカル +X を向く
      seats.push({ x, z, seatY: 0.47, faceYaw: Math.atan2(Math.cos(rotY), -Math.sin(rotY)) });
      const cg = new THREE.Group();
      cg.position.set(x, 0, z);
      cg.rotation.y = rotY;
      roomGroup.add(cg);
      addBox(0.42, 0.03, 0.42, 0x111827, 0, 0.02, 0, cg);
      addBox(0.05, 0.40, 0.05, 0x111827, 0, 0.22, 0, cg);
      addBox(0.46, 0.06, 0.44, 0x1f2937, 0, 0.44, 0, cg);
      addBox(0.06, 0.46, 0.42, backColor, -0.20, 0.70, 0, cg);
    }

    const deskSub = createDesk(1.40, 0.72, -1.52, 2.25);
    addMonitor(deskSub, -0.14, 0.30, -0.12, 0.56, 0.34, codeScreenTex);
    addMonitor(deskSub, -0.14, -0.32, 0.12, 0.56, 0.34, codeScreenTex);
    addBox(0.14, 0.24, 0.12, 0x92400e, -0.16, 0.86, 0.64, deskSub); // 木製スピーカー
    addChair(-0.82, 2.20, 0.2);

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

    // 3. KODE 3連モニターメインデスク (Z = +0.20)
    const deskMain = createDesk(2.15, 0.78, -1.49, 0.20);
    // 奥側：KODE白画面＋Webカメラ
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
    addChair(-0.78, -0.35, -0.25);

    // 4. グレーのスチールロッカー（黄色い掲示紙2枚・上の白い箱・オリーブ色ジャケット掛けチェア）(Z = -1.75)
    const lockerGroup = new THREE.Group();
    lockerGroup.position.set(-1.55, 0, -1.75);
    roomGroup.add(lockerGroup);
    addBox(0.56, 1.82, 0.90, 0xcbd5e1, 0, 0.91, 0, lockerGroup);
    addBox(0.02, 1.76, 0.02, 0x64748b, 0.285, 0.91, 0, lockerGroup); // 中央扉ライン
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
    addChair(-0.95, -1.32, 0.55, 0x4d5d32);

    // 5. ロッカーの奥：白い扇風機・ネットワークラック・ロールスクリーン窓 (Z = -2.85)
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
        currentAvatarRoot = null;
      }
      riggedBones = null;
      loadedTexturePool = [];
      clothMaterialTargets = [];
      clothTextureIndex = 0;
      btnCycleClothTex.classList.add('hidden');
    }

    btnResetAvatar.addEventListener('click', () => {
      clearCustomModel();
      currentAvatarRoot = buildDefaultAvatar();
      playerGroup.add(currentAvatarRoot);
      avatarHeight = 1.56;
      avatarNameLabel.textContent = '標準アバター';
      btnResetAvatar.classList.add('hidden');
      showToast('標準アバターに戻しました');
    });

    // ==========================================
    // 5. アバター読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）
    // ==========================================
    const sharedTexLoader = new THREE.TextureLoader();
    const sharedTexCache = new Map();
    function getCachedTexture(dataUrl) {
      if (!sharedTexCache.has(dataUrl)) {
        const t = sharedTexLoader.load(dataUrl);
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
        for (let y = 0; y < height; y++) {
          const srcRow = (height - 1 - y) * width * 4;
          const dstRow = y * width * 4;
          for (let x = 0; x < width * 4; x++) {
            imgData.data[dstRow + x] = data[srcRow + x];
          }
        }
        ctx.putImageData(imgData, 0, 0);
        return cvs.toDataURL('image/png');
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

    async function optimizeImageBlobToDataURL(blob, mime, maxDim = 2048) {
      try {
        const url = URL.createObjectURL(blob);
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = url;
        });
        URL.revokeObjectURL(url);
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) return '';
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const cvs = document.createElement('canvas');
        cvs.width = w;
        cvs.height = h;
        const ctx = cvs.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        return cvs.toDataURL(mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92);
      } catch (e) {
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result || '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
      }
    }

    // UnityPackage (tar.gz) 展開
    async function extractUnityPackageEntries(arrayBuffer) {
      const raw = new Uint8Array(arrayBuffer);
      let tarBytes = raw;
      if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b && window.fflate) {
        tarBytes = window.fflate.gunzipSync(raw);
      }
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
        const fileData = tarBytes.slice(offset, offset + fileSize);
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
          }
        }
      }
      const results = [];
      for (const [guid, info] of assets.entries()) {
        if (info.pathname && info.assetData) {
          const cleanPath = info.pathname.replace(/\\/g, '/');
          const fileName = cleanPath.split('/').pop();
          results.push({
            path: cleanPath,
            name: fileName,
            guid,
            blob: new Blob([info.assetData])
          });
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
      // 最後の区切り以降（色名・番号など）を落とす。例: Tops_Black.png → tops
      const parts = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[\s_\-.]+/).filter(Boolean);
      return (parts.length >= 2 ? parts.slice(0, -1) : parts).join('_');
    }
    function nameTokens(name) {
      return name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/).filter((t) => t.length >= 2);
    }

    function mountLoadedAvatar(model, fileName, facingPositiveZ = false, imageEntries = [], vrmInstance = null, unityMatTexGuidMap = new Map()) {
      clearCustomModel();
      currentVrm = vrmInstance;

      // 法線マップのみ除外し、マスクやシェード含む全画像を候補に保持（顔・瞳系は後半へ）
      const nonNormal = imageEntries.filter((img) => !NON_ALBEDO_TEX_RE.test(img.name));
      const basePool = nonNormal.length > 0 ? nonNormal : [...imageEntries];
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

      // 輪郭線メッシュ非表示＆頂点カラー除去＆マテリアル自動紐づけ
      model.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.frustumCulled = false;
        const meshNameLower = (obj.name || '').toLowerCase();
        if (/(collider|effect|particle|shadowplane|outline)/i.test(meshNameLower)) {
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
          if (/outline/i.test(mName)) {
            oldMat.visible = false;
            return oldMat;
          }

          // Unity の .mat があればそれを正とし、なければモデル内のテクスチャ参照を使う
          let texToUse = null;
          let texName = '';
          let tint = null;
          const matInfo = unityMatTexGuidMap.get(mName);
          if (matInfo) {
            const foundByGuid = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === matInfo.guid);
            if (foundByGuid) {
              texToUse = getCachedTexture(foundByGuid.dataUrl);
              texName = foundByGuid.name;
            }
            tint = matInfo.color;
          }
          // 不透明の材質ではテクスチャのアルファ（マスク用途が多い）を無視する。
          // .mat がない場合は、睫毛・髪など切り抜きが多い部位だけ切り抜きにする
          const renderMode = matInfo
            ? matInfo.renderMode
            : (/(lash|brow|hair|eye|まつ|眉|髪|目)/i.test(mName + ' ' + meshNameLower) ? 'cutout' : 'opaque');
          if (!texToUse && oldMat.map) {
            texToUse = oldMat.map;
            texToUse.colorSpace = THREE.SRGBColorSpace;
            texToUse.anisotropy = renderer.capabilities.getMaxAnisotropy();
            const src = (texToUse.name || (texToUse.image && texToUse.image.src) || '');
            const srcName = src.startsWith('data:') ? '' : src.split('/').pop();
            const byData = imageEntries.find((im) => texToUse.image && im.dataUrl === texToUse.image.src);
            texName = byData ? byData.name : srcName;
          }

          if (!texToUse && loadedTexturePool.length > 0) {
            const isFaceMat = /(face|skin|head|brow|lash|eye|iris|mouth|cheek|顔|肌|目|瞳)/i.test(mName + ' ' + meshNameLower);
            const isHairMat = /(hair|ear|tail|髪|耳|尻尾)/i.test(mName + ' ' + meshNameLower);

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
              if (isHairMat && /(hair|ear|髪|耳)/i.test(cName)) score += 25;
              if (!isFaceMat && !isHairMat && /(cloth|costume|wear|body|main|tex|albedo|base|服|衣装)/i.test(cName)) score += 20;
              if (score > bestScore) {
                bestScore = score;
                bestEntry = cand;
              }
            }
            if (bestEntry) {
              texToUse = getCachedTexture(bestEntry.dataUrl);
              texName = bestEntry.name;
            }
          }

          if (vrmInstance) {
            if (oldMat.emissive) oldMat.emissiveIntensity = Math.min(oldMat.emissiveIntensity || 0, 0.25);
            return oldMat;
          }

          const stdMat = new THREE.MeshStandardMaterial({
            map: texToUse,
            color: tint ? new THREE.Color().setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace) : 0xffffff,
            roughness: 0.85,
            metalness: 0,
            side: THREE.DoubleSide,
            alphaTest: renderMode === 'cutout' ? 0.5 : 0,
            transparent: renderMode === 'transparent',
            depthWrite: renderMode !== 'transparent'
          });
          stdMat.name = oldMat.name;

          // 顔・髪以外のパーツは衣装テクスチャ切替ボタンの対象に登録
          const isFaceOrHair = /(face|skin|head|brow|lash|eye|iris|hair|ear|顔|肌|目|瞳|髪|耳)/i.test(mName + ' ' + meshNameLower);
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
      });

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

      currentAvatarRoot = wrapper;
      playerGroup.add(currentAvatarRoot);
      avatarHeight = 1.56;
      avatarNameLabel.textContent = fileName;
      btnResetAvatar.classList.remove('hidden');

      if (!vrmInstance && clothMaterialTargets.length > 0) {
        btnCycleClothTex.classList.remove('hidden');
      }

      showToast(`${fileName} を読み込みました！`);
    }

    async function handleAvatarFiles(fileList) {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      showToast('モデルを展開・読み込み中...', 6000);

      const fileEntries = [];
      for (const f of files) {
        const lower = f.name.toLowerCase();
        if (lower.endsWith('.zip') && window.JSZip) {
          const zip = await window.JSZip.loadAsync(await f.arrayBuffer());
          for (const [relPath, zObj] of Object.entries(zip.files)) {
            if (zObj.dir) continue;
            const baseName = relPath.split('/').pop();
            if (baseName.toLowerCase().endsWith('.unitypackage')) {
              const upEntries = await extractUnityPackageEntries(await zObj.async('arraybuffer'));
              fileEntries.push(...upEntries);
            } else {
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
        } else {
          const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
          fileEntries.push({ path: p, name: f.name, guid: '', blob: f });
        }
      }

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
            let renderMode = 'opaque';
            if (ltMode) {
              renderMode = ['opaque', 'cutout', 'transparent'][Number(ltMode[1])] || 'transparent';
            } else if (/TransparentCutout/i.test(renderType) || (queue >= 2450 && queue < 3000)) {
              renderMode = 'cutout';
            } else if (/Transparent/i.test(renderType) || queue >= 3000) {
              renderMode = 'transparent';
            }
            unityMatTexGuidMap.set(matName, {
              renderMode,
              guid: texMatch[1].toLowerCase(),
              color: colMatch ? [Number(colMatch[1]), Number(colMatch[2]), Number(colMatch[3])] : null
            });
          }
        } catch (e) {}
      }

      // 画像ファイルの変換・登録
      const imageFiles = fileEntries.filter((item) => /\.(png|jpg|jpeg|bmp|webp|tga|sph|spa)$/i.test(item.name));
      await Promise.all(
        imageFiles.map(async (item) => {
          const isTga = /\.tga$/i.test(item.name);
          const mime = guessMimeType(item.name);
          const dUrl = isTga
            ? await tgaBlobToPngDataUrl(item.blob)
            : await optimizeImageBlobToDataURL(item.blob, mime);
          if (!dUrl) return;
          urlMapByPath.set(item.path, dUrl);
          urlMapByName.set(item.name.toLowerCase(), dUrl);
          if (item.guid) {
            urlMapByName.set(item.guid.toLowerCase(), dUrl);
          }
          if (/\.(png|jpg|jpeg|bmp|webp|tga)$/i.test(item.name)) {
            imageEntries.push({ name: item.name, path: item.path, guid: item.guid || '', dataUrl: dUrl });
          }
        })
      );

      // モデル本体ファイルを検索（優先度: vrm > glb/gltf > pmx/pmd > fbx、最大サイズ選択）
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
          loader.parse(buf, '', (gltf) => {
            const vrm = gltf.userData.vrm || null;
            if (vrm) {
              VRMUtils.rotateVRM0(vrm);
              mountLoadedAvatar(vrm.scene, targetModel.name, false, imageEntries, vrm, unityMatTexGuidMap);
            } else {
              mountLoadedAvatar(gltf.scene, targetModel.name, false, imageEntries, null, unityMatTexGuidMap);
            }
          }, (err) => {
            console.error(err);
            showToast('GLTF/VRMの解析に失敗しました');
          });
        } else if (ext === 'fbx') {
          const loader = new FBXLoader(manager);
          const buf = await targetModel.blob.arrayBuffer();
          const fbxObj = loader.parse(buf, '');
          mountLoadedAvatar(fbxObj, targetModel.name, false, imageEntries, null, unityMatTexGuidMap);
        } else if (ext === 'pmx' || ext === 'pmd') {
          const modelDataUrl = await new Promise((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.readAsDataURL(targetModel.blob);
          });
          urlMapByName.set(targetModel.name.toLowerCase(), modelDataUrl);
          const loader = new MMDLoader(manager);
          loader.load(targetModel.name, (mmdMesh) => {
            mountLoadedAvatar(mmdMesh, targetModel.name, true, imageEntries, null, unityMatTexGuidMap);
          }, undefined, (err) => {
            console.error(err);
            showToast('MMDモデルの解析に失敗しました');
          });
        }
      } catch (err) {
        console.error(err);
        showToast('モデルの読み込み中にエラーが発生しました');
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
      if (mode !== 1 && zoomFovScale !== 1) {
        zoomFovScale = 1;
        updateCameraFov();
      }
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

    renderer.domElement.addEventListener('pointerdown', (e) => {
      isDraggingLook = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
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
      // 左壁沿いデスク・ロッカー
      { minX: -1.9, maxX: -1.05, minZ: 1.5, maxZ: 3.0 },   // 入口側PCデスク
      { minX: -1.9, maxX: -1.05, minZ: -0.9, maxZ: 1.0 },  // 奥側PCデスク
      { minX: -1.80, maxX: -1.16, minZ: 1.29, maxZ: 1.54 }, // 低いネットワーク機器テーブル
      { minX: -1.9, maxX: -1.20, minZ: -2.25, maxZ: -1.25 }, // ロッカー
      // 右壁沿いテーブル・冷蔵庫・ラック・本棚
      { minX: 1.12, maxX: 1.9, minZ: 1.65, maxZ: 3.25 },   // 白テーブル
      { minX: 1.22, maxX: 1.9, minZ: 0.25, maxZ: 0.85 },   // 冷蔵庫
      { minX: 1.25, maxX: 1.9, minZ: -2.6, maxZ: -0.4 },   // 機材ラック＋本棚

    ];
    // 家具自体は縮めず、部屋と同じ量だけ当たり判定を奥行き方向へ移動
    colliders.forEach((c) => {
      c.minZ += ROOM_Z_OFFSET;
      c.maxZ += ROOM_Z_OFFSET;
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
      btnSit.textContent = '立つ';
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
      btnSit.textContent = '座る';
    }
    function toggleSit() {
      if (sitState.active) {
        standUp();
      } else {
        const seat = nearestSeat();
        if (seat) sitDown(seat);
      }
    }
    btnSit.addEventListener('click', toggleSit);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyE') toggleSit();
    });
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
      btnSit.classList.toggle('hidden', !sitState.active && !nearestSeat());
    }

    // カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
    const CAM_OUTSIDE_MARGIN = 1.2;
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

      tmpForward.set(Math.sin(camYaw), 0, Math.cos(camYaw));
      tmpRight.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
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

      // 歩行の振り幅は急に0へ戻さず、滑らかに増減させる
      walkBlend = THREE.MathUtils.damp(walkBlend, isMoving ? 1 : 0, 10, dt);
      applyBodyPose(walkCycle, walkBlend, sitState.blend);

      if (currentVrm) {
        currentVrm.update(dt);
      }

      // カメラ位置更新（1人称・2人称・3人称）
      const eyeY = avatarHeight * 0.90;
      tmpHeadPos.set(playerGroup.position.x, playerGroup.position.y + eyeY, playerGroup.position.z);

      if (viewMode === 1) {
        // 1人称：アバター目線から前を見る
        camera.position.copy(tmpHeadPos);
        camera.lookAt(
          tmpHeadPos.x + Math.sin(camYaw) * Math.cos(camPitch),
          tmpHeadPos.y - Math.sin(camPitch),
          tmpHeadPos.z + Math.cos(camYaw) * Math.cos(camPitch)
        );
      } else if (viewMode === 2) {
        // 2人称：アバターの正面側から顔・全身を見る
        const frontYaw = playerGroup.rotation.y;
        const dist2 = Math.min(camDist, 2.2);
        // 寄るほど注視点を顔へ近づける
        const near2 = THREE.MathUtils.clamp((1.2 - dist2) / 0.85, 0, 1);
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
        const horizDist = camDist * Math.cos(camPitch);
        const vertOffset = camDist * Math.sin(camPitch);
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
      renderer.render(scene, camera);
    }

    // 部屋の什器は動かないため、行列の毎フレーム再計算を止める
    roomGroup.updateMatrixWorld(true);
    roomGroup.traverse((obj) => {
      obj.matrixAutoUpdate = false;
    });

    animate();
