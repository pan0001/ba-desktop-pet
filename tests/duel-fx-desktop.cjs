const {_electron: electron} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'test-results/duel');
const executable = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const executablePath = executable && path.resolve(executable);

// Run in the duel window. Read the canvas after the game's own animation frame:
// the WebGL drawing buffer need not survive until a Playwright screenshot.
async function captureFrames({required, kinds}) {
  const {plan} = await window.pet.getState();
  const canvas = document.querySelector('#stage canvas');
  const images = {}, hits = [], layers = {};
  let previousTime = -1, previousShots = 0, chargingSince;
  function capture(name, replace = false) {
    if (images[name] && !replace) return;
    // A dropped WebGL frame can leave only the cleared transparent buffer.
    // Retry inside this visual phase, or on the next turn if necessary.
    const png = canvas.toDataURL('image/png').split(',')[1];
    if (png?.length > 16000) images[name] = png;
  }
  return new Promise((resolve, reject) => {
    function sample() {
      try { checkFrame(); } catch (error) { reject(error); }
    }
    function checkFrame() {
      const {time, effects: fx} = window.duelTest.diagnostics();
      if (!fx) return reject(Error('Duel effects are disabled'));
      if (time === previousTime) return requestAnimationFrame(sample);
      previousTime = time;
      const hp = [...document.querySelectorAll('progress')].map(p => p.value);
      const expected = fx.hits ? plan.turns[fx.hits - 1].hp : [100, 100];
      if (hp.some((value, i) => value !== expected[i])) return reject(Error('HP and hit frames differ at ' + time));
      if (fx.layers) layers[fx.kind] = Math.max(layers[fx.kind] || 0, fx.layers);
      chargingSince = fx.charging ? chargingSince ?? time : undefined;
      if (fx.visible) {
        if (kinds && fx.activeShots && fx.age > .025) capture('shot-' + kinds[fx.kind].id);
        if (!kinds && fx.charging && time - chargingSince > .345) capture('rail-charge');
        // Keep an earlier fallback if no frame arrives just before impact.
        if (!kinds && fx.kind === 'rail' && fx.activeShots && fx.age >= .05) capture('rail-fire', fx.age > .11);
        if (!kinds && fx.kind === 'twin' && fx.activeShots >= 2 && fx.shots - previousShots > 1 && fx.age > .02) capture('twin-burst');
        if (fx.kind === 'mortar') {
          if (fx.activeShots && fx.age >= .015 && fx.age < .13) capture('mortar-fire');
          if (!fx.activeShots && fx.impactAge >= 0 && fx.impactAge < .1) capture('mortar-impact');
          if (!fx.activeShots && fx.impactAge >= .15 && fx.impactAge < .27) capture('mortar-blast');
        }
        if (!kinds && fx.kind === 'tank' && fx.activeShots && fx.age > .045) capture('tank-fire');
      }
      if (fx.hits > hits.length) {
        const turn = plan.turns[fx.hits - 1];
        const popup = document.querySelector('#damage');
        if (popup.hidden || popup.querySelector('b').textContent !== '−' + turn.damage ||
          popup.classList.contains('critical') !== turn.critical) {
          return reject(Error('Damage popup and planned damage differ on hit ' + fx.hits));
        }
        const rect = popup.getBoundingClientRect();
        if (rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight) {
          return reject(Error('Damage popup left the battle window'));
        }
        hits.push({kind: fx.kind, rounds: fx.shots - previousShots, hp});
        previousShots = fx.shots;
      }
      if (hits.length > 4 || (hits.length >= 2 && required.every(name => images[name]))) {
        return resolve({images, hits, layers});
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

async function run(left, right, required, kinds) {
  const profile = fs.mkdtempSync(path.join(out, 'fx-'));
  if (executablePath) require('./resource-profile.cjs').prepareResourceProfile(profile, [left, right]);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    characterId: left, roaming: false, windowWalking: false, voiceEnabled: false,
    proactiveEvents: false, paused: false, effectsEnabled: true
  }));
  const env = {...process.env, BA_PET_TEST_PROFILE: profile};
  delete env.ELECTRON_RUN_AS_NODE;
  const args = [...(executablePath ? [] : [root]), '--test-mode', '--measure-pet'];
  const app = await electron.launch({executablePath, args, env});
  const errors = [];
  app.on('window', page => {
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (message.type() === 'error' && /shader|webgl|gl_invalid/i.test(message.text())) errors.push(message.text());
    });
  });
  try {
    const pet = await app.firstWindow();
    await pet.waitForSelector('#stage[data-character="' + left + '"][data-state="ready"]', {timeout: 60000});
    const added = app.waitForEvent('window').catch(() => null);
    const result = await pet.evaluate(characterId => window.pet.scene('addStudent', {characterId}), right);
    assert.ok(result.ok, result.message);
    await (await added).waitForSelector('#stage[data-state="ready"]', {timeout: 60000});
    // The secondary window sets data-state before the main process gets
    // its first foot position. Wait out just that transient response.
    const opened = app.waitForEvent('window').catch(() => null);
    const start = await (await pet.waitForFunction(async actorIds => {
      const result = await window.pet.scene('duel-start', {actorIds});
      return result.message === '请等待学生准备好，或先离开家具' ? false : result;
    }, result.scene.students.map(a => a.id), {polling: 150, timeout: 15000})).jsonValue();
    assert.ok(start.ok, start.message);
    const duel = await opened;
    await duel.waitForSelector('#stage[data-state="ready"] canvas', {timeout: 60000});
    const bounds = await duel.evaluate(() => window.duelTest.diagnostics().actors.map(a => a.bounds));
    for (const b of bounds) assert.ok(b.min.y - b.max.y > 125, 'Duel framing too small for ' + left + '/' + right);
    const {images, hits, layers} = await duel.evaluate(captureFrames, {required, kinds});
    await duel.locator('#stop').click();
    for (const [name, png] of Object.entries(images)) fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(png, 'base64'));
    assert.deepEqual(errors, []);
    for (const name of required) assert.ok(images[name], 'Missing frame ' + name);
    for (const [i, hit] of hits.entries()) {
      assert.equal(hit.rounds, kinds ? kinds[hit.kind].rounds : hit.kind === 'twin' ? 6 : 1, JSON.stringify(hit));
      const before = i ? hits[i - 1].hp : [100, 100];
      assert.equal(hit.hp.filter((hp, index) => hp < before[index]).length, 1);
    }
    const expected = kinds ? Object.entries(kinds).map(([kind, entry]) => [entry.id,kind]) :
      [['281', 'mortar'], ['260', 'tank']];
    for (const [id, kind] of expected) {
      if ([left, right].includes(id) && fs.existsSync(path.join(root, 'assets/combat/particles', id + '.json'))) {
        assert.ok(layers[kind] > 0, 'No local particle layers rendered for ' + kind);
      }
    }
    console.log(left, right, {frames: Object.keys(images), hits, layers});
  } finally {
    await app.close();
  }
}

(async () => {
  fs.mkdirSync(out, {recursive: true});
  const rigs = process.argv.includes('--rigs');
  if (!rigs) {
    await run('212', '426', ['rail-charge', 'rail-fire', 'twin-burst']);
    await run('281', '260', ['mortar-fire', 'mortar-impact', 'mortar-blast', 'tank-fire']);
  }
  if (!rigs && !process.argv.includes('--all')) return;
  const pairs = rigs ? [
    ['229','rifle',4,'251','automatic',4], ['308','pistol',1,'343','rifle',1],
    ['382','sniper',1,'389','scatter',1], ['228','pistol',2,'411','automatic',5]
  ] : [
    ['221','tank',1,'222','water',2], ['250','pistol',1,'276','automatic',8],
    ['330','rocket',1,'341','rifle',3], ['420','rocket',1,'499','twin',11],
    ['500','pulse',4,'501','rail',1]
  ];
  for (const [left, a, n, right, b, m] of pairs) {
    await run(left, right, ['shot-' + left, 'shot-' + right],
      {[a]: {id:left, rounds:n}, [b]: {id:right, rounds:m}});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
