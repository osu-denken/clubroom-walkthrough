// 部室のドア（入口・隣の空き部屋・サーバーラック）。ドアノブへ手を伸ばし、開けてくぐり、閉める。
// 入口と空き部屋の扉は metaroom の portal プラグインの出入口として登録し、どのエリア
// （room8・corridor・room7・room9）にいるかは portal が管理する。サーバーラックは開け閉めだけの扉とする
//
// 部屋は登録先 door-world に { world, layout } を登録し、そのあと init() を呼ぶ（最初の 1 件を使う）
//   world: 扉とドアノブ（entranceDoor・entranceHandle・rackDoor・rackHandle・adjacentRooms・gameDoor）/ layout: 扉まわりの寸法
// options（config/doors.json）: area（最初にいるエリア）・radius（プレイヤーの半径）・shared（扉の開閉を共有するキー。省略すると共有しない）
// フック: 判定 doors:use（false を返すと、扉を使えない）
import * as THREE from 'three';
import { VIEW, wrapAngle } from 'metaroom';
import portal from 'metaroom/plugins/portal';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const DOOR_SPEED = 3.8;
const REACH_TIME = 0.32;
const HAND_SWING_SPEED = 2.8;
const HANDLE_REACH = 0.62;
// 誰かが通るために開けた扉を、開いたままにしておく時間（秒）。通り抜けるのにかかる時間より長くする
const LEFT_OPEN_TIME = 8;

