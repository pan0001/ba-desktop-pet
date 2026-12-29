// Same two students and settings for each run, with an isolated save.
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const cycles = Number(process.argv[2] || 1);
const inspectHeap = process.argv.includes('--inspect-retained');
assert.ok(Number.isInteger(cycles) && cycles >= 1 && cycles <= 20);
const out = path.join(root, 'test-results', 'duel-memory-' + Date.now());
const profile = path.join(out, 'profile');
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  characterId: '212', size: 320, languageConfigured: true, roaming: false,
  windowWalking: false, proactiveEvents: false, voiceEnabled: false, checkUpdatesAutomatically: false
}));

(async () => {
  const env = { ...process.env, BA_PET_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [root, '--test-mode'], env });
  const samples = {}, heaps = {};
  async function retained(stage, pages) {
    // Optional lab diagnostic only. Keep forced collection separate from
    // ordinary runs so the reported OS memory is never artificially reduced.
    if (!inspectHeap) return;
    heaps[stage] = await Promise.all(pages.map(async page => {
      const client = await page.context().newCDPSession(page);
      try {
        const before = await client.send('Runtime.getHeapUsage');
        await client.send('HeapProfiler.collectGarbage');
        return { before, after: await client.send('Runtime.getHeapUsage'),
          dom: await client.send('Memory.getDOMCounters') };
      } finally { await client.detach(); }
    }));
    console.log(stage, 'retained', heaps[stage].map(({after,dom}) => [
      Math.round(after.usedSize / 1024), Math.round(after.backingStorageSize / 1024), dom.nodes, dom.jsEventListeners]));
  }
  async function measure(stage) {
    const totals = [];
    for (let i = 0; i < 12; i++) {
      await new Promise(resolve => setTimeout(resolve, 400));
      const memory = await app.evaluate(({ app }) => app.getAppMetrics().map(p => ({
        type: p.type, privateKiB: p.memory.privateBytes, workingSetKiB: p.memory.workingSetSize
      })));
      (samples[stage] ??= []).push(memory);
      totals.push(memory.reduce((sum, item) => sum + (item.privateKiB || 0), 0) / 1024);
    }
    totals.sort((a, b) => a - b);
    console.log(stage, 'median private MiB', (totals[5] + totals[6]) / 2);
  }
  try {
    const page = await app.firstWindow();
    const ready = '#stage[data-state="ready"]';
    await page.waitForSelector(ready);
    const opened = app.waitForEvent('window');
    assert.ok((await page.evaluate(() => window.pet.scene('addStudent', { characterId: '426' }))).ok);
    const second = await opened;
    await second.waitForSelector(ready);
    await measure('desktop');
    await retained('desktop', [page, second]);
    for (let i = 1; i <= cycles; i++) {
      const suffix = cycles > 1 ? '-' + i : '';
      const duelOpened = app.waitForEvent('window');
      const start = await page.evaluate(async () => {
        const actorIds = (await window.pet.getState()).desktopScene.students.map(actor => actor.id);
        return window.pet.scene('duel-start', { actorIds });
      });
      assert.ok(start.ok, start.message);
      const duel = await duelOpened;
      await duel.waitForSelector(ready);
      await measure('duel' + suffix);
      await duel.locator('#stop').click();
      await page.waitForSelector(ready);
      await second.waitForSelector(ready);
      await measure('restored' + suffix);
      assert.equal(app.windows().length, 2);
      await retained('restored' + suffix, [page, second]);
    }
    if (cycles > 1) {
      await page.waitForTimeout(15000);
      await measure('settled');
    }
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(samples, null, 2));
    if (inspectHeap) fs.writeFileSync(path.join(out, 'heap.json'), JSON.stringify(heaps, null, 2));
    console.log(out);
  } finally {
    await app.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
