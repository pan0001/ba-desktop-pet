// Offline skeleton check. Run separately from the fast tests when rigs change.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {AnimationMixer, Group, Vector3} = require('../assets/vendor/three/three.module.min.js');
const {parseCharacter} = require('../scripts/character-loader.js');
const {prepareAnimations, prepareMaterials, bindHalo} = require('../scripts/ba-model-materials.js');
const {releaseObject} = require('../scripts/model-viewer.js');
const {duelClips} = require('../scripts/duel-rules.js');
const {repairDuelRig} = require('../scripts/duel-rig.js');
const {duelFire} = require('../scripts/duel-fire.js');
const {blockedModels} = require('../assets/duel-exclusions.json');
const catalog = require('../assets/characters.json');

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({width:1, height:1, close() {}});
async function verify(model) {
  const bytes = fs.readFileSync(path.join(__dirname,'..',model.file));
  const buffer = bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const {scene: root, animations} = await parseCharacter(buffer,'','duel');
  prepareMaterials(root);
  const profile = duelClips(prepareAnimations(root,animations));
  bindHalo(root);
  repairDuelRig(model,root,profile);
  const mixer = new AnimationMixer(root), turn = new Group();
  const hip = root.getObjectByName('Bip001');
  const body = ['221','260','276'].includes(model.id) ? root.getObjectByName('Bone_Body') : hip;
  assert.ok(profile.attack && profile.idle && hip && body, model.id);
  turn.add(root);
  let expected;
  for (const direction of [1,-1]) {
    turn.rotation.y = direction*Math.PI/2;
    const {ports,rounds} = duelFire(model,root,mixer,profile.attack,hip,direction);
    assert.ok(rounds.length && rounds.length <= 12, model.id);
    if (expected) assert.deepEqual(rounds,expected,model.id);
    expected = rounds;
    const action = mixer.clipAction(profile.attack).reset().play();
    let last = -1;
    for (const {phase,port} of rounds) {
      assert.ok(phase >= 0 && phase < 1 && phase > last, model.id);
      last = phase;
      action.time = phase*profile.attack.duration;
      mixer.update(0);
      const gun = ports[port];
      assert.ok(gun, model.id + ' missing muzzle');
      const delta = gun.getWorldPosition(new Vector3()).sub(body.getWorldPosition(new Vector3()));
      assert.ok(delta.toArray().every(Number.isFinite) && direction*delta.x > 0, model.id + ' invalid muzzle position');
      assert.ok(gun.getWorldScale(new Vector3()).x > .01, model.id + ' hidden muzzle');
    }
    action.stop();
  }
  mixer.uncacheRoot(root);
  releaseObject(root);
  return expected.length;
}

(async () => {
  let models = 0, shots = 0;
  for (const model of catalog) {
    const clips = duelClips(model.animations);
    if (blockedModels[model.id] || !clips.attack || !clips.idle) continue;
    shots += await verify(model);
    models++;
  }
  assert.ok(models > 0);
  console.log({models, shotsPerSide:shots});
})().catch(error => { console.error(error); process.exitCode = 1; });
