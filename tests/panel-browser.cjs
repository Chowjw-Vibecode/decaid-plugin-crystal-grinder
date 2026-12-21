const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(root,'dist/thiscup-crystal.reaplugin/plugin.js'),'utf8'),ctx);const assets=vm.runInContext('PANEL_ASSETS',ctx);
 const deviceId='plugin:thiscup-crystal.reaplugin:crystal:fixture-a';
 const profile={title:'HyperEx 2.1',steps:[{flow:3,seconds:7}],target_weight:100};
 const state={available:true,connected:true,state:'idle',busy:false,deviceId,deviceName:'CRYSTAL',deviceAlias:'我的 Crystal',multiDevice:true,preferencesReady:true,workflowReady:true,initialized:true,parametersConfirmed:true,commandFence:{instanceId:'test',revision:1},values:{targetAngle:550,servoAngle:550,motorRpm:900,feedRpm:30,sysState:0,bootSign:1},config:{grindSize:550,motorRpm:900,feedRpm:30,bootMode:'manual'},devices:[{id:deviceId,name:'CRYSTAL',alias:'我的 Crystal'},{id:'plugin:thiscup-crystal.reaplugin:crystal:fixture-b',name:'小方'}],operations:[]};
 const writes=[], errors=[], saved=new Map(), storeReads=[];
 const current='/api/v1/store/thiscup-crystal-recipes-v3';
 let v3Failed=false;const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1280,height:800}});page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.WebSocket=class{constructor(){setTimeout(()=>this.onopen?.(),5)}close(){}};});
 await page.route('**/*',async route=>{
  if(new URL(route.request().url()).hostname!=='fixture.test')return route.abort();
  const url=new URL(route.request().url()),asset=url.searchParams.get('asset');
  if(url.pathname.endsWith('/ui')&&route.request().method()==='GET'&&url.searchParams.get('state')!=='1'){const a=assets[asset||'index.html'];return route.fulfill({status:a?200:404,contentType:a?.type||'text/plain',body:a?.body||'missing'});}
  let data=null;
  const method=route.request().method();
  if(method!=='GET'){
   writes.push({path:url.pathname,method});
   if(method==='POST'&&url.pathname.startsWith(current+'/')){
    saved.set(url.pathname.slice(current.length+1),route.request().postDataJSON());
    return route.fulfill({json:{}});
   }
   return route.fulfill({status:400,json:{ok:false,error:'fixture blocks device or historical store writes'}});
  }
  if(url.pathname.startsWith('/api/v1/store/')){
   const store=url.pathname.split('/').slice(0,5).join('/');
   storeReads.push(url.pathname);
   if(store!==current||v3Failed)return route.fulfill({status:500,json:{error:'Storage unavailable'}});
   const result=url.searchParams.has('full')?Object.fromEntries(saved):saved.get(url.pathname.slice(current.length+1));
   return route.fulfill({contentType:'application/json',body:JSON.stringify(result??null)});
  }
  if(url.pathname.endsWith('/workflow'))data={id:'w1',profile};
  else if(url.pathname.endsWith('/profiles'))data=[{id:'p1',profile}];
  else if(url.pathname.endsWith('/ui'))data=state;
  else if(url.pathname.endsWith('/devices'))data=state.devices;
  else if(url.searchParams.has('full'))data={};
  await route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 });
 const output=path.join(root,'verification');fs.mkdirSync(output,{recursive:true});
 await page.goto('http://fixture.test/api/v1/plugins/thiscup-crystal.reaplugin/ui?view=grinder');
 await page.locator('[data-gp="start"]:not([disabled])').waitFor();
 for(const theme of ['dark','light']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:path.join(output,`panel-${theme}.png`)});}
 await page.locator('[data-gp="devices"]').click();await page.locator('.gp-device-card').first().waitFor();assert.equal(await page.locator('.gp-device-card').count(),2);await page.screenshot({path:path.join(output,'devices.png')});
 assert.deepEqual(writes,[]);
 state.values.targetAngle=state.values.servoAngle=640;
 await page.reload();
 await page.locator('[data-gp="save"]:enabled').waitFor();
 const feedback=()=>page.locator('.gp-feedback').innerText();
 assert.match(await feedback(),/已读取设备参数/);assert.doesNotMatch(await feedback(),/暂时无法读取/);
 assert.deepEqual(await page.locator('[data-gp="edit"] strong').allTextContents(),['640','900','30']);
 await page.locator('[data-gp="recipes"]').click();
 await page.locator('.gp-recipe-view').getByText('还没有保存的方案').waitFor();
 assert.doesNotMatch(await page.locator('.gp-recipe-view').innerText(),/暂时无法读取/);
 assert.deepEqual(writes,[]);
 await page.locator('.gp-recipe-view [data-gp="main"]').click();
 await page.locator('[data-gp="increment"][data-field="grindSize"][data-delta="1"]').click();
 await page.locator('[data-gp="save"]').click();
 await page.locator('.gp-feedback').filter({hasText:'已保存到'}).waitFor();
 assert.equal(saved.size,1);
 const [key,record]=[...saved][0];
 assert.equal(Buffer.byteLength(key),37);
 assert.equal(record.deviceId,deviceId);
 assert.equal(record.profileId,'p1');
 assert.equal(record.config.grindSize,641);
 assert.deepEqual(writes,[{path:current+'/'+key,method:'POST'}]);
 assert(storeReads.filter(path=>path===current+'/'+key).length>=3);
 await page.reload();
 await page.locator('[data-gp="edit"][data-field="grindSize"] strong').filter({hasText:'641'}).waitFor();
 assert.equal(await page.locator('.gp-feedback').filter({hasText:'曲线方案暂时无法读取'}).count(),0);
 await page.locator('[data-gp="recipes"]').click();
 await page.locator('.gp-recipe').waitFor();
 assert.doesNotMatch(await page.locator('.gp-recipe-view').innerText(),/暂时无法读取/);
 assert.equal(await page.locator('.gp-recipe').count(),1);
 assert.equal(await page.locator('.gp-recipe strong').textContent(),profile.title);
 assert.deepEqual(writes,[{path:current+'/'+key,method:'POST'}]);
 for(const fault of ['corrupt','offline']){
  saved.set(key,{...record,config:{}});
  v3Failed=fault==='offline';
  await page.reload();
  await page.locator('.gp-feedback').filter({hasText:'曲线方案暂时无法读取'}).waitFor();
  await page.locator('[data-gp="recipes"]').click();
  await page.locator('.gp-recipe-view').getByText(v3Failed?'研磨方案列表暂时无法读取':'部分研磨方案暂时无法读取').waitFor();
  assert.equal(await page.locator('.gp-recipe').count(),0);
  assert.equal(await page.getByText('还没有保存的方案').count(),0);
 }
 assert.deepEqual(storeReads.filter(p=>p!==current&&!p.startsWith(current+'/')),[]);
 assert.deepEqual(writes,[{path:current+'/'+key,method:'POST'}]);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({loaded:true,dualDevices:2,legacyReads:0,noRecipeMicrons:640,v3FaultsChecked:true,shortKeyBytes:37,recipeWrites:1,deviceWrites:0,errors,output}));await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
