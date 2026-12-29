import * as THREE from '../assets/vendor/three/three.module.min.js';
import {loadSceneCharacter} from './scene-character.js';
import {getModelBounds} from './model-viewer.js';
import {collisionMaterial} from './model-collision.js';
import {createToonRenderer} from './toon-renderer.js';
import {duelClips,duelSequence} from './duel-rules.js';
import {duelProjectileFlight, loadDuelProjectile, usesMortar} from './duel-projectiles.js';
import {createDuelEffects} from './duel-effects.js';
import {duelFire} from './duel-fire.js';
import {repairDuelRig,duelHolsteredWeapon} from './duel-rig.js';
import {loadDuelParticles} from './duel-particles.js';

export async function mountDuel(container, models, {signal,onEvent,effects=true,plan}={}) {
  const scene=new THREE.Scene(),actors=[];
  const camera=new THREE.OrthographicCamera(-6,6,5,-1,.01,1000);
  camera.position.set(0,0,30);camera.lookAt(0,0,0);
  scene.add(new THREE.AmbientLight(0xffffff,1.1),new THREE.HemisphereLight(0xf1f7ff,0xdad5e8,.7));
  const key=new THREE.DirectionalLight(0xfff5ec,1.4);key.position.set(3,4,6);scene.add(key);
  const fill=new THREE.DirectionalLight(0xe8f1ff,.6);fill.position.set(-4,2,4);scene.add(fill);
  let renderer,toon,observer,sparks,raf=0,disposed=false,last=0,time=0,index=0,events=[];
  const bonePosition = new THREE.Vector3();
  const muzzle = new THREE.Vector3(), chest = new THREE.Vector3();
  function aim(bone, actor, out) {
    if (bone) {
      bone.getWorldPosition(out);
      if (Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)) return out;
    }
    return out.set(actor === 0 ? -2.3 : 2.3, 1.4, 0);
  }
  function lock(a){
    a.drift.position.set(0,0,0);
    if (!a.bone) return;
    // getWorldPosition updates the ancestor chain. The draw/bounds pass will
    // update the remaining bones once after the translation is applied.
    a.bone.getWorldPosition(bonePosition);
    a.drift.position.x = a.anchor.x - bonePosition.x;
    a.drift.position.z = a.anchor.z - bonePosition.z;
  }
  function pose(a, name, duration) {
    const clip = a.clips.find(c => c.name === name);
    if (!clip || (!duration && a.clip === name)) return;
    if (a.holsteredWeapon) a.holsteredWeapon.visible = clip !== a.profile.victory;
    a.fading?.stop();
    a.fading = null;
    const previous = a.action;
    const next = a.mixer.clipAction(clip).reset().setEffectiveWeight(1);
    next.setLoop(duration ? THREE.LoopOnce : THREE.LoopRepeat, duration ? 1 : Infinity);
    next.clampWhenFinished = true;
    next.timeScale = duration ? clip.duration / duration : 1;
    next.play();
    if (previous && previous !== next) {
      // Start ends at the firing pose. Even the earliest shot must sample
      // the unblended muzzle and its correct active barrel.
      if (clip === a.profile.attack) previous.stop();
      else {
        const fade = Math.min(.13, (duration || 1) * .5);
        next.crossFadeFrom(previous, fade, false);
        a.fading = previous;
        a.fadeEnd = a.mixer.time + fade;
      }
    }
    a.action = next;
    a.clip = name;
    a.mixer.update(0);
    lock(a);
  }
  function dispose(){
    if(disposed)return;disposed=true;cancelAnimationFrame(raf);observer?.disconnect();
    toon?.dispose();sparks?.dispose();actors.forEach(a=>{a.projectile?.dispose();a.dispose();});
    renderer?.dispose();renderer?.forceContextLoss();renderer?.domElement.remove();
  }
  try {
    const envelope=new THREE.Box3();
    for(let i=0;i<2;i++){
      const a=await loadSceneCharacter(models[i],signal,'duel');actors.push(a);
      if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
      let invalidWeapon=false;a.root.traverse(n=>{if(n.userData.paInvalidSkinning&&/weapon/i.test(n.name)&&!/^FX_/i.test(n.name))invalidWeapon=true;});
      if(invalidWeapon)throw Error('Invalid exported weapon skinning');
      a.profile=duelClips(a.clips);
      if(!a.profile.attack||!a.profile.idle)throw Error('Unsupported duel animations');
      repairDuelRig(models[i],a.root,a.profile);
      a.holsteredWeapon = duelHolsteredWeapon(models[i],a.root);
      a.drift=new THREE.Group();const turn=new THREE.Group(),scale=new THREE.Group();
      scene.add(a.drift);a.drift.add(turn);turn.add(scale);scale.add(a.root);
      const initial=a.mixer.clipAction(a.profile.idle).play();a.mixer.update(0);
      const box=getModelBounds(a.root),solid=getModelBounds(a.root,null,collisionMaterial);
      const factor=2.8/Math.max(.0001,box.getSize(new THREE.Vector3()).y);
      a.headroom = (box.max.y - (solid.isEmpty() ? box : solid).min.y) * factor;
      scale.scale.setScalar(factor);scale.position.set(-box.getCenter(new THREE.Vector3()).x*factor,-(solid.isEmpty()?box:solid).min.y*factor,0);
      // CH0214's entire scene has an offset of over 36 world units in Z.
      if (String(models[i].id) === '308') scale.position.z = -box.getCenter(new THREE.Vector3()).z*factor;
      // Authored forward is +Z. Rotate about Y only; never tip the model or halo.
      turn.position.x=i===0?-2.5:2.5;turn.rotation.y=i===0?Math.PI/2:-Math.PI/2;
      scene.updateMatrixWorld(true);a.bone=a.root.getObjectByName('Bip001');
      const vehicle = ['221','260','276'].includes(String(models[i].id));
      a.hitBone=(vehicle && a.root.getObjectByName('Bone_Body')) ||
        a.root.getObjectByName('Bip001_Spine1') || a.root.getObjectByName('Bip001 Spine1');
      a.anchor=a.bone?.getWorldPosition(new THREE.Vector3())||new THREE.Vector3();initial.stop();
      // Fit once over the actual combat poses, including weapons and hair.
      // The camera and character scale never follow a changing pose in combat.
      for(const clip of new Set(Object.values(a.profile).filter(Boolean))){
        if (a.holsteredWeapon) a.holsteredWeapon.visible = clip !== a.profile.victory;
        const action=a.mixer.clipAction(clip).reset().setLoop(THREE.LoopOnce,1).play();
        action.clampWhenFinished = true;
        for(const part of [0,.25,.5,.75,1]){action.time=clip.duration*part;a.mixer.update(0);lock(a);envelope.union(getModelBounds(a.root));}
        action.stop();
      }
      a.profile.fire = duelFire(models[i],a.root,a.mixer,a.profile.attack,a.bone,i===0?1:-1);
      pose(a,a.profile.idle.name);
      a.profile.projectileFlight = duelProjectileFlight(models[i],a.profile.fire.kind);
      if(effects) {
        a.projectile = await loadDuelProjectile(models[i],factor,scene,signal);
        a.particles = await loadDuelParticles(models[i],signal);
      }
    }
    if (effects) sparks = createDuelEffects(scene);
    renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NeutralToneMapping;
    container.append(renderer.domElement);toon=createToonRenderer(renderer,scene,camera,scene);
    const center=envelope.getCenter(new THREE.Vector3()),size=envelope.getSize(new THREE.Vector3());
    const projection = new THREE.Vector3();
    let widthPx, heightPx;
    function pixel(point) {
      projection.copy(point).project(camera);
      return {x:(projection.x+1)*widthPx/2, y:(1-projection.y)*heightPx/2};
    }
    function resize(){
      const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
      widthPx = w;
      heightPx = h;
      const aspect=w/h;
      // Reserve room above the highest sampled pose for the two health bars.
      const headroom = Math.min(76, h * .26);
      const visible = h - headroom;
      const height = Math.max(4, size.y + .55, (size.x + 1.2) * visible/w) * h/visible;
      const width = height * aspect;
      const middle = center.y + headroom * height / (2 * h);
      camera.left = center.x - width / 2;
      camera.right = center.x + width / 2;
      camera.top = middle + height / 2;
      camera.bottom = middle - height / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(w,h,false);
      camera.updateMatrixWorld();
      onEvent?.({type:'layout', width:w, height:h, anchors:actors.map(a =>
        pixel(bonePosition.set(a.anchor.x, a.headroom, 0)))});
    }
    observer=new ResizeObserver(resize);observer.observe(container);resize();
    events=duelSequence(actors.map(a=>a.profile),plan?.first,plan?.turns);
    const apply=e=>{
      if(e.type==='pose')pose(actors[e.actor],e.clip,e.duration);
      if(e.type==='idle')pose(actors[e.actor],actors[e.actor].profile.idle.name);
      if(e.type==='charge' && sparks) sparks.charge(actors[e.actor].profile.fire.ports[0],e);
      if(e.type==='shot' && sparks){
        const source=actors[e.actor],target=actors[e.target];
        const barrel = source.profile.fire.ports[e.port];
        aim(barrel, e.actor, muzzle);
        aim(target.hitBone, e.target, chest);
        if (e.outcome === 'evade') {
          // Clear the head before crossing the target's center line.
          chest.y = Math.max(target.headroom + .12, chest.y + 1.1);
          chest.x = target.anchor.x + (e.target === 0 ? .62 : -.62);
        } else if (e.absorbed || e.outcome === 'immune' || e.outcome === 'block') {
          chest.x += e.target === 0 ? .55 : -.55;
        }
        source.projectile?.launch(muzzle,chest,e.at,e.duration);
        const arched = usesMortar(models[e.actor]) || e.kind === 'grenade';
        sparks.launch(muzzle, chest, e, arched, Boolean(source.projectile),source.particles,barrel);
      }
      if(e.type==='hit'){
        const target = actors[e.target];
        const point = sparks?.hit(aim(target.hitBone, e.target, chest), e);
        if(e.clip)pose(target,e.clip,.35);
        target.hitUntil = e.at + .24;
        target.impulse = e.outcome === 'evade' ? .32 : !e.damage ? 0 : e.critical ? .15 : .085;
        onEvent?.({...e, point:point && pixel(point)});
        return;
      }
      if (e.type === 'heal') {
        const point = aim(actors[e.target].hitBone, e.target, chest);
        sparks?.heal(point, e.at);
        onEvent?.({...e, point:pixel(point)});
        return;
      }
      onEvent?.(e);
    };
    function advance(nextTime) {
      const delta = nextTime - time;
      if (delta <= 0) return;
      time = nextTime;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        a.mixer.update(delta);
        if (a.fading && a.mixer.time >= a.fadeEnd) {
          a.fading.stop();
          a.fading = null;
        }
        a.mouth?.update(delta);
        lock(a);
        if (effects && a.hitUntil > time) {
          const progress = 1 - (a.hitUntil - time) / .24;
          const kick = Math.sin(progress * Math.PI) * (1 - progress) * 1.7;
          a.drift.position.x += (i === 0 ? -1 : 1) * a.impulse * kick;
        }
      }
    }
    function tick(now){
      if(disposed)return;raf=requestAnimationFrame(tick);
      if(last&&now-last<1000/30-1)return;
      const nextTime = time + (last ? Math.min(.1,(now-last)/1000) : 0);
      last = now;
      // Sample the muzzle at the actual firing frame even on a slow display.
      while (index < events.length && events[index].at <= nextTime) {
        const event = events[index++];
        advance(event.at);
        apply(event);
        if (disposed) return;
      }
      advance(nextTime);
      for (const actor of actors) actor.projectile?.update(time);
      sparks?.update(time);
      toon.render();
    }
    return {start(){if(!raf&&!disposed)raf=requestAnimationFrame(tick);},dispose,
      diagnostics(){return {time,index,duration:events.at(-1)?.at,effects:sparks?.diagnostics(),actors:actors.map(a=>{const b=getModelBounds(a.root);return {clip:a.clip,animationTime:a.action.time,projectile:a.projectile?.diagnostics(),bounds:{min:pixel(b.min.clone()),max:pixel(b.max.clone())}};})};}
    };
  }catch(error){dispose();throw error;}
}
