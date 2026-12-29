import {Color} from '../assets/vendor/three/three.module.min.js';
import {GLOW, RING, STREAK, STAR, SMOKE, SHARD} from './duel-sprites.js';

const supported = new Set(['221','222','250','260','276','281','330','341','420','499','500','501']);
const between = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
function keys(list, size, max) {
  return Array.isArray(list) && list.length >= 2 && list.length <= 64 &&
    list[0]?.[0] === 0 && list.at(-1)?.[0] === 1 &&
    list.every((k, i) => Array.isArray(k) && k.length === size && (!i || k[0] > list[i-1][0]) &&
      k.every(v => between(v, 0, max)));
}

// Translate local emitter roles into the available procedural shapes once.
function role(name) {
  if (/ground|crack/i.test(name)) return 'ground';
  if (/rock|stone|dirt|tri$/i.test(name)) return 'debris';
  if (/smoke/i.test(name)) return 'smoke';
  if (/ring|wave|shock/i.test(name)) return 'ring';
  if (/splash|sparks|particle|st_shot/i.test(name)) return 'spray';
  if (/line|trail|missile|bullet/i.test(name)) return 'line';
  if (/flare|crash|muzzle|hit/i.test(name)) return 'flash';
  return 'core';
}

export async function loadDuelParticles(model, signal) {
  if (!supported.has(String(model.id))) return null;
  try {
    const response = await fetch(new URL('../assets/combat/particles/' + model.id + '.json', import.meta.url), {signal});
    if (!response.ok) return null;
    const text = await response.text();
    if (text.length > 65536) return null;
    const profile = JSON.parse(text);
    if (profile?.version !== 1) return null;
    for (const stage of ['muzzle', 'projectile', 'impact']) {
      const list = profile[stage];
      if (!Array.isArray(list) || list.length > 32) return null;
      for (const p of list) {
        if (typeof p.name !== 'string' || p.name.length > 96 || !between(p.life,.001,5) ||
            !between(p.delay,0,5) || !Number.isInteger(p.count) || !between(p.count,1,16) ||
            !between(p.size,.001,16) || !keys(p.curve,2,16) || !keys(p.colors,5,1)) return null;
        p.role = role(p.name);
      }
    }
    return profile;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function sample(keys, t, channel) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const a = keys[i-1], b = keys[i];
  return a[channel] + (b[channel] - a[channel]) * (t - a[0]) / (b[0] - a[0]);
}

const tint = new Color();
export function drawParticles(draw, list, age, point, shot) {
  if (!list || age < 0) return 0;
  let active = 0;
  for (let j = 0; j < list.length; j++) {
    const p = list[j], t = (age - p.delay) / p.life;
    if (t < 0 || t >= 1) continue;
    const radius = Math.min(1.45, .32 * p.size * sample(p.curve,t,1));
    const fade = sample(p.colors,t,4) * (1 - t*t);
    if (fade < .01 || radius <= 0) continue;
    tint.setRGB(sample(p.colors,t,1), sample(p.colors,t,2), sample(p.colors,t,3));
    tint.lerp(shot.color, shot.kind === 'water' ? .85 : .26);
    active++;
    for (let i = 0; i < p.count; i++) {
      const a = i * 2.4 + j * 1.7 + shot.seed, dx = Math.cos(a), dy = Math.sin(a);
      const x = point.x, y = point.y, r = radius, angle = shot.angle;
      switch (p.role) {
        case 'smoke':
          draw(SMOKE,x + dx*.33*t,y + t*.48,a,r,r*.83,tint,.48*fade);
          break;
        case 'ground':
          draw(RING,x,.04,0,r,r*.12,tint,.45*fade);
          break;
        case 'ring': {
          const size = r * (1 - .12 * i);
          draw(RING,x,y,angle,size,size*(.87 - .1*(i%3)),tint,fade*.74);
          break;
        }
        case 'debris': case 'spray': {
          const debris = p.role === 'debris';
          const travel = .08 + t * (1.1 + .45 * dy);
          const height = debris ? Math.abs(dy)*travel + t*.43 - 2.1*t*t : dy*travel - .43*t*t;
          const size = Math.max(.038, r * (debris ? .5 : .85));
          draw(debris ? SHARD : STREAK, x+dx*travel,y+height,a+(debris ? 8*t : 0),size,size*.42,tint,fade);
          break;
        }
        case 'line': draw(STREAK,x,y,angle,r,r*.09,tint,fade); break;
        case 'flash': draw(STAR,x,y,a,r,r*.7,tint,fade*.86); break;
        default: draw(GLOW,x+dx*r*.27*t,y+dy*r*.27*t,angle,r,r,tint,fade*.83);
      }
    }
  }
  return active;
}
