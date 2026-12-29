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
  const stance = family?.replace(/Attack_$/i, '');
  const stanceClip = suffix => stance && (exact(`${stance}${suffix}${variant}`) ||
    (/_Normal_$/i.test(stance) ? exact(`${stance.slice(0,-1)}01_${suffix}${variant}`) : undefined));
  return {attack, start:phase('Start') || phase('Strat'), end:phase('End'),
    readyStart:phase('ReadyStart'), readyEnd:phase('ReadyEnd'),
    reload:stanceClip('Reload'),
    idle:stanceClip('Idle') || find(/_Normal_Idle$/i) || find(/_(?:Normal\d*|Stand\d*|Kneel\d*)_Idle(?:\d+)?$/i),
    hit:find(/_Vital_(?:Damage|Hit)$/i),
    defeat:(variant&&find(new RegExp(`_Vital_Death${variant}$`,'i')))||find(/_Vital_Death$/i) || find(/_Tank_Vital_Destroy$/i),
    victory: find(/_Victory_Start$/i) || find(/_Victory_Start_?\d+$/i) || find(/_Victory_End$/i)};
}

const steady = Object.freeze({ min: 18, max: 21, chance: 10, bonus: 6 });
const burst = Object.freeze({ min: 13, max: 20, chance: 30, bonus: 12 });
export const duelStyle = style => style === 'burst' ? burst : steady;

export function criticalChance(style, level) {
  const bonus = Math.floor((Math.max(1, Math.min(10, level || 1)) - 1) / 3) * 3;
  return duelStyle(style).chance + bonus;
}

export const duelShield = 8;
const defenses = ['evade', 'immune', 'block'];

// A single defensive response per side bounds even an all-miss random stream.
// Other rolls are evaluated only while both fighters can still act.
function supportStrike(raw, count, critical, random) {
  if (count === 1) return {power:raw + 2, outcome:'effective'};
  if (count === 2) {
    const outcome = defenses[Math.floor(random() * defenses.length)];
    return {power:outcome === 'block' ? Math.ceil(raw / 2) : 0, outcome};
  }
  if (!critical) {
    const roll = random();
    if (roll < .25) return {power:raw + 5, outcome:'weak'};
    if (roll < .5) return {power:raw - 3, outcome:'resist'};
  }
  return {power:raw};
}

// The main process rolls the entire match once. Animation timing, dropped
// frames and missing optional effects cannot change either student's result.
export function planDuel(fighters, random = Math.random, support = false) {
  const first = random() < .5 ? 0 : 1;
  const hp = [100, 100], turns = [];
  const attacks = [0, 0];
  let actor = first;
  while (hp[actor] > 0) {
    const { style, level } = fighters[actor];
    const { min, max, bonus } = duelStyle(style);
    const base = min + Math.floor(random() * (max - min + 1));
    const count = ++attacks[actor];
    const critical = random() * 100 < criticalChance(style, level) && !(support && count === 2);
    const target = 1 - actor;
    const raw = base + (critical ? bonus : 0);
    const {power, outcome} = support ? supportStrike(raw, count, critical, random) : {power:raw};
    const absorbed = support && count === 1 ? duelShield : 0;
    const damage = Math.min(hp[target], power - absorbed);
    hp[target] -= damage;
    const heal = support && count === 3 && hp[target] > 0 ? Math.min(6, 100 - hp[actor]) : 0;
    hp[actor] += heal;
    const turn = {actor, damage, critical, hp:[...hp]};
    if (support) Object.assign(turn, {outcome, absorbed, heal});
    turns.push(turn);
    actor = target;
  }
  return { first, turns, winner: 1 - actor, support };
}

export function duelSequence(profiles, first = 0, turns) {
  if (profiles.length !== 2 || profiles.some(p => !p.attack || !p.idle)) throw Error('Unsupported duel animations');
  const events = [], hp = [100, 100];
  let time = 1.5, attacker = first === 1 ? 1 : 0, turnIndex = 0;
  const add = (type, values = {}, at = time) => events.push({type,at,...values});
  const attacks = [0, 0];
  const play = (actor, clip, max, phase) => {
    if (!clip) return;
    const duration = Math.max(.2, Math.min(max, clip.duration || .6));
    add('pose', {actor,clip:clip.name,duration,phase});
    time += duration;
  };
  add('begin', {}, 0);
  while (hp.every(value => value > 0)) {
    const defender = 1 - attacker, p = profiles[attacker];
    play(attacker,p.readyStart,.95,'readyStart');
    play(attacker,p.start,.9,'start');
    const duration = Math.max(.4,Math.min(2,p.attack.duration || .7));
    add('pose',{actor:attacker,clip:p.attack.name,duration,phase:'attack'});
    const flight=Number.isFinite(p.projectileFlight)?Math.max(0,Math.min(1,p.projectileFlight)):0;
    const turn = turns ? turns[turnIndex] : { actor: attacker, damage: 20, critical: false };
    const avoided = turn?.outcome === 'evade' || turn?.outcome === 'immune';
    const recovery = turn?.heal ?? 0;
    if (!turn || turn.actor !== attacker || !Number.isInteger(turn.damage) ||
        !Number.isInteger(recovery) || recovery < 0 || hp[attacker] + recovery > 100 ||
        (avoided ? turn.damage !== 0 : turn.damage < 1)) throw Error('Invalid duel turn');
    const damage = Math.min(hp[defender], turn.damage);
    const attack = { actor: attacker, target: defender, damage, critical: turn.critical,
      outcome:turn.outcome, absorbed:turn.absorbed, turn: ++turnIndex };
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
    add('hit', { ...attack, hp: [...hp], clip: avoided ? undefined : profiles[defender].hit?.name, projectile: !!flight }, landing);
    // Lower the weapon as the attack finishes, even while the last round
    // is in flight. A lethal hit starts the fall independently of recovery.
    time += duration;
    const fallen = !hp[defender] && profiles[defender].defeat;
    if (fallen) {
      add('pose', {actor:defender, clip:fallen.name, duration:2.5, hold:true, phase:'defeat'}, landing + .18);
    }
    play(attacker,p.end,.8,'end');
    play(attacker,p.readyEnd,.85,'readyEnd');
    time = Math.max(time, landing + .24);
    if (!hp[defender]) {
      add('result',{winner:attacker,hp:[...hp]});
      if (!fallen) add('idle', {actor:defender});
      if (p.victory) add('pose', {actor:attacker,clip:p.victory.name,duration:2.5,hold:true,phase:'victory'});
      else add('idle', {actor:attacker});
      time += 4; add('finish'); break;
    }
    add('idle', {actor:defender}, landing + .35);
    // Count volleys, so dual wielders and pellet weapons take the same
    // number of turns between reloads as single-shot weapons.
    attacks[attacker]++;
    if (recovery) {
      hp[attacker] += recovery;
      add('heal', {target:attacker, amount:recovery, hp:[...hp]});
    }
    if (attacks[attacker] % 3 === 0) play(attacker,p.reload,1.45,'reload');
    add('idle',{actor:attacker});
    time += .4; attacker = defender;
  }
  // Long ready/reload sequences must fit the desktop window's watchdog.
  // Scale poses, flights and event timestamps together, including charges.
  if (time > 65) {
    const scale = (65 - 1.5) / (time - 1.5);
    for (const event of events) {
      if (event.at > 1.5) event.at = 1.5 + (event.at - 1.5) * scale;
      if (event.duration) event.duration *= scale;
    }
  }
  return events.sort((a,b)=>a.at-b.at);
}
