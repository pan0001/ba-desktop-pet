import {Color, Vector3} from '../assets/vendor/three/three.module.min.js';
import {projectilePosition} from './duel-projectiles.js';
import {createDuelBatch, GLOW, RING, STREAK, STAR, SMOKE, SHARD, BEAM} from './duel-sprites.js';
import {drawParticles} from './duel-particles.js';

const white = new Color(0xfffced), gold = new Color(0xffb329);
const orange = new Color(0xff691c), smoke = new Color(0x776e79);
const palette = [new Color(0x35cbff), new Color(0xff709d)];
const hues = {
  rail: new Color(0x27dbff), pulse: new Color(0x997eff), water: new Color(0x38caff),
  mortar: orange, tank: orange, rocket: orange, grenade: orange, sniper: gold, scatter: gold
};
const tau = Math.PI * 2;

export function createDuelEffects(scene) {
  const batch = createDuelBatch(scene), draw = batch.draw;
  // Allow shots to overlap during rapid fire without allocating new meshes.
  const pool = Array.from({length: 12}, () => ({
    from: new Vector3(), to: new Vector3(), head: new Vector3(), start: -Infinity, end: -Infinity
  }));
  const tail = new Vector3(), center = new Vector3();
  let current = pool[0], shots = 0, hits = 0, criticalHits = 0, disposed = false;
  let charging, time = 0, layers = 0, activeShots = 0;

  function charge(bone, event) {
    charging = bone && {bone, start: event.at, duration: event.duration};
  }

  function drawCharge({bone, start, duration}) {
    const t = Math.min(1, (time - start) / duration);
    bone.getWorldPosition(center);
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

  function muzzle(s, age) {
    const {x,y} = s.from, {angle,color,heavy,beam} = s;
    const t = age / (heavy || beam ? .2 : .115);
    if (t < 1) {
      const fade = 1 - t;
      const size = (heavy ? .69 : beam ? .51 : s.kind === 'scatter' ? .48 : .31) * (1 - .64*t);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      draw(STREAK,x+dx*size*.35,y+dy*size*.35,angle+Math.PI,size*.72,size*.3,color,fade);
      flash(x,y,angle,size,color,fade);
      if (heavy || beam) {
        const radius = .11 + t*.43;
        draw(RING,x+dx*t*.5,y+dy*t*.5,angle,radius*.4,radius,color,fade);
      }
    }
    if (s.kind && !heavy && !beam && s.kind !== 'water' && age < .39) {
      const side = Math.sign(s.to.x-x);
      const k = age / .39;
      draw(SHARD,x-side*(.35+.51*k),y+k*(1.08-1.48*k),s.seed+8*k,.047,.018,gold,1-k*k);
    }
    layers += drawParticles(draw, s.profile?.muzzle, age, s.from, s);
  }

  function tracer(s, t) {
    const {from, to, head, arched, color, heavy, beam, kind} = s;
    const rail = kind === 'rail';
    const start = Math.max(0,t-(rail ? 1 : arched ? .26 : beam ? .66 : .39));
    const width = rail ? .105 : heavy || beam ? .059 : .033;
    const steps = arched ? 8 : 1;
    projectilePosition(tail,from,to,start,arched);
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      projectilePosition(head,from,to,start+(t-start)*u,arched);
      const dx = head.x-tail.x, dy = head.y-tail.y;
      const a = Math.atan2(dy,dx), x = (head.x+tail.x)/2, y = (head.y+tail.y)/2;
      const length = Math.hypot(dx,dy)/2;
      const shape = arched ? GLOW : STREAK;
      if (rail) {
        // A continuous core with a thin separated edge on either side.
        draw(BEAM,x,y,a,length,width*2.5,color,.32);
        draw(BEAM,x,y,a,length,width*1.45,color,.95);
        draw(BEAM,x,y,a,length,width*.64,white,1);
        for (const sign of [-1,1]) {
          draw(STREAK,x-sign*Math.sin(a)*.18,y+sign*Math.cos(a)*.18,a,length,.017,color,.91);
        }
      } else {
        draw(shape,x,y,a,length*(arched ? 2.25 : 1),width*3*u,color,beam ? .94 : .63);
        draw(shape,x,y,a,length*(arched ? 2 : 1),width*u,white,.98);
      }
      if (kind === 'scatter' || kind === 'water') {
        for (let n = -2; n <= 2; n++) {
          if (n === 0) continue;
          const spread = n*.13*Math.sin(t*Math.PI);
          draw(STREAK,x-Math.sin(a)*spread,y+Math.cos(a)*spread,a+n*.06,length*.65,.035,color,.93);
        }
      }
      tail.copy(head);
    }
    if (kind === 'rocket' || arched) {
      for (let i = 1; i <= 8; i++) {
        if (t < i*.055) break;
        projectilePosition(tail,from,to,t-i*.055,arched);
        const size = .05+i*.025;
        draw(SMOKE,tail.x,tail.y+i*.009,i,size,size,smoke,(9-i)*.056);
      }
    }
    if (!s.hasModel) flash(head.x,head.y,s.angle,rail ? .36 : heavy ? .23 : .14,color,1);
    layers += drawParticles(draw,s.profile?.projectile,t*s.flight,head,s);
  }

  function impact(s, age) {
    const {x,y} = s.to, {critical,heavy,color,final} = s;
    const duration = heavy ? .72 : final ? .38 : .19;
    const t = age / duration;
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
    if (critical || heavy || s.beam) {
      const radius = .1 + spread*reach;
      draw(RING,x,y,0,radius,radius,color,fade);
      if (critical) draw(RING,x,y,0,radius*.75,radius*.75,white,fade*.74);
    }
    const count = critical ? 15 : heavy ? 13 : final ? 9 : 5;
    for (let i = 0; i < count; i++) {
      const angle = i*tau/count + s.seed;
      const distance = (.09 + spread*reach) * (i%2 ? .69 : 1);
      const px = x+Math.cos(angle)*distance, py = y+Math.sin(angle)*distance - t*t*(heavy ? .47 : .14);
      draw(STREAK,px,py,angle,.19*fade,.036*fade,i%3 ? color : white,fade);
      if (critical && i%2 === 0) draw(STAR,px,py,angle,.12*fade,.08*fade,white,fade);
    }
    flash(x,y,.37,reach*.88*fade*fade,color,fade);
  }

  function launch(source, target, event, arched, hasModel, profile) {
    current = pool[shots++ % pool.length];
    current.from.copy(source);
    current.to.copy(target);
    const kind = event.kind, final = event.final !== false, critical = final && event.critical;
    current.beamSource = kind === 'rail' ? charging?.bone : null;
    charging = null;
    if (!final) current.to.y += Math.sin(shots*2.4)*.15;
    const heavy = kind === 'mortar' || kind === 'tank' || kind === 'rocket' || kind === 'grenade';
    Object.assign(current, {
      profile, arched, hasModel, kind, final, critical, heavy, seed: shots*.53,
      start: event.at, flight: event.duration, end: final ? Infinity : event.at+event.duration,
      angle: Math.atan2(current.to.y-source.y, target.x-source.x), port: event.port,
      beam: kind === 'rail' || kind === 'pulse',
      color: critical ? gold : hues[kind] || palette[event.actor]
    });
  }

  function hit(target, event) {
    // Land at the sampled chest position, before the hit pose and recoil.
    if (!Number.isFinite(current.start) || current.end !== Infinity) {
      current = pool.find(s => !Number.isFinite(s.start)) || current;
      Object.assign(current, {start:-Infinity, profile:null, heavy:false, beam:false, final:true, seed:0,
        critical:event.critical, color:event.critical ? gold : palette[event.actor]});
      current.to.copy(target);
    }
    current.end = event.at;
    if (event.critical) criticalHits++;
    hits++;
  }

  function update(now) {
    if (disposed) return;
    time = now;
    layers = activeShots = 0;
    batch.begin();
    for (const shot of pool) {
      const age = time - shot.start;
      if (shot.beamSource && time < shot.end) {
        shot.beamSource.getWorldPosition(shot.from);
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
    batch.end();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    charging = null;
    batch.dispose();
  }

  function diagnostics() {
    return {shots, hits, criticalHits, visible: batch.count > 0, quads: batch.count,
      kind: charging ? 'rail' : current.kind, charging: !!charging, port: current.port,
      layers, activeShots, age: time-current.start, impactAge: time-current.end,
      from: current.from.toArray(), to: current.to.toArray(), head: current.head.toArray(),
      arched: current.arched, hasModel: current.hasModel};
  }

  return {charge, launch, hit, update, dispose, diagnostics};
}
