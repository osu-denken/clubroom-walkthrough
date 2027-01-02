import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const areaBoundsContain = (bounds, point) =>
  point.x >= bounds.minX && point.x <= bounds.maxX &&
  point.z >= bounds.minZ && point.z <= bounds.maxZ;

const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const artifacts='test-artifacts';
let context,page,tracing=false;
const diagnostics=[];
try{
  context=await browser.newContext({serviceWorkers:'block',viewport:{width:960,height:640}});
  await context.tracing.start({screenshots:true,snapshots:true,sources:true});
  tracing=true;
  page=await context.newPage();
  const record=(kind,message)=>{
    diagnostics.push({kind,message:String(message).slice(0,4000)});
    if(diagnostics.length>200)diagnostics.shift();
  };
  page.on('console',message=>{if(['error','warning'].includes(message.type()))record(message.type(),message.text());});
  page.on('pageerror',error=>record('pageerror',error.stack||error.message));
  page.on('requestfailed',request=>record('requestfailed',`${request.url()} ${request.failure()?.errorText||''}`));
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
  page.on('requestfailed',request=>console.error('Request failed:',request.url(),request.failure()?.errorText));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.documentElement.dataset.roomReady==='true'||document.getElementById('room-startup-error'),{},{timeout:60000});
  assert.equal(await page.locator('html').getAttribute('data-room-ready'),'true',await page.locator('#room-startup-error').textContent({timeout:1000}).catch(()=>errors.join('\n')));
  await page.waitForTimeout(1000);
  // metaroom 標準のタッチ操作と、家具操作ボタンが同じ操作列に共存することを確認する。
  const touchControlsResult = await page.evaluate(() => {
    const actions = document.getElementById('touch-actions');
    const carry = document.getElementById('btn-touch-carry');
    return {
      container: Boolean(actions),
      standardButtons: ['btn-touch-sit', 'btn-touch-prone', 'btn-touch-crouch', 'btn-touch-jump']
        .every(id => Boolean(actions?.querySelector('#' + id))),
      carryButton: Boolean(carry && carry.parentElement === actions),
      carryUsesStandardIconStyle: Boolean(carry?.classList.contains('touch-icon')),
      carryStartsHidden: Boolean(carry?.hidden)
    };
  });
  assert.deepEqual(touchControlsResult, {
    container: true,
    standardButtons: true,
    carryButton: true,
    carryUsesStandardIconStyle: true,
    carryStartsHidden: true
  });
  const universityLayoutResult = await page.evaluate(async () => {
    const areaBoundsContain = (bounds, point) =>
      point.x >= bounds.minX && point.x <= bounds.maxX &&
      point.z >= bounds.minZ && point.z <= bounds.maxZ;
    const chapters = (await import('/rooms/university/chapters.json')).default;
    const { createUniversityWorld } = await import('/rooms/university/structure.js');
    const { THREE } = await import('/tests/smoke-deps.js');
    const world = createUniversityWorld(chapters);
    const perArea = Object.fromEntries(Object.keys(world.areas).map(id => [id, world.rooms.filter(room => room.areaId === id).length]));
    const squareRooms = world.rooms.every(room =>
      Math.abs((room.bounds.maxX - room.bounds.minX) - world.layout.roomSize) < 1e-6 &&
      Math.abs((room.bounds.maxZ - room.bounds.minZ) - world.layout.roomSize) < 1e-6
    );
    const squareAreas = Object.values(world.areas).every(area =>
      Math.abs((area.bounds.maxX - area.bounds.minX) - (area.bounds.maxZ - area.bounds.minZ)) < 1e-6
    );
    let roomDoorJambs = 0;
    let roomFloors = 0;
    let texturedFloors = 0;
    let texturedWalls = 0;
    let texturedFurniture = 0;
    const floorTextureRepeats = new Set();
    const floorKinds = new Set();
    const floorColors = new Set();
    const lightIntensities = new Set();
    let roomCeilings = 0;
    let signBoards = 0, signTopTrims = 0, signSideTrims = 0, signBottomTrims = 0;
    const signAssemblies = [];
    let roomWallPanels = 0;
    let wallClocks = 0;
    let roomWindows = 0;
    let windowOpeningWalls = 0;
    let roomLights = 0;
    let ceilingLightHousings = 0;
    let ceilingLightDiffusers = 0;
    let roomDetailsInsideBounds = true;
    let floorDirectionMarkers = 0;
    let corridorEdgeLines = 0;
    const wallDetailNames = new Set([
      'wall-panel-frame', 'wall-panel', 'wall-clock', 'clock-hand',
      'blackboard-rail', 'lecture-note', 'wall-shelf', 'wall-book-display',
      'lab-warning-mark', 'lab-safety-strip', 'status-indicator', 'cable-tray',
      'clubroom-poster-line', 'control-indicator', 'emergency-sign', 'storage-label'
    ]);
    world.group.updateMatrixWorld(true);
    world.group.traverse(object => {
      if (object.name === 'room-door-jamb') roomDoorJambs++;
      if (object.name === 'room-floor') {
        roomFloors++;
        floorKinds.add(object.userData.roomKind);
        floorColors.add(object.material.color.getHexString());
        if (object.material.map) {
          texturedFloors++;
          floorTextureRepeats.add(object.material.map.repeat.x + 'x' + object.material.map.repeat.y);
        }
      }
      if (object.isMesh && object.material?.map && /wall|pier|header|window-sill/.test(object.name)) texturedWalls++;
      if (object.isMesh && object.material?.map && ['desk-top', 'shelf', 'waiting-seat', 'storage-table'].includes(object.name)) texturedFurniture++;
      if (object.name === 'room-ceiling-panel') roomCeilings++;
      if (object.name === 'sign-board') signBoards++;
      if (object.name === 'sign-top-trim') signTopTrims++;
      if (object.name === 'sign-side-trim') signSideTrims++;
      if (object.name === 'sign-bottom-trim') signBottomTrims++;
      if (object.name === 'university-sign') {
        const childNames = object.children.map(child => child.name);
        signAssemblies.push({
          hasBoard: childNames.includes('sign-board'),
          hasTopTrim: childNames.includes('sign-top-trim'),
          hasSideTrim: childNames.includes('sign-side-trim'),
          hasBottomTrim: childNames.includes('sign-bottom-trim'),
          hasText: object.children.some(child => child.isMesh && child.material?.map)
        });
      }
      if (object.name === 'wall-panel') roomWallPanels++;
      if (object.name === 'wall-clock') wallClocks++;
      if (object.name === 'room-window-glass') roomWindows++;
      if (object.name === 'ceiling-light-housing') ceilingLightHousings++;
      if (object.name === 'ceiling-light') ceilingLightDiffusers++;
      if (wallDetailNames.has(object.name)) {
        let roomNode = object.parent;
        while (roomNode && !(roomNode.name.startsWith('university-') && ['-north-west', '-north-east', '-south-west', '-south-east'].some(suffix => roomNode.name.endsWith(suffix)))) roomNode = roomNode.parent;
        if (!roomNode) {
          roomDetailsInsideBounds = false;
        } else {
          const bounds = new THREE.Box3().setFromObject(object);
          const center = roomNode.getWorldPosition(new THREE.Vector3());
          const tolerance = 0.035;
          if (bounds.min.x < center.x - 4 - tolerance || bounds.max.x > center.x + 4 + tolerance ||
              bounds.min.z < center.z - 4 - tolerance || bounds.max.z > center.z + 4 + tolerance ||
              bounds.min.y < -tolerance || bounds.max.y > 3.8 + tolerance) {
            roomDetailsInsideBounds = false;
          }
        }
      }
      if (object.name === 'floor-direction-marker') floorDirectionMarkers++;
      if (object.name === 'corridor-edge-line') corridorEdgeLines++;
      if (object.name === 'exterior-wall-window-sill') windowOpeningWalls++;
      if (object.isPointLight && object.userData.roomKind) {
        roomLights++;
        lightIntensities.add(object.intensity);
      }
    });
    const furnitureInsideRoom = world.rooms.every(room => room.furnitureBounds.every(bounds =>
      bounds.minX >= room.bounds.minX - 0.04 && bounds.maxX <= room.bounds.maxX + 0.04 &&
      bounds.minZ >= room.bounds.minZ - 0.04 && bounds.maxZ <= room.bounds.maxZ + 0.04
    ));
    const furnitureOverlapFree = world.rooms.every(room => room.furnitureBounds.every((a, index) =>
      room.furnitureBounds.slice(index + 1).every(b =>
        a.maxX <= b.minX + 0.025 || a.minX >= b.maxX - 0.025 ||
        a.maxZ <= b.minZ + 0.025 || a.minZ >= b.maxZ - 0.025
      )
    ));
    const colliders = world.areas['university-001'].colliders();
    const targetsClear = chapters.every((chapter, index) => {
      const areaColliders = world.areas['university-' + chapter.number].colliders();
      const isBlocked = point => areaColliders.some(box =>
        point.x > box.minX - 0.12 && point.x < box.maxX + 0.12 &&
        point.z > box.minZ - 0.12 && point.z < box.maxZ + 0.12
      );
      return (!chapter.item || !isBlocked(world.points[index].item)) &&
        (!chapter.sideRoom || !isBlocked(world.points[index].sideRoom));
    });
    const hidingSpotsClear = Object.values(world.areas).every(area =>
      area.hidingSpots.every(spot => area.colliders().every(box =>
        spot.x < box.minX - 0.12 || spot.x > box.maxX + 0.12 ||
        spot.z < box.minZ - 0.12 || spot.z > box.maxZ + 0.12
      ))
    );
    // 隠れ場所の遮蔽物は、推測した座標ではなく実際の家具コライダーと一致していなければならない。
    const hidingCoversMatchFurniture = Object.values(world.areas).every(area =>
      area.hidingSpots.every(spot => area.colliders().some(box =>
        Math.abs(box.minX - spot.cover.minX) < 0.025 &&
        Math.abs(box.maxX - spot.cover.maxX) < 0.025 &&
        Math.abs(box.minZ - spot.cover.minZ) < 0.025 &&
        Math.abs(box.maxZ - spot.cover.maxZ) < 0.025
      ))
    );
    // 隠れる・視線を避ける遭遇には、名前と家具の遮蔽物を持つ実在の隠れ場所が必須。
    const hidingEncountersHaveSpots = chapters.every((chapter) => {
      if (!['hide', 'lookAway'].includes(chapter.encounter?.counter)) return true;
      const spots = world.areas['university-' + chapter.number]?.hidingSpots ?? [];
      return spots.length > 0 && spots.every(spot =>
        typeof spot.name === 'string' && spot.name.length > 0 &&
        spot.cover && areaBoundsContain(world.areas['university-' + chapter.number].bounds, spot)
      );
    });
    const blockedAt = (x, z) => colliders.some(box => x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ);
    return {
      areaCount: Object.keys(world.areas).length,
      roomCount: world.rooms.length,
      perArea: Object.values(perArea),
      squareRooms,
      squareAreas,
      roomSize: world.layout.roomSize,
      areaSize: world.layout.areaSize,
      roomDoorJambs,
      roomFloors,
      texturedFloors,
      floorTextureRepeats: [...floorTextureRepeats],
      floorKindCount: floorKinds.size,
      floorColorCount: floorColors.size,
      roomCeilings,
      signBoards,
      signTopTrims,
      signSideTrims,
      signBottomTrims,
      signAssemblyCount: signAssemblies.length,
      signAssembliesComplete: signAssemblies.length === 50 && signAssemblies.every(sign => sign.hasBoard && sign.hasTopTrim && sign.hasSideTrim && sign.hasBottomTrim && sign.hasText),
      roomWallPanels,
      wallClocks,
      roomWindows,
      windowOpeningWalls,
      roomLights,
      ceilingLightHousings,
      ceilingLightDiffusers,
      roomDetailsInsideBounds,
      furnitureInsideRoom,
      furnitureOverlapFree,
      hasTexturedWalls: texturedWalls > 0,
      hasTexturedFurniture: texturedFurniture > 0,
      floorDirectionMarkers,
      corridorEdgeLines,
      lightIntensityCount: lightIntensities.size,
      targetsClear,
      hidingSpotsClear,
      hidingCoversMatchFurniture,
      hidingEncountersHaveSpots,
      collisionBoxes: colliders.length,
      nwDoorOpen: !blockedAt(-6, -2),
      wallBlocksRoom: blockedAt(-8, -2),
      centralHallOpen: !blockedAt(0, -3),
      itemTargetOpen: !blockedAt(world.points[0].item.x, world.points[0].item.z),
      sideRoomTargetOpen: !blockedAt(world.points[1].sideRoom.x, world.points[1].sideRoom.z),
      itemTargetInsideRoom: world.points[0].item.x > -10 && world.points[0].item.x < -2 && world.points[0].item.z > -10 && world.points[0].item.z < -2,
      sideRoomTargetInsideRoom: world.points[1].sideRoom.x > -10 && world.points[1].sideRoom.x < -2 && world.points[1].sideRoom.z > 2 && world.points[1].sideRoom.z < 10
    };
  });
  assert.deepEqual(universityLayoutResult, {
    areaCount: 10,
    roomCount: 40,
    perArea: [4,4,4,4,4,4,4,4,4,4],
    squareRooms: true,
    squareAreas: true,
    roomSize: 8,
    areaSize: 20,
    roomDoorJambs: 80,
    roomFloors: 40,
    texturedFloors: 40,
    floorTextureRepeats: ['4x4'],
    floorKindCount: 14,
    floorColorCount: 14,
    roomCeilings: 40,
    signBoards: 50,
    signTopTrims: 50,
    signSideTrims: 50,
    signBottomTrims: 50,
    signAssemblyCount: 50,
    signAssembliesComplete: true,
    roomWallPanels: 44,
    wallClocks: 22,
    roomWindows: 40,
    windowOpeningWalls: 20,
    roomLights: 40,
    ceilingLightHousings: 40,
    ceilingLightDiffusers: 40,
    roomDetailsInsideBounds: true,
    furnitureInsideRoom: true,
    furnitureOverlapFree: true,
    hasTexturedWalls: true,
    hasTexturedFurniture: true,
    floorDirectionMarkers: 80,
    corridorEdgeLines: 20,
    lightIntensityCount: 14,
    targetsClear: true,
    hidingSpotsClear: true,
    hidingCoversMatchFurniture: true,
    hidingEncountersHaveSpots: true,
    collisionBoxes: 37,
    nwDoorOpen: true,
    wallBlocksRoom: true,
    centralHallOpen: true,
    itemTargetOpen: true,
    sideRoomTargetOpen: true,
    itemTargetInsideRoom: true,
    sideRoomTargetInsideRoom: true
  });
  assert.ok(universityLayoutResult.collisionBoxes > 20);
  assert.ok(universityLayoutResult.roomWallPanels >= 40);
  assert.ok(universityLayoutResult.wallClocks >= 10);
  assert.equal(universityLayoutResult.roomWindows, 40);
  assert.equal(universityLayoutResult.windowOpeningWalls, 20);
  const materialResult=await page.evaluate(async()=>{
    const THREE=(await import('/tests/smoke-deps.js')).THREE;
    const {MToonMaterial}=(await import('/tests/smoke-deps.js')).vrm;
    const {encodeAvatar,AvatarPool}=(await import('/tests/smoke-deps.js')).avatarShare;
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
    const {encodeAvatar,AvatarPool}=(await import('/tests/smoke-deps.js')).avatarShare;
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
    const {encodeAvatar,AvatarPool}=(await import('/tests/smoke-deps.js')).avatarShare;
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
    const {annotateSharedPoseRig}=(await import('/tests/smoke-deps.js')).avatarSharedRig;
    const {readSharedPoseRig}=(await import('/tests/smoke-deps.js')).avatarRig;
    const {applyAvatarHeadLook}=(await import('/tests/smoke-deps.js')).avatarPose;
    const {avatarHash,AvatarPool}=(await import('/tests/smoke-deps.js')).avatarShare;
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
    const {isSharedEmote,resolveEmote}=(await import('/plugins/player/index.js')).player;const {host}=await import('/app.js');const EMOTES=Object.fromEntries(host.registries.of('emote').entries());
    return {menu:Object.keys(EMOTES),labels:Object.values(EMOTES).every(e=>typeof e.label==='string'&&typeof e.icon==='string'),internal:['swing','inspect','pickup'].every(id=>isSharedEmote(id)&&!!resolveEmote(id)),unknown:isSharedEmote('undefined')};
  });
  assert.deepEqual(emoteResult,{menu:['wave','cheer','point','clap'],labels:true,internal:true,unknown:false});
  const fridgeResult = await page.evaluate(async () => {
    const fridgeDoors = (await import('/rooms/room8/structure.js')).objects.get('fridge').userData.doors;
    const { host } = await import('/app.js');
    const { isOpen, setOpen, update: updateFridge } = host.plugins.get('fridge');
    const readFridgeOpen = (name) => isOpen('fridge', name), setFridgeOpen = (name, open) => setOpen('fridge', name, open);
    await setFridgeOpen('upper', true);
    updateFridge(0.05);
    const moving = fridgeDoors.upper.rotation.y > 0 && fridgeDoors.upper.rotation.y < Math.PI / 2;
    for (let i = 0; i < 20; i++) updateFridge(0.05);
    const upperOnly = readFridgeOpen('upper') && !readFridgeOpen('lower') &&
      fridgeDoors.upper.rotation.y === Math.PI / 2 && fridgeDoors.lower.rotation.y === 0;
    await setFridgeOpen('upper', false);
    await setFridgeOpen('lower', true);
    for (let i = 0; i < 20; i++) updateFridge(0.05);
    const lowerOnly = !readFridgeOpen('upper') && readFridgeOpen('lower') &&
      fridgeDoors.upper.rotation.y === 0 && fridgeDoors.lower.rotation.y === Math.PI / 2;
    await setFridgeOpen('lower', false);
    return { moving, upperOnly, lowerOnly, dynamic: Object.values(fridgeDoors).every(door => door.matrixAutoUpdate && door.children.length > 0) };
  });
  assert.deepEqual(fridgeResult, { moving: true, upperOnly: true, lowerOnly: true, dynamic: true });
  const carryResult=await page.evaluate(async()=>{
    const { movableFurniture }=await import('/rooms/room8/structure.js');
    const playerGroup=(await import('/plugins/player/index.js')).player.group;
    const carry=(await import('/app.js')).host.plugins.get('furniture-carry');
    const f=[...movableFurniture.values()].find(f=>f.seat),before=carry.read(f.id);
    const oldPosition=playerGroup.position.clone(),oldYaw=playerGroup.rotation.y;
    playerGroup.position.set(f.seat.x-.4,0,f.seat.wz);playerGroup.rotation.y=0;
    try {
      window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyG',key:'g',bubbles:true}));
      const deadline=performance.now()+2000;
      while(!carry.getCarry()&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
      carry.updateCarry();
      const lift=carry.getCarry();
      const picked=lift?.id===f.id&&!f.group.visible&&carry.isSeatCarried(f.seat);
      const start=carry.sampleCarry({...lift,phase:'lift',t:0},playerGroup.position,playerGroup.rotation.y);
      const mid=carry.sampleCarry({...lift,phase:'lift',t:.5},playerGroup.position,playerGroup.rotation.y);
      for(let i=0;i<20;i++)carry.updateCarry([], .05);
      const state=carry.getCarry();
      const held=carry.sampleCarry(state,playerGroup.position,playerGroup.rotation.y);
      const lowered=carry.sampleCarry({...state,phase:'lower',t:1},playerGroup.position,playerGroup.rotation.y);
      const animation=start.y===0&&mid.y>0&&mid.bend>0&&state.phase==='hold'&&held.y>0&&lowered.y===0&&lowered.weight===0;
      const interpolated=carry.advanceRemoteCarry({...lift,t:.1},.05).t>.1;
      carry.rotateCarry(Math.PI/12);
      const rotated=Math.abs(carry.getCarry().yaw-state.yaw)>.1;
      const placement=carry.carryPlacement({x:0,y:0,z:0},Math.PI/2,0);
      const canceled=carry.cancelCarry()&&f.group.visible&&!carry.getCarry();
      const unchanged=JSON.stringify(carry.read(f.id))===JSON.stringify(before);
      const valid=!!carry.validateCarry(state)&&!carry.validateCarry({id:'unknown',yaw:0});
      const expanded=['fan','blue-container','take-free-container'].every(id=>movableFurniture.has(id)&&!movableFurniture.get(id).seat);
      return {picked,rotated,canceled,unchanged,valid,animation,interpolated,expanded,forward:Math.abs(placement[0]-.72)<1e-6};
    }finally{carry.cancelCarry();playerGroup.position.copy(oldPosition);playerGroup.rotation.y=oldYaw;}
  });
  assert.deepEqual(carryResult,{picked:true,rotated:true,canceled:true,unchanged:true,valid:true,animation:true,interpolated:true,expanded:true,forward:true});
  // 家具を持ったまま入口を通り、廊下に置いて、部室へ戻す
  const areaResult = await page.evaluate(async () => {
    const { host } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const { movableFurniture, rackDoor, rackHandle } = await import('/rooms/room8/structure.js');
    const carry = host.plugins.get('furniture-carry'), portal = host.plugins.get('portal'), doors = host.plugins.get('doors');
    const p = player.group.position, f = movableFurniture.get('chair-0'), initial = carry.read(f.id);
    const until = async (check) => {
      const end = performance.now() + 30000;
      while (performance.now() < end) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 30)); }
      return false;
    };
    const pick = async () => { p.set(f.target.x + .6, 0, f.target.wz); await carry.beginCarry(f.id); return until(() => carry.getCarry()?.phase === 'hold'); };
    const pass = async () => {
      const at = portal.list().find(item => item.id === 'room8').anchor.getWorldPosition(p.clone());
      p.set(at.x, 0, at.z + (portal.room() === 'room8' ? -.45 : .45));
      return portal.use('room8') && until(() => !portal.isUsing());
    };
    const put = async (x, z, yaw) => { p.set(x, 0, z); player.group.rotation.y = yaw; await carry.placeCarry(); return until(() => !carry.getCarry() && !carry.carryBusy()); };
    const result = { picked: await pick(), left: await pass(), kept: carry.getCarry()?.phase };
    await put(3, 5.6, Math.PI / 2);
    result.hall = carry.read(f.id)[3];
    result.shown = f.group.parent === player.rooms.get('corridor').group && f.group.visible;
    // 廊下に置いた椅子には座れて、モニターの操作は出ない
    p.set(3.3, 0, 5.6);
    const selected = () => player.interaction.update();
    const sit = selected();
    result.sitInHall = sit?.target === f.seat;
    sit?.run();
    await until(() => player.sitState.phase === 'seated');
    result.seated = player.sitState.seat === f.seat;
    result.noMonitor = selected()?.verb !== 'モニターを見る';
    player.sitting.standUp();
    await until(() => !player.sitState.active);
    await pick();
    await pass();
    await put(initial[0], initial[1] - carry.CARRY_DISTANCE, 0);
    result.home = carry.read(f.id)[3];
    carry.apply(f.id, initial);
    const at = rackHandle.getWorldPosition(p.clone());
    // 案内が出てから操作する利用者と同じく、使える状態になるのを待ってから開ける
    await until(() => [[.45, 0], [-.45, 0], [0, .45], [0, -.45]].some(([dx, dz]) => { p.set(at.x + dx, 0, at.z + dz); return doors.canUseRack(); }));
    doors.setRackOpen(true);
    result.rack = await until(() => rackDoor.rotation.y < -1.5 && !doors.isUsingDoor());
    return result;
  });
  assert.deepEqual(areaResult, { picked: true, left: true, kept: 'hold', hall: 'corridor', shown: true, sitInHall: true, seated: true, noMonitor: true, home: 'room8', rack: true });
  // 廊下南側の大学入口からゲームに入り、同じ扉で廊下へ戻れることを確認する。
  const universityDoorResult = await page.evaluate(async () => {
    const { host } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const portal = host.plugins.get('portal');
    const horror = host.plugins.get('university-horror');
    const p = player.group.position;
    const until = async (check) => {
      const end = performance.now() + 30000;
      while (performance.now() < end) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 30)); }
      return false;
    };
    const use = async (id, position) => {
      p.set(position.x, 0, position.z);
      const started = portal.use(id);
      return started && await until(() => !portal.isUsing());
    };
    const clubDoor = portal.list().find(item => item.id === 'room8');
    const clubAnchor = clubDoor.anchor.getWorldPosition(p.clone());
    const leftClub = await use('room8', { x: clubAnchor.x, z: clubAnchor.z - 0.45 });
    const gameDoor = portal.list().find(item => item.id === 'university-entry');
    const gameAnchor = gameDoor.anchor.getWorldPosition(p.clone());
    const entered = await use('university-entry', gameAnchor);
    const active = portal.room() === 'university-001' && horror.current() === 'university-001';
    const lobbyDoor = portal.list().find(item => item.id === 'university-door-001');
    const lobbyLockedBeforeRecord = lobbyDoor ? !lobbyDoor.canUse() : false;
    const recordAction = host.registries.of('interactable').get('university-explore').action()
      .find(item => item.name === '受付の入構記録');
    const recordVisible = Boolean(player.rooms.get('university-001').group.getObjectByName('university-lobby-entry-record'));
    recordAction?.run();
    const lobbyUnlockedAfterRecord = lobbyDoor ? lobbyDoor.canUse() : false;
    const emptyRoomDoorsStaySeparate = ['room7', 'room9'].every(id => {
      const item = portal.list().find(entry => entry.id === id);
      return item && item.rooms.includes(id) && !item.rooms.includes('university-001');
    });
    const exitAnchor = gameDoor.anchor.getWorldPosition(p.clone());
    const returned = await use('university-entry', { x: exitAnchor.x, z: exitAnchor.z - 0.45 });
    return {
      leftClub,
      entered,
      active,
      lobbyLockedBeforeRecord,
      recordVisible,
      recordActionFound: Boolean(recordAction),
      lobbyUnlockedAfterRecord,
      emptyRoomDoorsStaySeparate,
      returned,
      inactiveAfterReturn: portal.room() === 'corridor' && horror.current() === null
    };
  });
  assert.deepEqual(universityDoorResult, {
    leftClub: true,
    entered: true,
    active: true,
    lobbyLockedBeforeRecord: true,
    recordVisible: true,
    recordActionFound: true,
    lobbyUnlockedAfterRecord: true,
    emptyRoomDoorsStaySeparate: true,
    returned: true,
    inactiveAfterReturn: true
  });
  // 実験棟は電源盤を操作するまで次のエリアへ進めず、操作後に解放される。
  // 怪異が去るまでの時間はゲーム内の時計で進む。ソフトウェア描画では遅れるため、画面を小さくして進める
  await page.setViewportSize({ width: 480, height: 320 });
  const laboratoryPowerResult = await page.evaluate(async () => {
    const { host } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const portal = host.plugins.get('portal');
    const p = player.group.position;
    const until = async (check) => {
      const end = performance.now() + 90000;
      while (performance.now() < end) {
        if (check()) return true;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      return false;
    };
    const use = async (id) => {
      const door = portal.list().find(item => item.id === id);
      if (!door) return false;
      const at = door.anchor.getWorldPosition(p.clone());
      p.set(at.x, 0, at.z);
      return portal.use(id) && await until(() => !portal.isUsing());
    };
    const clearEncounter = async () => {
      const areaId = host.plugins.get('university-horror').current();
      if (!areaId) return false;
      const area = player.rooms.get(areaId);
      const index = Number(areaId.slice(-3)) - 1;
      const chapters = (await import('/rooms/university/chapters.json')).default;
      const chapter = chapters[index];
      // 名前のない物が見つからないよう、怪異のない章は先に抜ける
      if (!chapter?.encounter) return true;
      const entity = area?.group.getObjectByName('entity-' + chapter.encounter.name);
      if (!entity) return false;
      const world = (await import('/rooms/university/structure.js')).createUniversityWorld(chapters);
      // イベントは通路上で自動開始するため、扉前から実際の遭遇地点まで移動する。
      const eventPoint = world.points[index].event;
      p.set(eventPoint.x, p.y, eventPoint.z);
      const appeared = await until(() => entity.visible);
      if (!appeared) return false;
      if (areaId === 'university-004' || areaId === 'university-006') {
        const spot = world.areas[areaId]?.hidingSpots?.[0];
        if (!spot) return false;
        p.set(spot.x, p.y, spot.z);
        const beforeHide = p.clone();
        const hide = host.registries.of('interactable').get('university-explore').action()
          .find(item => item.verb === '隠れる' && item.name === spot.name);
        if (!hide) return false;
        hide.run();
        if (p.distanceTo(beforeHide) > 0.001) return false;
      }
      return await until(() => !entity.visible);
    };
    const entered = await use('university-entry');
    // ロビーの入構記録を確認してから001の扉が開く。実際の進行条件を通して後続エリアを検証する。
    const lobbyDoor = portal.list().find(item => item.id === 'university-door-001');
    const lockedBeforeRecord = lobbyDoor ? !lobbyDoor.canUse() : false;
    const recordAction = host.registries.of('interactable').get('university-explore').action()
      .find(item => item.name === '受付の入構記録');
    recordAction?.run();
    const lobbyRecordChecked = Boolean(recordAction) && Boolean(lobbyDoor?.canUse());
    let reachedLab = entered && lockedBeforeRecord && lobbyRecordChecked;
    for (const id of ['university-door-001','university-door-002','university-door-003','university-door-004']) {
      if (!reachedLab) break;
      reachedLab = await use(id) && await clearEncounter();
    }
    const labCurrent = host.plugins.get('university-horror').current();
    const lockedBefore = !(await use('university-door-005'));
    const action = host.registries.of('interactable').get('university-explore').action()
      .find(item => item.name === '実験棟の電源盤');
    const panelVisible = Boolean(player.rooms.get('university-005').group.getObjectByName('university-laboratory-power-panel'));
    action?.run();
    const unlockedAfter = await use('university-door-005');
    const nextArea = host.plugins.get('university-horror').current();
    // 006の扉は、怪異に対処したうえで端末のログを取得すると開く
    const serverEncounterCleared = await clearEncounter();
    return { entered, reachedLab, labCurrent, lockedBefore, panelVisible, actionFound: Boolean(action), unlockedAfter, movedOn: unlockedAfter, nextArea, serverEncounterCleared };
  });
  await page.setViewportSize({ width: 960, height: 640 });
  assert.deepEqual(laboratoryPowerResult, {
    entered: true,
    reachedLab: true,
    labCurrent: 'university-005',
    lockedBefore: true,
    panelVisible: true,
    actionFound: true,
    unlockedAfter: true,
    movedOn: true,
    nextArea: 'university-006',
    serverEncounterCleared: true
  });
  // 006では機材室のドライバーで端末カバーを外し、ログを取得するまで007へ進めない。
  const serverTerminalResult = await page.evaluate(async () => {
    const { host } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const portal = host.plugins.get('portal');
    const actions = host.registries.of('interactable').get('university-explore');
    const door = portal.list().find(item => item.id === 'university-door-006');
    const lockedBefore = door ? !door.canUse() : false;
    const terminalBefore = actions.action().find(item => item.name === '構内ネットワーク端末');
    const panel = player.rooms.get('university-006').group.getObjectByName('university-server-terminal');
    terminalBefore?.run();
    const stillLockedWithoutTool = door ? !door.canUse() : false;
    const equipmentRoom = actions.action().find(item => item.name === '機材室');
    equipmentRoom?.run();
    const terminalAfter = actions.action().find(item => item.name === '構内ネットワーク端末');
    terminalAfter?.run();
    const unlockedAfter = door ? door.canUse() : false;
    return {
      current: host.plugins.get('university-horror').current(),
      lockedBefore,
      terminalVisible: Boolean(panel),
      terminalActionFound: Boolean(terminalBefore),
      stillLockedWithoutTool,
      equipmentActionFound: Boolean(equipmentRoom),
      terminalActionAfterTool: Boolean(terminalAfter),
      unlockedAfter,
      greenIndicator: panel?.getObjectByName('university-server-terminal-status')?.material?.color?.getHexString() ?? null
    };
  });
  assert.deepEqual(serverTerminalResult, {
    current: 'university-006',
    lockedBefore: true,
    terminalVisible: true,
    terminalActionFound: true,
    stillLockedWithoutTool: true,
    equipmentActionFound: true,
    terminalActionAfterTool: true,
    unlockedAfter: true,
    greenIndicator: '65c58a'
  });
  // PC のパーツを1つ取り付ける。作業中は扉を使えない
  const buildResult = await page.evaluate(async () => {
    const { host, hooks } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const build = host.plugins.get('pc-build');
    const until = async (check) => {
      // 取り付けは部品により最長5.45秒。CI の描画では、その10倍以上の時間がかかる
      const end = performance.now() + 120000;
      while (performance.now() < end) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 30)); }
      return false;
    };
    // 隠すパーツは毎回変わる。先に付けられるパーツがない組み合わせもあるため、すべて持っていることにする
    const collect = host.plugins.get('collect'), { hasPcPart } = collect;
    collect.hasPcPart = () => true;
    player.group.position.set(.7, 0, -.5);
    const before = build.partIds.filter(build.isInstalled).length;
    host.registries.of('interactable').get('pc').action().run();
    const marker = document.querySelector('.pc-part-marker:not(.is-blocked)');
    const opened = Boolean(marker);
    marker?.click();
    const working = await until(() => build.phase() === 'work');
    const doorsBlocked = !hooks.check('doors:use');
    const finished = await until(() => build.phase() === 'none' && !build.busy());
    const added = build.partIds.filter(build.isInstalled).length - before;
    build.reset();
    collect.hasPcPart = hasPcPart;
    return { opened, working, doorsBlocked, finished, added, doorsFree: hooks.check('doors:use') };
  });
  assert.deepEqual(buildResult, { opened: true, working: true, doorsBlocked: true, finished: true, added: 1, doorsFree: true });
  // 照明・扇風機・モニター・ホワイトボード
  const deviceResult = await page.evaluate(async () => {
    const { host } = await import('/app.js');
    const { player } = await import('/plugins/player/index.js');
    const get = (id) => host.plugins.get(id), wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    if (player.sitState.active) { player.sitting.standUp(); await wait(1500); }
    // 大学エリアの検査の後に実行されるため、部室へ戻ってから確かめる
    get('portal').setRoom('room8');
    const lit = get('lights').isLit('room8');
    await get('lights').toggle('room.8.light');
    const lights = get('lights').isLit('room8') !== lit;
    await get('lights').toggle('room.8.light');
    await get('fan').toggle('fan');
    const fan = get('fan').isOn('fan');
    await get('fan').toggle('fan');
    const { seats } = await import('/rooms/room8/structure.js');
    // 手の届くアイテムがある席では拾う操作が優先される。各モニター席の実際の着席位置で
    // 回収候補を確認し、拾う物と競合しない席を選ぶ（固定の「最後の席」には依存しない）。
    const collect = get('collect');
    const monitorSeat = seats.filter(seat => seat.hasMonitor).find(seat => {
      player.group.position.set(seat.x + .6, 0, seat.wz);
      return !collect.findNearbyPickup(false);
    });
    if (!monitorSeat) {
      return {
        lights, fan, monitorSeatReached: false, monitorPrompt: false,
        monitorOpened: false, monitorClosed: false, board: false, inventory: false
      };
    }
    player.group.position.set(monitorSeat.x + .6, 0, monitorSeat.wz);
    player.sitting.sitDown(monitorSeat);
    for (let i = 0; i < 200 && player.sitState.phase !== 'seated'; i++) await wait(50);
    // 着席アニメーション完了後、通常の操作選択更新を待ってから案内を取得する。
    // テストから open() を直接呼ばず、プレイヤーと同じ操作選択・実行経路を使う。
    let monitorAction = null;
    const promptDeadline = performance.now() + 5000;
    while (performance.now() < promptDeadline) {
      monitorAction = player.interaction.update();
      if (monitorAction?.verb === 'モニターを見る' && monitorAction.name === 'モニター') break;
      await wait(50);
    }
    const monitorSeatReached = player.sitState.phase === 'seated' && player.sitState.seat === monitorSeat;
    const monitorPrompt = monitorSeatReached && monitorAction?.verb === 'モニターを見る' && monitorAction.name === 'モニター' &&
      monitorAction.target === monitorSeat && monitorAction.seatedOk === true && monitorAction.approach === false && monitorAction.occlusion === false;
    if (monitorPrompt) player.interaction.run();
    await wait(800);
    const monitorOpened = get('monitor').isOpen();
    get('monitor').close(); await wait(800);
    get('whiteboard').open(); await wait(500);
    const board = document.querySelector('dialog[open]');
    board?.close(); await wait(200);
    get('collect').toggleInventory(); await wait(300);
    const inventory = Boolean(document.querySelector('dialog[open], .inventory-panel:not([hidden])'));
    return { lights, fan, monitorSeatReached, monitorPrompt, monitorOpened, monitorClosed: !get('monitor').isOpen(), board: Boolean(board), inventory };
  });
  assert.deepEqual(deviceResult, { lights: true, fan: true, monitorSeatReached: true, monitorPrompt: true, monitorOpened: true, monitorClosed: true, board: true, inventory: true });
  // 怪異の出現地点が各エリアの中央通路上にあり、出口へ向かう動線から外れていないことを確認する。
  const encounterRouteResult = await page.evaluate(async () => {
    const chapters = (await import('/rooms/university/chapters.json')).default;
    const { createUniversityWorld } = await import('/rooms/university/structure.js');
    const world = createUniversityWorld(chapters);
    const encounters = chapters.map((chapter, index) => ({ chapter, point: world.points[index].event }))
      .filter(item => item.chapter.encounter);
    return {
      encounterCount: encounters.length,
      entityCount: world.entities.length,
      encounterPointsOnMainPath: encounters.every(({ point }) => Math.abs(point.x) <= 0.01 && Math.abs(point.z + 1.8) <= 0.01),
      encounterChapters: encounters.map(({ chapter }) => chapter.number),
      hideEncountersHaveNamedCover: encounters
        .filter(({ chapter }) => ['hide', 'lookAway'].includes(chapter.encounter.counter))
        .every(({ chapter }) => (world.areas['university-' + chapter.number].hidingSpots || []).some(spot => spot.name))
    };
  });
  assert.deepEqual(encounterRouteResult, {
    encounterCount: 6,
    entityCount: 6,
    encounterPointsOnMainPath: true,
    encounterChapters: ['003', '004', '006', '008', '009', '010'],
    hideEncountersHaveNamedCover: true
  });
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#canvas-container canvas').count(),1);
}catch(error){
  // Keep the original assertion/error; diagnostics must not replace it.
  try{
    await mkdir(artifacts,{recursive:true});
    await Promise.allSettled([
      writeFile(artifacts+'/diagnostics.json',JSON.stringify({error:error.stack||String(error),events:diagnostics},null,2)),
      page?.screenshot({path:artifacts+'/failure.png',timeout:5000}),
      tracing?context.tracing.stop({path:artifacts+'/trace.zip'}):undefined
    ]);
    tracing=false;
  }catch(diagnosticError){console.error('Unable to save browser diagnostics',diagnosticError);}
  throw error;
}finally{
  if(tracing)await context.tracing.stop().catch(error=>console.error('Unable to stop trace',error));
  await browser.close();
}
