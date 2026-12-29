// Friendly sparring uses local rules and the available clips on each rig.
export function duelClips(clips = []) {
  // Catalogue names and unparsed GLTF entries have no duration. Parsed rigs
  // sometimes contain zero-length placeholders, e.g. 281's start and end.
  clips = clips.filter(c => c.duration === undefined || (Number.isFinite(c.duration) && c.duration > 0));
  const find = pattern => clips.find(c => pattern.test(typeof c === 'string' ? c : c.name));
  const attack = find(/_Normal_Attack_Ing$/i) || [...clips].sort((a,b)=>(a.name||a).localeCompare(b.name||b)).find(c=>/_(?:Normal\d*|Stand\d*|Kneel\d*)_Attack_Ing(?:_?\d+)?$/i.test(c.name||c));
  const name = typeof attack === 'string' ? attack : attack?.name;
  const match = name?.match(/^(.*_Attack_)Ing(\d*|_\d+)$/i),family=match?.[1],variant=match?.[2]||'';
  const exact = name => clips.find(c => (typeof c === 'string' ? c : c.name).toLowerCase() === name.toLowerCase());
  const phase = suffix => family && exact(`${family}${suffix}${variant}`);
  return {attack, start:phase('Start'), end:phase('End'),
    idle:(family&&exact(`${family.replace(/Attack_$/i,'')}Idle${variant}`))||find(/_Normal_Idle$/i) || find(/_(?:Normal\d*|Stand\d*|Kneel\d*)_Idle(?:\d+)?$/i),
    hit:find(/_Vital_(?:Damage|Hit)$/i),
    defeat:(variant&&find(new RegExp(`_Vital_Death${variant}$`,'i')))||find(/_Vital_Death$/i),
    victory: find(/_Victory_Start$/i) || find(/_Victory_Start_?\d+$/i) || find(/_Victory_End$/i)};
}

const steady = Object.freeze({ min: 18, max: 21, chance: 10, bonus: 6 });
const burst = Object.freeze({ min: 13, max: 20, chance: 30, bonus: 12 });
export const duelStyle = style => style === 'burst' ? burst : steady;

export function criticalChance(style, level) {
  const bonus = Math.floor((Math.max(1, Math.min(10, level || 1)) - 1) / 3) * 3;
  return duelStyle(style).chance + bonus;
}

// The main process rolls the entire match once. Animation timing, dropped
// frames and missing optional effects cannot change either student's result.
export function planDuel(fighters, random = Math.random) {
  const first = random() < .5 ? 0 : 1;
  const hp = [100, 100], turns = [];
  let actor = first;
  while (hp[actor] > 0) {
    const { style, level } = fighters[actor];
    const { min, max, bonus } = duelStyle(style);
    const base = min + Math.floor(random() * (max - min + 1));
    const critical = random() * 100 < criticalChance(style, level);
    const target = 1 - actor;
    const damage = Math.min(hp[target], base + (critical ? bonus : 0));
    hp[target] -= damage;
    turns.push({ actor, damage, critical, hp: [...hp] });
    actor = target;
  }
  return { first, turns, winner: 1 - actor };
}

export function duelSequence(profiles, first = 0, turns) {
  if (profiles.length !== 2 || profiles.some(p => !p.attack || !p.idle)) throw Error('Unsupported duel animations');
  const events = [], hp = [100, 100];
  let time = 1.5, attacker = first === 1 ? 1 : 0, turnIndex = 0;
  const add = (type, values = {}, at = time) => events.push({type,at,...values});
  const play = (actor, clip, max = 1.2) => {
    if (!clip) return;
    const duration = Math.max(.2, Math.min(max, clip.duration || .6));
    add('pose', {actor,clip:clip.name,duration}); time += duration;
  };
  add('begin', {}, 0);
  while (hp.every(value => value > 0)) {
    const defender = 1 - attacker, p = profiles[attacker];
    play(attacker,p.start,.9);
    const duration = Math.max(.4,Math.min(2,p.attack.duration || .7));
    add('pose',{actor:attacker,clip:p.attack.name,duration});
    const flight=Number.isFinite(p.projectileFlight)?Math.max(0,Math.min(1,p.projectileFlight)):0;
    const turn = turns ? turns[turnIndex] : { actor: attacker, damage: 20, critical: false };
    if (!turn || turn.actor !== attacker || !Number.isInteger(turn.damage) || turn.damage < 1) throw Error('Invalid duel turn');
    const damage = Math.min(hp[defender], turn.damage);
    const attack = { actor: attacker, target: defender, damage, critical: turn.critical, turn: ++turnIndex };
    // All visual rounds belong to one planned attack. Only the final one
    // emits an authoritative hit, even with the renderer disabled.
    let landing = time + duration * .5 + flight;
    if (flight) {
      const {kind, rounds} = p.fire || {rounds: [{phase: .5, port: 0}]};
      if (kind === 'rail') add('charge', {actor: attacker, kind, duration: duration * rounds[0].phase});
      for (const [i, {phase, port}] of rounds.entries()) {
        const at = time + duration * phase;
        add('shot', { ...attack, duration: flight, kind, port, final: i === rounds.length - 1 }, at);
        landing = at + flight;
      }
    }
    hp[defender] -= damage;
    add('hit', { ...attack, hp: [...hp], clip: profiles[defender].hit?.name, projectile: !!flight }, landing);
    time += duration+flight;
    if (!hp[defender]) {
      add('result',{winner:attacker,hp:[...hp]});
      for (const [actor, clip] of [[defender, profiles[defender].defeat], [attacker, p.victory]]) {
        if (clip) add('pose', { actor, clip: clip.name, duration: 2.5, hold: true });
        else add('idle', { actor });
      }
      time += 4; add('finish'); break;
    }
    play(attacker,p.end,.8); add('idle',{actor:attacker}); add('idle',{actor:defender});
    time += .4; attacker = defender;
  }
  return events.sort((a,b)=>a.at-b.at);
}
