// 拾う物（隠しアイテムと、PC の組み立てに使うパーツ）と、拾った物の一覧（インベントリ）。
// 集めた記録はブラウザーに保存し、集めた PC パーツは参加者と共有する。
//
// options
// 拾う物は登録先 collectible に登録する（部屋の側が、置く物の一覧を登録する）。
//   host.registries.register('collectible', ID, { x, y, z, size, color, name, pcPart? })
//   y は置く高さ、size は箱の幅・高さ・奥行き。pcPart を持つ物は PC パーツの置き場所（パーツは pc-build プラグインが選ぶ）
// options（config/collect.json）: area（アイテムを置くエリアの ID）・shared（集めた PC パーツを共有する状態のキー）・
//   seatedReach（座ったまま手が届く距離。既定 0.9 m）
// API: init()（アイテムを置く。PC パーツの情報が使えるようになってから呼ぶ）・hasPcPart(id)・findNearbyPickup(prone)・
//      reset()（確かめてから元に戻す）・toggleInventory()
import * as THREE from 'three';
import { createElement } from 'metaroom';
import { loadPref, savePref } from 'metaroom/prefs.js';

const ITEM_ICONS = {
  usb: 'plug',
  resistor: 'bolt',
  sticker: 'note-sticky',
  raspi: 'microchip',
  cat: 'cat',
  battery: 'battery-full',
  iron: 'screwdriver',
  cable: 'ethernet',
  board: 'microchip',
  cpu: 'microchip',
  ram1: 'memory',
  ram2: 'memory',
  ssd: 'hard-drive',
  hdd: 'hard-drive',
  cooler: 'fan',
  gpu: 'server',
  psu: 'plug'
};
const PICKUP_GRAB = 0.45; // 手が届く時刻（秒）

