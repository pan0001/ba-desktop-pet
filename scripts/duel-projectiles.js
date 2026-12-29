import * as THREE from '../assets/vendor/three/three.module.min.js';

// Timing is part of the duel, independent of visual quality and local files.
export const usesMortar = model => String(model.id) === '281';
export function duelProjectileFlight(model, kind) {
  return usesMortar(model) ? .5 : kind === 'grenade' ? .32 : kind === 'rocket' ? .28 : .16;
}

export function projectilePosition(point, from, to, progress, arched) {
  point.lerpVectors(from, to, progress);
  if (arched) point.y += Math.sin(progress * Math.PI) * .9;
  return point;
}

// Narrow, explicit mapping: CH0181's own common mortar mesh, not its EX effect.
// Motion is the desktop duel's local simulation. Unity trails/explosions are not ported.
export async function loadDuelProjectile(model, modelScale, scene, signal) {
  if(!usesMortar(model))return null;
  const base=new URL('../assets/combat/ch0181-mortar/',import.meta.url);
  let root,texture,bitmap,material,disposed=false;
  const geometries=new Set();
  function dispose(){
    if (disposed) return;
    disposed = true;
    root?.removeFromParent();
    geometries.forEach(geometry => geometry.dispose());
    material?.dispose();
    texture?.dispose();
    bitmap?.close();
  }
  try{
    const {OBJLoader} = await import('../assets/vendor/three/OBJLoader.js');
    const responses=await Promise.all(['source.json','projectile.obj','projectile.png'].map(file=>fetch(new URL(file,base),{signal})));
    if(responses.some(r=>!r.ok))throw Error('Mortar asset unavailable');
    const [source,obj,blob]=await Promise.all([responses[0].json(),responses[1].text(),responses[2].blob()]);
    if (![source.authoredSize, source.textureScale?.x, source.textureScale?.y,
      source.textureOffset?.x, source.textureOffset?.y].every(Number.isFinite) || source.authoredSize <= 0) {
      throw Error('Invalid mortar metadata');
    }
    root=new OBJLoader().parse(obj);
    let valid = true;
    root.traverse(node => {
      if (!node.geometry) return;
      geometries.add(node.geometry);
      for (const original of [node.material].flat()) original.dispose();
      const position = node.geometry.getAttribute('position');
      if (!node.isMesh || !position || position.count < 3 || !position.array.every(Number.isFinite)) valid = false;
    });
    if (!valid || !geometries.size) throw Error('Invalid mortar geometry');
    bitmap=await createImageBitmap(blob,{imageOrientation:'flipY'});
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
    texture=new THREE.Texture(bitmap);texture.flipY=false;texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
    texture.repeat.set(source.textureScale.x,source.textureScale.y);texture.offset.set(source.textureOffset.x,source.textureOffset.y);
    material=new THREE.MeshToonMaterial({map:texture,color:0xffffff});material.name=source.material;
    root.traverse(node => { if (node.isMesh) node.material = material; });
    root.scale.setScalar(source.authoredSize*.01*modelScale);root.visible=false;scene.add(root);
    const from=new THREE.Vector3(),to=new THREE.Vector3(),tangent=new THREE.Vector3(),forward=new THREE.Vector3(0,0,1);
    let start=0,duration=0,shots=0,progress=0;
    return {root,flight:duelProjectileFlight(model),dispose,
      launch(a,b,now,seconds){from.copy(a);to.copy(b);start=now;duration=seconds;shots++;},
      update(now){const t=duration?(now-start)/duration:-1;progress=t;root.visible=t>=0&&t<1;if(!root.visible)return;
        projectilePosition(root.position,from,to,t,true);
        tangent.subVectors(to,from);tangent.y+=Math.cos(t*Math.PI)*Math.PI*.9;
        root.quaternion.setFromUnitVectors(forward,tangent.normalize());
      },
      diagnostics(){return {kind:'CH0181-common-mortar',visible:root.visible,shots,progress,position:root.position.toArray()};}
    };
  }catch(error){dispose();if(signal?.aborted)throw error;console.warn('Mortar unavailable, using the procedural tracer.',error);return null;}
}
