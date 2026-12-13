// 家具の持ち運び。metaroom の object-move プラグインに部室の家具を渡し、持つ・置く・元に戻す操作を加える。
// 持ち運んでいる家具はマルチプレイで送り、ほかの参加者が持っている家具を表示する。
//
// options
//   movable: 持ち運べる家具（objects.movable）/ seats / colliders: 置いた物の当たり判定（objects.colliders）
//   area: 元の部屋の置ける範囲（object-move の area）/ room: 元の部屋のエリアの ID
//   areas: 省略可。ほかに置けるエリア（object-move の areas）
//   canCarry(): 省略可。持てるか（扉を通っている間などを除く）
//   syncCarry(id, model): 省略可。持っている間の見た目を毎フレーム合わせる / keyPrefix: 共有状態のキーの接頭辞
// API: object-move の API（getCarry・sampleCarry・isCarried など）に、toggle()・editNearby()・canEditNearby() を加えたもの
import objectMove, { lang } from 'metaroom/plugins/object-move';
import { wrapAngle } from 'metaroom';

export default function furnitureCarry({
  movable,
  seats,
  colliders,
  area,
  areas = {},
  room,
  canCarry = () => true,
  syncCarry,
  keyPrefix
}) {
  return {
    id: 'furniture-carry',
    lang,
    requires: ['furniture'],
    optional: ['multiplayer'],
    setup(context) {
      const { hooks, modal, showToast } = context;
      const player = () => context.player;
      // マルチプレイ（読み込まれていなければ undefined）
      const multiplayer = () => context.plugin('multiplayer', { optional: true });
      // 今いるエリアが家具を置けるエリアか。置いてある家具のエリア（元の部屋は null）が今いるエリアか
      const currentId = () => player()?.areas.currentId();
      const here = () => currentId() === room || Object.hasOwn(areas, currentId());
      const inCurrentArea = (f) => (f.target.area ?? room) === currentId();
      const furniture = objectMove({
        objects: movable,
        area,
        areas,
        home: room,
        currentArea: currentId,
        seats,
        colliders,
        player: () => player().group,
        locks: () => multiplayer()?.locks,
        flush: async (key) => (await multiplayer()?.flush(key)) ?? true,
        isSeated: () => player().sitState.active,
        canCarry: () => {
          const { movement } = player();
          return !(movement.isProne() || movement.jump.active) && canCarry();
        },
        ui: {
          isOpen: () => modal.isOpen('furniture'),
          open: () => modal.open('furniture'),
          close: () => modal.close('furniture')
        },
        syncCarry,
        showToast,
        wrapAngle,
        keyPrefix
      }).setup(context);

      // マルチプレイ: 持ち運んでいる家具を送り、ほかの参加者が持っている家具を表示する
      hooks.filter('multiplayer:action', (action) => ({ ...action, carry: furniture.getCarry() }));
      hooks.filter('multiplayer:receive-action', (action, raw) => ({
        ...action,
        carry: furniture.validateCarry(raw.carry)
      }));
      hooks.on('multiplayer:remotes', (remotes, dt) => {
        const carried = [];
        const now = performance.now();
        for (const remote of remotes) {
          const carry = remote.action?.carry;
          // 送り主がその家具のロックを持っている間だけ表示する
          if (
            !carry ||
            now - remote.actionAt > 1500 ||
            multiplayer()?.locks.owner(keyPrefix + carry.id) !== remote.id
          ) {
            remote.overrides.carry = null;
            continue;
          }
          remote.overrides.carry = furniture.advanceRemoteCarry(carry, (now - remote.actionAt) / 1000);
          carried.push({ ...remote.overrides.carry, position: remote.position, heading: remote.heading });
        }
        furniture.updateCarry(carried, dt);
      });
      hooks.on('multiplayer:leave', () => furniture.cancelCarry());

      // 家具を持っている間は、出入口などの最初に選ぶ操作（stage: first）と「置く」だけにする（ほかの部屋の条件より後に決める）
      const PLACE_ACTION = { verb: '置く', name: '家具', run: furniture.placeCarry };
      const BLOCKED_ACTION = { ...PLACE_ACTION, verb: '配置できない位置' };
      const carryAction = () =>
        furniture.getCarry()?.phase !== 'hold' ? null : furniture.canPlaceCarry() ? PLACE_ACTION : BLOCKED_ACTION;
      hooks.filter(
        'action:select',
        (best, list) =>
          !furniture.getCarry() || list.some(([entry, action]) => entry.stage === 'first' && action === best)
            ? best
            : carryAction(),
        { priority: 40 }
      );
      // 家具を持ち上げる・置く間は移動せず、持っている間は速さを 1.6 m/s までにする
      context.register('movement', 'furniture-carry', { active: furniture.carryBusy, update: () => false });
      hooks.filter('player:speed', (speed) => (furniture.getCarry() ? Math.min(speed, 1.6) : speed), { priority: 100 });
      // Esc で、持っている家具を元の位置に戻す（いちばん先に判定する）
      hooks.filter('escape', (done) => done || furniture.cancelCarry(), { priority: 10 });
      // 持ち運んでいる家具の上にある椅子には座らない
      hooks.guard('player:sit', (seat) => !seat || !furniture.isSeatCarried(seat));
      // 今いるエリアに置いた家具（持ち運べる物）にも当たる
      hooks.filter('player:colliders', (list) => [...list, ...furniture.carriedColliders()]);

      const distanceTo = (target) => {
        const p = player().group.position;
        return Math.hypot(target.x - p.x, target.wz - p.z);
      };
      const nearestMovable = () =>
        [...movable.values()]
          .filter((f) => !furniture.isCarried(f.id) && inCurrentArea(f) && distanceTo(f.target) < furniture.CARRY_REACH)
          .sort((a, b) => distanceTo(a.target) - distanceTo(b.target))[0];
      // 持ったり配置を変えたりできる近くの家具（なければ undefined）
      function nearbyEditable() {
        const p = player();
        if (furniture.getCarry() || p.sitState.active || p.movement.isProne() || !here()) return;
        return nearestMovable();
      }
      const canEditNearby = () => Boolean(nearbyEditable());
      function editNearby() {
        const f = nearbyEditable();
        if (f && !modal.isOpen()) furniture.edit(f.id);
      }
      function toggle() {
        if (modal.isOpen()) return;
        if (furniture.getCarry()) return void furniture.placeCarry();
        const f = nearestMovable();
        if (f) void furniture.beginCarry(f.id);
      }
      // キー G で、近くの家具を持つ・持っている家具を置く
      context.register('command', 'carry', toggle);
      context.register('keybind', 'carry', { key: 'KeyG', label: '家具を持つ・置く', group: '操作' });
      // アクションメニューの「ツール → 家具配置」から、近くの家具の位置と向きを数値で変える
      context.menu.add('tools', () => ({
        label: '家具配置',
        icon: 'couch',
        order: 20,
        disabled: !canEditNearby(),
        run: editNearby,
        dialog: true
      }));

      // 上部のバーの「家具を持つ」「元に戻す」ボタン
      const toolbarButton = (label, run) => {
        const button = Object.assign(document.createElement('button'), { textContent: label, className: 'btn' });
        button.style.display = 'none';
        button.onclick = run;
        document.querySelector('.toolbar').append(button);
        context.onDispose(() => button.remove());
        return button;
      };
      const carryButton = toolbarButton('家具を持つ', toggle);
      carryButton.dataset.shortcut = 'carry';
      carryButton.dataset.shortcutLabel = '家具を持つ・置く';
      const cancelButton = toolbarButton('元に戻す', () => furniture.cancelCarry());
      context.on('frame', () => {
        if (!player()) return;
        const open = modal.isOpen();
        carryButton.style.display = !open && nearbyEditable() ? 'block' : 'none';
        cancelButton.style.display = furniture.getCarry() && !open ? 'block' : 'none';
      });
      return { ...furniture, toggle, editNearby, canEditNearby };
    }
  };
}
