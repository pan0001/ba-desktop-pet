const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..'),output=path.join(root,'test-results/duel');
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 const profile=path.join(output,'profile-'+Date.now());
 const env={...process.env,BA_PET_TEST_PROFILE:profile};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({args:[root,'--test-mode','--measure-pet'],env}),errors=[];
 app.on('window',p=>p.on('pageerror',e=>errors.push(e.message)));
 try{
  const pet=await app.firstWindow();await pet.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  await pet.evaluate(()=>window.pet.update({paused:false,roaming:false,voiceEnabled:false,proactiveEvents:false,windowWalking:false}));
  const added=app.waitForEvent('window');assert.equal((await pet.evaluate(()=>window.pet.scene('addStudent',{characterId:'426'}))).ok,true);
  const neru=await added;await neru.waitForSelector('#stage[data-state="ready"]',{timeout:60000});
  const opened=app.waitForEvent('window');await pet.evaluate(()=>window.pet.command('settings'));const settings=await opened;
  await settings.waitForSelector('#duel-start');await settings.locator('#duel-panel').scrollIntoViewIfNeeded();
  const main=fn=>app.evaluate(({app},fn)=>{const m=process.mainModule.require(app.getAppPath()+'/electron/main.cjs');return eval('('+fn+')')(m);},fn.toString());
  assert.equal((await settings.evaluate(()=>window.pet.scene('duel-start',{actorIds:['primary','primary']}))).ok,false);
  async function start(){const opened=app.waitForEvent('window',{timeout:15000});await settings.locator('#duel-start').click();const duel=await opened;await duel.waitForSelector('#stage[data-state="ready"]',{timeout:60000});return duel;}
  async function checkRestored() {
    for (const page of [pet, neru]) {
      await page.waitForSelector('#stage[data-state="ready"] canvas');
      assert.equal(await page.evaluate(() => document.querySelector('#stage canvas') === window.originalCanvas), true);
      await page.waitForFunction(() => {
        const canvas = document.querySelector('#stage canvas');
        return canvas.width > 1 && canvas.height > 1 && !canvas.getContext('webgl2').isContextLost();
      });
    }
    const colors = await app.evaluate(async ({ BrowserWindow }) => {
      const students = BrowserWindow.getAllWindows().filter(w => w.isVisible() && w.webContents.getURL().endsWith('/pet.html'));
      return Promise.all(students.map(async w => {
        const bitmap = (await w.webContents.capturePage()).toBitmap();
        let colored = 0;
        for (let i = 0; i < bitmap.length; i += 4) {
          if (bitmap[i+3] > 200 && Math.max(bitmap[i], bitmap[i+1], bitmap[i+2]) - Math.min(bitmap[i], bitmap[i+1], bitmap[i+2]) > 30) colored++;
        }
        return colored;
      }));
    });
    assert.equal(colors.length, 2);
    assert.ok(colors.every(n => n > 1000), 'both students retain colored textures on return: ' + colors);
  }
  const sizes = await pet.evaluate(async () => {
    const full = await window.pet.getState(), scene = await window.pet.getState('scene');
    return [full, scene].map(value => JSON.stringify(value).length);
  });
  assert.ok(sizes[1] < sizes[0] / 20);
  await settings.locator('#style-left').selectOption('burst');
  assert.match(await settings.locator('#stats-left').innerText(), /30%/);
  assert.equal(await settings.locator('#duel-support').isChecked(), false);
  await settings.locator('#duel-support').check();
  for (const page of [pet, neru]) await page.evaluate(() => { window.originalCanvas = document.querySelector('#stage canvas'); });
  let duel=await start();
  const plan=await duel.evaluate(async () => (await window.pet.getState()).plan);
  assert.ok(plan.support);
  assert.equal(await duel.locator('.shield:visible').count(), 2);
  assert.ok(await settings.locator('#duel-support').isDisabled());
  await settings.waitForSelector('#interact:disabled', {state:'attached'});
  await settings.evaluate(() => window.pet.command('interact'));
  assert.equal((await duel.evaluate(() => window.pet.scene('duel-result'))).ok, false);
  for (const page of [pet, neru]) {
    await page.waitForSelector('#stage[data-state="sleeping"]');
    assert.equal(await page.locator('#stage canvas').count(), 0);
  }
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),0);
  await duel.waitForFunction(()=>Array.from(document.querySelectorAll('progress')).some(e=>e.value<100),null,{timeout:20000});
  const diagnostics=await duel.evaluate(()=>window.duelTest.diagnostics());
  assert.ok(diagnostics.effects.hits >= 1);
  assert.ok(diagnostics.actors.some(a=>a.clip.includes('Attack')));
  assert.equal(await duel.locator('.shield:visible').count(), 1);
  await duel.waitForTimeout(120);
  await duel.screenshot({path:path.join(output,'combat.png')});
  const bounds=await duel.locator('#stage').boundingBox();
  for(const a of diagnostics.actors){assert.ok(a.bounds.min.x>=0&&a.bounds.max.x<=bounds.width);assert.ok(a.bounds.min.y<=bounds.height&&a.bounds.max.y>=0);}
  await duel.waitForSelector('#damage.' + plan.turns[2].outcome + ':visible',{timeout:20000});
  await duel.waitForTimeout(120);
  await duel.screenshot({path:path.join(output,'defense.png')});
  await duel.waitForSelector('#heal:visible',{timeout:20000});
  assert.equal(await duel.locator('#heal b').textContent(),'+6');
  assert.deepEqual(await duel.locator('progress').evaluateAll(bars => bars.map(b => b.value)),plan.turns[4].hp);
  await duel.waitForTimeout(120);
  await duel.screenshot({path:path.join(output,'heal.png')});
  assert.match(await duel.locator('.reload').first().innerText(), /治疗 \+6 · 换弹中/);
  await duel.waitForFunction(()=>Array.from(document.querySelectorAll('progress')).some(e=>e.value===0),null,{timeout:60000});
  await duel.waitForFunction(()=>document.getElementById('status').textContent.includes('获胜'),null,{timeout:5000});
  await duel.waitForSelector('#extra-0.reward');
  assert.equal((await duel.evaluate(() => window.pet.scene('duel-result'))).ok, false);
  assert.deepEqual(await duel.locator('progress').evaluateAll(bars => bars.map(b => b.value)),plan.turns.at(-1).hp);
  await duel.waitForTimeout(1200);await duel.screenshot({path:path.join(output,'result.png')});
  await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden,null,{timeout:10000});
  await checkRestored();
  assert.equal(await settings.locator('#interact').isDisabled(), false);
  const records = await Promise.all([pet, neru].map(page => page.evaluate(async () => (await window.pet.getState()).care)));
  assert.equal(records[0].duel.wins + records[1].duel.wins, 1);
  assert.ok(records.every(record => record.duel.matches === 1 && record.xp === 2));
  await settings.locator('#tab-care').click();
  await settings.waitForSelector('#care-duel-matches:has-text("1")');
  assert.equal(await settings.locator('#care-duel-remaining').textContent(), '2');
  await settings.locator('#tab-buddy').click();
  await settings.locator('#duel-support').uncheck();
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),2);
  duel=await start();await duel.locator('#stop').click();
  await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await checkRestored();
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),2);
  duel=await start();await settings.evaluate(()=>window.pet.update({paused:true}));
  await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  await settings.evaluate(()=>window.pet.update({paused:false}));
  duel=await start();await settings.evaluate(()=>window.pet.command('hide'));
  await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),0);
  await settings.evaluate(()=>window.pet.command('show'));
  await settings.waitForFunction(()=>!document.getElementById('duel-start').disabled);
  // Model request failures must restore both independent desktop actors.
  await app.evaluate(({session})=>session.defaultSession.webRequest.onBeforeRequest({urls:['pet://app/assets/media/models/212/*']},(_details,callback)=>callback({cancel:true})));
  await settings.locator('#duel-start').click();
  await settings.waitForFunction(()=>document.getElementById('duel-message').textContent.includes('对战加载失败'),null,{timeout:15000});
  await app.evaluate(({session})=>session.defaultSession.webRequest.onBeforeRequest(null));
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),2);
  duel=await start();await settings.evaluate(()=>window.pet.scene('setStudent',{characterId:'426',enabled:false}));
  await settings.waitForFunction(()=>document.getElementById('duel-stop').hidden);
  assert.equal(await main(m=>m.testScene().actors().filter(a=>a.win.isVisible()).length),1);
  assert.equal((await pet.evaluate(async () => (await window.pet.getState()).care.duel.matches)), 1);
  for(const lang of ['en','ja']){
    await settings.evaluate(lang=>{void window.pet.update({uiLocale:lang});},lang);await settings.waitForSelector(`html[lang="${lang}"]`);
    assert.equal(await settings.locator('#duel-panel').innerText().then(t=>/[\u4e00-\u9fff]/.test(t)),lang==='ja');
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({completed:true,cancel:true,pause:true,hide:true,loadFailure:true,remove:true,localization:true,sizes,diagnostics,errors},null,2));console.log('Duel desktop checks passed');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
