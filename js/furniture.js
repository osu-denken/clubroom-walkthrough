import { movableFurniture, seats, halfW, halfD, ROOM_Z_OFFSET } from '../structure/room.js';
import { colliders } from './util.js';
export function readFurniture(id){const f=movableFurniture.get(id);return f?[f.group.position.x,f.group.position.z,f.group.rotation.y]:null;}
export function validateFurniture(id,v){
  const f=movableFurniture.get(id);
  if(!f||!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)||Math.abs(v[2])>Math.PI*2)return false;
  if(v.every((n,i)=>n===f.initial[i]))return true;
  const [x,z]=v,r=.34;
  if(Math.abs(x)+r>halfW||Math.abs(z)+r>halfD||z>halfD-.85)return false;
  if(colliders.some(c=>x+r>c.minX&&x-r<c.maxX&&z+r>c.minZ&&z-r<c.maxZ))return false;
  return !seats.some(seat=>seat!==f.seat&&Math.hypot(x-seat.x,z-seat.z)<.62);
}
export function applyFurniture(id,v){
  if(!validateFurniture(id,v))return false;
  const f=movableFurniture.get(id),[x,z,yaw]=v,delta=yaw-f.group.rotation.y;
  f.group.position.set(x,0,z);f.group.rotation.y=yaw;f.group.updateMatrix();f.group.updateMatrixWorld(true);
  f.seat.x=x;f.seat.z=z;f.seat.wz=z+ROOM_Z_OFFSET;f.seat.faceYaw+=delta;
  if(Number.isFinite(f.seat.approachYaw))f.seat.approachYaw+=delta;
  return true;
}