export default function collect({ area, shared: sharedKey, seatedReach = 0.9 } = {}) {
  return {
    id: 'collect',
    requires: ['pc-build'],
    setup(context) {
      const { showToast, dialog } = context;
      context.defineRegistry('collectible');
      // PC パーツの情報（ids・clone・isInstalled・busy）
      const pcParts = {
        ids: () => context.plugin('pc-build').partIds,
        clone: (id) => context.plugin('pc-build').clonePart(id),
        isInstalled: (id) => context.plugin('pc-build').isInstalled(id),
        busy: () => context.plugin('pc-build').busy()
      };
      const player = () => context.player;
      const rig = () => player().avatar.bones || player().avatar.defaultParts;
      const COLLECTIBLES = [];
      const missingPcParts = new Set();
      // 通常の隠しアイテムの記録を引き継ぎ、PCパーツの回収はプレイごとに管理する（一覧は init のときに登録先から読む）
      let items = [];
      let persistentItems = [];
      const persistentIds = new Set();
      const collected = new Set();
      const saveCollected = () =>
        savePref(
          'collected',
          [...collected].filter((id) => persistentIds.has(id))
        );
      const hasPcPart = (id) => !missingPcParts.has(id) || collected.has('pc-' + id);

      // アイテムは浮いて回るため、行列を固定した部屋とは別のグループに置く（area のエリアのグループの中）
      const group = new THREE.Group();
      const sparkleMat = new THREE.MeshBasicMaterial({
        color: 0xfff7cc,
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      });
      const sparkleGeo = new THREE.OctahedronGeometry(0.03);
      function addCollectible(c, model) {
        const g = new THREE.Group();
        g.position.set(c.x, c.y + 0.04, c.z);
        const body =
          model ||
          new THREE.Mesh(
            new THREE.BoxGeometry(...c.size),
            new THREE.MeshLambertMaterial({ color: c.color, emissive: c.color, emissiveIntensity: 0.35 })
          );
        const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
        const bounds = new THREE.Box3().setFromObject(body);
        body.position.y -= bounds.min.y;
        sparkle.position.y = bounds.max.y - bounds.min.y + 0.045;
        g.add(body, sparkle);
        g.visible = !collected.has(c.id);
        group.add(g);
        c.group = g;
        c.baseY = g.position.y;
        c.wz = g.position.z;
        COLLECTIBLES.push(c);
      }
      const actions = [];
      function init() {
        items = context
          .registry('collectible')
          .entries()
          .map(([id, item]) => ({ id, ...item }));
        persistentItems = items.filter((item) => !item.pcPart);
        for (const item of persistentItems) persistentIds.add(item.id);
        for (const id of loadPref('collected', [], Array.isArray)) if (persistentIds.has(id)) collected.add(id);
        (context.player.areas.get(area)?.group ?? context.scene).add(group);
        for (const item of persistentItems) addCollectible({ ...item });
        const slots = items.filter((item) => item.pcPart);
        const candidates = [...pcParts.ids()];
        const randomPart = () => candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
        const selected = slots.map(randomPart);
        // 前回と同じ組み合わせにならないようにする
        const selectionKey = 'clubroom-walkthrough:previous-missing-parts';
        const signature = () => [...selected].sort().join(',');
        try {
          if (localStorage.getItem(selectionKey) === signature()) {
            selected[Math.floor(Math.random() * selected.length)] = randomPart();
          }
          localStorage.setItem(selectionKey, signature());
        } catch {}
        slots.forEach((slot, index) => {
          const pcPart = selected[index];
          const { label: name, model } = pcParts.clone(pcPart);
          missingPcParts.add(pcPart);
          addCollectible({ ...slot, id: 'pc-' + pcPart, pcPart, name }, model);
        });
        actions.push(...COLLECTIBLES.map(actionOf));
      }
      context.register('interactable', 'collectibles', { action: () => actions });

      // 拾う動作: アイテムの方を向いて右手を伸ばし、低い位置なら腰を曲げてしゃがむ。
      // 手が届いたころにアイテムが手元へ吸い寄せられて消える
      const pickups = [];
      function collectItem(c) {
        if (pickups.some((p) => p.item === c)) return;
        const height = player().avatar.height;
        // 高さ 0（床）で 1、腰の高さ以上で 0
        const low = THREE.MathUtils.clamp((height * 0.55 - c.baseY) / (height * 0.5), 0, 1);
        const position = c.group.getWorldPosition(new THREE.Vector3());
        const params = { low, target: reachDirection(c), position: position.toArray() };
        player().playEmote('pickup', player().actions.pickup(params), params);
        pickups.push({ item: c, t: 0, from: c.group.position.clone() });
        collected.add(c.id);
        saveCollected();
      }
      // 右肩からアイテムへの向き（アバター基準）
      const shoulder = new THREE.Vector3();
      const inverse = new THREE.Quaternion();
      function reachDirection(c) {
        const r = rig();
        if (!r?.rightUpperArm) return [0, -0.5, 1];
        r.rightUpperArm.bone.getWorldPosition(shoulder);
        const d = c.group.position.clone().sub(shoulder);
        player().group.getWorldQuaternion(inverse).invert();
        d.applyQuaternion(inverse);
        return [d.x, d.y, d.z];
      }
      function announce(c) {
        if (collected.size >= COLLECTIBLES.length)
          context
            .plugin('achievements')
            .show('trophy', '隠しアイテム、全部見つけた！', `回収数 ${collected.size} / ${COLLECTIBLES.length}`);
        else showToast(`${c.name}を見つけました（${collected.size}/${COLLECTIBLES.length}）`);
      }
      // 毎フレーム、アイテムを回して浮かせ、拾っている物を手元へ寄せる
      const hand = new THREE.Vector3();
      let time = 0;
      context.on('frame', (dt) => {
        time += dt;
        COLLECTIBLES.forEach((c, i) => {
          if (!c.group.visible) return;
          c.group.rotation.y = time * 1.6 + i;
          if (pickups.some((p) => p.item === c)) return;
          c.group.position.y = c.baseY + Math.sin(time * 2.4 + i) * 0.015;
        });
        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i];
          p.t += dt;
          if (p.t < PICKUP_GRAB) continue;
          // 手元（右手のあたり）へ吸い寄せながら小さくする
          const k = THREE.MathUtils.smoothstep((p.t - PICKUP_GRAB) / 0.45, 0, 1);
          const r = rig();
          (r?.rightHand || r?.rightLowerArm?.bone || player().group).getWorldPosition(hand);
          p.item.group.position.lerpVectors(p.from, hand, k);
          p.item.group.scale.setScalar(1 - k);
          if (k < 1) continue;
          p.item.group.visible = false;
          p.item.group.scale.setScalar(1);
          p.item.group.position.copy(p.from);
          pickups.splice(i, 1);
          announce(p.item);
        }
      });

      // 手の届くアイテムを拾う操作（prone: 伏せているときは右肩からの距離で選ぶ）
      // 伏せている間は、床に落ちているアイテムを拾うことだけができる
      context.hooks.filter('action:select', (best) => (player().movement.isProne() ? findNearbyPickup(true) : best), {
        priority: 20
      });
      const worldPosition = new THREE.Vector3();
      function findNearbyPickup(prone) {
        const at = player().group.position;
        if (prone) {
          const bone = rig()?.rightUpperArm?.bone;
          if (bone) bone.getWorldPosition(shoulder);
          else shoulder.set(at.x, at.y + 0.24, at.z);
        }
        let best = null;
        let bestDistance = prone ? player().avatar.height * 0.47 : seatedReach;
        for (const action of actions) {
          if (!action.available()) continue;
          const distance = prone
            ? shoulder.distanceTo(action.target.group.getWorldPosition(worldPosition))
            : Math.hypot(action.target.x - at.x, action.target.wz - at.z) - action.margin;
          if (distance < bestDistance) {
            bestDistance = distance;
            best = action;
          }
        }
        return best;
      }
      function actionOf(c) {
        return {
          target: c,
          margin: 0.3,
          verb: '拾う',
          name: c.name,
          seatedOk: true,
          run: () => collectItem(c),
          available: () => c.group.visible && !collected.has(c.id)
        };
      }

      // 集めた記録を消し、すべてのアイテムを元の場所に戻す（確かめてから）
      function reset() {
        if (pcParts.busy()) return showToast('PC の作業が終わってから元に戻せます');
        const returnable = COLLECTIBLES.filter((c) => collected.has(c.id) && !pcParts.isInstalled(c.pcPart));
        if (!returnable.length)
          return showToast(
            collected.size ? '取り付け済みのパーツを戻すには、先にPCを分解してください' : 'まだアイテムを拾っていません'
          );
        const message = createElement('p', '', {
          textContent: '取り付け済みのパーツを除く ' + returnable.length + ' 個のアイテムを元の場所に戻します。'
        });
        const confirm = createElement('button', 'btn game-dialog-confirm', {
          type: 'button',
          textContent: 'アイテムを戻す'
        });
        confirm.addEventListener('click', () => {
          dialog.closeDialog();
          pickups.length = 0;
          for (const c of returnable) {
            collected.delete(c.id);
            c.group.visible = true;
            c.group.scale.setScalar(1);
            c.group.position.set(c.x, c.baseY, c.wz);
          }
          saveCollected();
          showToast('アイテムを元に戻しました');
        });
        dialog.openDialog('reset', 'アイテムをリセット', message, confirm);
      }

      // インベントリ（拾ったアイテムの一覧）。キー E とアクションメニューの「ツール → インベントリ」で開く
      function toggleInventory() {
        if (dialog.isDialogOpen('inventory')) return dialog.closeDialog();
        const list = COLLECTIBLES.filter((item) => collected.has(item.id)).map((item) => ({
          name: item.name,
          installed: item.pcPart && pcParts.isInstalled(item.pcPart),
          icon: ITEM_ICONS[item.pcPart || item.id] || 'box'
        }));
        const panel = createElement('div', 'inventory');
        const count = createElement('p', 'inventory-count', {
          textContent: '回収済み ' + list.length + ' / ' + COLLECTIBLES.length
        });
        const progress = createElement('progress', 'inventory-progress', {
          value: list.length,
          max: COLLECTIBLES.length
        });
        progress.setAttribute('aria-label', 'アイテムの回収状況');
        panel.append(count, progress);
        if (list.length) {
          const grid = createElement('ul', 'inventory-grid');
          for (const { name, installed, icon } of list) {
            const slot = createElement('li', 'inventory-slot');
            slot.append(dialog.dialogIcon(icon), createElement('span', 'inventory-name', { textContent: name }));
            if (installed) slot.append(createElement('span', 'inventory-installed', { textContent: '取り付け済み' }));
            grid.append(slot);
          }
          panel.append(grid);
        } else {
          const empty = createElement('div', 'inventory-empty');
          empty.append(
            dialog.dialogIcon('box-open'),
            createElement('p', '', { textContent: 'まだアイテムを拾っていません' })
          );
          panel.append(empty);
        }
        dialog.openDialog('inventory', 'インベントリ', panel);
      }
      // 開いている間は、同じキーで createPlayer が閉じる
      context.register('command', 'inventory', toggleInventory);
      context.register('keybind', 'inventory', { key: 'KeyE', label: 'インベントリ', group: '操作' });
      context.menu.add('tools', () => ({
        label: 'インベントリ',
        icon: 'box',
        order: 30,
        run: toggleInventory,
        dialog: true
      }));

      // 集めた PC パーツを参加者と共有する（個人の実績は共有しない）
      if (sharedKey)
        context.shared.define(sharedKey, {
          read: () =>
            JSON.stringify(
              COLLECTIBLES.filter((c) => c.pcPart && collected.has(c.id))
                .map((c) => c.id)
                .sort()
            ),
          apply: (value) => {
            const ids = new Set(JSON.parse(value));
            for (const c of COLLECTIBLES) {
              if (!c.pcPart) continue;
              if (ids.has(c.id)) collected.add(c.id);
              else collected.delete(c.id);
              c.group.visible = !collected.has(c.id);
            }
          },
          validate: (value) => {
            try {
              if (typeof value !== 'string' || value.length > 4096) return false;
              const ids = JSON.parse(value);
              return (
                Array.isArray(ids) &&
                new Set(ids).size === ids.length &&
                ids.every((id) => COLLECTIBLES.some((c) => c.pcPart && c.id === id))
              );
            } catch {
              return false;
            }
          }
        });
      return { init, hasPcPart, findNearbyPickup, reset, toggleInventory };
    }
  };
}
