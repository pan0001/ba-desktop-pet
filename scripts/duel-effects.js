import {Color, Vector3} from '../assets/vendor/three/three.module.min.js';
import {projectilePosition} from './duel-projectiles.js';
import {createDuelBatch, GLOW, RING, STREAK, STAR, SMOKE, SHARD, BEAM, LANCE, BURST} from './duel-sprites.js';
import {drawParticles} from './duel-particles.js';

const white = new Color(0xfffced), gold = new Color(0xffb329);
const orange = new Color(0xff691c), smoke = new Color(0x776e79);
const amber = new Color(0xff8c29), hot = new Color(0xffde72);
const casing = new Color(0x3e4865);
const mint = new Color(0x50ffac), barrier = new Color(0x74edff);
const feedback = {weak:new Color(0xff5633), effective:new Color(0xff9429), resist:new Color(0x739dff)};
const palette = [new Color(0x35cbff), new Color(0xff709d)];
const hues = {
  rail: new Color(0x27dbff), pulse: new Color(0x997eff), water: new Color(0x38caff),
  mortar: orange, tank: orange, rocket: orange, grenade: orange, sniper: hot, scatter: gold,
  rifle: gold, automatic: amber, twin: hot, pistol: amber
};
// Dimensions in scene units, followed by flash lifetime in seconds.
const flashes = {
  rifle: [.53, .115, .105], pistol: [.34, .105, .105], sniper: [.78, .115, .14],
  automatic: [.44, .095, .08], twin: [.36, .082, .085], scatter: [.51, .22, .14],
  tank: [.92, .29, .18], mortar: [.62, .25, .17], rocket: [.63, .22, .15],
  grenade: [.48, .19, .14]
};
const tau = Math.PI * 2;

