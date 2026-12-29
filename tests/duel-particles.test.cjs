const { test } = require('node:test');
const assert = require('node:assert/strict');
const adapter = import('../tools/prepare-duel-particles.mjs');

function example() {
  const ref = m_PathID => ({ m_FileID: 0, m_PathID });
  const parts = (...ids) => ids.map(id => ({ component: ref(id) }));
  const constant = scalar => ({ minMaxState: 0, scalar });
  const ps = {
    simulationSpeed: 2, lengthInSec: 1, startDelay: constant(.25),
    InitialModule: {
      enabled: true, startLifetime: { minMaxState: 3, minScalar: .5, scalar: 1.5 },
      startSize: constant(2), startColor: { maxColor: { r: 1, g: .5, b: .25, a: 0 } }
    },
    EmissionModule: { enabled: true, m_Bursts: [
      { time: .25, countCurve: constant(3), cycleCount: 2, repeatInterval: .5, probability: 1 },
      { time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 0, probability: 0 }
    ] },
    SizeModule: { enabled: true, curve: { minMaxState: 1, scalar: 2,
      maxCurve: { m_Curve: [{ time: 0, value: .25 }, { time: 1, value: 1 }] }
    } },
    ColorModule: { enabled: true, gradient: { minMaxState: 1, maxGradient: {
      key0: { r: 1, g: 0, b: 0, a: 1 }, key1: { r: 0, g: 0, b: 1, a: 0 },
      m_NumColorKeys: 2, m_NumAlphaKeys: 2, ctime0: 0, ctime1: 65535, atime0: 0, atime1: 32768
    } } }
  };
  return {
    summary: { modelIds: ['221'] },
    prefabs: [
      { path: 'FX_CH0058_NormalAttack_Muzzle_01_Drone.prefab', object: 'cab:4' },
      { path: 'FX_CH0058_NormalAttack_Muzzle_01.prefab', object: 'cab:1' }
    ],
    objects: {
      'cab:1': { type: 'GameObject', tree: { m_IsActive: true, m_Component: parts('2') } },
      'cab:2': { type: 'Transform', tree: { m_Children: [ref('3')] } },
      'cab:3': { type: 'Transform', tree: { m_GameObject: ref('4'), m_Children: [] } },
      'cab:4': { type: 'GameObject', tree: {
        m_IsActive: true, m_Name: 'Flash', m_Component: parts('3', '9007199254740993', '6')
      } },
      'cab:9007199254740993': { type: 'ParticleSystem', tree: ps },
      'cab:6': { type: 'ParticleSystemRenderer', tree: { m_Enabled: true } }
    }
  };
}

test('burst delay, lifetime, scale and independently timed alpha keys survive conversion', async () => {
  const { prepareParticles } = await adapter;
  const { muzzle, impact, projectile } = prepareParticles(example(), '221');
  assert.deepEqual([impact, projectile], [[], []]);
  assert.deepEqual(muzzle.map(b => b.delay), [.25, .5]);
  const t = 32768 / 65535;
  assert.deepEqual(muzzle[0], {
    name: 'Flash', delay: .25, life: .5, count: 3, size: 2, curve: [[0, .5], [1, 2]],
    colors: [[0, 1, 0, 0, 1], [t, 1 - t, 0, t, 0], [1, 0, 0, 1, 0]]
  });
});

test('disabled parents, disabled renderers and unrelated prefabs do not emit', async () => {
  const { prepareParticles } = await adapter;
  const data = example();
  data.objects['cab:1'].tree.m_IsActive = false;
  assert.deepEqual(prepareParticles(data, '221').muzzle, []);
  data.objects['cab:1'].tree.m_IsActive = true;
  data.objects['cab:6'].tree.m_Enabled = false;
  assert.deepEqual(prepareParticles(data, '221').muzzle, []);
  data.prefabs.pop();
  assert.throws(() => prepareParticles(data, '221'), /Missing particle group/);
});

test('zero-alpha shader tint is visible without a gradient and malformed bursts are rejected', async () => {
  const { prepareParticles } = await adapter;
  const data = example();
  const ps = data.objects['cab:9007199254740993'].tree;
  ps.ColorModule.enabled = false;
  assert.deepEqual(prepareParticles(data, '221').muzzle[0].colors[0], [0, 1, .5, .25, 1]);
  assert.throws(() => prepareParticles(data, '281'), /Unexpected model/);
  ps.EmissionModule.m_Bursts[0].cycleCount = 33;
  assert.throws(() => prepareParticles(data, '221'), /Invalid emitter parameter/);
  ps.EmissionModule.m_Bursts[0].cycleCount = 1;
  ps.InitialModule.startLifetime.scalar = Infinity;
  assert.throws(() => prepareParticles(data, '221'), /Invalid emitter parameter/);
});
