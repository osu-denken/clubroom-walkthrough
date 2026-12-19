export const ROOM_W = 3.85;
export const ROOM_D = 8.4;
export const ROOM_H = 2.85;
export const halfW = ROOM_W / 2;
export const halfD = ROOM_D / 2;
export const doorCenterX = -0.38;
export const doorWidth = 1.46;
export const doorHeight = 2.12;
export const CORRIDOR_WALL_THICKNESS = 0.14;
// 廊下側から見て右が可動扉、左が固定扉
export const doorSeamX = doorCenterX - 0.24;
export const doorHingeX = doorCenterX + doorWidth / 2 - 0.032;
export const doorPivotZ = halfD + CORRIDOR_WALL_THICKNESS / 2;
export const doorPassageX = (doorHingeX + doorSeamX) / 2;
export const CORRIDOR_WIDTH_Z = 2.35;
export const CORRIDOR_LENGTH_X = 18;
export const halfCorrL = CORRIDOR_LENGTH_X / 2;
export const corrNorthZ = halfD + CORRIDOR_WALL_THICKNESS;
export const corrSouthZ = corrNorthZ + CORRIDOR_WIDTH_Z;
// 廊下の南側にある、大産電研大学の入口（扉の中心の x と、通るときに立つ x）
export const gameDoorX = 2.4;
export const gameDoorPassageX = gameDoorX + doorCenterX - doorPassageX;

export const emptyRoomX = 4.8 - doorCenterX;

export const modelRoomX = -5.2 - doorCenterX;
