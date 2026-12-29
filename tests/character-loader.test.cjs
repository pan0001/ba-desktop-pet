const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const characters = require('../assets/characters.json');
const furniture = require('../assets/furniture/models.json').items;

test('scene selection preserves desktop, interaction and battle choices across the catalogue', async () => {
  const { selectSceneAnimations } = await import('../scripts/character-loader.js');
  const { selectModelAnimations } = await import('../scripts/model-viewer.js');
  const { duelClips } = await import('../scripts/duel-rules.js');
  const selected = new Map();
  for (const model of characters) {
    const names = model.animations.map(name => ({ name, duration: 1 }));
    const desktop = selectSceneAnimations(names, 'desktop');
    assert.deepEqual(selectModelAnimations(desktop), selectModelAnimations(names), model.id);
    assert.deepEqual(duelClips(selectSceneAnimations(names, 'duel')), duelClips(names), model.id);
    assert.equal(selectSceneAnimations(names), names);
    selected.set(model.id, new Set(desktop.map(c => c.name)));
  }
  for (const item of Object.values(furniture)) {
    for (const [id, candidates] of Object.entries(item.candidates)) {
      for (const name of candidates) assert.ok(selected.get(id).has(name), name);
    }
  }
});

test('compact animation views keep exact GLB byte addresses for every sampled track', async () => {
  const { prepareSceneAnimations } = await import('../scripts/character-loader.js');
  for (const model of characters.filter(c => ['212','426','443','281','502'].includes(c.id))) {
    const bytes = fs.readFileSync(path.join(__dirname, '..', model.file));
    const header = bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString();
    for (const mode of ['desktop', 'duel']) {
      const json = JSON.parse(header);
      const offset = accessor => (json.bufferViews[accessor.bufferView].byteOffset || 0) + (accessor.byteOffset || 0);
      const original = json.accessors.map(offset);
      prepareSceneAnimations(json, mode);
      const views = new Set();
      for (const clip of json.animations) for (const sampler of clip.samplers) {
        for (const index of [sampler.input, sampler.output]) {
          const accessor = json.accessors[index], view = json.bufferViews[accessor.bufferView];
          assert.equal(offset(accessor), original[index]);
          const size = { SCALAR: 4, VEC3: 12, VEC4: 16 }[accessor.type];
          assert.ok((accessor.byteOffset || 0) + size * accessor.count <= view.byteLength);
          views.add(view);
        }
      }
      if (model.id === '212') {
        assert.ok(json.animations.length < model.animations.length / 2);
        assert.ok([...views].reduce((sum, view) => sum + view.byteLength, 0) < bytes.length / 2);
      }
    }
  }
});
