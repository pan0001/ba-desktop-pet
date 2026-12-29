import * as THREE from '../assets/vendor/three/three.module.min.js';
import {projectilePosition} from './duel-projectiles.js';

const palette = [new THREE.Color(0x35cbff), new THREE.Color(0xff709d)];
const gold = new THREE.Color(0xffb329);
const white = new THREE.Color(0xfffce5);
const impactSeconds = .38;
const muzzleSeconds = .13;

// A duel alternates shots. One reusable batch covers a trail, a flash and
// the largest burst (24 ring segments, 14 sparks, 7 glints and a core).
const capacity = 64;

export function createDuelEffects(scene) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * 4 * 3), 3);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * 4 * 4), 4);
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  const indices = [];
  for (let offset = 0; offset < capacity * 4; offset += 4) {
    indices.push(offset, offset+1, offset+2, offset+2, offset+3, offset);
  }
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, toneMapped: false, depthTest: false, depthWrite: false
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Duel sparks';
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  const from = new THREE.Vector3(), to = new THREE.Vector3();
  const head = new THREE.Vector3(), tail = new THREE.Vector3();
  let vertices = 0, shots = 0, hits = 0, criticalHits = 0;
  let launchedAt = -Infinity, hitAt = -Infinity, flight = 0, disposed = false;
  let color = palette[0], critical = false, arched = false, hasModel = false;

  function vertex(x, y, tint, alpha) {
    positions.setXYZ(vertices, x, y, 0);
    colors.setXYZW(vertices, tint.r, tint.g, tint.b, alpha);
    vertices++;
  }

  function diamond(x, y, angle, length, width, tint, alpha) {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    vertex(x - dx * length, y - dy * length, tint, alpha);
    vertex(x + dy * width, y - dx * width, tint, alpha);
    vertex(x + dx * length, y + dy * length, tint, alpha);
    vertex(x - dy * width, y + dx * width, tint, alpha);
  }

  function flash(x, y, angle, radius, alpha) {
    diamond(x, y, angle, radius, radius * .34, color, alpha);
    diamond(x, y, angle + Math.PI / 2, radius * .82, radius * .21, color, alpha);
    diamond(x, y, angle, radius * .74, radius * .17, white, alpha);
    diamond(x, y, angle + Math.PI / 2, radius * .54, radius * .12, white, alpha);
  }

  function tracer(progress) {
    const start = Math.max(0, progress - (arched ? .22 : .43));
    const width = critical ? .055 : .034;
    const steps = arched ? 8 : 1;
    projectilePosition(tail, from, to, start, arched);
    for (let step = 1; step <= steps; step++) {
      const amount = step / steps;
      projectilePosition(head, from, to, start + (progress - start) * amount, arched);
      const angle = Math.atan2(head.y - tail.y, head.x - tail.x);
      const x = -Math.sin(angle) * width, y = Math.cos(angle) * width;
      const previous = (step - 1) / steps;
      vertex(tail.x + x * previous, tail.y + y * previous, color, previous);
      vertex(tail.x - x * previous, tail.y - y * previous, color, previous);
      vertex(head.x - x * amount, head.y - y * amount, color, amount);
      vertex(head.x + x * amount, head.y + y * amount, color, amount);
      tail.copy(head);
    }
    if (!hasModel) flash(head.x, head.y, Math.atan2(to.y-from.y, to.x-from.x), critical ? .19 : .13, 1);
  }

  function impact(progress) {
    const fade = 1 - progress;
    const spread = 1 - fade * fade;
    const reach = critical ? .81 : .55;
    const count = critical ? 14 : 9;
    if (critical) {
      const radius = .1 + .5 * spread;
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, b = a + .24;
        const inner = radius - .037 * fade;
        vertex(to.x + Math.cos(a) * inner, to.y + Math.sin(a) * inner, white, fade);
        vertex(to.x + Math.cos(a) * radius, to.y + Math.sin(a) * radius, color, fade);
        vertex(to.x + Math.cos(b) * radius, to.y + Math.sin(b) * radius, color, fade);
        vertex(to.x + Math.cos(b) * inner, to.y + Math.sin(b) * inner, white, fade);
      }
    }
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count + shots * .53;
      const distance = (.14 + spread * reach) * (i % 2 ? .68 : 1);
      const x = to.x + Math.cos(angle) * distance;
      const y = to.y + Math.sin(angle) * distance - progress * progress * .13;
      diamond(x, y, angle, .17 * fade, .035 * fade, i % 3 ? color : white, fade);
      if (critical && i % 2 === 0) diamond(x, y, angle + Math.PI / 2, .09 * fade, .014 * fade, white, fade);
    }
    flash(to.x, to.y, .35, reach * .73 * fade * fade, fade);
  }

  function launch(source, target, event, isArched, modelLoaded) {
    from.copy(source);
    to.copy(target);
    launchedAt = event.at;
    hitAt = -Infinity;
    flight = event.duration;
    critical = event.critical;
    color = critical ? gold : palette[event.actor];
    arched = isArched;
    hasModel = modelLoaded;
    shots++;
  }

  function hit(target, event) {
    // Keep the same landing point if recoil has already moved the chest.
    if (!Number.isFinite(launchedAt)) to.copy(target);
    launchedAt = -Infinity;
    hitAt = event.at;
    critical = event.critical;
    color = critical ? gold : palette[event.actor];
    if (critical) criticalHits++;
    hits++;
  }

  function update(time) {
    if (disposed) return;
    vertices = 0;
    const elapsed = time - launchedAt, age = time - hitAt;
    if (elapsed >= 0 && elapsed < muzzleSeconds) {
      const fade = 1 - elapsed / muzzleSeconds;
      flash(from.x, from.y, .12, (critical ? .46 : .32) * fade, fade);
    }
    if (elapsed >= 0 && elapsed < flight) tracer(elapsed / flight);
    if (age >= 0 && age < impactSeconds) impact(age / impactSeconds);
    mesh.visible = vertices > 0;
    if (!mesh.visible) return;
    geometry.setDrawRange(0, vertices / 4 * 6);
    positions.needsUpdate = colors.needsUpdate = true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    mesh.removeFromParent();
    mesh.visible = false;
    geometry.dispose();
    material.dispose();
  }

  function diagnostics() {
    return {shots, hits, criticalHits, visible: mesh.visible, quads: mesh.visible ? vertices / 4 : 0,
      from: from.toArray(), to: to.toArray(), head: head.toArray(), arched, hasModel};
  }

  return {launch, hit, update, dispose, diagnostics};
}
