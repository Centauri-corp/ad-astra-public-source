// Optional rendered-component QA. Requires Playwright and installed Chromium.
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../public');
const hash=x=>createHash('sha256').update(x).digest('hex');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:800}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  const section=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<section class="aa-cgi aa-cgi-home"[\s\S]*?<\/section>/)[0];
  await page.route('http://graphics.test/**',route=>{
   const name=new URL(route.request().url()).pathname;
   if(name==='/')return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/cgi-experience.css"></head><body>${section}<script src="/cgi-experience.js"></script></body></html>`});
   const file=path.resolve(root,'.'+name);
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({path:file});
  });
  await page.goto('http://graphics.test/');
  const button=page.locator('.aa-cgi-toggle'),canvas=page.locator('canvas');
  await page.waitForFunction(()=>!document.querySelector('button').disabled);
  await button.click();await page.waitForTimeout(250);await button.click();
  const paused=hash(await canvas.screenshot());await page.waitForTimeout(200);
  assert.equal(hash(await canvas.screenshot()),paused);
  await button.click();await page.waitForTimeout(200);await button.click();
  assert.notEqual(hash(await canvas.screenshot()),paused);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.querySelector('button').hidden);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({component:'public orbital study',browser:browser.version(),pausePixels:true,resumePixels:true,reducedMotion:true,mobileOverflow:false,pageErrors:errors}));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
