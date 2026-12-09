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
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#canvas-container canvas').count(),1);
}finally{await browser.close();}
