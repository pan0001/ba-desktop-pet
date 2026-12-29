const {test}=require('node:test'),assert=require('node:assert/strict');
const catalog=require('../assets/characters.json');
const rules=import('../scripts/duel-rules.js');
test('empty attack phases are skipped and actors with no result pose return to idle', async () => {
  const { duelClips, duelSequence } = await rules;
  const clips = ['Normal_Attack_Start','Normal_Attack_End','Normal_Attack_Ing','Normal_Idle']
    .map((name, i) => ({ name: 'Rig_' + name, duration: i < 2 ? 0 : 1 }));
  const p = duelClips(clips);
  assert.equal(p.start, undefined);
  assert.equal(p.end, undefined);
  assert.equal(duelClips([...clips, { name: 'Rig_Victory_Start01' }]).victory.name, 'Rig_Victory_Start01');
  assert.equal(duelClips([...clips, { name: 'Rig_Victory_End' }]).victory.name, 'Rig_Victory_End');
  const events = duelSequence([p,p]);
  assert.equal(events.find(e => e.type === 'pose').clip, 'Rig_Normal_Attack_Ing');
  assert.deepEqual(events.slice(-3).map(e => e.type), ['idle', 'idle', 'finish']);
});
test('a second mover can win and every hit agrees with the main-process plan', async () => {
  const { planDuel, duelSequence, criticalChance } = await rules;
  const fighters = [{ style: 'steady', level: 1 }, { style: 'burst', level: 10 }];
  assert.deepEqual([1, 3, 4, 7, 10].map(level => criticalChance('steady', level)), [10, 10, 13, 16, 19]);
  assert.equal(criticalChance('burst', 10), 39);
  const rolls = [0, ...Array(4).fill([0, .8, .99, .31]).flat()];
  const plan = planDuel(fighters, () => rolls.shift() ?? .5);
  assert.equal(plan.first, 0);
  assert.equal(plan.winner, 1);
  const p = { attack: { name: 'attack', duration: .6 }, idle: { name: 'idle' }, projectileFlight: .16 };
  const events = duelSequence([p,p], plan.first, plan.turns);
  const hits = events.filter(event => event.type === 'hit');
  assert.equal(hits.length, plan.turns.length);
  assert.deepEqual(hits.map(({actor, critical, damage, hp}) => ({actor, critical, damage, hp})), plan.turns);
  assert.equal(events.find(event => event.type === 'result').winner, plan.winner);
  assert.equal(hits.reduce((sum, hit) => sum + (hit.actor === 1 ? hit.damage : 0), 0), 100);
  assert.throws(() => duelSequence([p,p], 0, []), /Invalid duel turn/);
});

