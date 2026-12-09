import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export const MAX_AVATAR_BYTES = 16 * 1024 * 1024;
export async function avatarHash(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b=>b.toString(16).padStart(2,'0')).join('');
}
export async function encodeAvatar(root) {
  const bytes=await new GLTFExporter().parseAsync(root,{binary:true,onlyVisible:true});
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>MAX_AVATAR_BYTES)throw Error('Avatar too large');
  return {bytes,hash:await avatarHash(bytes)};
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
export class AvatarPool {
  entries=new Map();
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
        e={refs:0,promise:new GLTFLoader().parseAsync(bytes,'').then(g=>g.scene)};
        this.entries.set(hash,e);
      }
    }
    e.refs++;
    try {const root=clone(await e.promise);let released=false;return {root,release:()=>{if(released)return;released=true;root.removeFromParent();root.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.dispose();});this.release(hash,e);}};}
    catch(err){this.release(hash,e);throw err;}
  }
  release(hash,e){if(--e.refs!==0)return;if(this.entries.get(hash)===e)this.entries.delete(hash);e.promise.then(dispose,()=>{});}
}
