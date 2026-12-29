import {Vector3} from '../assets/vendor/three/three.module.min.js';

// Desktop timings are fractions of the fitted Attack_Ing clip. Pick the
// forward pose just before recoil, even when the clip is played faster.
// A scatter volley has one flash, including pellets with staggered arrivals.
const rifleBurst = [.09, .22, .38];
const shortBurst = [.05, .18, .38];
const quickBurst = [.05, .24, .65];
const splitBurst = [.12, .53, .73];
const patterns = {
  212: ['rail', [.35]], 299: ['rail', [.37]], 501: ['rail', [.32]],
  500: ['pulse', [.12, .25, .38, .52]],
  281: ['mortar', [.63]], 221: ['tank', [.06], 'Fire_01'], 260: ['tank', [.03], 'Fire_01'],
  276: ['automatic', [.15, .21, .29, .37, .45, .53, .61, .71]],
  417: ['rocket', [.05]], 420: ['rocket', [.03]], 330: ['rocket', [.21]],

  // The active ports can swap sides or belong to the same turret. A
  // second fire node is often a casing ejector or a stowed weapon.
  222: ['water', [.16, .58], 'second_fire_01', 'fire_01'],
  448: ['scatter', [.17, .58], 'second_fire_01', 'fire_01'],
  426: ['twin', [.04, .18, .35, .46, .67, .79], 'fire_01', 'second_fire_01'],
  243: ['twin', [.02, .1, .21, .27, .4, .46, .63, .7, .82, .89], 'fire_01', 'second_fire_01'],
  351: ['twin', [.15, .21, .27, .33, .38, .46, .55, .59, .66, .71, .76], 'fire_01', 'second_fire_01'],
  499: ['twin', [.02, .07, .11, .17, .23, .29, .35, .41, .46, .52, .57], 'fire_01', 'fire_02'],
  253: ['twin', [.01, .06, .16, .25], 'fire_02', 'fire_01'],
  354: ['automatic', [.11, .28, .44], 'second_fire_01'],
  282: ['rifle', [.13, .21, .31, .42, .53, .64, .74], 'second_fire_01', 'second_fire_02'],

  233: ['grenade', [.03]], 278: ['grenade', [.07]], 375: ['grenade', [.14]], 455: ['grenade', [.12]],
  247: ['scatter', [.2, .46]], 258: ['scatter', [.26]], 268: ['scatter', [.12, .32]],
  336: ['scatter', [.27]], 350: ['scatter', [.47]], 356: ['scatter', [.06]],
  358: ['scatter', [.54]], 368: ['scatter', [.12]], 376: ['scatter', [.07]],
  381: ['scatter', [.07]], 389: ['scatter', [.12]], 444: ['scatter', [.1, .41]],
  478: ['scatter', [.07]], 304: ['water', [.14, .28, .43]],

  228: ['pistol', [.18, .57]], 237: ['pistol', [.3, .5]], 286: ['pistol', [.19]],
  320: ['pistol', [.28, .53]], 321: ['pistol', [.14, .35]], 338: ['pistol', [.09]],
  363: ['pistol', [.18, .57]], 370: ['pistol', [.28]], 473: ['pistol', [.22, .32, .42, .53]],
  255: ['sniper', [.16, .35, .55]], 275: ['sniper', [.22]], 303: ['sniper', [.23]],
  415: ['sniper', [.58]], 443: ['sniper', [.59]],

  210: ['rifle', rifleBurst], 215: ['rifle', shortBurst], 227: ['rifle', [.09, .26, .44, .57]],
  229: ['rifle', [.18, .28, .36, .44]], 240: ['rifle', shortBurst],
  244: ['rifle', [.22, .42, .56]], 246: ['rifle', [.1, .3, .46]],
  252: ['rifle', [.13, .3, .46]], 292: ['rifle', [.1, .21, .35]],
  294: ['rifle', [.16, .32, .49]], 300: ['rifle', [.02, .2, .44]],
  306: ['rifle', [.25, .35, .53]], 314: ['rifle', [.13, .29, .45]],
  322: ['rifle', [.18]], 324: ['rifle', [.17, .31, .47]],
  335: ['rifle', [.06, .18, .31, .43, .56, .68]], 337: ['rifle', [.31]],
  341: ['rifle', [.12, .24, .33]], 343: ['rifle', [.33]],
  349: ['rifle', [.02, .18, .31, .41, .54]], 352: ['rifle', [.27, .38, .47]],
  371: ['rifle', [.21, .33, .48]], 385: ['rifle', rifleBurst],
  391: ['rifle', [.06, .19, .31]], 421: ['rifle', [.25, .38, .59]],
  436: ['rifle', rifleBurst], 440: ['rifle', rifleBurst], 445: ['rifle', rifleBurst],
  456: ['rifle', [.09, .23, .42]], 479: ['rifle', [.18, .28, .38]],

  224: ['automatic', [.31, .44, .51, .58, .65, .73, .8]],
  236: ['automatic', [.21, .32, .44, .57, .68]], 238: ['automatic', [.04, .21, .38, .56, .76]],
  248: ['automatic', [.06, .27, .41, .6]], 251: ['automatic', [.04, .2, .35, .51]],
  259: ['automatic', [.02, .21, .33, .47, .6, .74, .86]], 279: ['automatic', splitBurst],
  284: ['automatic', [.15, .25, .4, .51, .65]], 285: ['automatic', [.04, .12, .24, .36, .49]],
  298: ['automatic', [.09, .17, .25, .32, .41]], 309: ['automatic', [.14, .25, .34, .43, .5, .62]],
  310: ['automatic', [.04, .17, .24, .32, .39, .47, .54, .66]],
  311: ['automatic', [.13, .24, .34, .45, .57, .69]], 315: ['automatic', [.12, .27, .49]],
  319: ['automatic', [.11, .21, .28, .36, .46, .53, .63]],
  331: ['automatic', [.13, .26, .38, .5, .61]], 332: ['automatic', [.2, .31, .45]],
  346: ['automatic', [.02, .13, .33, .53]], 386: ['automatic', [.02, .14, .25, .38, .5, .71, .89]],
  393: ['automatic', quickBurst], 395: ['automatic', splitBurst],
  410: ['automatic', [.05, .19, .39, .58, .79]], 411: ['automatic', [.12, .28, .44, .58, .73]],
  423: ['automatic', quickBurst], 428: ['automatic', [.05, .24, .46, .66, .84]],
  429: ['automatic', [.07, .28, .39, .59, .86]], 447: ['automatic', [.09, .39, .72]],
  496: ['automatic', [.17, .31, .41, .58]]
};

// Rigs with no calibrated burst still use their actual muzzle motion.
const families = {
  sniper: [213, 214, 225, 226, 242, 257, 264, 269, 290, 291, 302, 316, 317, 318, 326, 345, 359,
    365, 366, 367, 382, 383, 392, 408, 446, 450, 457, 472, 521, 539],
  scatter: [464, 533],
  grenade: [438],
  automatic: [394, 422, 452],
  rifle: [216, 218, 219, 271, 287, 405, 406, 413, 418, 430, 431, 432, 441, 454, 520]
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
  const primary = root.getObjectByName(first) || root.getObjectByName('fire_01') || root.getObjectByName('Fire_01');
  const other = second && root.getObjectByName(second);
  const ports = [primary || other];
  if (other && other !== ports[0]) ports.push(other);
  const timings = phases || recoilPhases(mixer, attack, ports[0], anchor, direction, kind);
  const rounds = timings.map((phase, i) => ({phase, port: i % ports.length}));
  return {kind, ports, rounds};
}