test('only an active, completed match can record the main-process winner once', () => {
  const { DesktopDuel } = require('../electron/duel.cjs');
  const actors = [{ id: 'a', characterId: '212' }, { id: 'b', characterId: '426' }];
  let saves = 0;
  const care = new (require('../electron/care.cjs').CareSystem)({ characters: catalog });
  const duel = new DesktopDuel({
    host: { hidden: () => false, suspended: () => false, care: () => care, saveCare: () => saves++, publish() {} },
    settings: () => ({}), actor: id => actors.find(actor => actor.id === id)
  });
  duel.session = { actors, win: { setAlwaysOnTop() {} }, plan: { winner: 1, turns: Array(9) } };
  duel.scene.host.platform = {};
  const claim = () => duel.invoke('pet:scene', 'duel-result', { winner: 0 });
  assert.equal(claim().ok, false);
  duel.session.ready = true;
  duel.session.started = performance.now();
  assert.equal(claim().ok, false);
  duel.session.started -= 30000;
  assert.deepEqual(claim().gains, [2,2]);
  assert.equal(claim().ok, false);
  assert.equal(saves, 1);
  assert.equal(care.snapshot('212').duel.wins, 0);
  assert.equal(care.snapshot('426').duel.wins, 1);
});
test('known broken weapons are rejected before opening a duel window',()=>{
  const {DesktopDuel}=require('../electron/duel.cjs');
  const actors=[{id:'a',characterId:'212',ready:true,geometry:{},world:{}},{id:'b',characterId:'287',ready:true,geometry:{},world:{}}];
  const duel=new DesktopDuel({actor:id=>actors.find(a=>a.id===id),occupied:()=>false,settings:()=>({paused:false}),host:{hidden:()=>false,suspended:()=>false,busy:()=>false,characters:catalog}});
  const result=duel.start(['a','b']);assert.equal(result.ok,false);assert.match(result.message,/武器模型待修复/);assert.equal(duel.session,null);
});
test('duel selects real combat clips, excludes cafe and camera animations',async()=>{
  const {duelClips}=await rules;
  assert.equal(duelClips(['Aris_Cafe_Idle','Aris_Exs_Cam']).attack,undefined);
  for(const id of ['212','426']){
    const c=catalog.find(c=>c.id===id),p=duelClips(c.animations);
    assert.ok(p.attack.endsWith('_Normal_Attack_Ing'));assert.ok(p.idle.endsWith('_Normal_Idle'));
    assert.ok(p.start.endsWith('_Normal_Attack_Start'));assert.ok(p.defeat.endsWith('_Vital_Death'));
  }
  const toki=duelClips(catalog.find(c=>c.id==='287').animations);
  assert.equal(toki.attack,'CH0187_Normal_Attack_Ing01');assert.equal(toki.idle,'CH0187_Normal_Idle01');
  assert.equal(toki.start,'CH0187_Normal_Attack_Start01');assert.equal(toki.defeat,'CH0187_Vital_Death01');
  const shun=duelClips(catalog.find(c=>c.id==='443').animations);
  assert.equal(shun.attack,'Shun_Original_Kneel01_Attack_Ing');assert.equal(shun.idle,'Shun_Original_Kneel01_Idle');
});
test('duels have ordered actions, bounded health and one result; either side can start',async()=>{
  const {duelSequence}=await rules;
  const profile={attack:{name:'attack',duration:.6},idle:{name:'idle',duration:2},start:{name:'start',duration:.3},end:{name:'end',duration:.3}};
  for(const first of [0,1]){
    const events=duelSequence([profile,profile],first),hits=events.filter(e=>e.type==='hit');
    assert.equal(events.filter(e=>e.type==='result').length,1);assert.equal(events.at(-1).type,'finish');
    assert.ok(events.every((e,i)=>!i||e.at>=events[i-1].at));
    assert.equal(hits[0].actor,first);assert.equal(hits.at(-1).hp[1-first],0);
    assert.ok(hits.every(e=>e.hp.every(h=>h>=0&&h<=100)));
    assert.equal(events.find(e=>e.type==='result').winner,first);
    assert.ok(events.at(-1).at<45);
  }
  assert.throws(()=>duelSequence([{},{}]),/Unsupported/);
});
test('projectiles arrive before damage and result, and do not alter damage amounts',async()=>{
  const {duelSequence}=await rules;
  const p={attack:{name:'attack',duration:.6},idle:{name:'idle',duration:2},projectileFlight:.5};
  const events=duelSequence([p,p]);
  for(const shot of events.filter(e=>e.type==='shot')){
    const hit=events.find(e=>e.type==='hit'&&e.actor===shot.actor&&e.at>shot.at);
    assert.ok(Math.abs(hit.at-shot.at-.5)<1e-8);assert.equal(hit.projectile,true);
    const next=events.find(e=>e.type==='shot'&&e.at>shot.at);if(next)assert.ok(next.at>hit.at);
  }
  assert.equal(events.filter(e=>e.type==='hit').length,9);
  assert.ok(events.find(e=>e.type==='result').at>=events.filter(e=>e.type==='hit').at(-1).at);
});