export function createDuelEffects(scene) {
  const batch = createDuelBatch(scene), draw = batch.draw;
  // Allow shots to overlap during rapid fire without allocating new meshes.
  const pool = Array.from({length: 12}, () => ({
    from: new Vector3(), to: new Vector3(), head: new Vector3(), start: -Infinity, end: -Infinity
  }));
  const tail = new Vector3(), center = new Vector3();
  const recovery = new Vector3();
  let recoveryAt = -Infinity;
  let current = pool[0], shots = 0, hits = 0, criticalHits = 0, disposed = false;
  let charging, time = 0, layers = 0, activeShots = 0;

  function charge(bone, event) {
    charging = bone && {bone, start: event.at, duration: event.duration};
  }

  function barrelPosition(bone, fallback) {
    bone.getWorldPosition(center);
    return Number.isFinite(center.lengthSq()) ? center : fallback;
  }

  function drawCharge({bone, start, duration}) {
    if (!(duration > 0) || !barrelPosition(bone)) return;
    const t = Math.min(1, (time - start) / duration);
    const {x, y} = center, color = hues.rail;
    const radius = .12 + .33*t;
    draw(GLOW,x,y,0,radius,radius,color,.95);
    draw(STAR,x,y,t*.45,radius*.88,radius*.68,white,.9);
    const ring = .61 - t*.39;
    draw(RING,x,y,0,ring,ring,color,.24+t*.62);
    for (let i = 0; i < 12; i++) {
      const angle = i*2.4 + .95*t;
      const d = 1 - (i * .39 + t*1.6) % 1;
      const distance = .08 + d * (.9 - .58*t);
      draw(STREAK,x+Math.cos(angle)*distance,y+Math.sin(angle)*distance,angle+Math.PI,
        .062+d*.09,.015,i%3 ? color : white,1-d*.8);
    }
  }

  function flash(x, y, angle, size, color, alpha) {
    draw(GLOW,x,y,angle,size*1.25,size,color,alpha);
    draw(STAR,x,y,angle,size*1.16,size*.5,color,alpha);
    draw(STAR,x,y,angle+.8,size*.65,size*.62,white,alpha);
    draw(GLOW,x,y,angle,size*.44,size*.35,white,alpha);
  }

  function flame(s, x, y, t) {
    const {angle, color, kind} = s;
    const [length, width] = flashes[kind] || flashes.pistol;
    const fade = 1 - t;
    const reach = length * (1 - .65*t);
    const w = width * (1 - .36*t);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const cx = x + dx * reach * .24, cy = y + dy * reach * .24;
    draw(GLOW,cx,cy,angle,reach,w*2.8,orange,fade*.8);
    for (let side = -1; side <= 1; side += 2) {
      const a = angle + side * (kind === 'scatter' ? .66 : .47 + .13*Math.sin(s.seed));
      const size = reach * (.25 + .04*side);
      draw(LANCE,x+Math.cos(a)*size,y+Math.sin(a)*size,a,size,w*.44,color,fade);
    }
    draw(LANCE,x+dx*reach*.5,y+dy*reach*.5,angle,reach*.5,w,orange,fade);
    draw(LANCE,x+dx*reach*.42,y+dy*reach*.42,angle,reach*.42,w*.8,hot,fade);
    draw(LANCE,x+dx*reach*.31,y+dy*reach*.31,angle,reach*.31,w*.52,white,fade);
    draw(STAR,cx,cy,angle+.16,w*1.4,w*1.7,white,fade);
  }

  function muzzle(s, age) {
    const {angle,color,heavy,beam,kind} = s;
    const t = age / (flashes[kind]?.[2] ?? .2);
    // Only the short flash follows the barrel during recoil. The projectile,
    // spent brass and dispersing smoke keep their original launch position.
    const point = t < 1 && s.barrel && kind !== 'rail' ? barrelPosition(s.barrel, s.from) : s.from;
    const {x,y} = point;
    if (t < 1) {
      const fade = 1 - t;
      const dx = Math.cos(angle), dy = Math.sin(angle);
      if (beam || kind === 'water') {
        flash(x,y,angle,(beam ? .51 : .27) * (1 - .64*t),color,fade);
      } else {
        flame(s,x,y,t);
      }
      if (heavy || beam) {
        const radius = .11 + t*.43;
        draw(RING,x+dx*t*.5,y+dy*t*.5,angle,radius*.4,radius,color,fade);
      }
    }
    if (kind && !beam && kind !== 'water' && age < .39) {
      const side = Math.sign(s.to.x-s.from.x);
      const k = age / .39;
      const r = (.09+.18*k) * (heavy ? 1.8 : 1);
      draw(SMOKE,s.from.x+side*(.11+.24*k),s.from.y+.27*k*k,s.seed,r,r,smoke,.28*(1-k));
      if (!heavy) {
        const px = s.from.x-side*(.35+(.46+.12*Math.sin(s.seed))*k);
        const py = s.from.y+k*(1.08-1.48*k);
        draw(SHARD,px,py,s.seed+8*k,.066,.028,amber,1-k*k);
        draw(SHARD,px,py,s.seed+8*k,.053,.013,hot,1-k*k);
      }
    }
    layers += drawParticles(draw, s.profile?.muzzle, age, s.from, s);
  }

  function spreadShot(s, start, t) {
    const {from, to, angle, kind, color} = s;
    const dx = to.x-from.x, dy = to.y-from.y;
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    const water = kind === 'water';
    // Continue to fan out toward the target, instead of reconverging into
    // one bullet just before impact. Each pellet gets a short tapering tail.
    for (let n = -2; n <= 2; n++) {
      if (!n) continue;
      const spread = n*(water ? .16 : .12);
      const vx = dx+nx*spread, vy = dy+ny*spread;
      const u = t - (t-start)*(.58+.15*Math.cos(s.seed+n));
      const x = from.x+vx*t, y = from.y+vy*t;
      const a = Math.atan2(vy,vx);
      const half = Math.hypot(vx,vy)*(t-u)*.5;
      draw(STREAK,x-vx*(t-u)*.5,y-vy*(t-u)*.5,a,half,water ? .044 : .023,color,.92);
      if (water) {
        draw(RING,x,y,a,.073,.052,color,.9);
        draw(GLOW,x,y+.012,a,.036,.036,white,.9);
      } else {
        draw(SHARD,x,y,a,.052,.02,white,.95);
      }
    }
  }

  function shell(s, angle) {
    const {x, y} = s.head;
    const rocket = s.kind === 'rocket';
    const size = rocket ? .22 : .125;
    const dx = Math.cos(angle)*size, dy = Math.sin(angle)*size;
    if (rocket) {
      draw(LANCE,x-dx*1.55,y-dy*1.55,angle+Math.PI,size,.072,orange,.9);
      draw(LANCE,x-dx*1.3,y-dy*1.3,angle+Math.PI,size*.68,.043,white,.98);
    }
    draw(GLOW,x,y,angle,size*2,size*1.65,gold,.65);
    draw(SHARD,x-dx*.53,y-dy*.53,angle+Math.PI*.5,size*.63,size*.25,casing,1);
    draw(LANCE,x,y,angle,size,size*.53,casing,1);
    draw(LANCE,x-dy*.09,y+dx*.09,angle,size*.86,size*.22,rocket ? white : hot,1);
    draw(SHARD,x+dx*.56,y+dy*.56,angle,size*.34,size*.13,orange,1);
  }

  function tracer(s, t) {
    const {from, to, head, arched, color, heavy, beam, kind} = s;
    const rail = kind === 'rail';
    const start = Math.max(0,t-(rail ? 1 : arched ? .26 : beam || kind === 'sniper' ? .66 : .31));
    const width = rail ? .105 : heavy || beam ? .059 : kind === 'sniper' ? .039 : .026;
    const steps = arched ? 8 : 1;
    projectilePosition(tail,from,to,start,arched);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      projectilePosition(head,from,to,start+(t-start)*u,arched);
      const dx = head.x-tail.x, dy = head.y-tail.y;
      const a = Math.atan2(dy,dx), x = (head.x+tail.x)/2, y = (head.y+tail.y)/2;
      const length = Math.hypot(dx,dy)/2;
      if (rail) {
        // A continuous core with a thin separated edge on either side.
        draw(BEAM,x,y,a,length,width*2.5,color,.32);
        draw(BEAM,x,y,a,length,width*1.45,color,.95);
        draw(BEAM,x,y,a,length,width*.64,white,1);
        for (const sign of [-1,1]) {
          draw(STREAK,x-sign*Math.sin(a)*.18,y+sign*Math.cos(a)*.18,a,length,.017,color,.91);
        }
      } else if (arched) {
        // Slightly overlap adjacent segments on the outside of the bend.
        draw(BEAM,x,y,a,length*1.08,width*1.9*u,color,.71*u);
        draw(BEAM,x,y,a,length*1.04,width*.75*u,white,.94*u);
      } else {
        draw(STREAK,x,y,a,length,width*3,color,beam ? .94 : .63);
        draw(STREAK,x,y,a,length,width,white,.98);
      }
      tail.copy(head);
    }
    if (kind === 'scatter' || kind === 'water') spreadShot(s,start,t);
    if (kind === 'rocket' || arched) {
      for (let i = 1; i <= 8; i++) {
        if (t < i*.055) break;
        projectilePosition(tail,from,to,t-i*.055,arched);
        const size = .05+i*.025;
        draw(SMOKE,tail.x,tail.y+i*.009,i,size,size,smoke,(9-i)*.056);
      }
    }
    if (!s.hasModel) {
      if (heavy) {
        // Sample the common trajectory so the nose follows the descending arc.
        projectilePosition(tail,from,to,Math.min(1,t+.01),arched);
        shell(s,Math.atan2(tail.y-head.y,tail.x-head.x));
      } else if (beam || kind === 'water') {
        flash(head.x,head.y,s.angle,rail ? .36 : .14,color,1);
      } else {
        const size = kind === 'sniper' ? .21 : .13;
        draw(GLOW,head.x,head.y,s.angle,size*1.65,size,color,.78);
        draw(SHARD,head.x,head.y,s.angle,size,size*.35,hot,1);
        draw(SHARD,head.x,head.y,s.angle,size*.85,size*.18,white,1);
      }
    }
    layers += drawParticles(draw,s.profile?.projectile,t*s.flight,head,s);
  }

  function heal(point, at) {
    recovery.copy(point);
    recoveryAt = at;
  }

  function drawRecovery(t) {
    const fade = Math.sin(Math.PI * t);
    const {x, y} = recovery;
    draw(RING, x, y - .55 + t * .6, 0, .78, .18, mint, fade);
    for (let i = 0; i < 6; i++) {
      const px = x + Math.cos(i * 2.4) * (.4 + .35*t);
      const py = y - .5 + (i % 3)*.36 + t*.94;
      draw(GLOW, px, py, 0, .21, .21, mint, fade*.65);
      draw(SHARD, px, py, 0, .096, .028, mint, fade);
      draw(SHARD, px, py, 0, .028, .096, white, fade);
    }
  }

  function impact(s, age) {
    const {x,y} = s.to, {critical,heavy,final} = s;
    const color = critical ? gold : feedback[s.outcome] || s.color;
    if (s.outcome === 'evade') {
      if (age < .2) draw(STREAK,x,y,s.angle,.45,.055,white,1-age/.2);
      return;
    }
    if (s.guard && age < .38) {
      const fade = 1 - age / .38;
      const radius = .8 - .55*fade*fade;
      draw(GLOW,x,y,0,radius*.48,radius,barrier,.7*fade);
      draw(RING,x,y,0,radius*.42,radius,barrier,fade);
      draw(RING,x,y,0,radius*.33,radius*.77,white,fade*.85);
    }
    if (s.outcome === 'immune') return;
    const duration = heavy ? .72 : final ? .38 : .19;
    const t = age / duration;
    // A fast beam can cross the whole stage between two slow frames. Leave
    // a narrowing ribbon along the completed path as the impact opens.
    if (s.kind === 'rail' && age < .12) {
      const fade = 1 - age/.12;
      const cx = (s.from.x+x)*.5, cy = (s.from.y+y)*.5;
      const length = Math.hypot(x-s.from.x,y-s.from.y)*.5;
      draw(BEAM,cx,cy,s.angle,length,.15*fade,s.color,.93*fade);
      draw(BEAM,cx,cy,s.angle,length,.05*fade,white,.98*fade);
    }
    if (heavy && t < 1) {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4 + s.seed;
        const reach = 1 - (1-t)**3;
        const r = .12 + (.28 + .05 * (i%3)) * Math.sin(t * Math.PI);
        const px = x + Math.cos(a)*.58*reach, py = y + Math.sin(a)*.5*reach+.47*t;
        draw(SMOKE,px,py,a,r,r,smoke,.7*(1-t));
        draw(SMOKE,px,py,a,r*.82,r*.82,orange,1-t);
        draw(GLOW,px,py,a,r*.83,r*.83,gold,1-t);
      }
    }
    layers += drawParticles(draw,s.profile?.impact,age,s.to,s);
    if (t >= 1) return;
    const fade = 1-t, spread = 1-fade*fade;
    const reach = (heavy ? 1.08 : critical || s.beam ? .79 : final ? .55 : .29);
    if (s.kind === 'water' || s.kind === 'scatter') {
      const water = s.kind === 'water';
      for (let i = -2; i <= 2; i++) {
        if (!i) continue;
        const offset = i * (water ? .16 : .12);
        const px = x - Math.sin(s.angle)*offset - Math.cos(s.angle)*spread*.22;
        const py = y + Math.cos(s.angle)*offset - .15*t*t;
        const r = water ? .055+.09*t : .11*fade;
        draw(water ? RING : STAR,px,py,s.seed+i,r,r,color,fade);
        draw(GLOW,px,py,0,r*.8,r*.8,white,fade);
      }
    }
    if (critical || heavy || s.beam) {
      const radius = .1 + spread*reach;
      draw(RING,x,y,0,radius,radius,color,fade);
      if (critical) draw(RING,x,y,0,radius*.75,radius*.75,white,fade*.74);
    }
    const count = critical ? 15 : heavy ? 13 : final ? 9 : 5;
    for (let i = 0; i < count; i++) {
      const angle = i*tau/count + s.seed + .17*Math.sin(i*2.4);
      const distance = (.09 + spread*reach) * (.8 + .25*Math.cos(s.seed+i*3.7));
      const px = x+Math.cos(angle)*distance, py = y+Math.sin(angle)*distance - t*t*(heavy ? .47 : .14);
      draw(LANCE,px,py,angle,.18*fade,.034*fade,i%3 ? color : white,fade);
      if (critical && i%2 === 0) draw(STAR,px,py,angle,.12*fade,.08*fade,white,fade);
    }
    const size = reach*fade*fade;
    const angle = s.angle + .24 + .17*Math.sin(s.seed);
    draw(GLOW,x,y,angle,size,size,color,fade*.76);
    draw(BURST,x,y,angle,size,size*.8,color,fade);
    draw(BURST,x,y,angle,size*.74,size*.56,white,fade);
    if (critical) draw(STAR,x,y,angle+.6,size*1.1,size*.96,white,fade);
  }

  function launch(source, target, event, arched, hasModel, profile, barrel) {
    current = pool[shots++ % pool.length];
    current.from.copy(source);
    current.to.copy(target);
    const kind = event.kind, final = event.final !== false, critical = final && event.critical;
    current.barrel = barrel || (kind === 'rail' ? charging?.bone : null);
    charging = null;
    if (!final) current.to.y += Math.sin(shots*2.4)*.15;
    // Match the muzzle angle to the initial tangent of the projectile arc.
    const aim = arched ? projectilePosition(tail, source, current.to, .01, true) : current.to;
    const heavy = kind === 'mortar' || kind === 'tank' || kind === 'rocket' || kind === 'grenade';
    Object.assign(current, {
      profile, arched, hasModel, kind, final, critical, heavy, seed: shots*.53,
      outcome:event.outcome, guard:event.absorbed || event.outcome === 'block' || event.outcome === 'immune',
      start: event.at, flight: event.duration, end: final ? Infinity : event.at+event.duration,
      angle: Math.atan2(aim.y-source.y, aim.x-source.x), port: event.port,
      beam: kind === 'rail' || kind === 'pulse',
      color: hues[kind] || palette[event.actor]
    });
  }

  function hit(target, event) {
    // Keep the sampled flight endpoint. For a direct hit, use the target's
    // current position before the hit pose and recoil.
    if (!Number.isFinite(current.start) || current.end !== Infinity) {
      current = pool.find(s => !Number.isFinite(s.start)) || current;
      Object.assign(current, {start:-Infinity, profile:null, heavy:false, beam:false, final:true, seed:0,
        kind:null, barrel:null, angle:0, outcome:event.outcome, guard:false,
        critical:event.critical, color:event.critical ? gold : palette[event.actor]});
      current.to.copy(target);
    }
    current.end = event.at;
    current.head.copy(current.to);
    if (event.critical) criticalHits++;
    hits++;
    // Shared world-space endpoint for the HUD, owned by this effect pool.
    return current.to;
  }

  function update(now) {
    if (disposed) return;
    time = now;
    layers = activeShots = 0;
    batch.begin();
    for (const shot of pool) {
      const age = time - shot.start;
      if (shot.kind === 'rail' && shot.barrel && time < shot.end) {
        shot.from.copy(barrelPosition(shot.barrel, shot.from));
        shot.angle = Math.atan2(shot.to.y-shot.from.y,shot.to.x-shot.from.x);
      }
      if (age >= 0 && (age < .39 || (shot.profile && age < 5))) muzzle(shot, age);
      if (age >= 0 && age < shot.flight && time < shot.end) {
        activeShots++;
        tracer(shot, age/shot.flight);
      }
      const elapsed = time - shot.end;
      if (elapsed >= 0 && elapsed < (shot.profile ? 5 : .72)) impact(shot, elapsed);
    }
    if (charging) drawCharge(charging);
    if (time >= recoveryAt && time < recoveryAt + .73) drawRecovery((time - recoveryAt) / .73);
    batch.end();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    charging = null;
    for (const shot of pool) {
      shot.barrel = null;
      shot.profile = null;
    }
    batch.dispose();
  }

  function diagnostics() {
    return {shots, hits, criticalHits, visible: batch.count > 0, quads: batch.count,
      kind: charging ? 'rail' : current.kind, charging: !!charging, port: current.port,
      layers, activeShots, age: time-current.start, impactAge: time-current.end,
      from: current.from.toArray(), to: current.to.toArray(), head: current.head.toArray(),
      arched: current.arched, hasModel: current.hasModel};
  }

  return {charge, launch, hit, heal, update, dispose, diagnostics};
}
