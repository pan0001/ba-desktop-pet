import { GLTFLoader } from '../assets/vendor/three/GLTFLoader.js';
import { duelClips } from './duel-rules.js';

// Keep GLTFLoader's normal path for previews and unrecognized exports. Only
// edit the loader's private JSON before it creates tracks and copies buffers.
export function selectSceneAnimations(animations, mode) {
  if (!animations?.length || !mode || animations.some(clip => !clip.name || clip.parameters)) return animations;
  if (mode === 'duel') {
    const selected = new Set(Object.values(duelClips(animations)));
    return animations.filter(clip => selected.has(clip));
  }
  if (Array.isArray(mode)) return animations.filter(clip => mode.includes(clip.name));
  if (mode !== 'desktop') return animations;
  // Keep all café/furniture variations, plus the legacy fallback poses. If
  // there is no known idle, preserve the original first usable clip order.
  if (!animations.some(clip => /_(?:(?:Cafe|Coffee|Formation|Normal)_Idle|Victory_End)$/i.test(clip.name))) return animations;
  return animations.filter(clip =>
    /_(?:Cafe|Coffee|my)_/i.test(clip.name) ||
    /_(?:Formation_Idle|Normal_Idle|Victory_Start|Victory_End|Pick_?up|Move_Ing|Vital_Death)$/i.test(clip.name));
}

// A GLB often puts every clip in a single several-MiB view. Narrow its
// contiguous float ranges so even one idle track cannot pin that entire view.
function narrowAnimationViews(json) {
  const used = new Set();
  for (const clip of json.animations) {
    for (const sampler of clip.samplers) {
      used.add(sampler.input);
      used.add(sampler.output);
    }
  }
  const sizes = { SCALAR: 4, VEC3: 12, VEC4: 16 };
  const groups = new Map();
  for (const index of used) {
    const accessor = json.accessors[index];
    const view = json.bufferViews[accessor.bufferView];
    if (!view || view.byteStride || view.extensions || view.target || accessor.sparse ||
        accessor.extensions || accessor.componentType !== 5126 || !sizes[accessor.type]) continue;
    const start = accessor.byteOffset || 0;
    const end = start + accessor.count * sizes[accessor.type];
    if (start < 0 || end > view.byteLength || end <= start) continue;
    if (!groups.has(view)) groups.set(view, []);
    groups.get(view).push({ accessor, start, end });
  }
  for (const [view, ranges] of groups) {
    ranges.sort((a, b) => a.start - b.start);
    let slice, base, index;
    for (const { accessor, start, end } of ranges) {
      // Bridge small gaps to avoid thousands of tiny allocations.
      if (!slice || start > base + slice.byteLength + 128) {
        base = start;
        slice = { buffer: view.buffer, byteOffset: (view.byteOffset || 0) + base, byteLength: 0 };
        index = json.bufferViews.push(slice) - 1;
      }
      slice.byteLength = Math.max(slice.byteLength, end - base);
      accessor.bufferView = index;
      accessor.byteOffset = start - base;
    }
  }
}

export function prepareSceneAnimations(json, mode) {
  const selected = selectSceneAnimations(json.animations, mode);
  if (!selected?.length || selected.length === json.animations.length) return;
  json.animations = selected;
  narrowAnimationViews(json);
}

export function parseCharacter(bytes, base, mode) {
  const loader = new GLTFLoader();
  if (mode) loader.register(parser => ({
    name: 'DesktopSceneAnimations',
    beforeRoot() { prepareSceneAnimations(parser.json, mode); }
  }));
  return loader.parseAsync(bytes, base);
}
