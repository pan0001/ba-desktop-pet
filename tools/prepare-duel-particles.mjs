// Optional offline adapter for an existing local combat metadata export.
// Restrict the inputs to reviewed, ordinary attack emitters. Read numeric
// burst envelopes, without importing art, shaders or playable timelines.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const emitters = {
  '221': { muzzle: 'CH0058_NormalAttack_Muzzle_01' },
  '222': { impact: 'CH0060_Normal_Hit_Start', projectile: 'CH0060_Normal_Projectile' },
  '250': { muzzle: 'CH0124_Normal_Muzzle_01', impact: 'CH0124_Normal_Hit_01', projectile: 'CH0124_Normal_Projectile_01' },
  '260': { muzzle: 'SM015601_Tank_NormalAttack_Muzzle', impact: 'SM015601_Tank_NormalAttack_Hit_Explosion' },
  '276': { muzzle: 'CH0176_TSA_Normal_Muzzle', impact: 'CH0176_TSA_Normal_Hit' },
  '281': { muzzle: 'Muzzle_MT', impact: 'Common_Hit_MT_Explosion' },
  '330': { projectile: 'CH0245_Normal_Missile_Projectile_01' },
  '341': { impact: 'CH0263_NormalAttack_Hit_Start', projectile: 'CH0263_NormalAttack_Projectile' },
  '420': { projectile: 'Momiji_Original_NormalAttack_Projectile_RL' },
  '499': { muzzle: 'CH0333_NormalAttack_Muzzle', impact: 'CH0333_NormalAttack_HIt', projectile: 'CH0333_NormalAttack_Projectile' },
  '500': { muzzle: 'CH0334_NormalAttack_Muzzle_01', impact: 'CH0334_NormalAttack_Projectile_Hit_01', projectile: 'CH0334_NormalAttack_Projectile_01' },
  '501': { projectile: 'CH0335_NormalAttack_RG_Projectile_01' }
};

function bounded(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) throw Error('Invalid emitter parameter');
  return value;
}

// Select a deterministic midpoint for random-between-constants fields.
function scalar(field) {
  const value = bounded(field.scalar, 0, 64);
  if (field.minMaxState === 0) return value;
  if (field.minMaxState === 3) return (bounded(field.minScalar, 0, 64) + value) / 2;
  throw Error('Unsupported start or burst curve');
}

function endpoints(keys) {
  if (!keys.length || keys.length > 20 || keys.some(([t], i) => i && t <= keys[i - 1][0])) {
    throw Error('Invalid particle key sequence');
  }
  if (keys[0][0] > 0) keys.unshift([0, ...keys[0].slice(1)]);
  if (keys.at(-1)[0] < 1) keys.push([1, ...keys.at(-1).slice(1)]);
  return keys;
}

function sizeCurve(field) {
  if (!field) return [[0, 1], [1, 1]];
  if ([0, 3].includes(field.minMaxState)) return endpoints([[0, scalar(field)]]);
  const keys = (curve, scale) => endpoints(curve.m_Curve.map(key =>
    [bounded(key.time, 0, 1), bounded(key.value * scale, 0, 16)]));
  const max = keys(field.maxCurve, field.scalar);
  if (field.minMaxState === 1) return max;
  if (field.minMaxState !== 2) throw Error('Unsupported particle size curve');
  return midpoint(keys(field.minCurve, field.scalar), max);
}

