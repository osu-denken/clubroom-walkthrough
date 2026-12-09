import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export const MAX_AVATAR_BYTES = 128 * 1024 * 1024;
export async function avatarHash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b=>b.toString(16).padStart(2,'0')).join('');
}
export async function encodeAvatar(root,quality='original',onProgress=()=>{}) {
  if(!root)throw Error('モデルが読み込まれていません');
  const temporary=new Set(),materials=new Map();
  // Object3D.clone serializes userData, so omit runtime VRM references while cloning.
  const metadata=new Map();
  let model;
  try{root.traverse(o=>{metadata.set(o,o.userData);o.userData={};});model=clone(root);}
  finally{for(const [o,data] of metadata)o.userData=data;}
  try{
    model.traverse(o=>{
      if(!o.isMesh)return;
      const convert=m=>{
        if(!m)return m;
        if(materials.has(m))return materials.get(m);
        const supported=m.isMeshStandardMaterial||m.isMeshBasicMaterial||m.isMeshPhongMaterial||m.isMeshLambertMaterial;
        const copy=supported?new m.constructor().copy(m):new THREE.MeshStandardMaterial({color:m.color?.isColor?m.color:0xffffff,map:m.map||null,transparent:!!m.transparent,opacity:m.opacity??1,alphaTest:m.alphaTest??0,side:m.side??THREE.FrontSide,roughness:1});
        copy.userData={};temporary.add(copy);materials.set(m,copy);return copy;
      };
      o.material=Array.isArray(o.material)?o.material.map(convert):convert(o.material);
    });
    model.updateMatrixWorld(true);
    const sizes={original:[Infinity,4096,2048,1024,512],high:[4096,2048,1024,512],medium:[2048,1024,512],low:[1024,512]};
    for(const maxTextureSize of sizes[quality]||sizes.original){
      onProgress(maxTextureSize);
      const bytes=await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true,maxTextureSize});
      if(bytes instanceof ArrayBuffer&&bytes.byteLength<=MAX_AVATAR_BYTES)return {bytes,hash:await avatarHash(bytes)};
    }
    throw Error('変換後のモデルが128 MiBを超えています');
  }finally{for(const m of temporary)m.dispose();model.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.dispose();});}
}
export async function encryptAvatar(bytes) {
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  return {bytes:await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes),iv,key:await crypto.subtle.exportKey('raw',key)};
}
export async function decryptAvatar({bytes,iv,key}) {
  const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['decrypt']);
  return crypto.subtle.decrypt({name:'AES-GCM',iv},k,bytes);
}
function dispose(root) {
  const resources=new Set();
  root.traverse(o=>{if(o.geometry)resources.add(o.geometry);for(const m of [].concat(o.material||[])){resources.add(m);for(const v of Object.values(m))if(v?.isTexture)resources.add(v);}});
  for(const r of resources)r.dispose?.();
}
function estimateModelBytes(root){
  const buffers=new Set(),textures=new Set();let total=0;
  const attribute=a=>{const b=a?.array?.buffer||a?.data?.array?.buffer;if(b&&!buffers.has(b)){buffers.add(b);total+=b.byteLength;}};
  root.traverse(o=>{
    if(o.geometry){attribute(o.geometry.index);for(const a of Object.values(o.geometry.attributes))attribute(a);for(const list of Object.values(o.geometry.morphAttributes))for(const a of list)attribute(a);}
    for(const m of [].concat(o.material||[]))for(const t of Object.values(m||{}))if(t?.isTexture&&!textures.has(t)){textures.add(t);const i=t.image;if(i?.width&&i?.height)total+=Math.ceil(i.width*i.height*4*(t.generateMipmaps?4/3:1));}
  });return total;
}
export const AVATAR_MEMORY_BUDGET=(navigator.deviceMemory&&navigator.deviceMemory<=4?256:512)*1024*1024;
export class AvatarPool {
  entries=new Map();
  get estimatedBytes(){return [...this.entries.values()].reduce((n,e)=>n+(e.bytes||0),0);}
  async acquire(hash,bytes) {
    if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid hash');
    let e=this.entries.get(hash);
    if(!e){
      if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>MAX_AVATAR_BYTES||await avatarHash(bytes)!==hash)throw Error('Invalid avatar');
      e=this.entries.get(hash);
      if(!e){
        // Reject external buffers/images before invoking the loader.
        const v=new DataView(bytes);
        if(bytes.byteLength<20||v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.byteLength||v.getUint32(16,true)!==0x4e4f534a||v.getUint32(12,true)>bytes.byteLength-20)throw Error('Invalid GLB');
        const j=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,v.getUint32(12,true))));
        if([...(j.buffers||[]),...(j.images||[])].some(x=>x.uri))throw Error('External resources prohibited');
        e={refs:0,bytes:0,promise:null};
        e.promise=new GLTFLoader().parseAsync(bytes,'').then(g=>{const size=estimateModelBytes(g.scene);if(this.estimatedBytes+size>AVATAR_MEMORY_BUDGET){dispose(g.scene);throw Error('アバターの展開メモリ予算を超えています');}e.bytes=size;return g.scene;});
        this.entries.set(hash,e);
      }
    }
    e.refs++;
    try {const root=clone(await e.promise);let released=false;return {root,release:()=>{if(released)return;released=true;root.removeFromParent();root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.dispose();});this.release(hash,e);}};}
    catch(err){this.release(hash,e);throw err;}
  }
  release(hash,e){if(--e.refs!==0)return;if(this.entries.get(hash)===e)this.entries.delete(hash);e.promise.then(dispose,()=>{});}
}
