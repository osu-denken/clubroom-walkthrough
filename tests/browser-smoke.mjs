import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:960,height:640}});
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
  page.on('requestfailed',request=>console.error('Request failed:',request.url(),request.failure()?.errorText));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.documentElement.dataset.roomReady==='true'||document.getElementById('room-startup-error'),{},{timeout:60000});
  assert.equal(await page.locator('html').getAttribute('data-room-ready'),'true',await page.locator('#room-startup-error').textContent({timeout:1000}).catch(()=>errors.join('\n')));
  await page.waitForTimeout(1000);
  const materialResult=await page.evaluate(async()=>{
    const THREE=(await import('/tests/smoke-deps.js')).THREE;
    const {MToonMaterial}=(await import('/tests/smoke-deps.js')).vrm;
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer/multiplayer-avatar.js');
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
    const THREE=(await import('/tests/smoke-deps.js')).THREE;
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer/multiplayer-avatar.js');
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
    const THREE=(await import('/tests/smoke-deps.js')).THREE;
    const {encodeAvatar,AvatarPool}=await import('/js/multiplayer/multiplayer-avatar.js');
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
  const rigResult=await page.evaluate(async()=>{
    const THREE=(await import('/tests/smoke-deps.js')).THREE;
    const {GLTFExporter}=(await import('/tests/smoke-deps.js')).gltfExporter;
    const {annotateSharedPoseRig}=await import('/js/avatar/avatar-loader.js');
    const {readSharedPoseRig}=(await import('/tests/smoke-deps.js')).avatarRig;
    const {applyAvatarHeadLook}=await import('/js/avatar/pose.js');
    const {avatarHash,AvatarPool}=await import('/js/multiplayer/multiplayer-avatar.js');
    const root=new THREE.Group(),decoy=new THREE.Bone(),head=new THREE.Bone(),hair=new THREE.Bone();
    decoy.name=head.name='Head';hair.name='HairJoint';
    root.add(decoy,head);head.add(hair);head.position.y=1;hair.position.set(0,.2,.1);
    const makeMesh=(name,joint)=>{
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute([.2,1.3,.2,.1,1.3,.2,.2,1.4,.2],3));
      geo.computeVertexNormals();
      geo.setAttribute('skinIndex',new THREE.Uint16BufferAttribute([joint,0,0,0,joint,0,0,0,joint,0,0,0],4));
      geo.setAttribute('skinWeight',new THREE.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
      const mesh=new THREE.SkinnedMesh(geo,new THREE.MeshLambertMaterial());
      mesh.name=name;root.add(mesh);root.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton([decoy,head,hair]));return mesh;
    };
    const face=makeMesh('FaceMesh',1),hairMesh=makeMesh('HairMesh',2);
    const rig={head:{bone:head,baseQuat:head.quaternion.clone()},hipY:.8};
    const map=new Map();root.traverse(o=>map.set(o,o));annotateSharedPoseRig(root,map,rig);
    const bytes=await new GLTFExporter().parseAsync(root,{binary:true});
    const ref=await new AvatarPool().acquire(await avatarHash(bytes),bytes);
    const restored=readSharedPoseRig(ref.root);
    const remoteFace=ref.root.getObjectByName('FaceMesh'),remoteHair=ref.root.getObjectByName('HairMesh');
    const point=(mesh)=>mesh.localToWorld(mesh.getVertexPosition(0,new THREE.Vector3()));
    root.updateMatrixWorld(true);ref.root.updateMatrixWorld(true);
    const before=point(remoteHair);
    applyAvatarHeadLook(rig,root,root,.7,.15);
    applyAvatarHeadLook(restored,ref.root,ref.root,.7,.15);
    root.updateMatrixWorld(true);ref.root.updateMatrixWorld(true);
    const result={
      correctHead:restored.head.bone===remoteFace.skeleton.bones[1],
      hairParent:remoteHair.skeleton.bones[2].parent===restored.head.bone,
      faceError:point(face).distanceTo(point(remoteFace)),
      hairError:point(hairMesh).distanceTo(point(remoteHair)),
      hairMoved:before.distanceTo(point(remoteHair))>.01
    };
    ref.release();root.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();o.skeleton.dispose();}});
    return result;
  });
  assert.equal(rigResult.correctHead,true);
  assert.equal(rigResult.hairParent,true);
  assert.equal(rigResult.hairMoved,true);
  assert.ok(rigResult.faceError<1e-5&&rigResult.hairError<1e-5,JSON.stringify(rigResult));
  const archiveResult=await page.evaluate(async()=>{
    const {readZipEntries,readUnityPackage,archiveProfile}=(await import('/tests/smoke-deps.js')).avatarArchive;
    const fflate=(await import('/tests/smoke-deps.js')).fflate,enc=new TextEncoder();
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
    const {emoteRegistry,isSharedEmote,resolveSharedEmote}=await import('/js/avatar/pose.js');const EMOTES=Object.fromEntries(emoteRegistry.entries());
    return {menu:Object.keys(EMOTES),labels:Object.values(EMOTES).every(e=>typeof e.label==='string'&&typeof e.icon==='string'),internal:['swing','inspect','pickup'].every(id=>isSharedEmote(id)&&!!resolveSharedEmote(id)),unknown:isSharedEmote('undefined')};
  });
  assert.deepEqual(emoteResult,{menu:['wave','cheer','point','clap'],labels:true,internal:true,unknown:false});
  const fridgeResult = await page.evaluate(async () => {
    const { fridgeDoors } = await import('/rooms/room8/structure.js');
    const { host } = await import('/js/core/plugin-host.js');
    const { isOpen: readFridgeOpen, setOpen: setFridgeOpen, update: updateFridge } = host.plugins.get('fridge');
    setFridgeOpen('upper', true);
    updateFridge(0.05);
    const moving = fridgeDoors.upper.rotation.y > 0 && fridgeDoors.upper.rotation.y < Math.PI / 2;
    for (let i = 0; i < 20; i++) updateFridge(0.05);
    const upperOnly = readFridgeOpen('upper') && !readFridgeOpen('lower') &&
      fridgeDoors.upper.rotation.y === Math.PI / 2 && fridgeDoors.lower.rotation.y === 0;
    setFridgeOpen('upper', false);
    setFridgeOpen('lower', true);
    for (let i = 0; i < 20; i++) updateFridge(0.05);
    const lowerOnly = !readFridgeOpen('upper') && readFridgeOpen('lower') &&
      fridgeDoors.upper.rotation.y === 0 && fridgeDoors.lower.rotation.y === Math.PI / 2;
    setFridgeOpen('lower', false);
    return { moving, upperOnly, lowerOnly, dynamic: Object.values(fridgeDoors).every(door => door.matrixAutoUpdate && door.children.length > 0) };
  });
  assert.deepEqual(fridgeResult, { moving: true, upperOnly: true, lowerOnly: true, dynamic: true });
  const carryResult=await page.evaluate(async()=>{
    const { movableFurniture }=await import('/rooms/room8/structure.js');
    const { playerGroup }=await import('/js/core/scene.js');
    const { cancelFurnitureCarry, getFurnitureCarry, updateCarriedFurniture, readFurniture, carryPlacement, validateFurnitureCarry, isFurnitureCarried, rotateCarriedFurniture, sampleFurnitureCarry, advanceRemoteCarry }=await import('/js/room/furniture.js');
    const f=[...movableFurniture.values()].find(f=>f.seat),before=readFurniture(f.id);
    const oldPosition=playerGroup.position.clone(),oldYaw=playerGroup.rotation.y;
    playerGroup.position.set(f.seat.x-.4,0,f.seat.wz);playerGroup.rotation.y=0;
    try {
      window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG',key:'g',bubbles:true}));
      const deadline=performance.now()+2000;
      while(!getFurnitureCarry()&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
      updateCarriedFurniture();
      const lift=getFurnitureCarry();
      const picked=lift?.id===f.id&&!f.group.visible&&isFurnitureCarried(f.seat);
      const start=sampleFurnitureCarry({...lift,phase:'lift',t:0},playerGroup.position,playerGroup.rotation.y);
      const mid=sampleFurnitureCarry({...lift,phase:'lift',t:.5},playerGroup.position,playerGroup.rotation.y);
      for(let i=0;i<20;i++)updateCarriedFurniture([], .05);
      const state=getFurnitureCarry();
      const held=sampleFurnitureCarry(state,playerGroup.position,playerGroup.rotation.y);
      const lowered=sampleFurnitureCarry({...state,phase:'lower',t:1},playerGroup.position,playerGroup.rotation.y);
      const animation=start.y===0&&mid.y>0&&mid.bend>0&&state.phase==='hold'&&held.y>0&&lowered.y===0&&lowered.weight===0;
      const interpolated=advanceRemoteCarry({...lift,t:.1},.05).t>.1;
      rotateCarriedFurniture(Math.PI/12);
      const rotated=Math.abs(getFurnitureCarry().yaw-state.yaw)>.1;
      const placement=carryPlacement({x:0,y:0,z:0},Math.PI/2,0);
      const canceled=cancelFurnitureCarry()&&f.group.visible&&!getFurnitureCarry();
      const unchanged=JSON.stringify(readFurniture(f.id))===JSON.stringify(before);
      const valid=!!validateFurnitureCarry(state)&&!validateFurnitureCarry({id:'unknown',yaw:0});
      const expanded=['fan','blue-container','take-free-container'].every(id=>movableFurniture.has(id)&&!movableFurniture.get(id).seat);
      return {picked,rotated,canceled,unchanged,valid,animation,interpolated,expanded,forward:Math.abs(placement[0]-.72)<1e-6};
    }finally{cancelFurnitureCarry();playerGroup.position.copy(oldPosition);playerGroup.rotation.y=oldYaw;}
  });
  assert.deepEqual(carryResult,{picked:true,rotated:true,canceled:true,unchanged:true,valid:true,animation:true,interpolated:true,expanded:true,forward:true});
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#canvas-container canvas').count(),1);
}finally{await browser.close();}
