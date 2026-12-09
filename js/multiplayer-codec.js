const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const MAGIC=0x4357;
export const PROTOCOL_VERSION=5;
const VERSION=PROTOCOL_VERSION;
export function encodeState(m){
  if(!Array.isArray(m.p)||m.p.length!==4||!m.p.every(Number.isFinite)||m.p.slice(0,3).some(v=>Math.abs(v)>32)||!Number.isInteger(m.seq)||m.seq<0||m.seq>0xffffffff)return null;
  if(m.pose&&(!Array.isArray(m.pose)||m.pose.length!==8||!m.pose.every(Number.isFinite)||m.pose.slice(0,7).some(v=>Math.abs(v)>3)))return null;
  const id=encoder.encode(m.id||''),hash=encoder.encode(m.hash||'');
  const nodes=Array.isArray(m.animation)?m.animation:[];
  if(id.length>255||hash.length>64||nodes.length>256||nodes.some(e=>!Array.isArray(e)||e.length!==2||!Number.isInteger(e[0])||e[0]<0||e[0]>0xffffffff||!Array.isArray(e[1])||e[1].length>64||!e[1].every(Number.isFinite)))return null;
  const action=encoder.encode(JSON.stringify(m.action||null));if(action.length>512)return null;
  const size=42+action.length+id.length+hash.length+nodes.reduce((n,[k,v])=>n+5+2*v.length,0);
  if(size>262144)return null;
  const b=new ArrayBuffer(size),d=new DataView(b),u=new Uint8Array(b);let o=0;
  const u8=v=>{d.setUint8(o,v);o++;},u16=v=>{d.setUint16(o,v,true);o+=2;},i16=v=>{d.setInt16(o,v,true);o+=2;},f32=v=>{d.setFloat32(o,v,true);o+=4;},put=v=>{u.set(v,o);o+=v.length;};
  u16(MAGIC);u8(VERSION);u8((m.full?1:0)|(m.pose?2:0)|(m.animation?4:0));u8(id.length);u8(hash.length);u16(nodes.length);d.setUint32(o,m.seq>>>0,true);o+=4;
  for(let i=0;i<3;i++)i16(Math.round(m.p[i]*1000));f32(m.p[3]);
  for(let i=0;i<7;i++)i16(Math.round((m.pose?.[i]||0)*10000));f32(m.pose?.[7]||0);
  put(id);put(hash);
  for(const [k,v] of nodes){d.setUint32(o,k,true);o+=4;u8(v.length);for(const x of v)i16(Math.round(Math.max(-1.001,Math.min(1.001,x))*30000));}
  u16(action.length);put(action);return b;
}
export function decodeState(b){
  try{
    if(!(b instanceof ArrayBuffer)||b.byteLength<40||b.byteLength>262144)return null;
    const d=new DataView(b),u=new Uint8Array(b);let o=0;
    const u8=()=>d.getUint8(o++),u16=()=>{const v=d.getUint16(o,true);o+=2;return v;},i16=()=>{const v=d.getInt16(o,true);o+=2;return v;},f32=()=>{const v=d.getFloat32(o,true);o+=4;return v;},str=n=>{if(o+n>u.length)throw Error('truncated');const v=decoder.decode(u.subarray(o,o+n));o+=n;return v;};
    if(u16()!==MAGIC||u8()!==VERSION)return null;
    const flags=u8(),il=u8(),hl=u8(),count=u16();if(flags&~7||hl>64||count>256)return null;
    const seq=d.getUint32(o,true);o+=4;
    const p=[i16()/1000,i16()/1000,i16()/1000,f32()],pose=Array.from({length:7},()=>i16()/10000);pose.push(f32());
    const id=str(il),hash=str(hl),animation=[];
    for(let i=0;i<count;i++){const key=d.getUint32(o,true);o+=4;const len=u8();if(len>64)return null;animation.push([key,Array.from({length:len},()=>i16()/30000)]);}
    const al=u16();if(al>512)return null;const action=JSON.parse(str(al));
    if(o!==u.length||!p.every(Number.isFinite)||!pose.every(Number.isFinite)||(!(flags&4)&&count))return null;
    return {type:'state',action,seq,id,hash:hash||null,p,pose:flags&2?pose:null,animation:flags&4?animation:null,full:!!(flags&1)};
  }catch{return null;}
}
