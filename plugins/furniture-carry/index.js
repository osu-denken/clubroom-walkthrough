// 家具の持ち運び。metaroom の object-move プラグインに部屋の家具を渡し、持つ・置く・元に戻す操作を加える。
// 持ち運んでいる家具はマルチプレイで送り、ほかの参加者が持っている家具を表示する。
//
// 部屋は登録先 carry-room に、エリアの ID をキーとして次の値を登録し、そのあと init() を呼ぶ（最初の 1 件を使う）
//   movable: 持ち運べる家具（objects.movable）/ seats / colliders: 置いた物の当たり判定（objects.colliders）
//   area: その部屋の置ける範囲（object-move の area）/ areas: 省略可。ほかに置けるエリア（object-move の areas）
//   syncCarry(id, model): 省略可。持っている間の見た目を毎フレーム合わせる
// options（config/furniture-carry.json）: keyPrefix: 共有状態のキーの接頭辞
// API: init() と、object-move の API（getCarry・sampleCarry・isCarried など）に toggle()・editNearby()・canEditNearby() を加えたもの
import objectMove, { lang } from 'metaroom/plugins/object-move';
import { wrapAngle } from 'metaroom';

export default function furnitureCarry({ keyPrefix = 'furniture.' } = {}) {
  return {
    id: 'furniture-carry',
    lang,
    requires: ['furniture'],
    optional: ['multiplayer'],
    setup(context) {
      const { hooks, modal, showToast } = context;
      context.defineRegistry('carry-room');
      const player = () => context.player;
      // マルチプレイ（読み込まれていなければ undefined）
      const multiplayer = () => context.plugin('multiplayer', { optional: true });
      // init() までは、家具を持たない状態として振る舞う
      const api = { getCarry: () => null, sampleCarry: () => null, isCarried: () => false, init };
      let furniture = null;
      let room = null;
      let areas = {};
      let movable = new Map();
      const currentId = () => player()?.areas.currentId();
      // 今いるエリアが家具を置けるエリアか。置いてある家具のエリア（元の部屋は null）が今いるエリアか
      const here = () => currentId() === room || Object.hasOwn(areas, currentId());
      const inCurrentArea = (f) => (f.target.area ?? room) === currentId();
      function init() {
        if (furniture) return;
        const entry = context.registry('carry-room').entries()[0];
        if (!entry) return;
        let options;
        [room, options] = entry;
        ({ movable, areas = {} } = options);
        furniture = objectMove({
          objects: movable,
          area: options.area,
          areas,
          home: room,
          currentArea: currentId,
          seats: options.seats,
          colliders: options.colliders,
          player: () => player().group,
          locks: () => multiplayer()?.locks,
          flush: async (key) => (await multiplayer()?.flush(key)) ?? true,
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
          wrapAngle,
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
      // 今いるエリアに置いた家具（持ち運べる物）にも当たる
      hooks.filter('player:colliders', (list) => (furniture ? [...list, ...furniture.carriedColliders()] : list));
      // 上面の高さ（movable の top）を持つ家具には乗れる
      hooks.filter('player:supports', (list) => (furniture ? [...list, ...furniture.carriedColliders()] : list));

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

      // 上部のバーの「元に戻す」ボタンと、タッチ操作の「家具を持つ」ボタン（近くに家具がなければ薄く表示する）
      const toolbarButton = (label, run) => {
        const button = Object.assign(document.createElement('button'), { textContent: label, className: 'btn' });
        button.style.display = 'none';
        button.onclick = run;
        document.querySelector('.toolbar').append(button);
        context.onDispose(() => button.remove());
        return button;
      };
      const carryButton = document.getElementById('btn-touch-carry');
      carryButton.addEventListener('click', toggle);
      context.onDispose(() => carryButton.removeEventListener('click', toggle));
      let carryState = '';
      function showCarryButton() {
        const carry = furniture?.getCarry();
        const usable = carry ? carry.phase === 'hold' && furniture.canPlaceCarry() : canEditNearby();
        const state = `${Boolean(carry)}:${usable}`;
        if (state === carryState) return;
        carryState = state;
        carryButton.textContent = carry ? '家具を置く' : '家具を持つ';
        carryButton.setAttribute('aria-disabled', String(!usable));
      }
      const cancelButton = toolbarButton('元に戻す', () => furniture?.cancelCarry());
      context.on('frame', () => {
        if (!player()) return;
        const open = modal.isOpen();
        showCarryButton();
        cancelButton.style.display = furniture?.getCarry() && !open ? 'block' : 'none';
      });
      return Object.assign(api, { toggle, editNearby, canEditNearby });
    }
  };
}
