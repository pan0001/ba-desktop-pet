const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results/duel');
(async()=>{
 fs.mkdirSync(out,{recursive:true});const env={...process.env,BA_PET_TEST_PROFILE:path.join(out,'variants-'+Date.now())};delete env.ELECTRON_RUN_AS_NODE;
 const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
 if (executablePath) require('./resource-profile.cjs').prepareResourceProfile(env.BA_PET_TEST_PROFILE, ['212','443']);
 const app=await electron.launch({executablePath,args:[...(executablePath ? [] : [root]),'--test-mode','--measure-pet'],env});
 try{
  const pet=await app.firstWindow();await pet.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  await pet.evaluate(()=>window.pet.update({paused:false,roaming:false,voiceEnabled:false,proactiveEvents:false,windowWalking:false}));
  const next=app.waitForEvent('window');await pet.evaluate(()=>window.pet.scene('addStudent',{characterId:'443'}));const shun=await next;await shun.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  const openSettings=app.waitForEvent('window');await pet.evaluate(()=>window.pet.command('settings'));const settings=await openSettings;
  await settings.waitForSelector('#duel-start:enabled');
  await settings.locator('#duel-panel').scrollIntoViewIfNeeded();await settings.screenshot({path:path.join(out,'controls.png')});
  const opened=app.waitForEvent('window',{timeout:15000});await settings.locator('#duel-start').click();const duel=await opened;
  await duel.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  assert.equal(await duel.evaluate(async()=> (await window.pet.scene('addStudent',{characterId:'426'})).ok),false,'duel window cannot change the roster');
  assert.equal(await duel.evaluate(async()=> (await window.pet.update({size:560})).ok),false,'duel window cannot change settings');
  await duel.waitForFunction(()=>window.duelTest.diagnostics().actors[1].clip==='Shun_Original_Kneel01_Attack_Ing',null,{timeout:15000});
  const info=await duel.evaluate(()=>window.duelTest.diagnostics());const size=await duel.locator('#stage').boundingBox();
  assert.ok(info.actors.every(a=>a.bounds.min.x>=0&&a.bounds.max.x<=size.width&&a.bounds.min.y<=size.height&&a.bounds.max.y>=0));
  await duel.screenshot({path:path.join(out,'shun-combat.png')});
  await duel.keyboard.press('Escape').catch(error=>{if(!duel.isClosed())throw error;});await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await pet.waitForFunction(()=>document.getElementById('stage').dataset.mode==='idle');
  console.log('Shun variant, bounded render, restricted IPC and Escape recovery passed');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
