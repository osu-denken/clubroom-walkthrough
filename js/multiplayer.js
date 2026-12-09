import * as THREE from 'three';
import { scene, playerGroup } from './scene.js';

let peer, host = false, elapsed = 0;
const links = new Map(), remotes = new Map();
const members = new Set(), outgoing = new Map(), incoming = new Map();
let screenStream = null;
const screenEvent = (stream, id) => window.dispatchEvent(new CustomEvent('multiplayer-screen', {detail:{stream,id}}));
function closeMedia(map,id) { const c=map.get(id); map.delete(id); c?.close(); if(map===incoming)screenEvent(null,id); }
function closeCall(id) { closeMedia(outgoing,id); closeMedia(incoming,id); }
function bindCall(c,map) {
  map.set(c.peer,c);
  if(map===incoming)c.on('stream',stream=>{if(map.get(c.peer)===c)screenEvent(stream,c.peer);});
  const end=()=>{if(map.get(c.peer)===c){map.delete(c.peer);if(map===incoming)screenEvent(null,c.peer);}};
  c.on('close',end);c.on('error',()=>{end();c.close();});
}
function callScreen(id) {
  if(!screenStream || outgoing.has(id) || !peer?.open || !members.has(id))return;
  const c=peer.call(id,screenStream,{metadata:{kind:'screen'}});if(c)bindCall(c,outgoing);
}
function updateMembers(ids) {
  const next=new Set(ids.filter(id=>typeof id==='string'&&id.length<=80&&id!==peer?.id).slice(0,7));
  for(const id of members)if(!next.has(id)){closeCall(id);remove(id);}
  members.clear();for(const id of next)members.add(id);
  for(const id of members)callScreen(id);
}
function publishMembers() {
  const ids=[peer.id,...Array.from(links.values()).filter(c=>c.open).map(c=>c.peer)];
  updateMembers(ids);broadcast({type:'members',ids});
}
export function shareScreen(stream) {
  for(const id of outgoing.keys())closeMedia(outgoing,id);
  screenStream=stream;if(stream)for(const id of members)callScreen(id);
}
export function shareDisplayUrl(url) { if(!peer?.open)return; broadcast({type:'display',url}); }
function safeUrl(value) { try { if(typeof value!=='string'||value.length>2048)return null; const u=new URL(value); if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null; return u.href; } catch{return null;} }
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
  shareScreen(null);
  for(const id of incoming.keys())closeMedia(incoming,id);
  members.clear();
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
  c.on('open',()=>{say('接続中: '+links.size+' 接続');if(host)publishMembers();});
  c.on('data',m=>{
    if (!m || typeof m !== 'object') return;
    if(m.type==='members' && !host && Array.isArray(m.ids)){updateMembers(m.ids);return;}
    if(m.type==='display'){const url=safeUrl(m.url);if(!url)return;if(host)broadcast({type:'display',url},c.peer);window.dispatchEvent(new CustomEvent('multiplayer-display',{detail:url}));return;}
    if (m.type==='state') {
      const now=performance.now(); if(now-last<30)return; last=now;
      if(host) { if(!valid(m.p))return; receive(c.peer,m.p); broadcast({type:'state',id:c.peer,p:m.p},c.peer); }
      else if(typeof m.id==='string' && m.id.length<=80) receive(m.id,m.p);
    } else if(!host && m.type==='leave' && typeof m.id==='string') remove(m.id);
  });
  c.on('close',()=>{ if(links.get(c.peer)!==c)return; links.delete(c.peer); closeCall(c.peer); remove(c.peer); if(host){broadcast({type:'leave',id:c.peer});publishMembers();} else leave(); });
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
    p.on('call',c=>{if(peer!==p||c.metadata?.kind!=='screen'){c.close();return;} const accept=()=>{if(peer!==p||!members.has(c.peer)||incoming.has(c.peer)){c.close();return;}bindCall(c,incoming);c.answer();}; if(members.has(c.peer))accept();else setTimeout(accept,1200);});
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
