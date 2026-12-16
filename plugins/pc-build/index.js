// PC の組み立て（組み立て台の前で右クリックし、パーツを1つずつ取り付け、最後に電源を入れる）。
// 組み立て台の形と手順の動きは pc-build.js が作り、ここでは置き場所・操作・作業の姿勢・マルチプレイの共有を扱う。
//
// options（config/pc-build.json）
//   area: 組み立て台を置くエリアの ID（そのエリアが表示されている間だけ表示し、当たり判定を加える）
//   position: 置く位置 [x, z] / rotation: 向き（度）/ shared: 組み立ての状態を参加者と共有する状態のキー
// パーツを持っているかは collect プラグイン（あれば）に、効果音は audio プラグインに、ロックは multiplayer プラグインに任せる
// API: busy()（作業中・選択画面を開いている間）・phase()・partIds・clonePart(id)・isInstalled(id)・reset()
import * as THREE from 'three';
import { VIEW, createElement, wrapAngle } from 'metaroom';
import { spatialFootstep } from 'metaroom/multiplayer/remote-footsteps.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { createPcBuild } from './pc-build.js';

export const lang = { ja_jp, en_us };
export { createPcBuild };

export default function pcBuildPlugin({ area, position = [0, 0], rotation = 0, shared: sharedKey = 'pc-build' } = {}) {
  return {
    id: 'pc-build',
    lang,
    optional: ['audio', 'achievements'],
    setup(context) {
      const { t, hooks, modal, showToast } = context;
      const playEmote = (id, def, params = null) =>
        context.player.playEmote(id, def ?? context.player.resolveEmote(id), params);
      const foregroundHandTarget = (...args) => context.player.actions.foregroundHandTarget(...args);
      const advanceGait = (dt, speed) => context.player.gait.advance(dt, speed);
      let elapsed = 0;
      // 組み立て台と、パーツの輪郭。area のエリアが表示されている間だけ表示する
      const stationRoot = new THREE.Group();
      context.scene.add(stationRoot);
      const shown = () => context.player?.areas.get(area)?.group?.visible ?? true;
      const stationBoxes = [];
      const here = () => !area || context.player.areas.currentId() === area;
      hooks.filter('player:colliders', (list) => (here() ? [...list, ...stationBoxes] : list));
      hooks.filter('player:supports', (list) => (here() ? [...list, ...stationBoxes] : list));
      // ==========================================
      // 11. PC の組み立て（部屋の中央、3連モニターの席の横の床。右クリックでパーツを1つずつ取り付け、最後に電源を入れる）
      // ==========================================
      // 組み立ての音は組み立て台の位置で鳴らす。ほかの参加者の画面では、届いた手順を再生して同じ音を鳴らす
      const soundRight = new THREE.Vector3();
      function playStationSfx(name) {
        context.camera.updateWorldMatrix(true, false);
        soundRight.setFromMatrixColumn(context.camera.matrixWorld, 0);
        const at = { x: pcStationPos.x, y: 0.3, z: pcStationPos.z };
        context.plugin('audio', { optional: true })?.playSfx(`pc-build/${name}`, {
          spatial: spatialFootstep(at, context.player.group.position, soundRight),
          share: false
        });
      }
      const pcBuild = createPcBuild({
        sfx: (name) => playStationSfx(name),
        hasPart: (id) => context.plugin('collect', { optional: true })?.hasPcPart(id) ?? true,
        t,
        hooks
      });
      // 部屋の中央の通路に、ケースを奥、マットを入口側へ向けて置く。3連モニターの席に座ったままでも手が届く
      pcBuild.group.position.set(position[0], 0, position[1]);
      pcBuild.group.rotation.y = THREE.MathUtils.degToRad(rotation);
      stationRoot.add(pcBuild.group);
      pcBuild.group.updateMatrixWorld(true);
      {
        const { minX, maxX, minZ, maxZ, topY } = pcBuild.footprint;
        const a = pcBuild.group.localToWorld(new THREE.Vector3(minX, 0, minZ));
        const b = pcBuild.group.localToWorld(new THREE.Vector3(maxX, 0, maxZ));
        stationBoxes.push({
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minZ: Math.min(a.z, b.z),
          maxZ: Math.max(a.z, b.z),
          topY: pcBuild.group.localToWorld(new THREE.Vector3(0, topY, 0)).y
        });
      }
      // 作業する位置（マットの手前）と、操作できる範囲の中心
      const pcWorkSpot = new THREE.Vector3();
      const workFocus = new THREE.Vector3();
      const localPlayer = new THREE.Vector3();
      // マット（幅 0.95 m）の外側に座り、ケースとマットの間を空ける
      const WORK_SIDE_X = 0.61;
      const MIN_SIDE_X = 0.54;
      const pcStationPos = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.45));
      const pcStation = { x: pcStationPos.x, wz: pcStationPos.z };
      // phase: none / walk（作業位置へ歩く）/ seat（着座待ち）/ work（取り付け中）
      const buildState = { phase: 'none', job: null };
      let selectedPart;
      let seatedForWork = false;
      let workYaw = Math.PI;
      let workElapsed = 0;
      let pcSelectionOpen = false;
      const partPicker = createElement('section', 'pc-part-picker', { hidden: true });
      partPicker.setAttribute('aria-labelledby', 'pc-part-picker-title');
      partPicker.innerHTML = `
        <h2 id="pc-part-picker-title">マットの上のパーツを選ぶ</h2>
        <div class="pc-part-markers"></div>
        <div class="pc-part-controls">
          <p data-pc-message role="status"></p>
          <button type="button" data-pc-power hidden>電源を入れる</button>
          <button type="button" data-pc-cancel>戻る</button>
        </div>`;
      document.body.appendChild(partPicker);
      const markerLayer = partPicker.querySelector('.pc-part-markers');
      const partMessage = partPicker.querySelector('[data-pc-message]');
      const cancelButton = partPicker.querySelector('[data-pc-cancel]');
      const powerButton = partPicker.querySelector('[data-pc-power]');
      const workbenchCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.02, 30);
      const assemblyOutline = new THREE.Group();
      assemblyOutline.visible = false;
      stationRoot.add(assemblyOutline);
      const outlineMaterial = new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
        transparent: true,
        opacity: 0.72
      });
      const outlineGeometries = new WeakMap();
      const outlineWorldInverse = new THREE.Matrix4();
      let outlinedPart = null;
      let outlineMeshes = [];
      const markerPosition = new THREE.Vector3();
      const partRay = new THREE.Raycaster();
      const partPointer = new THREE.Vector2();
      let markers = [];
      let previousFocus = null;

      function closePcSelection() {
        pcSelectionOpen = false;
        document.body.classList.remove('pc-selection-open');
        partPicker.hidden = true;
        markers = [];
        markerLayer.replaceChildren();
        modal.close('pc-selection');
        previousFocus?.focus();
        previousFocus = null;
      }
      cancelButton.addEventListener('click', closePcSelection);
      powerButton.addEventListener('click', () => {
        closePcSelection();
        moveToBuildWork();
      });
      partPicker.addEventListener('click', (e) => {
        if (e.target !== partPicker && e.target !== markerLayer) return;
        partPointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
        partRay.setFromCamera(partPointer, workbenchCamera);
        const [hit] = partRay.intersectObjects(markers.map(({ part }) => part.object));
        if (!hit) return;
        for (let object = hit.object; object && object !== pcBuild.group; object = object.parent) {
          const marker = markers.find(({ part }) => part.object === object);
          if (marker) {
            usePart(marker.part);
            return;
          }
        }
      });
      partPicker.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        const first = markers[0].button;
        if (e.shiftKey && e.target === first) {
          e.preventDefault();
          cancelButton.focus();
        } else if (!e.shiftKey && e.target === cancelButton) {
          e.preventDefault();
          first.focus();
        }
      });

      // PC を組み立てている間は、姿勢を変えず、作業中は立たない
      hooks.guard('player:posture', () => buildState.phase === 'none');
      hooks.guard('doors:use', () => buildState.phase === 'none');
      hooks.guard('player:lie-down', () => buildState.phase === 'none');
      hooks.guard('player:stand', () => buildState.phase !== 'work');
      // PC を組み立てている間は、ダイアログを開かない
      hooks.guard('dialog:open', () => buildState.phase === 'none');
      // PC を組み立てている間は、近くの操作を選ばない
      hooks.guard('action:find', () => buildState.phase === 'none');
      // PC の作業中は移動しない。パーツの選択画面を開いている間は作業台のカメラで描画する
      hooks.filter('input:move', (move) => (buildState.phase === 'work' ? { forward: 0, right: 0 } : move));
      hooks.filter('render:camera', (camera) => updatePcSelectionView() || camera);
      function updatePcSelectionView() {
        if (!pcSelectionOpen) return null;
        const aspect = window.innerWidth / window.innerHeight;
        const halfHeight = Math.max(0.45, 0.54 / aspect);
        const halfWidth = halfHeight * aspect;
        workbenchCamera.left = -halfWidth;
        workbenchCamera.right = halfWidth;
        workbenchCamera.top = halfHeight;
        workbenchCamera.bottom = -halfHeight;
        workbenchCamera.updateProjectionMatrix();
        workbenchCamera.position.set(pcStation.x, 1.45, pcStation.wz);
        workbenchCamera.up.set(0, 0, -1);
        workbenchCamera.lookAt(pcStation.x, 0, pcStation.wz);
        workbenchCamera.updateMatrixWorld();
        for (const { part, button } of markers) {
          part.object.getWorldPosition(markerPosition).project(workbenchCamera);
          button.style.left = `${(markerPosition.x + 1) * 50}%`;
          button.style.top = `${(1 - markerPosition.y) * 50}%`;
        }
        return workbenchCamera;
      }

      function updatePcAssemblyOutline() {
        const { job } = buildState;
        const usingTool = job?.tool && workElapsed >= job.tool.from && workElapsed < job.tool.to;
        const part = buildState.phase === 'work' && job ? (usingTool ? job.tool.object : job.target) : null;
        assemblyOutline.visible = Boolean(part);
        if (part !== outlinedPart) {
          outlinedPart = part;
          outlineMeshes = [];
          assemblyOutline.clear();
          part?.traverseVisible((mesh) => {
            if (!mesh.isMesh) return;
            let geometry = outlineGeometries.get(mesh.geometry);
            if (!geometry) {
              geometry = new THREE.EdgesGeometry(mesh.geometry, 25);
              outlineGeometries.set(mesh.geometry, geometry);
            }
            const outline = new THREE.LineSegments(geometry, outlineMaterial);
            outline.matrixAutoUpdate = false;
            outline.renderOrder = 20;
            assemblyOutline.add(outline);
            outlineMeshes.push({ mesh, outline });
          });
        }
        if (!part) return;

        // 通常の描画より奥にある線だけが表示される。カメラやパーツ本体は動かさない
        part.updateWorldMatrix(true, true);
        assemblyOutline.updateWorldMatrix(true, false);
        outlineWorldInverse.copy(assemblyOutline.matrixWorld).invert();
        for (const { mesh, outline } of outlineMeshes) {
          outline.matrix.multiplyMatrices(outlineWorldInverse, mesh.matrixWorld);
          outline.matrixWorldNeedsUpdate = true;
        }
      }

      function usePart(part) {
        if (part.needs) {
          partMessage.textContent = `${part.label}の前に${part.needs}を取り付けてください。`;
          return;
        }
        closePcSelection();
        moveToBuildWork(part.id);
      }

      function handlePcSelectionKey(e) {
        if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          closePcSelection();
          return;
        }
        const number = Number(e.key);
        const marker = Number.isInteger(number) ? markers[number - 1] : undefined;
        if (!marker) return;
        e.preventDefault();
        marker.button.click();
      }

      function startBuildStep() {
        if (pcBuild.busy || buildState.phase !== 'none' || pcSelectionOpen) return;
        if (!context.player.sitState.active && context.player.group.position.y > 0) return;
        const remaining = pcBuild.remainingParts;
        const ready = pcBuild.canPower();
        if (pcBuild.powered || (ready && remaining.length === 0)) {
          moveToBuildWork();
          return;
        }
        const unfound = pcBuild.unfoundParts;
        if (!remaining.some((part) => !part.needs) && unfound.length) {
          showToast(`部室で探すパーツ：${unfound.join('、')}`);
          return;
        }
        markers = remaining.map((part, index) => {
          const shortcut = String(index + 1);
          const button = createElement('button', 'pc-part-marker', {
            type: 'button',
            title: part.label,
            textContent: shortcut
          });
          button.setAttribute('aria-label', part.label);
          button.setAttribute('aria-keyshortcuts', shortcut);
          button.classList.toggle('is-blocked', Boolean(part.needs));
          button.addEventListener('click', () => usePart(part));
          markerLayer.append(button);
          return { part, button };
        });
        if (document.pointerLockElement) document.exitPointerLock();
        previousFocus = document.activeElement;
        modal.open('pc-selection');
        pcSelectionOpen = true;
        document.body.classList.add('pc-selection-open');
        powerButton.hidden = !ready;
        partMessage.textContent = unfound.length ? `部室で探すパーツ：${unfound.join('、')}` : '';
        partPicker.hidden = false;
        markers[0].button.focus();
      }

      let pcLockPending = false,
        pcLockHeld = false,
        pcLockFinishing = false;
      async function moveToBuildWork(id) {
        if (pcLockPending || pcLockHeld) return;
        pcLockPending = true;
        const granted = await context.plugin('multiplayer').locks.acquire(sharedKey);
        pcLockPending = false;
        if (!granted) {
          showToast('他の参加者がPCを操作中です');
          return;
        }
        if (pcBuild.busy || buildState.phase !== 'none') {
          context.plugin('multiplayer').locks.release(sharedKey);
          return;
        }
        pcLockHeld = true;
        selectedPart = id;
        seatedForWork = false;
        if (context.player.sitState.phase === 'seated') {
          workYaw = context.player.group.rotation.y;
          beginBuildWork();
          return;
        }
        const pos = context.player.group.position;
        const { pickup, fit } = pcBuild.workTargets(id);
        workFocus.copy(pickup).lerp(fit, 0.5);
        pcBuild.group.worldToLocal(localPlayer.copy(pos));
        const side = Math.abs(workFocus.x) > 0.03 ? Math.sign(workFocus.x) : Math.sign(localPlayer.x) || 1;
        const x = side * WORK_SIDE_X;
        const z = THREE.MathUtils.clamp(workFocus.z + 0.04, 0.2, 0.51);
        const alreadyInReach =
          localPlayer.x * side >= MIN_SIDE_X && Math.hypot(localPlayer.x - x, localPlayer.z - z) <= 0.13;
        pcWorkSpot.set(alreadyInReach ? localPlayer.x : x, 0, alreadyInReach ? localPlayer.z : z);
        pcBuild.group.localToWorld(pcWorkSpot);
        pcBuild.group.localToWorld(workFocus);
        workYaw = Math.atan2(workFocus.x - pcWorkSpot.x, workFocus.z - pcWorkSpot.z);

        buildState.phase = 'walk';
      }

      function restoreWorkPosture() {
        buildState.phase = 'none';
        selectedPart = undefined;
        if (seatedForWork && context.player.sitState.active) context.player.sitting.standUp();
        seatedForWork = false;
      }

      function beginBuildWork() {
        const partId = selectedPart;
        const job = pcBuild.start(partId);
        selectedPart = undefined;
        buildState.phase = 'none';
        if (!job) {
          restoreWorkPosture();
          return;
        }
        buildState.phase = 'work';
        buildState.job = job;
        // ほかの参加者の画面で、同じ手順（パーツの動き・音・アバターの手の動き）を再生する
        hooks.emit('multiplayer:send', 'pc-build:start', { part: partId ?? null });
        workElapsed = 0;
        const targetPos = new THREE.Vector3();
        const viewTarget = new THREE.Vector3();
        const right = new THREE.Vector3();
        const left = new THREE.Vector3();
        const nearHand = new THREE.Vector3();
        const contactTime = job.kind === 'power' ? job.pressAt : job.grabAt;
        const side = new THREE.Vector3(-Math.cos(workYaw), 0, Math.sin(workYaw));
        // 手首は動いているパーツやドライバーの位置を追いかける
        playEmote('build', {
          duration: job.duration,
          showHands: true,
          viewTarget: () => job.target.getWorldPosition(viewTarget),
          aim: (t) => {
            if (job.tool && t > job.tool.from && t < job.tool.to) {
              job.tool.object.localToWorld(targetPos.set(0, 0, 0.12));
              return { rightTarget: targetPos, rightPalm: [0, -1, 0.3] };
            }
            job.target.getWorldPosition(targetPos);
            const hold = job.kind === 'power' ? t < job.pressAt + 0.3 : t < job.releaseAt;
            if (!hold) return {};
            const pose = { rightTarget: targetPos, rightPalm: [0, -1, 0.3] };
            if (job.twoHands) {
              right.copy(targetPos).addScaledVector(side, 0.06);
              left.copy(targetPos).addScaledVector(side, -0.06);
              pose.rightTarget = right;
              pose.leftTarget = left;
              pose.leftPalm = [0, -1, 0.3];
            }
            if (context.player.view.state.mode === VIEW.FIRST && t < 0.22 && t < contactTime) {
              const approach = THREE.MathUtils.smoothstep(t / Math.min(contactTime, 0.22), 0, 1);
              pose.rightTarget.lerp(foregroundHandTarget(nearHand, 'right'), 1 - approach);
              if (pose.leftTarget) pose.leftTarget.lerp(foregroundHandTarget(nearHand, 'left'), 1 - approach);
            }
            return pose;
          },
          body: () => {
            job.target.getWorldPosition(targetPos);
            const low = THREE.MathUtils.clamp((0.75 - targetPos.y) / 0.7, 0, 1);
            const dx = targetPos.x - context.player.group.position.x;
            const dz = targetPos.z - context.player.group.position.z;
            const forward = dx * Math.sin(workYaw) + dz * Math.cos(workYaw);
            const reachLean = THREE.MathUtils.clamp((forward - 0.26) * 24, -6, 8);
            return { lean: 8 + 30 * low + reachLean };
          },
          grip: (t) =>
            (job.kind === 'part' && t > job.grabAt - 0.05 && t < job.releaseAt) ||
            (job.tool && t > job.tool.from && t < job.tool.to)
              ? 1
              : 0,
          hand: job.kind === 'power' ? 'point' : undefined
        });
      }
      function updateBuild(dt, wantsToMove) {
        elapsed += dt;
        if (pcLockHeld && !pcLockFinishing && buildState.phase === 'none' && !pcBuild.busy) {
          pcLockFinishing = true;
          context
            .plugin('multiplayer')
            .flush(sharedKey)
            .then((ok) => {
              if (!ok) showToast('PCの同期確認がタイムアウトしました');
            })
            .finally(() => {
              context.plugin('multiplayer').locks.release(sharedKey);
              pcLockHeld = false;
              pcLockFinishing = false;
            });
        }
        if (pcLockHeld) context.plugin('multiplayer').locks.renew(sharedKey);
        if (buildState.phase === 'seat') {
          if (!context.player.sitState.active || wantsToMove || context.player.sitState.phase === 'rise') {
            buildState.phase = 'none';
            selectedPart = undefined;
            seatedForWork = false;
          } else if (context.player.sitState.phase === 'seated') {
            beginBuildWork();
          }
          return false;
        }
        if (buildState.phase === 'walk') {
          // 移動の入力があればやめる
          if (wantsToMove) {
            buildState.phase = 'none';
            selectedPart = undefined;
            return false;
          }
          if (context.player.sitState.active) return false;
          const dx = pcWorkSpot.x - context.player.group.position.x;
          const dz = pcWorkSpot.z - context.player.group.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.04) {
            context.player.group.position.x = pcWorkSpot.x;
            context.player.group.position.z = pcWorkSpot.z;
            const seat = context.player.sitting.sitOnFloor({ faceYaw: workYaw, back: 0 });
            if (seat) {
              seatedForWork = true;
              buildState.phase = 'seat';
            } else restoreWorkPosture();
            return false;
          }
          const step = Math.min(dist, context.player.movement.WALK_SPEED * 0.7 * dt);
          context.player.group.position.x += (dx / dist) * step;
          context.player.group.position.z += (dz / dist) * step;
          context.player.group.rotation.y +=
            wrapAngle(Math.atan2(dx, dz) - context.player.group.rotation.y) * Math.min(1, dt * 12);
          advanceGait(dt, context.player.movement.WALK_SPEED * 0.7);
          return true;
        }
        if (buildState.phase === 'work') workElapsed += dt;
        const result = pcBuild.update(dt, elapsed);
        if (result && remoteJob) {
          // ほかの参加者の手順の再生が終わった。結果は共有状態でも届く
          endRemoteJob();
          return false;
        }
        if (result) {
          buildState.job = null;
          restoreWorkPosture();
          if (result.ready) showToast(`${result.done}を取り付けました。PCを起動できます`);
          else if (result.done) showToast(`${result.done}を取り付けました`);
          if (result.power && !buildState.celebrated) {
            buildState.celebrated = true;
            context.plugin('achievements').show('computer', '自作PC、無事に起動！', '組み立て完了');
          } else if (result.power !== undefined) showToast(result.power ? 'PCが起動しました' : 'PCの電源を切りました');
        }
        return false;
      }
      async function resetPcBuild() {
        if (pcBuild.busy || pcLockPending || pcLockHeld) return;
        pcLockPending = true;
        const granted = await context.plugin('multiplayer').locks.acquire(sharedKey);
        pcLockPending = false;
        if (!granted) {
          showToast('他の参加者がPCを操作中です');
          return;
        }
        pcLockHeld = true;
        if (pcSelectionOpen) closePcSelection();
        pcBuild.reset();
        endRemoteJob();
        if (buildState.phase !== 'none') restoreWorkPosture();
        buildState.celebrated = false;
        showToast('PCを分解して、パーツをマットに戻しました');
      }

      // PC の組み立ての操作（案内の文言は進み具合で変わる）。座ったままでも使える
      const PC_ACTION = {
        target: pcStation,
        margin: 0.35,
        seatedOk: true,
        get verb() {
          return pcBuild.nextVerb();
        },
        name: '',
        run: () => startBuildStep(),
        available: () =>
          !pcBuild.busy &&
          buildState.phase === 'none' &&
          (context.player.sitState.active || context.player.group.position.y <= 0)
      };
      context.register('interactable', 'pc', { action: () => PC_ACTION });

      // ほかの参加者が始めた手順を再生する。PCを操作している参加者（ロックを持つ参加者）からの手順だけを受け付ける
      let remoteJob = null;
      let remoteBuildDef = null;
      function endRemoteJob() {
        remoteJob = null;
        remoteBuildDef = null;
      }
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (name !== 'pc-build:start' || context.plugin('multiplayer').locks.owner(sharedKey) !== id) return;
        if (pcBuild.busy || buildState.phase !== 'none') return;
        const part = typeof data?.part === 'string' && pcBuild.partIds.includes(data.part) ? data.part : undefined;
        const job = pcBuild.start(part, { replay: true });
        if (!job) return;
        remoteJob = job;
        remoteBuildDef = remoteBuildEmote(job);
      });
      // 相手のアバターの組み立ての動き。手は再生しているパーツやドライバーを追いかける
      function remoteBuildEmote(job) {
        const targetPos = new THREE.Vector3();
        const right = new THREE.Vector3();
        const left = new THREE.Vector3();
        const side = new THREE.Vector3();
        return {
          duration: job.duration,
          showHands: true,
          aim: (t, remote) => {
            if (job.tool && t > job.tool.from && t < job.tool.to) {
              job.tool.object.localToWorld(targetPos.set(0, 0, 0.12));
              return { rightTarget: targetPos, rightPalm: [0, -1, 0.3] };
            }
            job.target.getWorldPosition(targetPos);
            const hold = job.kind === 'power' ? t < job.pressAt + 0.3 : t < job.releaseAt;
            if (!hold) return {};
            const pose = { rightTarget: targetPos, rightPalm: [0, -1, 0.3] };
            if (job.twoHands && remote?.actor) {
              const yaw = remote.actor.rotation.y;
              side.set(-Math.cos(yaw), 0, Math.sin(yaw));
              right.copy(targetPos).addScaledVector(side, 0.06);
              left.copy(targetPos).addScaledVector(side, -0.06);
              pose.rightTarget = right;
              pose.leftTarget = left;
              pose.leftPalm = [0, -1, 0.3];
            }
            return pose;
          },
          body: () => {
            job.target.getWorldPosition(targetPos);
            return { lean: 8 + 30 * THREE.MathUtils.clamp((0.75 - targetPos.y) / 0.7, 0, 1) };
          },
          grip: (t) =>
            (job.kind === 'part' && t > job.grabAt - 0.05 && t < job.releaseAt) ||
            (job.tool && t > job.tool.from && t < job.tool.to)
              ? 1
              : 0,
          hand: job.kind === 'power' ? 'point' : undefined
        };
      }
      context.register('avatar-action', 'build', () => remoteBuildDef);

      // 組み立て中の PC を参加者と共有する
      context.shared.define(sharedKey, {
        // PCを操作している参加者（ロックを持つ参加者）だけが書き換えられる
        lock: true,
        read: () => pcBuild.readSharedState(),
        apply: (v) => {
          pcBuild.applySharedState(v);
          // 再生を打ち切ったときは、相手のアバターの動きも終える
          if (!pcBuild.busy) endRemoteJob();
        },
        validate: (v) => {
          try {
            if (typeof v !== 'string' || v.length > 4096) return false;
            const s = JSON.parse(v);
            return (
              Array.isArray(s.parts) &&
              s.parts.length <= pcBuild.partIds.length &&
              new Set(s.parts).size === s.parts.length &&
              s.parts.every((id) => pcBuild.partIds.includes(id)) &&
              typeof s.powered === 'boolean'
            );
          } catch {
            return false;
          }
        }
      });

      // パーツの選択画面を開いている間は、選択画面がキーを受け取り、視点を回さず、右クリックで操作しない。
      // 組み立ての動作中は、クリックで腕を振らない
      hooks.guard('input:keydown', (e) => {
        if (!pcSelectionOpen) return true;
        handlePcSelectionKey(e);
        return false;
      });
      hooks.guard('look:enabled', () => !pcSelectionOpen);
      hooks.guard('input:interact-click', () => !pcSelectionOpen);
      hooks.guard('player:swing', () => buildState.phase === 'none');
      // PC の前へ歩く間は歩行のポーズにし、描画の前に組み立て中のパーツの輪郭を更新する
      hooks.filter('player:walking', (walking, dt) => {
        const walkingToPc = updateBuild(dt, walking);
        return context.player.sitState.active ? walking : walking || walkingToPc;
      });
      hooks.on('player:render', () => {
        stationRoot.visible = shown();
        updatePcAssemblyOutline();
      });
      return {
        pcBuild,
        busy: () => pcBuild.busy || pcSelectionOpen || buildState.phase !== 'none',
        phase: () => buildState.phase,
        partIds: pcBuild.partIds,
        clonePart: (id) => pcBuild.clonePart(id),
        isInstalled: (id) => pcBuild.isInstalled(id),
        reset: resetPcBuild
      };
    }
  };
}
