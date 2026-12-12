// 部室8の両隣の部屋（番号 → 部屋）。照明・ドア・表示の切り替えで、番号から部屋を引く
import { room7 } from '../room7/structure.js';
import { room9 } from '../room9/structure.js';

export const adjacentRooms = { 7: room7, 9: room9 };
