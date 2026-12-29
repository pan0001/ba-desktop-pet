const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results/duel');
(async()=>{
 fs.mkdirSync(out,{recursive:true});const env={...process.env,BA_PET_TEST_PROFILE:path.join(out,'projectile-'+Date.now())};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({args:[root,'--test-mode','--measure-pet'],env}),errors=[];
 app.on('window',p=>p.on('pageerror',e=>errors.push(e.message)));
 try{
  const pet=await app.firstWindow();await pet.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  await pet.evaluate(()=>window.pet.update({paused:false,roaming:false,voiceEnabled:false,proactiveEvents:false,windowWalking:false,effectsEnabled:true}));
  const added=app.waitForEvent('window');const result=await pet.evaluate(()=>window.pet.scene('addStudent',{characterId:'281'}));assert.equal(result.ok,true);
  const hibiki=await added;await hibiki.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  const settingsOpened=app.waitForEvent('window');await pet.evaluate(()=>window.pet.command('settings'));const settings=await settingsOpened;
  await settings.locator('#duel-panel').scrollIntoViewIfNeeded();
  async function start(){const opened=app.waitForEvent('window');await settings.locator('#duel-start').click();const p=await opened;await p.waitForSelector('#stage[data-state="ready"]',{timeout:60000});return p;}
  let duel=await start();
  const loaded = ['source.json','projectile.obj','projectile.png'].every(file =>
    fs.existsSync(path.join(root,'assets/combat/ch0181-mortar',file)));
  await duel.waitForFunction(hasLocalModel => {
    const { actors, effects } = window.duelTest.diagnostics();
    const p = actors[1].projectile;
    return hasLocalModel ? p?.visible && p.progress > .35 && p.progress < .7 :
      effects?.arched && effects.visible && !effects.hasModel;
  }, loaded, {timeout:20000});
  const info=await duel.evaluate(()=>window.duelTest.diagnostics());
  assert.equal(info.actors[1].projectile?.kind, loaded ? 'CH0181-common-mortar' : undefined);
  await duel.screenshot({path:path.join(out, loaded ? 'hibiki-original-projectile.png' : 'hibiki-tracer.png')});
  await duel.waitForFunction(hasLocalModel => {
    const { actors, effects } = window.duelTest.diagnostics();
    return hasLocalModel ? actors[1].projectile.shots >= 2 : effects.shots >= 3 && effects.arched;
  }, loaded, {timeout:25000});
  await duel.locator('#stop').click();await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await settings.evaluate(()=>window.pet.update({effectsEnabled:false}));duel=await start();
  assert.equal(await duel.evaluate(()=>window.duelTest.diagnostics().actors.some(a=>a.projectile)),false);
  assert.equal(await duel.evaluate(()=>window.duelTest.diagnostics().effects), undefined);
  await duel.waitForFunction(()=>Array.from(document.querySelectorAll('progress')).some(e=>e.value<100),null,{timeout:20000});
  assert.ok(await duel.locator('#damage').isHidden(), 'disabling effects keeps HP changes but skips animated numbers');
  await duel.locator('#stop').click();await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await settings.evaluate(()=>window.pet.update({effectsEnabled:true}));
  await app.evaluate(({session})=>session.defaultSession.webRequest.onBeforeRequest({urls:['pet://app/assets/combat/ch0181-mortar/projectile.obj']},(_d,cb)=>cb({cancel:true})));
  duel=await start();assert.equal(await duel.evaluate(()=>window.duelTest.diagnostics().actors.some(a=>a.projectile)),false);
  await duel.waitForFunction(() => {
    const fx = window.duelTest.diagnostics().effects;
    return fx?.arched && fx.visible && !fx.hasModel;
  },null,{timeout:20000});
  await duel.waitForFunction(()=>Array.from(document.querySelectorAll('progress')).some(e=>e.value<100),null,{timeout:20000});
  await duel.locator('#stop').click();await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await app.evaluate(({session})=>session.defaultSession.webRequest.onBeforeRequest(null));
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'projectile-result.json'),JSON.stringify({loaded,repeated:true,disabled:true,assetFailureFallback:true,info,errors},null,2));
  console.log(loaded ? 'Local mortar mesh' : 'Procedural mortar', 'render, repeat, stop, effects toggle and asset failure fallback passed');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
