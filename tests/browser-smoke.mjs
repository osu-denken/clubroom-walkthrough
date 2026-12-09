import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:960,height:640}});
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
  page.on('requestfailed',request=>console.error('Request failed:',request.url(),request.failure()?.errorText));
  await page.goto('http://127.0.0.1:8000/',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.documentElement.dataset.roomReady==='true'||document.getElementById('room-startup-error'),{},{timeout:60000});
  assert.equal(await page.locator('html').getAttribute('data-room-ready'),'true',await page.locator('#room-startup-error').textContent({timeout:1000}).catch(()=>errors.join('\n')));
  await page.waitForTimeout(1000);
  const materialResult=await page.evaluate(async()=>{
    const THREE=await import('three');
    const {MToonMaterial}=await import('@pixiv/three-vrm');
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer-avatar.js');
    const material=new MToonMaterial({color:new THREE.Color(.7,.6,.5),shadeColorFactor:new THREE.Color(.2,.3,.4),shadingToonyFactor:.65,outlineWidthMode:'worldCoordinates',outlineWidthFactor:.012});
    const root=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),material);
    root.add(mesh);
    const {hash,bytes}=await encodeAvatar(root,'low');
    const pool=new AvatarPool(),ref=await pool.acquire(hash,bytes);
    let result=null;ref.root.traverse(o=>{if(!o.isMesh)return;const m=[].concat(o.material).find(m=>m.isMToonMaterial&&!m.isOutline);if(m)result={toon:m.shadingToonyFactor,shade:m.shadeColorFactor.toArray(),outline:m.outlineWidthFactor};});
    ref.release();mesh.geometry.dispose();material.dispose();
    return result;
  });
  assert.ok(materialResult,'MToon must survive shared GLB round-trip');
  assert.ok(Math.abs(materialResult.toon-.65)<1e-5);
  assert.ok(Math.abs(materialResult.outline-.012)<1e-5);
  assert.ok(materialResult.shade.every((v,i)=>Math.abs(v-[.2,.3,.4][i])<1e-5));
  const sharedMaterialResult=await page.evaluate(async()=>{
    const THREE=await import('three');
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer-avatar.js');
    const hidden=new THREE.MeshLambertMaterial({visible:false,color:0x0000ff});
    hidden.name='Hair_Outline';
    const hair=new THREE.MeshLambertMaterial({side:THREE.BackSide,transparent:true,alphaTest:.01,depthWrite:false,color:0xaabbcc});
    hair.name='Hair';
    const geo=new THREE.BoxGeometry();
    geo.clearGroups();geo.addGroup(0,18,0);geo.addGroup(18,18,1);
    const mesh=new THREE.Mesh(geo,[hidden,hair]);mesh.renderOrder=4;
    const root=new THREE.Group();root.add(mesh);
    const {bytes,hash}=await encodeAvatar(root,'low');
    const ref=await new AvatarPool().acquire(hash,bytes);
    const result={};
    ref.root.traverse(o=>{
      if(!o.isMesh)return;
      for(const m of [].concat(o.material))result[m.name]={type:m.type,visible:m.visible,side:m.side,alphaTest:m.alphaTest,transparent:m.transparent,depthWrite:m.depthWrite,order:o.renderOrder};
    });
    ref.release();geo.dispose();hidden.dispose();hair.dispose();
    return result;
  });
  assert.equal(sharedMaterialResult.Hair_Outline.visible,false);
  assert.deepEqual(sharedMaterialResult.Hair,{type:'MeshLambertMaterial',visible:true,side:1,alphaTest:.01,transparent:true,depthWrite:false,order:4});
  const weightsResult=await page.evaluate(async()=>{
    const THREE=await import('three');
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer-avatar.js');
    const geometry=new THREE.BoxGeometry();
    geometry.morphTargetsRelative=true;
    const delta=new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.array.length),3);
    delta.name='HairShape';
    geometry.morphAttributes.position=[delta];
    const mat=new THREE.MeshLambertMaterial({color:new THREE.Color(.18,.4,.7),toneMapped:false});
    const a=new THREE.Mesh(geometry,mat),b=new THREE.Mesh(geometry,mat);
    a.name='HairA';b.name='HairB';a.morphTargetInfluences[0]=.15;b.morphTargetInfluences[0]=.85;
    const root=new THREE.Group();root.add(a,b);
    const {hash,bytes}=await encodeAvatar(root,'low');
    const ref=await new AvatarPool().acquire(hash,bytes);
    const result={};ref.root.traverse(o=>{if(o.isMesh)result[o.name]={weight:o.morphTargetInfluences[0],color:o.material.color.toArray(),toneMapped:o.material.toneMapped,culled:o.frustumCulled};});
    ref.release();geometry.dispose();mat.dispose();return result;
  });
  assert.deepEqual(weightsResult,{HairA:{weight:.15,color:[.18,.4,.7],toneMapped:false,culled:false},HairB:{weight:.85,color:[.18,.4,.7],toneMapped:false,culled:false}});
  const archiveResult=await page.evaluate(async()=>{
    const {readZipEntries,readUnityPackage,archiveProfile}=await import('/js/avatar-archive.js');
    const fflate=window.fflate,enc=new TextEncoder();
    const content=new Uint8Array(1300000);
    let seed=12345;
    for(let i=0;i<content.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;content[i]=seed&255;}
    const guid='1234567890abcdef1234567890abcdef';
    const tarEntry=(name,bytes)=>{
      const header=new Uint8Array(512);
      header.set(enc.encode(name));header.set(enc.encode(bytes.length.toString(8).padStart(11,'0')),124);
      return [header,bytes,new Uint8Array((512-bytes.length%512)%512)];
    };
    const tar=new Uint8Array(await new Blob([...tarEntry(guid+'/asset',content),...tarEntry(guid+'/pathname',enc.encode('Assets/test.fbx')),...tarEntry(guid+'/asset.meta',enc.encode('meta')),new Uint8Array(1024)]).arrayBuffer());
    const zip=new Blob([fflate.zipSync({'test.unitypackage':fflate.gzipSync(tar),'ignored.txt':enc.encode('ignored')})]);
    const results={};
    for(const profile of ['compact','fast']){
      let entries=[];
      await readZipEntries(zip,name=>name.endsWith('.unitypackage'),async(name,blob)=>{
        entries=await readUnityPackage(blob,path=>path.endsWith('.fbx'),fflate,()=>{},profile);
      },fflate,()=>{},profile);
      const bytes=new Uint8Array(await entries[0].blob.arrayBuffer());
      results[profile]={names:entries.map(e=>e.name),equal:bytes.length===content.length&&bytes.every((v,i)=>v===content[i]),meta:await entries[1].blob.text()};
    }
    results.devices=[
      archiveProfile({userAgent:'iPhone'}),
      archiveProfile({userAgent:'Android',deviceMemory:8}),
      archiveProfile({userAgent:'Android',deviceMemory:2}),
      archiveProfile({platform:'MacIntel',maxTouchPoints:5})
    ];
    return results;
  });
  const expectedArchive={names:['test.fbx','test.fbx.meta'],equal:true,meta:'meta'};
  assert.deepEqual(archiveResult,{compact:expectedArchive,fast:expectedArchive,devices:['compact','fast','compact','compact']});
  const emoteResult=await page.evaluate(async()=>{
    const {EMOTES,isSharedEmote,resolveSharedEmote}=await import('/js/pose.js');
    return {menu:Object.keys(EMOTES),labels:Object.values(EMOTES).every(e=>typeof e.label==='string'&&typeof e.icon==='string'),internal:['swing','inspect','pickup'].every(id=>isSharedEmote(id)&&!!resolveSharedEmote(id)),unknown:isSharedEmote('undefined')};
  });
  assert.deepEqual(emoteResult,{menu:['wave','cheer','point','clap'],labels:true,internal:true,unknown:false});
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#canvas-container canvas').count(),1);
}finally{await browser.close();}
