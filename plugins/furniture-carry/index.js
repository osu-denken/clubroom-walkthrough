// 家具の持ち運び。metaroom の object-move プラグインに部屋の家具を渡し、持つ・置く・元に戻す操作を加える。
// 持ち運んでいる家具はマルチプレイで送り、ほかの参加者が持っている家具を表示する。
//
// 部屋は登録先 carry-room に、部屋の ID をキーとして次の値を登録し、そのあと init() を呼ぶ（最初の 1 件を使う）
//   movable: 持ち運べる家具（objects.movable）/ seats / colliders: 置いた物の当たり判定（objects.colliders）
//   room: その部屋の置ける範囲（object-move の room）/ rooms: 省略可。ほかに置ける部屋（object-move の rooms）
//   syncCarry(id, model): 省略可。持っている間の見た目を毎フレーム合わせる
// options（config/furniture-carry.json）: keyPrefix: 共有する物の ID の接頭辞
// API: init() と、object-move の API（getCarry・sampleCarry・isCarried など）に toggle()・editNearby()・canEditNearby() を加えたもの
import objectMove, { lang } from 'metaroom/plugins/object-move';

export default function furnitureCarry({ keyPrefix = 'furniture.' } = {}) {
  return {
    id: 'furniture-carry',
    lang,
    requires: ['furniture', 'player'],
    setup(context) {
      const { hooks } = context;
      const { modal, showToast } = context.ui;
      context.defineRegistry('carry-room');
      const player = () => context.player;
      // init() までは、家具を持たない状態として振る舞う
      const api = { getCarry: () => null, sampleCarry: () => null, isCarried: () => false, init };
      let furniture = null;
      let home = null;
      let rooms = {};
      let movable = new Map();
      const currentId = () => player()?.rooms.currentId();
      // 今いる部屋が家具を置ける部屋か。置いてある家具の部屋（元の部屋は null）が今いる部屋か
      const here = () => currentId() === home || Object.hasOwn(rooms, currentId());
      const inCurrentRoom = (f) => (f.target.room ?? home) === currentId();
      function init() {
        if (furniture) return;
        const entry = context.registry('carry-room').entries()[0];
        if (!entry) return;
        let options;
        [home, options] = entry;
        ({ movable, rooms = {} } = options);
        furniture = objectMove({
          objects: movable,
          room: options.room,
          rooms,
          home,
          currentRoom: currentId,
          seats: options.seats,
          colliders: options.colliders,
          player: () => player().group,
          isSeated: () => player().sitState.active,
          canCarry: () => !player().movement.isProne(),
          // 持ったままジャンプできる。空中では持ち上げたり置いたりしない
          canHandle: () => !player().movement.jump.active,
          ui: {
            isOpen: () => modal.isOpen('furniture'),
            open: () => modal.open('furniture'),
            close: () => modal.close('furniture')
          },
          syncCarry: options.syncCarry,
          showToast,
          keyPrefix
        }).setup(context);
        Object.assign(api, furniture);
      }

      // マルチプレイ: 持ち運んでいる家具を送り、ほかの参加者が持っている家具を表示する
      hooks.filter('multiplayer:action', (action) => (furniture ? { ...action, carry: furniture.getCarry() } : action));
      hooks.filter('multiplayer:receive-action', (action, raw) => ({
        ...action,
        carry: furniture?.validateCarry(raw.carry) ?? null
      }));
      hooks.on('multiplayer:remotes', (remotes, dt) => {
        if (!furniture) return;
        const carried = [];
        const now = performance.now();
        for (const remote of remotes) {
          const carry = remote.action?.carry;
          // 送り主がその家具を動かしている間だけ表示する
          if (!carry || now - remote.actionAt > 1500 || furniture.holder(carry.id) !== remote.id) {
            remote.overrides.carry = null;
            continue;
          }
          remote.overrides.carry = furniture.advanceRemoteCarry(carry, (now - remote.actionAt) / 1000);
          carried.push({ ...remote.overrides.carry, position: remote.position, heading: remote.heading });
        }
        furniture.updateCarry(carried, dt);
      });
      hooks.on('multiplayer:leave', () => furniture?.cancelCarry());

      // 家具を持っている間は、出入口などの最初に選ぶ操作（stage: first）と「置く」だけにする（ほかの部屋の条件より後に決める）
      const PLACE_ACTION = { verb: '置く', name: '家具', run: () => furniture.placeCarry() };
      const BLOCKED_ACTION = { ...PLACE_ACTION, verb: '配置できない位置' };
      const carryAction = () =>
        furniture.getCarry()?.phase !== 'hold' ? null : furniture.canPlaceCarry() ? PLACE_ACTION : BLOCKED_ACTION;
      hooks.filter(
        'action:select',
        (best, list) =>
          !furniture?.getCarry() || list.some(([entry, action]) => entry.stage === 'first' && action === best)
            ? best
            : carryAction(),
        { priority: 40 }
      );
      // 家具を持ち上げる・置く間は移動しない
      context.register('movement', 'furniture-carry', {
        active: () => furniture?.carryBusy() ?? false,
        update: () => false
      });
      // Esc で、持っている家具を元の位置に戻す（いちばん先に判定する）
      hooks.filter('escape', (done) => done || (furniture?.cancelCarry() ?? false), { priority: 10 });
      // 持ち運んでいる家具の上にある椅子には座らない
      hooks.guard('player:sit', (seat) => !seat || !furniture?.isSeatCarried(seat));
      // 今いる部屋に置いた家具（持ち運べる物）にも当たる
      hooks.filter('player:colliders', (list) => (furniture ? [...list, ...furniture.carriedColliders()] : list));
      // 上面の高さ（movable の top）を持つ家具には乗れる
      hooks.filter('player:supports', (list) => (furniture ? [...list, ...furniture.carriedColliders()] : list));

      const distanceTo = (target) => {
        const p = player().group.position;
        return Math.hypot(target.x - p.x, target.wz - p.z);
      };
      const nearestMovable = () =>
        [...movable.values()]
          .filter((f) => !furniture.isCarried(f.id) && inCurrentRoom(f) && distanceTo(f.target) < furniture.CARRY_REACH)
          .sort((a, b) => distanceTo(a.target) - distanceTo(b.target))[0];
      // 持ったり配置を変えたりできる近くの家具（なければ undefined）
      function nearbyEditable() {
        const p = player();
        if (!furniture || furniture.getCarry() || p.sitState.active || p.movement.isProne() || !here()) return;
        return nearestMovable();
      }
      const canEditNearby = () => Boolean(nearbyEditable());
      function editNearby() {
        const f = nearbyEditable();
        if (f && !modal.isOpen()) furniture.edit(f.id);
      }
      function toggle() {
        if (!furniture || modal.isOpen()) return;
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

      // 上部のバーの「元に戻す」ボタンと、タッチ操作の「家具を持つ」ボタン（家具の近くにいるときと、持っている間だけ表示する）
      const carryButton = Object.assign(document.createElement('button'), {
        id: 'btn-touch-carry',
        className: 'btn touch-icon',
        type: 'button',
        hidden: true,
        onclick: toggle
      });
      document.getElementById('touch-actions')?.append(carryButton);
      context.onDispose(() => carryButton.remove());
      let carryState = '';
      function showCarryButton() {
        const carry = furniture?.getCarry();
        const usable = carry ? carry.phase === 'hold' && furniture.canPlaceCarry() : canEditNearby();
        const state = `${Boolean(carry)}:${usable}`;
        if (state === carryState) return;
        carryState = state;
        carryButton.textContent = carry ? '家具を置く' : '家具を持つ';
        carryButton.hidden = !carry && !usable;
        carryButton.setAttribute('aria-pressed', String(Boolean(carry)));
        carryButton.setAttribute('aria-disabled', String(!usable));
      }
      const cancelButton = context.ui.frame.addButton({
        id: 'btn-cancel-carry',
        label: '元に戻す',
        onClick: () => furniture?.cancelCarry()
      });
      cancelButton.style.display = 'none';
      context.onDispose(() => cancelButton.remove());
      context.hooks.on('frame', () => {
        if (!player()) return;
        const open = modal.isOpen();
        showCarryButton();
        cancelButton.style.display = furniture?.getCarry() && !open ? '' : 'none';
      });
      return Object.assign(api, { toggle, editNearby, canEditNearby });
    }
  };
}