function sample(keys, time) {
  const i = keys.findIndex(key => key[0] >= time);
  if (i === 0) return keys[0].slice(1);
  const a = keys[i - 1], b = keys[i];
  const ratio = (time - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((v, j) => v + (b[j + 1] - v) * ratio);
}

const times = (a, b) => [...new Set([...a, ...b].map(k => k[0]))].sort((x, y) => x - y);
function midpoint(a, b) {
  return times(a, b).map(t => {
    const low = sample(a, t), high = sample(b, t);
    return [t, ...low.map((n, i) => (n + high[i]) / 2)];
  });
}

const channel = x => bounded(x, 0, 1);
function gradientKeys(g) {
  const keys = (prefix, count, channels) => endpoints(Array.from({ length: bounded(count, 1, 8) }, (_, i) =>
    [channel(g[prefix + i] / 65535), ...channels.map(c => channel(g['key' + i][c]))]));
  const rgb = keys('ctime', g.m_NumColorKeys, ['r', 'g', 'b']);
  const alpha = keys('atime', g.m_NumAlphaKeys, ['a']);
  return times(rgb, alpha).map(t => [t, ...sample(rgb, t), sample(alpha, t)[0]]);
}

function colors(ps) {
  // Some source materials use start alpha as shader input, even a constant
  // zero. Use the lifetime gradient directly or an opaque tint when absent.
  if (!ps.ColorModule?.enabled) {
    const { r, g, b, a } = ps.InitialModule.startColor.maxColor;
    return endpoints([[0, ...[r, g, b].map(channel), channel(a) || 1]]);
  }
  const gradient = ps.ColorModule.gradient;
  if (gradient.minMaxState === 1) return gradientKeys(gradient.maxGradient);
  if (gradient.minMaxState === 3) return midpoint(gradientKeys(gradient.minGradient), gradientKeys(gradient.maxGradient));
  throw Error('Unsupported particle gradient');
}

function bursts(name, ps) {
  if (!ps.InitialModule?.enabled || !ps.EmissionModule?.enabled || !ps.EmissionModule.m_Bursts?.length) return [];
  const speed = bounded(ps.simulationSpeed, .01, 10);
  const start = scalar(ps.startDelay);
  const life = bounded(scalar(ps.InitialModule.startLifetime) / speed, .001, 5);
  const sizes = sizeCurve(ps.InitialModule.startSize);
  const curve = sizeCurve(ps.SizeModule?.enabled && ps.SizeModule.curve), gradient = colors(ps);
  const entries = [];
  for (const burst of ps.EmissionModule.m_Bursts) {
    if (burst.probability === 0) continue;
    const count = Math.round(scalar(burst.countCurve));
    if (!count) continue;
    const interval = bounded(burst.repeatInterval, 0, 10);
    const duration = bounded(ps.lengthInSec, .001, 60);
    const cycles = bounded(burst.cycleCount, 0, 32) || 32;
    for (let i = 0; i < cycles; i++) {
      const time = bounded(burst.time, 0, duration) + i * interval;
      if (i && (!interval || time >= duration)) break;
      const delay = bounded((start + time) / speed, 0, 5);
      const size = bounded(sample(sizes, time / duration)[0], .001, 16);
      if (entries.length >= 32) throw Error('Too many bursts in ' + name);
      entries.push({ name, delay, life, count, size, curve, colors: gradient });
    }
  }
  return entries;
}

export function prepareParticles(data, id) {
  if (!Object.hasOwn(emitters, id) || !data.summary.modelIds.includes(id)) throw Error('Unexpected model ' + id);
  // Object IDs can exceed Number.MAX_SAFE_INTEGER. Keep them as strings.
  function resolve(owner, ref) {
    if (!ref || typeof ref.m_PathID !== 'string' || ref.m_PathID === '0') return null;
    let asset = owner.split(':')[0];
    if (ref.m_FileID) {
      asset = data.sources[asset].externals[ref.m_FileID - 1].split(/[\\/]/).at(-1).toLowerCase();
    }
    return asset + ':' + ref.m_PathID;
  }
  function collect(name) {
    if (!name) return [];
    const filename = 'FX_' + name + '.prefab';
    const prefab = data.prefabs.find(p => p.path.split('/').at(-1) === filename);
    if (!prefab) throw Error('Missing particle group ' + filename);
    const seen = new Set(), result = [];
    function visit(key) {
      if (seen.has(key)) return;
      seen.add(key);
      const go = data.objects[key]?.tree;
      if (!go?.m_IsActive) return;
      const parts = go.m_Component.map(c => resolve(key, c.component));
      const component = type => parts.find(id => data.objects[id]?.type === type);
      const renderer = data.objects[component('ParticleSystemRenderer')]?.tree;
      const system = data.objects[component('ParticleSystem')]?.tree;
      if (system && renderer?.m_Enabled) result.push(...bursts(go.m_Name, system));
      const transform = component('Transform');
      for (const child of data.objects[transform]?.tree.m_Children || []) {
        const childKey = resolve(transform, child);
        visit(resolve(childKey, data.objects[childKey]?.tree.m_GameObject));
      }
    }
    visit(prefab.object);
    if (result.length > 32) throw Error('Too many bursts in ' + filename);
    return result.sort((a, b) => a.delay - b.delay);
  }
  const { muzzle, impact, projectile } = emitters[id];
  return { version: 1, muzzle: collect(muzzle), impact: collect(impact), projectile: collect(projectile) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const assets = fileURLToPath(new URL('../assets/', import.meta.url));
  const source = path.join(assets, 'game-staging/combat');
  const { students } = JSON.parse(readFileSync(path.join(source, 'coverage.json')));
  const output = path.join(assets, 'combat/particles');
  mkdirSync(output, { recursive: true });
  for (const id of Object.keys(emitters)) {
    const group = students.find(entry => entry.modelIds.includes(id))?.group;
    if (!/^[a-z0-9_]+$/.test(group || '')) throw Error('Missing local group for ' + id);
    const archive = readFileSync(path.join(source, group, 'combat.json.gz'));
    const data = JSON.parse(gunzipSync(archive, { maxOutputLength: 128 * 1024 * 1024 }));
    const result = prepareParticles(data, id);
    const json = JSON.stringify(result, (_, v) => typeof v === 'number' ? Number(v.toFixed(6)) : v);
    writeFileSync(path.join(output, id + '.json'), json + '\n');
    console.log(id, { muzzle: result.muzzle.length, impact: result.impact.length, projectile: result.projectile.length });
  }
}
