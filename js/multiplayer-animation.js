import * as THREE from 'three';
// Names plus occurrence index preserve duplicate bone names in a model.
function animationNodes(root){
  const nodes=new Map(),counts=new Map();
  root?.traverse(o=>{if(!o.isBone&&!o.morphTargetInfluences)return;const name=(o.isBone?'b:':'m:')+o.name;const n=counts.get(name)||0;counts.set(name,n+1);let id=2166136261;for(const ch of name+':'+n){id=Math.imul(id^ch.codePointAt(0),16777619);}id>>>=0;if(nodes.has(id)){nodes.set(id,null);}else nodes.set(id,o);});
  for(const [id,node] of nodes)if(!node)nodes.delete(id);
  return nodes;
}
let animationRoot=null, animationMap=null;
let previousAnimation=new Map(),previousAnimationHash=null,lastFullAnimation=0;
export function animationFrame(root,hash){
  const values=readAnimation(root,hash),now=performance.now();
  if(!values){previousAnimation.clear();previousAnimationHash=null;return {values:null,full:false};}
  const full=hash!==previousAnimationHash||now-lastFullAnimation>=1000;
  if(full){previousAnimation.clear();lastFullAnimation=now;previousAnimationHash=hash;}
  const delta=[];for(const [key,v] of values){const old=previousAnimation.get(key);if(full||!old||old.length!==v.length||v.some((x,i)=>Math.abs(x-old[i])>=.003)){delta.push([key,v]);previousAnimation.set(key,v);}}
  return {values:delta.length||full?delta:null,full};
}
function readAnimation(root,hash){
  if(!hash||!root)return null;
  const result=[];
  if(animationRoot!==root){animationRoot=root;animationMap=animationNodes(root);}
  for(const [key,o] of animationMap){
    if(result.length>=256)continue;
    const values=o.isBone?o.quaternion.toArray():o.morphTargetInfluences.slice(0,64);
    if(values.every(Number.isFinite))result.push([key,values.map(v=>Math.round(v*1000)/1000)]);
  }
  return result;
}
export function validAnimation(value){
  return Array.isArray(value)&&value.length<=256&&value.every(e=>Array.isArray(e)&&e.length===2&&Number.isInteger(e[0])&&e[0]>=0&&e[0]<=0xffffffff&&Array.isArray(e[1])&&e[1].length<=64&&e[1].every(v=>Number.isFinite(v)&&Math.abs(v)<=1.001));
}
export function applyAnimation(ref,values,dt){
  if(!values)return;
  const nodes=ref.animationNodes||(ref.animationNodes=animationNodes(ref.root));
  const blend=1-Math.exp(-18*dt);
  for(const [key,v] of values){const o=nodes.get(key);if(!o)continue;
    if(o.isBone&&v.length===4){const q=new THREE.Quaternion(...v);if(q.lengthSq()>.1)o.quaternion.slerp(q.normalize(),blend);}
    else if(o.morphTargetInfluences){for(let i=0;i<Math.min(v.length,o.morphTargetInfluences.length);i++)o.morphTargetInfluences[i]+=(Math.max(0,Math.min(1,v[i]))-o.morphTargetInfluences[i])*blend;}
  }
}

export function resetAnimation(){previousAnimation.clear();previousAnimationHash=null;lastFullAnimation=0;animationRoot=null;animationMap=null;}
