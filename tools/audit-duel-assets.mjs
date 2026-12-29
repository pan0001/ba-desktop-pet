// Re-run after importing new student models. Do not modify original GLBs or
// guess weights for broken exported weapons: exclude them from combat instead.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {duelClips} from '../scripts/duel-rules.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'assets/characters.json'),'utf8'));
const blockedModels={};let supported=0;
for(const model of catalog){
  const clips=duelClips(model.animations);if(!clips.attack||!clips.idle)continue;
  const fd=fs.openSync(path.join(root,model.file),'r');
  try{
    const header=Buffer.alloc(20);fs.readSync(fd,header,0,20,0);
    const json=Buffer.alloc(header.readUInt32LE(12));fs.readSync(fd,json,0,json.length,20);
    const gltf=JSON.parse(json.toString('utf8')),binary=28+json.length,broken=[];
    for(const node of gltf.nodes.filter(n=>n.mesh!==undefined&&/weapon/i.test(n.name)&&!/^FX_/i.test(n.name))){
      for(const primitive of gltf.meshes[node.mesh].primitives){
        const accessor=gltf.accessors[primitive.attributes.WEIGHTS_0];if(!accessor||accessor.componentType!==5126)continue;
        const view=gltf.bufferViews[accessor.bufferView],stride=view.byteStride||16;
        const bytes=Buffer.alloc((accessor.count-1)*stride+16);
        fs.readSync(fd,bytes,0,bytes.length,binary+(view.byteOffset||0)+(accessor.byteOffset||0));
        let valid=0;
        for(let i=0;i<accessor.count;i++){
          const weights=[0,1,2,3].map(k=>bytes.readFloatLE(i*stride+k*4));
          if(weights.every(w=>Number.isFinite(w)&&w>=0)&&weights.reduce((a,b)=>a+b,0)>0)valid++;
        }
        if(!valid)broken.push(node.name);
      }
    }
    if(broken.length)blockedModels[model.id]={reason:'invalid-weapon-skinning',meshes:[...new Set(broken)]};else supported++;
  }finally{fs.closeSync(fd);}
}
fs.writeFileSync(path.join(root,'assets/duel-exclusions.json'),JSON.stringify({schemaVersion:1,blockedModels},null,2)+'\n');
console.log(JSON.stringify({supported,blockedModels},null,2));
