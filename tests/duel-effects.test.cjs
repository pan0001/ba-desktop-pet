const {test} = require('node:test');
const assert = require('node:assert/strict');
const effects = import('../scripts/duel-effects.js');
const projectiles = import('../scripts/duel-projectiles.js');
const three = import('../assets/vendor/three/three.module.min.js');

test('duel tracer and optional projectile share flight time, trajectory and a stable impact point', async () => {
  const {createDuelEffects} = await effects;
  const {duelProjectileFlight, projectilePosition} = await projectiles;
  const {Scene, Vector3} = await three;
  const from = new Vector3(-2, 1, 0), to = new Vector3(2, 1.5, 0);
  const sparks = createDuelEffects(new Scene());
  for (const id of ['212', '281']) {
    const arched = id === '281', duration = duelProjectileFlight({id});
    assert.equal(duration, arched ? .5 : .16);
    for (const modelLoaded of arched ? [false, true] : [false]) {
      sparks.launch(from, to, {actor: 0, at: 0, duration}, arched, modelLoaded);
      sparks.update(duration / 2);
      const midpoint = projectilePosition(new Vector3(), from, to, .5, arched);
      assert.deepEqual(sparks.diagnostics().head, midpoint.toArray());
      assert.equal(midpoint.y, arched ? 2.15 : 1.25);
      assert.equal(sparks.diagnostics().visible, true);
      const impact = sparks.hit(new Vector3(4, 2, 0), {actor: 0, at: duration});
      sparks.update(duration);
      assert.deepEqual(impact.toArray(), to.toArray(), 'HUD uses the same endpoint as the projectile');
      assert.deepEqual(sparks.diagnostics().head, impact.toArray());
      assert.deepEqual(sparks.diagnostics().to, to.toArray());
      sparks.update(duration + .4);
      assert.equal(sparks.diagnostics().visible, false);
    }
  }
  sparks.hit(from, {actor: 1, at: 1});
  assert.deepEqual(sparks.diagnostics().to, from.toArray(), 'a direct hit uses the target bone');
  sparks.dispose();
});

test('recoil moves the muzzle flash while the bullet continues from its release point', async () => {
  const {createDuelEffects} = await effects;
  const {Scene, Vector3, Object3D} = await three;
  const scene = new Scene(), sparks = createDuelEffects(scene);
  const barrel = new Object3D();
  const from = new Vector3(-2, 1, 0), to = new Vector3(2, 1, 0);
  barrel.position.copy(from);
  sparks.launch(from, to, {actor: 0, kind: 'rifle', at: 0, duration: .16}, false, false, null, barrel);
  const positions = scene.children[0].geometry.attributes.position;
  sparks.update(.04);
  const first = positions.getX(0);
  barrel.position.x -= .25;
  sparks.update(.04);
  assert.ok(Math.abs(positions.getX(0) - first + .25) < .00001);
  assert.deepEqual(sparks.diagnostics().head, [-1, 1, 0]);
  assert.deepEqual(sparks.diagnostics().from, from.toArray());
  barrel.position.x = NaN;
  sparks.update(.04);
  assert.equal(positions.getX(0), first, 'an invalid bone falls back to the release point');
  assert.ok(positions.array.every(Number.isFinite));
  sparks.dispose();
});

test('a rail impact retains its path briefly even when the last flight frame was skipped', async () => {
  const {createDuelEffects} = await effects;
  const {Scene, Vector3} = await three;
  const {BEAM} = await import('../scripts/duel-sprites.js');
  const scene = new Scene(), sparks = createDuelEffects(scene);
  const mesh = scene.children[0];
  const hasBeam = () => mesh.geometry.attributes.shape.array.subarray(0, sparks.diagnostics().quads * 4).includes(BEAM);
  const from = new Vector3(2, 1, 0), to = new Vector3(-2, 1, 0);
  sparks.launch(from, to, {actor: 1, kind: 'rail', at: 0, duration: .16}, false, false);
  sparks.hit(to, {actor: 1, at: .16});
  sparks.update(.2);
  assert.equal(hasBeam(), true);
  assert.equal(sparks.diagnostics().activeShots, 0);
  sparks.update(.3);
  assert.equal(hasBeam(), false);
  sparks.dispose();
});

