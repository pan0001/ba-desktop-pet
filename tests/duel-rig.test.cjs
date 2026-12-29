const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const catalog = require('../assets/characters.json');
const {AnimationMixer, Vector3} = require('../assets/vendor/three/three.module.min.js');
const {parseCharacter} = require('../scripts/character-loader.js');
const {prepareAnimations, bindHalo} = require('../scripts/ba-model-materials.js');
const {duelClips} = require('../scripts/duel-rules.js');
const {repairDuelRig,duelHolsteredWeapon} = require('../scripts/duel-rig.js');

async function loadRig(id, t) {
  // Only the actual skeleton and selected animations are needed in Node.
  for (const [key, value] of Object.entries({
    self: globalThis, createImageBitmap: async () => ({width: 1, height: 1, close() {}})
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const model = catalog.find(entry => entry.id === id);
  const bytes = fs.readFileSync(path.join(__dirname, '..', model.file));
  const {scene: root, animations} = await parseCharacter(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', 'duel');
  const profile = duelClips(prepareAnimations(root, animations));
  bindHalo(root);
  const mixer = new AnimationMixer(root);
  const play = clip => {
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    mixer.update(0);
  };
  return {model, root, profile, play};
}

for (const id of ['229', '251']) {
  test('duel weapon stays visible when the attack omits its scale on ' + id, async t => {
    const {model, root, profile, play} = await loadRig(id, t);
    const weapon = root.getObjectByName('Bip001_Weapon');
    const scale = clip => clip.tracks.filter(track => track.name === 'Bip001_Weapon.scale');
    const victory = scale(profile.victory)[0];
    repairDuelRig(model, root, profile);
    repairDuelRig(model, root, profile);
    assert.equal(scale(profile.victory)[0], victory);
    for (const clip of [profile.idle, profile.start, profile.attack, profile.end]) {
      assert.equal(scale(clip).length, 1);
      play(clip);
      assert.ok(weapon.scale.distanceTo(new Vector3(1, 1, 1)) < .0001, clip.name);
    }
  });
}

test('343 keeps a consistent vertical axis at idle, attack and victory', async t => {
  const {model, root, profile, play} = await loadRig('343', t);
  const hip = root.getObjectByName('Bip001');
  const chest = root.getObjectByName('Bip001_Spine1');
  const point = node => node.getWorldPosition(new Vector3());
  const attack = [...profile.attack.tracks];
  repairDuelRig(model, root, profile);
  const tracks = [...profile.idle.tracks, ...profile.victory.tracks];
  repairDuelRig(model, root, profile);
  assert.ok([...profile.idle.tracks, ...profile.victory.tracks].every((track, i) => track === tracks[i]));
  assert.ok(profile.attack.tracks.every((track, i) => track === attack[i]));
  play(profile.start);
  const initial = point(hip);
  for (const clip of [profile.idle, profile.attack, profile.victory]) {
    play(clip);
    const torso = point(chest).sub(point(hip)).normalize();
    assert.ok(torso.y > .95, clip.name);
    if (clip === profile.idle) assert.ok(point(hip).distanceTo(initial) < .00001);
  }
});

test('outlying props and victory entry do not force a distant camera throughout combat', async t => {
  const {model, root, profile} = await loadRig('500', t);
  const entry = () => profile.victory.tracks.find(t => t.name === 'Bip001.position').values;
  const original = entry();
  repairDuelRig(model,root,profile);
  assert.ok(entry()[2] < .007 && entry()[2] > entry()[32]);
  assert.equal(entry().at(-1),original.at(-1));
  for (const id of ['382','389']) {
    const rig = await loadRig(id,t);
    assert.ok(duelHolsteredWeapon(rig.model,rig.root)?.isMesh);
  }
  const momiji = await loadRig('420',t);
  const halo = momiji.root.getObjectByName('Momiji_Original_Halo');
  const rest = halo.position.clone();
  momiji.play(momiji.profile.end);
  assert.ok(halo.position.distanceTo(rest) < 1e-6);
});
