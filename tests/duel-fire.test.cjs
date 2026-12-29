const {test} = require('node:test');
const assert = require('node:assert/strict');
const {duelFire} = require('../scripts/duel-fire.js');
const {duelSequence} = require('../scripts/duel-rules.js');
const {createDuelEffects} = require('../scripts/duel-effects.js');
const {loadDuelParticles} = require('../scripts/duel-particles.js');
const {Group, Scene, Vector3} = require('../assets/vendor/three/three.module.min.js');

function rig() {
  const root = new Group();
  for (const name of ['fire_01','Fire_01','fire_02','second_fire_01','second_fire_02']) {
    const bone = new Group();
    bone.name = name;
    root.add(bone);
  }
  return root;
}

test('mapped shots alternate only the active barrels and resolve damage once after the last arrival', () => {
  const root = rig();
  const barrels = id => {
    const {rounds,ports} = duelFire({id},root);
    return rounds.map(r => ports[r.port].name);
  };
  assert.deepEqual(barrels(221), ['Fire_01']);
  assert.deepEqual(barrels(448), ['second_fire_01','fire_01']);
  assert.deepEqual(barrels(499).slice(0,2), ['fire_01','fire_02']);
  assert.deepEqual(barrels(282).slice(0,3), ['second_fire_01','second_fire_02','second_fire_01']);
  assert.deepEqual(barrels(354), Array(3).fill('second_fire_01'));
  assert.deepEqual(barrels(253), ['fire_02','fire_01','fire_02','fire_01']);
  const profiles = [426,212].map(id => ({fire:duelFire({id},root), idle:{name:'idle'},
    attack:{name:'attack', duration: .4}, projectileFlight:.16}));
  const events = duelSequence(profiles);
  const hits = events.filter(e => e.type === 'hit');
  assert.equal(hits.length,9);
  assert.equal(events.filter(e => e.type === 'charge').length,4);
  for (const hit of hits) {
    const shots = events.filter(e => e.type === 'shot' && e.turn === hit.turn);
    assert.deepEqual(shots.map(s => s.port), hit.actor === 0 ? [0,1,0,1,0,1] : [0]);
    assert.equal(shots.filter(s => s.final).length,1);
    assert.equal(shots.at(-1).at + .16, hit.at);
    assert.equal(hit.damage,20);
  }
});

test('rifle bursts, simultaneous pellets and separate volleys use their own firing poses', () => {
  const root = rig();
  for (const [id, kind, count] of [
    [440,'rifle',3], [229,'rifle',4], [343,'rifle',1], [251,'automatic',4],
    [389,'scatter',1], [350,'scatter',1], [444,'scatter',2],
    [335,'rifle',6], [336,'scatter',1], [499,'twin',11], [276,'automatic',8]
  ]) {
    const fire = duelFire({id},root);
    assert.equal(fire.kind, kind, String(id));
    assert.equal(fire.rounds.length, count, String(id));
    let previous = -1;
    for (const {phase, port} of fire.rounds) {
      assert.ok(phase > previous && phase >= 0 && phase < 1, String(id));
      assert.ok(fire.ports[port], String(id));
      previous = phase;
    }
  }
  const mortar = duelFire({id:281},root).rounds[0];
  assert.ok(mortar.phase >= .6 && mortar.phase <= .67);
  const rail = duelFire({id:212},root).rounds[0];
  assert.ok(rail.phase >= .34 && rail.phase <= .37);
});

test('a missing barrel retains the burst rhythm on the available barrel', () => {
  const root = rig();
  const {rounds} = duelFire({id:426},root);
  root.remove(root.getObjectByName('second_fire_01'));
  const single = duelFire({id:426},root);
  assert.equal(single.ports.length,1);
  assert.deepEqual(single.rounds,rounds.map(r => ({...r,port:0})));
  const secondOnly = rig();
  secondOnly.remove(secondOnly.getObjectByName('fire_01'),secondOnly.getObjectByName('Fire_01'));
  const alternate = duelFire({id:426},secondOnly);
  assert.deepEqual(alternate.ports.map(p => p.name),['second_fire_01']);
  assert.deepEqual(alternate.rounds,single.rounds);
});

test('charge and beam follow the live muzzle while keeping the original target', () => {
  const scene = new Scene(), fx = createDuelEffects(scene), source = rig().children[0];
  const target = new Vector3(3,1,0);
  source.position.set(-2,1,0);
  fx.charge(source,{at:0,duration:.4});
  fx.update(.2);
  assert.ok(fx.diagnostics().charging && fx.diagnostics().visible);
  fx.launch(source.position,target,{at:.4,kind:'rail',actor:0,duration:.16});
  source.position.set(-2.1,1.3,0);
  target.x = 1;
  fx.update(.48);
  const d = fx.diagnostics();
  assert.equal(d.charging,false);
  assert.deepEqual(d.from,source.position.toArray());
  assert.deepEqual(d.to,[3,1,0]);
  fx.dispose();
});

test('overlapping rounds produce early sparks without early hits or additional draw objects', () => {
  const scene = new Scene(), fx = createDuelEffects(scene);
  const from = new Vector3(-2,1,0), to = new Vector3(2,1,0);
  for (let i=0; i<9; i++) {
    fx.launch(from,to,{at:i*.04, duration:.16, kind:'twin', actor:0, final:i===8, critical:true});
  }
  fx.update(.33);
  assert.equal(fx.diagnostics().hits,0);
  assert.equal(fx.diagnostics().activeShots,4);
  fx.hit(to,{at:.48,actor:0,critical:true});
  fx.update(.52);
  assert.equal(fx.diagnostics().criticalHits,1);
  assert.equal(fx.diagnostics().activeShots,0);
  assert.equal(scene.children.length,1);
  fx.update(1);
  assert.equal(fx.diagnostics().visible,false);
  fx.dispose();
});

test('optional envelopes use relative delay and lifetime, reject corrupt data and skip unsupported models', async t => {
  const burst = {name:'smoke', delay:.1, life:.75, count:1, size:.5,
    curve:[[0,.5],[1,1]], colors:[[0,1,.9,.8,1],[1,.1,.1,.1,.5]]};
  const data = {version:1, muzzle:[], impact:[burst], projectile:[]};
  const fetch = t.mock.method(globalThis,'fetch',async () => Response.json(data));
  assert.equal(await loadDuelParticles({id:212}),null);
  assert.equal(fetch.mock.callCount(),0);
  const profile = await loadDuelParticles({id:281});
  assert.equal(profile.impact[0].role,'smoke');
  const scene = new Scene(), fx = createDuelEffects(scene);
  const to = new Vector3(1,0,0);
  fx.launch(new Vector3(-1,0,0),to,{kind:'mortar',actor:0,at:0,duration:.5},true,false,profile);
  fx.hit(to,{actor:0,at:.5});
  fx.update(.55);
  assert.equal(fx.diagnostics().layers,0);
  fx.update(.7);
  assert.equal(fx.diagnostics().layers,1);
  fx.update(1.4);
  assert.equal(fx.diagnostics().visible,false);
  fx.dispose();
  burst.curve = [[0,0],[0,1],[1,1]];
  assert.equal(await loadDuelParticles({id:281}),null);
  fetch.mock.mockImplementation(async () => { throw Error('offline'); });
  assert.equal(await loadDuelParticles({id:281}),null);
});
