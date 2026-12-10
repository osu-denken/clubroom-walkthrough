// 部室のドア（入口・隣の空き部屋・サーバーラック）。ドアノブへ手を伸ばし、開けてくぐり、閉める。
// どの部屋にいるか（部室・廊下・空き部屋）もここで管理する。
// 移動の処理には context.register('movement', 'doors', controller) で、ドアを使う間の動きを渡す
import * as THREE from 'three';

export function createDoors({
  world,
  layout,
  player: playerApi,
  posture,
  view,
  playEmote,
  advanceGait,
  playSfx,
  wrapAngle
}) {
  const { entranceDoor, entranceHandle, rackDoor, rackHandle, adjacentRooms } = world;
  const { doorHingeX, doorPassageX, doorPivotZ, doorSeamX, corrNorthZ, worldMaxZ } = layout;
  const { group: player, radius: PLAYER_RADIUS } = playerApi;
  const { isProne, isJumping, isSitting } = posture;
  const { firstPerson, yaw: cameraYaw } = view;
  const PASSAGE_SPEED = 1.6;
  const DOOR_SPEED = 3.8;
  const REACH_TIME = 0.32;
  const HAND_SWING_SPEED = 2.8;
  const HANDLE_REACH = 0.62;
  const gripPoint = new THREE.Vector3();
  const insideDoorStopZ = doorPivotZ - (doorHingeX - doorSeamX) - PLAYER_RADIUS - 0.05;
  let inCorridor = false;
  let inEmptyRoom = false;
  let adjacentRoomNumber = 9;
  const getAdjacentRoomNumber = () => adjacentRoomNumber;
  const getAdjacentRoomX = () => adjacentRooms[adjacentRoomNumber].group.position.x;
  let usingEmptyDoor = false;
  const isInEmptyRoom = () => inEmptyRoom;
  const isUsingEmptyDoor = () => usingEmptyDoor && isUsingEntrance();
  const activeDoor = () => (usingEmptyDoor ? adjacentRooms[adjacentRoomNumber].door : entranceDoor);
  const activeHandle = () => (usingEmptyDoor ? adjacentRooms[adjacentRoomNumber].handle : entranceHandle);
  let entrancePhase = 'closed';
  let rackPhase = 'idle';
  let reachTime = 0;
  let doorFaceYaw = 0;

  const isInCorridor = () => inCorridor;
  const isUsingEntrance = () => entrancePhase !== 'closed';
  const isUsingDoor = () => isUsingEntrance() || rackPhase !== 'idle';

  function doorHandleDistance(handle) {
    handle.getWorldPosition(gripPoint);
    return Math.hypot(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
  }

  const rackHandleDistance = () => doorHandleDistance(rackHandle);
  function canUseRack() {
    return (
      !isUsingDoor() &&
      !isProne() &&
      !isJumping() &&
      !isSitting() &&
      player.position.y === 0 &&
      rackHandleDistance() <= HANDLE_REACH
    );
  }

  function canUseEntrance() {
    return (
      !isUsingDoor() &&
      !isProne() &&
      !isJumping() &&
      player.position.y === 0 &&
      !inEmptyRoom &&
      doorHandleDistance(entranceHandle) <= HANDLE_REACH
    );
  }
  function nearbyAdjacentRoom() {
    const numbers = inEmptyRoom ? [adjacentRoomNumber] : [7, 9];
    return numbers.find((n) => doorHandleDistance(adjacentRooms[n].handle) <= HANDLE_REACH);
  }
  function canUseEmptyDoor() {
    return (
      (inCorridor || inEmptyRoom) &&
      !isUsingDoor() &&
      !isProne() &&
      !isJumping() &&
      player.position.y === 0 &&
      nearbyAdjacentRoom() !== undefined
    );
  }

  function useEntrance() {
    if (!canUseEntrance()) return;
    usingEmptyDoor = false;
    doorFaceYaw = Math.atan2(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
    entrancePhase = 'turn';
  }
  function useEmptyDoor() {
    if (!canUseEmptyDoor()) return;
    adjacentRoomNumber = nearbyAdjacentRoom();
    doorHandleDistance(adjacentRooms[adjacentRoomNumber].handle);
    usingEmptyDoor = true;
    doorFaceYaw = Math.atan2(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
    entrancePhase = 'turn';
  }

  function setRackOpen(open) {
    if (!canUseRack()) return;
    rackDoor.userData.open = open;
    doorFaceYaw = Math.atan2(gripPoint.x - player.position.x, gripPoint.z - player.position.z);
    rackPhase = 'turn';
  }

  function reachForDoor(handle, localX, localZ, holdTime) {
    reachTime = 0;
    playEmote('open-door', {
      duration: REACH_TIME + holdTime + 0.18,
      aim: (t) => ({
        rightTarget: handle.localToWorld(gripPoint.set(localX, 0, localZ)),
        rightPalm: [0, 0, 1],
        weight: 1 - THREE.MathUtils.smoothstep(t, REACH_TIME + holdTime, REACH_TIME + holdTime + 0.18)
      }),
      body: () => ({ lean: 12 }),
      grip: (t) => (t >= REACH_TIME * 0.75 && t < REACH_TIME + holdTime ? 0.7 : 0)
    });
  }

  function updateDoors(dt) {
    const unlatchTime = REACH_TIME * 0.76;
    if (rackPhase === 'reach' && rackDoor.userData.open && reachTime < unlatchTime && reachTime + dt >= unlatchTime) {
      playSfx('rack-open');
    }
    if (rackPhase === 'reach' || entrancePhase === 'reach') reachTime += dt;
    if (rackPhase === 'reach' && reachTime >= REACH_TIME) {
      rackPhase = 'swing';
    }
    if (entrancePhase === 'reach' && reachTime >= REACH_TIME) {
      entrancePhase = 'opening';
      playSfx('entrance-open');
    }

    if (rackPhase === 'swing') {
      const target = rackDoor.userData.open ? -Math.PI / 2 : 0;
      const step = HAND_SWING_SPEED * dt;
      const delta = target - rackDoor.rotation.y;
      if (Math.abs(delta) <= step) {
        rackDoor.rotation.y = target;
        rackPhase = 'idle';
        if (target === 0) playSfx('rack-close');
      } else {
        rackDoor.rotation.y += Math.sign(delta) * step;
      }
    }

    if (entrancePhase === 'opening') {
      activeDoor().rotation.y = Math.max(-Math.PI / 2, activeDoor().rotation.y - HAND_SWING_SPEED * dt);
      if (activeDoor().rotation.y === -Math.PI / 2) entrancePhase = 'crossing';
    }
    if (entrancePhase === 'closing') {
      activeDoor().rotation.y = Math.min(0, activeDoor().rotation.y + DOOR_SPEED * dt);
      if (activeDoor().rotation.y === 0) {
        entrancePhase = 'closed';
        playSfx('entrance-close');
      }
    }
  }

  function walkToDoor(dt, dx, dz) {
    const pos = player.position;
    const distance = Math.hypot(dx, dz);
    const step = Math.min(distance, PASSAGE_SPEED * dt);
    if (distance > 0) {
      pos.x += (dx * step) / distance;
      pos.z += (dz * step) / distance;
      const yaw = firstPerson() ? cameraYaw() : Math.atan2(dx, dz);
      player.rotation.y += wrapAngle(yaw - player.rotation.y) * Math.min(1, dt * 12);
      advanceGait(dt, PASSAGE_SPEED);
    }
    return step > 0;
  }

  function turnToDoor(dt, isRack) {
    const delta = wrapAngle(doorFaceYaw - player.rotation.y);
    player.rotation.y += THREE.MathUtils.clamp(delta, -7 * dt, 7 * dt);
    if (Math.abs(delta) > 7 * dt) return;
    if (isRack) {
      rackPhase = 'reach';
      reachForDoor(rackHandle, 0.03, 0, Math.PI / 2 / HAND_SWING_SPEED);
    } else {
      entrancePhase = 'reach';
      reachForDoor(activeHandle(), 0, inCorridor ? 0.06 : -0.06, 0.18);
    }
  }

  function moveThroughEntrance(dt) {
    const pos = player.position;
    if (entrancePhase === 'turn') turnToDoor(dt, false);
    if (entrancePhase !== 'crossing') return false;

    const destinationZ = inCorridor ? insideDoorStopZ : corrNorthZ + 0.75;
    const passageX = doorPassageX + (usingEmptyDoor ? getAdjacentRoomX() : 0);
    const dx = passageX - pos.x;
    // 開口部へ斜めに寄り、体が枠をかわせる位置に来てから敷居をまたぐ
    const clearance = (doorHingeX - doorSeamX) / 2 - PLAYER_RADIUS - 0.04;
    const nearZ = inCorridor
      ? Math.min(pos.z, Math.max(corrNorthZ + PLAYER_RADIUS + 0.02, destinationZ))
      : Math.max(pos.z, Math.min(worldMaxZ - PLAYER_RADIUS - 0.02, destinationZ));
    const dz = (Math.abs(dx) > clearance ? nearZ : destinationZ) - pos.z;
    const walking = walkToDoor(dt, dx, dz);
    if (Math.hypot(pos.x - passageX, pos.z - destinationZ) < 0.001) {
      inCorridor = !inCorridor;
      inEmptyRoom = usingEmptyDoor && !inCorridor;
      entrancePhase = 'closing';
    }
    return walking;
  }

  // 他の参加者から届いたドアの状態。自分の開け閉めの動きは始めない
  function applyRemoteRack(open) {
    rackDoor.userData.open = open;
    if (rackPhase === 'idle') rackDoor.rotation.y = open ? -Math.PI / 2 : 0;
  }
  function readEntranceOpen(number) {
    const door = number === 8 ? entranceDoor : adjacentRooms[number].door;
    return door.rotation.y < -0.01;
  }
  function applyRemoteEntrance(number, open) {
    const door = number === 8 ? entranceDoor : adjacentRooms[number].door;
    if (entrancePhase !== 'closed' && activeDoor() === door) return;
    door.rotation.y = open ? -Math.PI / 2 : 0;
  }

  // 移動の処理から呼ぶ。ドアを使っている間は、通常の移動の代わりにドアまで歩く・くぐる動きを行う
  const controller = {
    active: () => isUsingDoor(),
    update(dt) {
      if (isUsingEntrance()) return moveThroughEntrance(dt);
      if (rackPhase === 'turn') turnToDoor(dt, true);
      return false;
    }
  };

  return {
    controller,
    getAdjacentRoomNumber,
    getAdjacentRoomX,
    isInEmptyRoom,
    isUsingEmptyDoor,
    isInCorridor,
    isUsingEntrance,
    isUsingDoor,
    rackHandleDistance,
    canUseRack,
    canUseEntrance,
    canUseEmptyDoor,
    useEntrance,
    useEmptyDoor,
    setRackOpen,
    updateDoors,
    applyRemoteRack,
    readEntranceOpen,
    applyRemoteEntrance
  };
}

// プラグインとして登録する。options は createDoors と同じ
export default function doors(options) {
  return {
    id: 'doors',
    setup(context) {
      const api = createDoors(options);
      context.register('movement', 'doors', api.controller);
      // 扉の開閉を参加者と共有する。options.shared で共有のキーを決める（省略すると共有しない）
      const shared = options.shared;
      if (shared?.rack)
        context.shared.define(shared.rack, {
          read: () => !!options.world.rackDoor.userData.open,
          apply: api.applyRemoteRack,
          validate: (v) => typeof v === 'boolean'
        });
      for (const [number, key] of Object.entries(shared?.entrances ?? {}))
        context.shared.define(key, {
          read: () => api.readEntranceOpen(Number(number)),
          apply: (v) => api.applyRemoteEntrance(Number(number), v),
          validate: (v) => typeof v === 'boolean'
        });
      return api;
    }
  };
}