test('duel effects reuse one bounded batch, render critical hits and release all buffers once', async () => {
  const {createDuelEffects} = await effects;
  const {Scene, Vector3} = await three;
  const scene = new Scene(), sparks = createDuelEffects(scene);
  const mesh = scene.children[0];
  const {position, color} = mesh.geometry.attributes;
  const from = new Vector3(2, 1.5, 0), to = new Vector3(-2, 1, 0);
  let normalQuads, geometryDisposals = 0, materialDisposals = 0;
  mesh.geometry.addEventListener('dispose', () => geometryDisposals++);
  mesh.material.addEventListener('dispose', () => materialDisposals++);
  for (let i = 0; i < 100; i++) {
    const critical = i % 2 === 1;
    sparks.launch(from, to, {actor: 1, at: i, duration: .16, critical}, false, false);
    sparks.update(i + .03);
    assert.equal(mesh.visible, true);
    sparks.hit(to, {actor: 1, at: i + .16, critical});
    sparks.update(i + .2);
    const {quads} = sparks.diagnostics();
    if (critical) assert.ok(quads > normalQuads);
    else normalQuads = quads;
    assert.equal(mesh.geometry.drawRange.count, quads * 6);
    assert.ok(mesh.geometry.drawRange.count <= mesh.geometry.index.count);
    assert.equal(mesh.geometry.attributes.position, position);
    assert.equal(mesh.geometry.attributes.color, color);
    assert.equal(scene.children.length, 1);
  }
  assert.ok(position.array.every(Number.isFinite));
  assert.ok(color.array.every(value => value >= 0 && value <= 1));
  assert.equal(sparks.diagnostics().criticalHits, 50);
  sparks.dispose();
  sparks.dispose();
  sparks.update(99.25);
  assert.equal(sparks.diagnostics().visible, false);
  assert.equal(scene.children.length, 0);
  assert.equal(geometryDisposals, 1);
  assert.equal(materialDisposals, 1);
});

test('a miss leaves no hit spark, immunity shows just the shield and healing expires', async () => {
  const {createDuelEffects} = await effects;
  const {Scene,Vector3} = await three;
  const sparks = createDuelEffects(new Scene());
  const from = new Vector3(-2, 1, 0), to = new Vector3(2, 1, 0);
  for (const [i, outcome] of ['evade','immune','block'].entries()) {
    const shot = {actor:0,kind:'pistol',at:i,duration:.16,outcome};
    sparks.launch(from,to,shot,false,false);
    sparks.hit(to,{...shot,at:i+.16});
    sparks.update(i+.43);
    const {quads} = sparks.diagnostics();
    if (outcome === 'evade') assert.equal(quads,0);
    if (outcome === 'immune') assert.equal(quads,3);
    if (outcome === 'block') assert.ok(quads>3);
  }
  sparks.heal(from,3);
  sparks.update(3.2);
  assert.ok(sparks.diagnostics().visible);
  sparks.update(3.8);
  assert.equal(sparks.diagnostics().visible,false);
  sparks.dispose();
});

test('a corrupt optional projectile falls back, and a valid projectile frees its image once', async t => {
  const {loadDuelProjectile} = await projectiles;
  const {Scene, Vector3} = await three;
  const scene = new Scene();
  let obj = '# empty', closed = 0;
  const metadata = {authoredSize: 1, textureScale: {x: 1, y: 1}, textureOffset: {x: 0, y: 0}};
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname.endsWith('.json')) return Response.json(metadata);
    if (url.pathname.endsWith('.obj')) return new Response(obj);
    return new Response('');
  });
  t.mock.method(console, 'warn', () => {});
  const previousBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  globalThis.createImageBitmap = async () => ({close() { closed++; }});
  t.after(() => {
    if (previousBitmap) Object.defineProperty(globalThis, 'createImageBitmap', previousBitmap);
    else delete globalThis.createImageBitmap;
  });
  assert.equal(await loadDuelProjectile({id: '281'}, 1, scene), null);
  assert.equal(scene.children.length, 0);
  obj = 'v 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n';
  const shell = await loadDuelProjectile({id: '281'}, 1, scene);
  assert.equal(scene.children.length, 1);
  shell.launch(new Vector3(-2, 1, 0), new Vector3(2, 1, 0), 0, shell.flight);
  shell.update(.25);
  assert.deepEqual(shell.diagnostics().position, [0, 1.9, 0]);
  shell.dispose();
  shell.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(closed, 1);
});