function createDoors(context, { world, layout, player: playerApi, posture, canUse, playEmote, playSfx }) {
  const { t } = context;
  const { entranceDoor, entranceHandle, rackDoor, rackHandle, adjacentRooms, gameDoor } = world;
  // 開け閉めする扉は、行列の再計算を止めない（metaroom の freezeStatic）
  for (const door of [entranceDoor, rackDoor, gameDoor.door, ...Object.values(adjacentRooms).map((room) => room.door)])
    door.userData.moving = true;
  const { doorHingeX, doorPassageX, doorPivotZ, doorSeamX, corrNorthZ, corrSouthZ, worldMaxZ, gameDoorPassageX } =
    layout;
  const { group: player, radius: PLAYER_RADIUS } = playerApi;
  const gripPoint = new THREE.Vector3();
  const soundPoint = new THREE.Vector3();
  // 扉の音はドアノブの位置で鳴らす（参加者の画面でもその位置の音として鳴る）
  const playAt = (name, handle) => playSfx(`doors/${name}`, handle.getWorldPosition(soundPoint));
  const insideDoorStopZ = doorPivotZ - (doorHingeX - doorSeamX) - PLAYER_RADIUS - 0.05;
  let rackPhase = 'idle';
  let reachTime = 0;
  let doorFaceYaw = 0;

  function handleDistance(handle) {
    handle.getWorldPosition(gripPoint);
    return Math.hypot(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
  }
  function faceHandle(handle) {
    handleDistance(handle);
    doorFaceYaw = Math.atan2(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
  }
  // ドアノブの方を向く。向き終えたら true を返す
  function turnToDoor(dt) {
    const delta = wrapAngle(doorFaceYaw - player.rotation.y);
    player.rotation.y += THREE.MathUtils.clamp(delta, -7 * dt, 7 * dt);
    return Math.abs(delta) <= 7 * dt;
  }
  function reachForDoor(handle, localX, localZ, holdTime) {
    reachTime = 0;
    playEmote('open-door', {
      duration: REACH_TIME + holdTime + 0.18,
      aim: (time) => ({
        rightTarget: handle.localToWorld(gripPoint.set(localX, 0, localZ)),
        rightPalm: [0, 0, 1],
        weight: 1 - THREE.MathUtils.smoothstep(time, REACH_TIME + holdTime, REACH_TIME + holdTime + 0.18)
      }),
      body: () => ({ lean: 12 }),
      grip: (time) => (time >= REACH_TIME * 0.75 && time < REACH_TIME + holdTime ? 0.7 : 0)
    });
  }

  // 相手のアバターがドアに手を伸ばす動き。相手にいちばん近いドアノブへ手を伸ばす
  const allHandles = () => [
    { handle: entranceHandle, hold: 0.18 },
    { handle: gameDoor.handle, hold: 0.18 },
    ...Object.values(adjacentRooms).map((room) => ({ handle: room.handle, hold: 0.18 })),
    { handle: rackHandle, hold: Math.PI / 2 / HAND_SWING_SPEED, x: 0.03 }
  ];
  const remoteGrip = new THREE.Vector3();
  const nearestHandle = (actor) => {
    let best = null;
    let bestDistance = Infinity;
    for (const item of allHandles()) {
      item.handle.getWorldPosition(remoteGrip);
      const distance = Math.hypot(remoteGrip.x - actor.position.x, remoteGrip.z - actor.position.z);
      if (distance < bestDistance) [best, bestDistance] = [item, distance];
    }
    return best;
  };
  const remoteOpenDoor = {
    duration: REACH_TIME + Math.PI / 2 / HAND_SWING_SPEED + 0.18,
    aim(time, remote) {
      const item = remote?.actor && nearestHandle(remote.actor);
      if (!item) return {};
      return {
        rightTarget: item.handle.localToWorld(remoteGrip.set(item.x ?? 0, 0, 0)),
        rightPalm: [0, 0, 1],
        weight: 1 - THREE.MathUtils.smoothstep(time, REACH_TIME + item.hold, REACH_TIME + item.hold + 0.18)
      };
    },
    body: () => ({ lean: 12 }),
    grip: (time) => (time >= REACH_TIME * 0.75 && time < REACH_TIME + 0.18 ? 0.7 : 0)
  };
  context.register('avatar-action', 'open-door', () => remoteOpenDoor);

  // 入口と空き部屋の扉（portal の出入口）。通る前に向きを変えて手を伸ばし、扉を開ける。通った後に閉める
  function passage({ id, areas, door, handle, name, offsetX = () => 0 }) {
    let phase = 'turn';
    return {
      id,
      areas,
      anchor: handle,
      reach: HANDLE_REACH,
      verb: () => t('doors.enter'),
      name: () => t(name),
      door,
      destination: (from) => ({
        x: doorPassageX + offsetX(),
        z: from === 'corridor' ? insideDoorStopZ : corrNorthZ + 0.75
      }),
      // 開口部へ斜めに寄り、体が枠をかわせる位置に来てから敷居をまたぐ
      waypoint(from, pos, destination) {
        const clearance = (doorHingeX - doorSeamX) / 2 - PLAYER_RADIUS - 0.04;
        if (Math.abs(destination.x - pos.x) <= clearance) return destination;
        const nearZ =
          from === 'corridor'
            ? Math.min(pos.z, Math.max(corrNorthZ + PLAYER_RADIUS + 0.02, destination.z))
            : Math.max(pos.z, Math.min(worldMaxZ - PLAYER_RADIUS - 0.02, destination.z));
        return { x: destination.x, z: nearZ };
      },
      prepare(dt, { from }) {
        if (phase === 'turn') {
          // ほかの参加者に合わせて動かしている途中なら止め、ここからは自分の動きで開ける
          remoteTargets.delete(door);
          faceHandle(handle);
          if (!turnToDoor(dt)) return false;
          phase = 'reach';
          reachForDoor(handle, 0, from === 'corridor' ? 0.06 : -0.06, 0.18);
        }
        if (phase === 'reach') {
          reachTime += dt;
          if (reachTime < REACH_TIME) return false;
          phase = 'opening';
          playAt('entrance-open', handle);
        }
        door.rotation.y = Math.max(-Math.PI / 2, door.rotation.y - HAND_SWING_SPEED * dt);
        if (door.rotation.y > -Math.PI / 2) return false;
        phase = 'turn';
        reachTime = 0;
        return true;
      },
      finish(dt) {
        door.rotation.y = Math.min(0, door.rotation.y + DOOR_SPEED * dt);
        if (door.rotation.y < 0) return false;
        playAt('entrance-close', handle);
        return true;
      }
    };
  }
  const portals = [
    passage({
      id: 'room8',
      areas: ['room8', 'corridor'],
      door: entranceDoor,
      handle: entranceHandle,
      name: 'doors.entrance'
    }),
    ...[7, 9].map((n) =>
      passage({
        id: `room${n}`,
        areas: ['corridor', `room${n}`],
        door: adjacentRooms[n].door,
        handle: adjacentRooms[n].handle,
        name: 'doors.emptyRoom',
        offsetX: () => adjacentRooms[n].group.position.x
      })
    )
  ];
  // 大産電研大学の入口（廊下の南側の扉）。ゲームのエリアは離れた空間として扱うため、扉を開けた後に移す
  const GAME_AREA = 'university-001';
  const gameEntrance = passage({
    id: 'university-entry',
    areas: ['corridor', GAME_AREA],
    door: gameDoor.door,
    handle: gameDoor.handle,
    name: 'doors.university'
  });
  portals.push({
    ...gameEntrance,
    // ゲームの側では、正面玄関（001）の手前の扉を使う
    anchor: {
      getWorldPosition: (target) =>
        portalApi.area() === GAME_AREA ? target.set(0, 1, 5.05) : gameDoor.handle.getWorldPosition(target)
    },
    teleport: true,
    destination: (from) => (from === 'corridor' ? { x: 0, z: 4.35 } : { x: gameDoorPassageX, z: corrSouthZ - 0.75 }),
    facing: () => Math.PI,
    prepare(dt, info) {
      if (info.from === 'corridor') return gameEntrance.prepare(dt, info);
      // 廊下の扉は離れた場所にあるため、手を伸ばさずに開ける
      remoteTargets.delete(gameDoor.door);
      gameDoor.door.rotation.y = Math.max(-Math.PI / 2, gameDoor.door.rotation.y - HAND_SWING_SPEED * dt);
      return gameDoor.door.rotation.y <= -Math.PI / 2;
    }
  });
  const portalApi = context.plugin('portal');
  // 離れたエリアは部室や廊下と同じ座標に重なるため、移り終えるまで表示しない
  context.hooks.filter('area:visible', (visible, id) => {
    const current = portalApi.current();
    return current?.portal.teleport && current.phase === 'prepare' && id === current.to ? false : visible;
  });
  for (const item of portals) context.onDispose(portalApi.add(item));

  const area = () => portalApi.area();
  const isInCorridor = () => area() === 'corridor';
  const isUsingEntrance = () => portalApi.isUsing();
  const isUsingDoor = () => isUsingEntrance() || rackPhase !== 'idle';

  // サーバーラック（開け閉めだけの扉）
  const rackHandleDistance = () => handleDistance(rackHandle);
  const canUseRack = () =>
    !isUsingDoor() &&
    !posture.isProne() &&
    !posture.isJumping() &&
    !posture.isSitting() &&
    canUse() &&
    player.position.y === 0 &&
    rackHandleDistance() <= HANDLE_REACH;
  function setRackOpen(open) {
    if (!canUseRack()) return;
    rackDoor.userData.open = open;
    // 届いた状態へ回している途中なら止める（逆向きに回し合って、扉が動かなくなるのを防ぐ）
    remoteTargets.delete(rackDoor);
    faceHandle(rackHandle);
    rackPhase = 'turn';
  }
  // ほかの参加者が開け閉めした扉は、届いた状態へ回して動かす
  const remoteTargets = new Map();
  // 通っている途中で接続が切れた参加者などが開けたままにした扉を閉める
  const openTimes = new Map();
  function closeLeftOpenDoors(dt) {
    for (const { door } of portals) {
      const open = door.rotation.y < -0.01 && portalApi.current()?.portal.door !== door;
      const time = open ? (openTimes.get(door) ?? 0) + dt : 0;
      openTimes.set(door, time);
      if (time > LEFT_OPEN_TIME) remoteTargets.set(door, 0);
    }
  }
  function updateRemoteDoors(dt) {
    for (const [door, target] of remoteTargets) {
      const delta = target - door.rotation.y;
      const step = (target < 0 ? HAND_SWING_SPEED : DOOR_SPEED) * dt;
      if (Math.abs(delta) <= step) {
        door.rotation.y = target;
        remoteTargets.delete(door);
      } else door.rotation.y += Math.sign(delta) * step;
    }
  }
  function updateRack(dt) {
    closeLeftOpenDoors(dt);
    updateRemoteDoors(dt);
    const unlatchTime = REACH_TIME * 0.76;
    if (rackPhase === 'reach') {
      if (rackDoor.userData.open && reachTime < unlatchTime && reachTime + dt >= unlatchTime)
        playAt('rack-open', rackHandle);
      reachTime += dt;
      if (reachTime >= REACH_TIME) rackPhase = 'swing';
    }
    if (rackPhase === 'swing') {
      const target = rackDoor.userData.open ? -Math.PI / 2 : 0;
      const step = HAND_SWING_SPEED * dt;
      const delta = target - rackDoor.rotation.y;
      if (Math.abs(delta) <= step) {
        rackDoor.rotation.y = target;
        rackPhase = 'idle';
        reachTime = 0;
        if (target === 0) playAt('rack-close', rackHandle);
      } else {
        rackDoor.rotation.y += Math.sign(delta) * step;
      }
    }
  }
  // ラックの方を向く間は、通常の移動の代わりにこの動きを行う
  const rackController = {
    active: () => rackPhase === 'turn',
    update(dt) {
      if (turnToDoor(dt)) {
        rackPhase = 'reach';
        reachForDoor(rackHandle, 0.03, 0, Math.PI / 2 / HAND_SWING_SPEED);
      }
      return false;
    }
  };
  const rackTarget = { x: 0, wz: 0 };
  const rackAction = () => {
    rackHandle.getWorldPosition(gripPoint);
    rackTarget.x = gripPoint.x;
    rackTarget.wz = gripPoint.z;
    const open = !!rackDoor.userData.open;
    return {
      target: rackTarget,
      margin: 0.3,
      verb: t(open ? 'doors.close' : 'doors.open'),
      name: t('doors.rack'),
      available: canUseRack,
      run: () => setRackOpen(!open)
    };
  };

  // ほかの参加者から届いたドアの状態。自分の開け閉めの動きは始めない
  function applyRemoteRack(open) {
    rackDoor.userData.open = open;
    if (rackPhase === 'idle') remoteTargets.set(rackDoor, open ? -Math.PI / 2 : 0);
  }
  const doorOf = (id) => ({ 8: entranceDoor, university: gameDoor.door })[id] ?? adjacentRooms[id].door;
  // 届いた状態へ回している途中は、回し終えた後の状態を返す（途中の状態を送り返すと、扉が逆に動いてしまう）
  const readEntranceOpen = (number) => {
    const door = doorOf(number);
    return (remoteTargets.get(door) ?? door.rotation.y) < -0.01;
  };
  function applyRemoteEntrance(number, open) {
    if (portalApi.current()?.portal.door === doorOf(number)) return;
    remoteTargets.set(doorOf(number), open ? -Math.PI / 2 : 0);
  }

  return {
    rackController,
    rackAction,
    isInCorridor,
    isUsingEntrance,
    isUsingDoor,
    rackHandleDistance,
    canUseRack,
    setRackOpen,
    updateDoors: updateRack,
    applyRemoteRack,
    readEntranceOpen,
    applyRemoteEntrance
  };
}

export default function doors({ area, radius = 0.26, shared = {} } = {}) {
  return {
    id: 'doors',
    lang,
    requires: ['player'],
    optional: ['audio'],
    setup(context) {
      const { hooks } = context;
      context.defineRegistry('door-world');
      const api = { init };
      let ready = false;
      function init() {
        const entry = context.registry('door-world').entries()[0];
        if (ready || !entry) return;
        ready = true;
        const { world, layout } = entry[1];
        const { player } = context;
        const body = { group: player.group, radius };
        const posture = {
          isProne: () => player.movement.isProne(),
          isJumping: () => player.movement.jump.active,
          isSitting: () => player.sitState.active
        };
        const canUse = () => hooks.check('doors:use');
        // どのエリアにいるかと、出入口を通る動きは metaroom の portal が行う
        context.use(
          portal({
            area,
            player: body,
            view: {
              firstPerson: () => player.view.state.mode === VIEW.FIRST,
              yaw: () => player.view.state.yaw,
              setYaw: (yaw) => (player.view.state.yaw = yaw)
            },
            posture,
            canUse,
            advanceGait: (dt, speed) => player.gait.advance(dt, speed)
          })
        );
        Object.assign(
          api,
          createDoors(context, {
            world,
            layout,
            player: body,
            posture,
            canUse,
            playEmote: (id, def) => player.playEmote(id, def),
            playSfx: (name, at) => context.plugin('audio', { optional: true })?.playSfx(name, { at })
          })
        );
        context.register('movement', 'rack', api.rackController);
        context.register('interactable', 'rack', { action: api.rackAction });
        hooks.on('player:before-update', (dt) => api.updateDoors(dt));
        // 扉の開け閉め・くぐる間は、近くの操作を選ばず、姿勢を変えず、座らない。入口をくぐる間は、しゃがみ・ジャンプで高さを変えない
        for (const name of ['action:find', 'player:swing', 'player:posture', 'player:lie-down', 'player:sit'])
          hooks.guard(name, () => !api.isUsingDoor());
        hooks.guard('player:height', () => !api.isUsingEntrance());
        if (shared.rack)
          context.shared.define(shared.rack, {
            read: () => !!world.rackDoor.userData.open,
            apply: api.applyRemoteRack,
            validate: (v) => typeof v === 'boolean'
          });
        for (const [number, key] of Object.entries(shared.entrances ?? {}))
          context.shared.define(key, {
            read: () => api.readEntranceOpen(number),
            apply: (v) => api.applyRemoteEntrance(number, v),
            validate: (v) => typeof v === 'boolean'
          });
      }
      return api;
    }
  };
}
