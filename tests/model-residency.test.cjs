const {test}=require('node:test'),assert=require('node:assert/strict');
test('a duel parks GPU resources promptly and only reloads the model on a long hide', async () => {
  const { createModelResidency } = await import('../scripts/model-residency.js');
  let sleeps=0, wakes=0, delayed, parked=false;
  const residency = createModelResidency({sleep: () => sleeps++, wake: () => wakes++,
    park: value => { parked = value; },
    setTimer: callback => { delayed = callback; return 1; }, clearTimer() { delayed = null; }});
  residency.setHidden(true);
  const stale = delayed;
  residency.setHidden(true, true);
  assert.equal(delayed, null);
  stale();
  assert.equal(parked, true);
  residency.setHidden(false);
  assert.equal(parked, false);
  assert.equal(sleeps, 0);
  assert.equal(wakes, 0);
  residency.setHidden(true, true);
  assert.equal(delayed, null);
  residency.setHidden(true);
  delayed();
  assert.equal(sleeps, 1);
  residency.setHidden(false);
  residency.setHidden(false);
  assert.equal(wakes, 1);
});
test('short hides cancel sleep, repeated hidden state cannot postpone eviction, and wake happens once',async()=>{
 const {createModelResidency}=await import('../scripts/model-residency.js');
 let fn,cancelled=0,sleeps=0,wakes=0,scheduled=0;
 const residency=createModelResidency({sleep:()=>sleeps++,wake:()=>{assert.equal(residency.sleeping,false);wakes++;},setTimer:cb=>{fn=cb;scheduled++;return 1;},clearTimer:()=>cancelled++});
 residency.setHidden(true);residency.setHidden(false);fn();assert.equal(sleeps,0);assert.equal(cancelled,1);
 residency.setHidden(true);residency.setHidden(true);assert.equal(scheduled,2);fn();
 assert.equal(sleeps,1);assert.equal(residency.sleeping,true);
 residency.setHidden(true);assert.equal(scheduled,2);
 residency.setHidden(false);residency.setHidden(false);assert.equal(wakes,1);
 residency.setHidden(true);residency.dispose();fn();assert.equal(sleeps,1);
});
