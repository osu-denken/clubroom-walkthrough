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
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#canvas-container canvas').count(),1);
}finally{await browser.close();}
