import {mountDuel} from '../scripts/duel-scene.js';
import {duelShield} from '../scripts/duel-rules.js';
import {localizeDocument,tr} from './localization.js';
const api=window.pet,stage=document.getElementById('stage'),status=document.getElementById('status'),request=new AbortController();
let viewer,finished=false;
const fighters = [0, 1].map(i => ({
  panel: document.getElementById('fighter-' + i),
  bar: document.getElementById('hp-' + i),
  value: document.getElementById('health-' + i),
  trail: document.querySelector('#fighter-' + i + ' .track i'),
  shield: document.querySelector('#fighter-' + i + ' .shield'),
  detail: document.getElementById('extra-' + i)
}));
const labels = {heal:'治疗', effective:'有效', weak:'弱点', resist:'抵抗', block:'格挡', immune:'免疫', evade:'闪避'};
let width, height;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function layout(event) {
  width = event.width;
  height = event.height;
  for (const [i, fighter] of fighters.entries()) {
    const {panel} = fighter;
    panel.hidden = false;
    const anchor = event.anchors[i];
    const side = width / 2;
    const edge = panel.offsetWidth / 2 + 4;
    const x = clamp(anchor.x, side * i + edge, side * (i + 1) - edge);
    fighter.centerX = x;
    panel.style.left = x + 'px';
    panel.style.top = clamp(anchor.y - 40, panel.offsetHeight + 23, height * .25) + 'px';
  }
}

function showPopup({type, point, target, critical, damage, amount, outcome}) {
  const healing = type === 'heal';
  const element = document.getElementById(healing ? 'heal' : 'damage');
  for (const animation of element.getAnimations()) animation.cancel();
  element.hidden = false;
  element.className = 'popup ' + (healing ? 'heal' : critical ? 'critical' : outcome || '');
  const label = healing ? '治疗' : critical ? '暴击' : labels[outcome];
  element.querySelector('span').textContent = label ? tr(label) : '';
  element.querySelector('b').textContent = healing ? '+' + amount : damage ? '−' + damage : '';
  const side = target === 0 ? -1 : 1;
  // Leave the face and the overhead HP meter clear, even on small displays.
  const shift = Math.min(width * .15, height * .32);
  const margin = element.offsetWidth * .65 + 8;
  // A shield stops a shot on the inner side, while a miss travels beyond
  // the head. Keep the settled number outside the face in both cases.
  const x = clamp(fighters[target].centerX + side * shift, margin, width - margin);
  const offset = (point.x - x) * .65;
  element.style.left = x + 'px';
  element.style.top = clamp(point.y - 12, element.offsetHeight * 1.35 + 8, height - 45) + 'px';
  const popup = element.animate([
    {transform:`translate(calc(-50% + ${offset}px), -40%) scale(.55)`, opacity:.85},
    {transform:'translate(-50%, -85%) scale(1.13)', opacity:1, offset:.16},
    {transform:'translate(-50%, -97%) scale(1)', opacity:1, offset:.39},
    {transform:'translate(-50%, -108%) scale(1)', opacity:1, offset:.72},
    {transform:'translate(-50%, -132%) scale(.93)', opacity:0}
  ], {duration:critical ? 800 : healing ? 730 : 600, easing:'ease-out'});
  popup.onfinish = () => { element.hidden = true; };
}

function updateHealth(event, effects) {
  const {bar, value, trail, shield} = fighters[event.target];
  if (event.absorbed) shield.hidden = true;
  const previous = bar.value;
  const hp = event.hp[event.target];
  bar.value = hp;
  value.textContent = hp + ' / 100';
  trail.style.transform = 'scaleX(' + hp / 100 + ')';
  if (!effects) return;
  if (previous > hp) trail.animate([{transform:'scaleX(' + previous / 100 + ')'}, {transform:trail.style.transform}],
    {duration:310, delay:100, fill:'backwards', easing:'ease-out'});
  if (event.point) showPopup(event);
}
const stop=()=>{if(!finished){finished=true;request.abort();viewer?.dispose();void api.scene('duel-stop');}};
document.getElementById('stop').onclick=stop;
window.addEventListener('keydown',event=>{if(event.key==='Escape')stop();});
window.addEventListener('beforeunload',()=>{request.abort();viewer?.dispose();});
try{
  const state=await api.getState();await localizeDocument(state.uiLocale);
  const models=state.duelActors.map(a=>state.characters.find(c=>c.id===a.characterId));
  models.forEach((model,i)=>{document.getElementById(`name-${i}`).textContent=model.name;document.getElementById(`hp-${i}`).setAttribute('aria-label',model.name);});
  const details = fighters.map(f => f.detail);
  const styles = state.duelActors.map(actor => tr(actor.style === 'burst' ? '爆发射击' : '稳健射击'));
  for (const {shield} of fighters) {
    shield.hidden = !state.plan.support;
    shield.textContent = tr('护盾') + ' +' + duelShield;
  }
  const effects = state.effectsEnabled && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  viewer=await mountDuel(stage,models,{signal:request.signal,effects,plan:state.plan,onEvent(event){
    if (event.type === 'layout') layout(event);
    if (event.phase === 'reload') {
      const detail = details[event.actor];
      const recovery = detail.classList.contains('healing') ? detail.textContent + ' · ' : '';
      detail.className = 'reload';
      detail.textContent = recovery + tr('换弹中');
    }
    if (event.type === 'idle' && details[event.actor].classList.contains('reload')) {
      details[event.actor].className = '';
      details[event.actor].textContent = styles[event.actor];
    }
    if(event.type==='begin'){
      status.textContent=tr('对战中');
      details.forEach((detail, index) => { detail.textContent = styles[index]; });
    }
    if(event.type==='hit'){
      updateHealth(event, effects);
      status.textContent = tr(`第 ${event.turn} 击`);
      const hit = details[event.target];
      hit.className = event.critical ? 'critical' : '';
      const label = event.critical ? '暴击' : labels[event.outcome];
      hit.textContent = [label && tr(label), event.damage && '−' + event.damage,
        event.absorbed && tr('护盾') + ' −' + event.absorbed].filter(Boolean).join(' ');
      details[event.actor].textContent = styles[event.actor];
      details[event.actor].className = '';
    }
    if (event.type === 'heal') {
      updateHealth(event, effects);
      details[event.target].className = 'healing';
      details[event.target].textContent = tr('治疗') + ' +' + event.amount;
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
