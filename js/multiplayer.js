import * as THREE from 'three';
import { scene, playerGroup } from './scene.js';

let peer, host = false, elapsed = 0;
const links = new Map(), remotes = new Map();
const panel = document.createElement('dialog');
panel.style.cssText = 'max-width:90vw;color:inherit;background:#20252e;border:1px solid #64748b;border-radius:12px;padding:16px';
panel.innerHTML = '<h3>マルチプレイ（試験版）</h3><p>現在は標準アバターのみ表示される。</p><label>招待コード <input autocomplete="off" maxlength="80"></label><p><button data-host>ホスト</button> <button data-join>参加</button> <button data-leave>退出</button> <button data-close>閉じる</button></p><p data-status>未接続</p>';
document.body.append(panel);
const input = panel.querySelector('input'), status = panel.querySelector('[data-status]');
const button = document.createElement('button');
button.textContent = 'マルチ';
button.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:1000;padding:8px 14px';
document.body.append(button);
button.onclick = () => { document.exitPointerLock?.(); panel.showModal(); };
panel.querySelector('[data-close]').onclick = () => panel.close();
const say = s => { status.textContent = s; };
function remove(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.mesh);
  r.mesh.geometry.dispose(); r.mesh.material.dispose();
  remotes.delete(id);
}
function leave() {
  const old = peer; peer = undefined;
  for (const c of links.values()) c.close();
  links.clear(); old?.destroy();
  for (const id of remotes.keys()) remove(id);
  say('未接続');
}
function send(c, msg) { if (c.open) { try { c.send(msg); } catch {} } }
function broadcast(msg, except) { for (const [id,c] of links) if (id !== except) send(c,msg); }
function valid(p) {
  return Array.isArray(p) && p.length === 4 && p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 12 && p[1] >= -1 && p[1] <= 5 && Math.abs(p[2]) <= 12 && Math.abs(p[3]) <= 10000;
}
function receive(id,p) {
  if (!valid(p) || id === peer?.id) return;
  let r = remotes.get(id);
  if (!r) {
    if (remotes.size >= 7) return;
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(.23,.95,4,8),new THREE.MeshLambertMaterial({color:0x60a5fa}));
    mesh.position.set(p[0],p[1]+.72,p[2]); scene.add(mesh);
    r = {mesh,target:new THREE.Vector3(),yaw:0}; remotes.set(id,r);
  }
  r.target.set(p[0],p[1]+.72,p[2]); r.yaw=p[3];
}
function attach(c) {
  if (links.size >= (host ? 7 : 1) || links.has(c.peer)) { c.close(); return; }
  links.set(c.peer,c);
  let last=0;
  c.on('open',()=>say('接続中: '+links.size+' 接続'));
  c.on('data',m=>{
    if (!m || typeof m !== 'object') return;
    if (m.type==='state') {
      const now=performance.now(); if(now-last<30)return; last=now;
      if(host) { if(!valid(m.p))return; receive(c.peer,m.p); broadcast({type:'state',id:c.peer,p:m.p},c.peer); }
      else if(typeof m.id==='string' && m.id.length<=80) receive(m.id,m.p);
    } else if(!host && m.type==='leave' && typeof m.id==='string') remove(m.id);
  });
  c.on('close',()=>{ if(links.get(c.peer)!==c)return; links.delete(c.peer); remove(c.peer); if(host)broadcast({type:'leave',id:c.peer}); else leave(); });
  c.on('error',()=>c.close());
}
async function start(asHost) {
  leave(); host=asHost; const code=input.value.trim();
  if(!host && !/^[a-zA-Z0-9_-]{1,80}$/.test(code)){say('招待コードを入力');return;}
  say('接続準備中');
  try {
    const {Peer}=await import('https://esm.sh/peerjs@1.5.5');
    const p=new Peer(); peer=p;
    p.on('open',id=>{if(peer!==p)return;if(asHost){input.value=id;say('招待コードを共有して参加を待つ');}else attach(p.connect(code,{reliable:true}));});
    p.on('connection',c=>{if(peer!==p||!asHost)c.close();else attach(c);});
    p.on('error',e=>{if(peer===p){leave();say('接続エラー: '+e.type);}});
  } catch {say('PeerJSの読み込みに失敗');}
}
panel.querySelector('[data-host]').onclick=()=>start(true);
panel.querySelector('[data-join]').onclick=()=>start(false);
panel.querySelector('[data-leave]').onclick=leave;
export function updateMultiplayer(dt) {
  for(const r of remotes.values()){r.mesh.position.lerp(r.target,1-Math.exp(-12*dt));r.mesh.rotation.y=r.yaw;}
  elapsed+=dt;if(elapsed<.066)return;elapsed=0;
  if(!peer?.open)return;
  const {x,y,z}=playerGroup.position;
  broadcast({type:'state',id:peer.id,p:[x,y,z,playerGroup.rotation.y]});
}
