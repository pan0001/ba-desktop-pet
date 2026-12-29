import {mountDuel} from '../scripts/duel-scene.js';
import {localizeDocument,tr} from './localization.js';
const api=window.pet,stage=document.getElementById('stage'),status=document.getElementById('status'),request=new AbortController();
let viewer,finished=false;
const stop=()=>{if(!finished){finished=true;request.abort();viewer?.dispose();void api.scene('duel-stop');}};
document.getElementById('stop').onclick=stop;
window.addEventListener('keydown',event=>{if(event.key==='Escape')stop();});
window.addEventListener('beforeunload',()=>{request.abort();viewer?.dispose();});
try{
  const state=await api.getState();await localizeDocument(state.uiLocale);
  const models=state.duelActors.map(a=>state.characters.find(c=>c.id===a.characterId));
  models.forEach((model,i)=>{document.getElementById(`name-${i}`).textContent=model.name;document.getElementById(`hp-${i}`).setAttribute('aria-label',model.name);});
  const details = models.map((_, index) => document.getElementById('extra-' + index));
  const styles = state.duelActors.map(actor => tr(actor.style === 'burst' ? '爆发射击' : '稳健射击'));
  const effects = state.effectsEnabled && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  viewer=await mountDuel(stage,models,{signal:request.signal,effects,plan:state.plan,onEvent(event){
    if(event.hp)event.hp.forEach((hp,i)=>{document.getElementById(`hp-${i}`).value=hp;document.getElementById(`health-${i}`).textContent=`${hp} / 100`;});
    if(event.type==='begin'){
      status.textContent=tr('对战中');
      details.forEach((detail, index) => { detail.textContent = styles[index]; });
    }
    if(event.type==='hit'){
      status.textContent = tr(`第 ${event.turn} 击`);
      const hit = details[event.target];
      hit.classList.toggle('critical', event.critical);
      hit.textContent = (event.critical ? tr('暴击') + ' ' : '') + '−' + event.damage;
      details[event.actor].textContent = styles[event.actor];
      details[event.actor].className = '';
    }
    if(event.type==='result'){
      status.textContent=tr('获胜：')+models[event.winner].name;
      void api.scene('duel-result').then(result => {
        if (!result?.ok || finished) return;
        details.forEach((detail, index) => {
          detail.textContent = tr(`羁绊 +${result.gains[index]}`);
          detail.className = 'reward';
        });
      }).catch(error => { if (!finished) console.error(error); });
    }
    if(event.type==='finish')stop();
  }});
  if(request.signal.aborted){viewer.dispose();}else{
    await api.scene('duel-ready');stage.dataset.state='ready';viewer.start();
    if(state.measureFrames)window.duelTest={diagnostics:()=>viewer.diagnostics()};
  }
}catch(error){if(!request.signal.aborted){console.error(error);stage.dataset.state='error';status.textContent=tr('对战加载失败，学生已返回桌面');void api.scene('duel-error');}}
