import {Vector3} from '../assets/vendor/three/three.module.min.js';

// Normal attacks have no exported shot track. These phases are fractions of
// the fitted Attack_Ing clip, measured at the weapon's forward pose.
const patterns = {
  212: ['rail', [.36]], 299: ['rail', [.36]], 501: ['rail', [.31]],
  371: ['rail', [.38]], 500: ['pulse', [.09, .24, .38, .52]],
  281: ['mortar', [.51]], 221: ['tank', [.05], 'Fire_01'], 260: ['tank', [.025], 'Fire_01'],
  417: ['rocket', [.05]], 420: ['rocket', [.03]], 330: ['rocket', [.21]],
  448: ['scatter', [.18, .57], 'second_fire_01', 'fire_01'],
  222: ['water', [.18, .57], 'second_fire_01', 'fire_01'],
  426: ['twin', [.03, .23, .45, .73], 'fire_01', 'second_fire_01'],
  351: ['twin', [.16, .25, .36, .49, .61, .73], 'fire_01', 'second_fire_01'],
  243: ['twin', [.09, .23, .39, .55, .71, .86], 'fire_01', 'second_fire_01'],
  499: ['twin', [.11, .19, .25, .31, .35, .41, .46, .54, .59], 'fire_01', 'fire_02'],
  253: ['twin', [.04, .24], 'fire_01', 'fire_02'],
  354: ['rifle', null, 'second_fire_01'], 282: ['rifle', null, 'second_fire_01'],
  443: ['sniper', [.59]], 275: ['sniper', [.22]], 370: ['pistol', [.28]],
  341: ['rifle', [.12, .24, .33]], 227: ['rifle', [.09, .26, .44, .57]],
  304: ['water', [.15, .28, .44]], 391: ['rifle', [.06, .19, .31]],
  252: ['rifle', [.1, .28, .44]], 259: ['rifle', [.18, .34, .47, .59]],
  349: ['rifle', [.18, .31, .5, .63]], 276: ['automatic', [.06, .22, .38, .54, .7, .86]]
};

const families = {
  sniper: [213, 214, 225, 226, 242, 257, 264, 269, 290, 291, 302, 316, 318, 326, 345, 350, 359,
    382, 383, 392, 408, 446, 450, 521, 539],
  scatter: [251, 309, 335, 336, 376, 381, 389, 444, 533],
  grenade: [237, 268, 278, 303, 375, 438, 455],
  automatic: [224, 238, 285, 298, 310, 311, 319, 386, 393, 394, 410, 411, 422, 423, 428, 429, 452],
  rifle: [210, 215, 216, 218, 219, 229, 240, 244, 248, 255, 271, 279, 284, 287, 300, 306,
    314, 324, 331, 332, 337, 343, 346, 352, 385, 395, 405, 406, 413, 415, 418, 421, 430,
    431, 432, 436, 440, 441, 445, 447, 454, 456, 473, 496, 520]
};

// Sample once at load, not on every shot. Subtract root motion so a step
// backwards doesn't look like recoil. Avoid choosing a holstering motion.
function recoilPhases(mixer, clip, muzzle, anchor, direction, kind) {
  if (!muzzle || !anchor) return [.3];
  const action = mixer.clipAction(clip).reset().play();
  const point = new Vector3(), forward = [];
  for (let i = 0; i < 32; i++) {
    action.time = i / 32 * clip.duration;
    mixer.update(0);
    forward.push((muzzle.getWorldPosition(point).x - anchor.getWorldPosition(point).x) * direction);
  }
  action.stop();
  const reach = Math.max(...forward);
  const peaks = [];
  let best = 0, phase = .3;
  for (let i = 0; i < 28; i++) {
    if (forward[i] < reach * .78) continue;
    const score = (forward[i] - forward[i + 2]) * (1 - i / 64);
    if (score > reach * .014 && (!i || forward[i] >= forward[i-1]) &&
        forward[i] > forward[i+1] && (!peaks.length || i - peaks.at(-1) >= 3)) peaks.push(i);
    if (score > best) {
      best = score;
      phase = i / 32;
    }
  }
  if (kind === 'automatic' || kind === 'rifle') {
    if (peaks.length >= 3) return peaks.map(i => i / 32);
    const start = peaks.length ? peaks[0] / 32 : phase;
    const spacing = kind === 'automatic' ? [0, .14, .28, .42, .56, .7] : [0, .14, .28];
    return spacing.map(delta => start + delta).filter(t => t <= .9);
  }
  return [phase];
}

export function duelFire(model, root, mixer, attack, anchor, direction) {
  const id = Number(model.id);
  const [specific, phases, first = 'fire_01', second] = patterns[id] || [];
  const kind = specific || Object.keys(families).find(k => families[k].includes(id)) || 'pistol';
  const ports = [root.getObjectByName(first) || root.getObjectByName('fire_01') || root.getObjectByName('Fire_01')];
  const other = second && root.getObjectByName(second);
  if (other) ports.push(other);
  const timings = phases || recoilPhases(mixer, attack, ports[0], anchor, direction, kind);
  const rounds = timings.map((phase, i) => ({phase, port: i % ports.length}));
  return {kind, ports, rounds};
}
