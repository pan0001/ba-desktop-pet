const { test } = require('node:test');
const assert = require('node:assert/strict');
test('compact mouth grids sample the same original 256px cell centres', async () => {
  const { createMouthMotion } = await import('../scripts/mouth-motion.js');
  for (const [columns, rows] of [[6,4], [2,2]]) {
    let voice = null;
    const texture = { userData: { mouthGrid: { columns, rows } }, offset: { set(x, y) {
      this.pixel = [Math.round((x * columns + .5) * 256), Math.round((y * rows + 3.5) * 256)];
    } } };
    const mouth = createMouthMotion(texture, () => voice);
    assert.deepEqual(texture.offset.pixel, [128,128]);
    if (columns === 2) continue;
    mouth.smile();
    mouth.update(.1);
    assert.deepEqual(texture.offset.pixel, [128,640]);
    for (const [level, column] of [[.16,3], [.4,4], [1,1]]) {
      voice = { speaking: true, level };
      for (let frame=0; frame<10; frame++) mouth.update(.1);
      assert.deepEqual(texture.offset.pixel, [column * 256 + 128, 128]);
    }
  }
});
test('mouth follows sound energy, closes during pauses and uses only UV uniforms', async () => {
  const { createMouthMotion, mouthOffsetFrame } = await import('../scripts/mouth-motion.js');
  let input = null, uploads = 0, offset;
  const texture = { offset: { set(x,y) { offset = [x,y]; } }, set needsUpdate(_) { uploads++; } };
  const mouth = createMouthMotion(texture, () => input);
  assert.equal(mouthOffsetFrame(0), 40);
  assert.deepEqual(offset, [0, 5/8]);
  for (const level of [.16, .4, 1]) {
    input = { speaking: true, level };
    for (let i=0;i<30;i++) mouth.update(1/30);
    assert.equal(mouth.diagnostics().frame, level < .25 ? 3 : level < .55 ? 4 : 1);
  }
  input.level = 0;
  for (let i=0;i<15;i++) mouth.update(1/30);
  assert.equal(mouth.diagnostics().frame, 0);
  input = null; mouth.smile(); mouth.update(.03);
  assert.equal(mouth.diagnostics().frame, 16);
  mouth.close(); assert.equal(mouth.diagnostics().frame, 0);
  assert.equal(uploads, 0);
});
