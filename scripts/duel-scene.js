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
  function pose(a,name,duration){
    const clip=a.clips.find(c=>c.name===name);if(!clip)return;
    if (a.holsteredWeapon) a.holsteredWeapon.visible = clip !== a.profile.victory;
    a.mixer.stopAllAction();a.action=a.mixer.clipAction(clip).reset();
    a.action.setLoop(duration?THREE.LoopOnce:THREE.LoopRepeat,duration?1:Infinity);
    a.action.clampWhenFinished=true;a.action.timeScale=duration?clip.duration/duration:1;
    a.action.play();a.clip=clip.name;a.mixer.update(0);lock(a);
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
        const action=a.mixer.clipAction(clip).reset().play();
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
    function resize(){const w=container.clientWidth,h=container.clientHeight,aspect=w/Math.max(1,h);
      const height=Math.max(4.2,size.y+1,(size.x+1.2)/aspect),width=height*aspect;
      camera.left=center.x-width/2;camera.right=center.x+width/2;camera.top=center.y+height/2;camera.bottom=center.y-height/2;camera.updateProjectionMatrix();renderer.setSize(w,h,false);
    }
    observer=new ResizeObserver(resize);observer.observe(container);resize();
    events=duelSequence(actors.map(a=>a.profile),plan?.first,plan?.turns);
    const apply=e=>{
      if(e.type==='pose')pose(actors[e.actor],e.clip,e.duration);
      if(e.type==='idle')pose(actors[e.actor],actors[e.actor].profile.idle.name);
      if(e.type==='charge' && sparks) sparks.charge(actors[e.actor].profile.fire.ports[0],e);
      if(e.type==='shot' && sparks){
        const source=actors[e.actor],target=actors[e.target];
        aim(source.profile.fire.ports[e.port], e.actor, muzzle);
        aim(target.hitBone, e.target, chest);
        source.projectile?.launch(muzzle,chest,e.at,e.duration);
        const arched = usesMortar(models[e.actor]) || e.kind === 'grenade';
        sparks.launch(muzzle, chest, e, arched, Boolean(source.projectile),source.particles);
      }
      if(e.type==='hit'){
        const target = actors[e.target];
        sparks?.hit(aim(target.hitBone, e.target, chest), e);
        if(e.clip)pose(target,e.clip,.35);
        target.hitUntil=e.at+.22;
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
        a.mouth?.update(delta);
        lock(a);
        if(effects&&a.hitUntil>time)a.drift.position.x+=(i===0?-.09:.09)*Math.sin((a.hitUntil-time)/.22*Math.PI);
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
    const pixel=p=>{p.project(camera);return {x:(p.x+1)*container.clientWidth/2,y:(1-p.y)*container.clientHeight/2};};
    return {start(){if(!raf&&!disposed)raf=requestAnimationFrame(tick);},dispose,
      diagnostics(){return {time,index,duration:events.at(-1)?.at,effects:sparks?.diagnostics(),actors:actors.map(a=>{const b=getModelBounds(a.root);return {clip:a.clip,animationTime:a.action.time,projectile:a.projectile?.diagnostics(),bounds:{min:pixel(b.min.clone()),max:pixel(b.max.clone())}};})};}
    };
  }catch(error){dispose();throw error;}
}
