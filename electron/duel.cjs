const {BrowserWindow,screen}=require('electron');
const {blockedModels}=require('../assets/duel-exclusions.json');
const { duelClips, planDuel } = require('../scripts/duel-rules.js');

class DesktopDuel {
  constructor(scene){this.scene=scene;this.session=null;this.error='';}
  owns(event){const win=this.session?.win;return win&&!win.isDestroyed()&&event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame&&event.senderFrame?.url==='pet://app/duel.html';}
  occupied(id){return this.session?.actors.some(a=>a.id===id);}
  snapshot(){
    if (!this.session) return { active: false, error: this.error, last: this.last };
    const { ready, actors, result } = this.session;
    return { active: true, phase: result ? 'result' : ready ? 'playing' : 'loading',
      actorIds: actors.map(a => a.id), styles: actors.map(a => a.style), support:this.session.plan.support,
      levels: actors.map(a => a.level), last: result };
  }
  state(){
    const { uiLocale, effectsEnabled, measureFrames, characters } = this.scene.host.state();
    const { actors, plan } = this.session;
    return { uiLocale, effectsEnabled, measureFrames, duelActors: actors, plan,
      characters: characters.filter(c => actors.some(a => a.characterId === c.id)) };
  }
  start(ids, styles = [], support = false){
    const s=this.scene,host=s.host;
    if(this.session||!Array.isArray(ids)||ids.length!==2||new Set(ids).size!==2)return {ok:false,message:'请选择两位不同的桌面学生'};
    const actors=ids.map(id=>s.actor(id));
    if(host.hidden()||host.suspended()||s.settings().paused)return {ok:false,message:'请先显示学生并恢复动画'};
    if(actors.some(a=>!a?.ready||!a.geometry||a.drag||s.occupied(a.id)||host.busy(a.id)||a.world.reaction))return {ok:false,message:'请等待学生准备好，或先离开家具'};
    if(actors.some(a=>blockedModels[a.characterId]))return {ok:false,message:'武器模型待修复，暂不可对战'};
    const models = actors.map(actor => host.characters.find(c => c.id === actor.characterId));
    if (models.some(model => {
      const clips = duelClips(model?.animations);
      return !clips.attack || !clips.idle;
    })) return { ok: false, message: '这位学生暂缺可用的战斗动作' };
    if (models[0].studentId === models[1].studentId) return { ok: false, message: '请选择两位不同的桌面学生' };
    const fighters = actors.map((actor, index) => ({
      id: actor.id, characterId: actor.characterId,
      style: Array.isArray(styles) && styles[index] === 'burst' ? 'burst' : 'steady',
      level: host.care().activity(actor.characterId).level
    }));
    this.error='';
    this.last = null;
    const area=screen.getDisplayMatching(actors[0].win.getBounds()).workArea;
    const width=Math.round(Math.min(1000,area.width)),height=Math.round(Math.min(520,area.height));
    const win=new BrowserWindow({x:Math.round(area.x+(area.width-width)/2),y:Math.round(area.y+area.height-height),width,height,
      title:'BA · Sparring',transparent:true,backgroundColor:'#00000000',frame:false,hasShadow:false,resizable:false,maximizable:false,fullscreenable:false,skipTaskbar:true,show:false,
      alwaysOnTop:s.settings().alwaysOnTop,webPreferences:host.preferences()});
    this.session={win,actors:fighters,plan:planDuel(fighters, Math.random, support === true),ready:false,uiLocale:s.settings().uiLocale,size:s.settings().size};
    host.secureWindow(win);win.setAlwaysOnTop(s.settings().alwaysOnTop,host.platform.topLevel);
    if(host.platform.mac)win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
    win.on('closed',()=>{if(this.session?.win===win)this.stop();});
    const failed=()=>{if(this.session?.win===win)this.stop('对战加载失败，学生已返回桌面');};
    win.webContents.on('render-process-gone',failed);
    win.webContents.on('did-fail-load',(_e,code)=>{if(code!==-3)failed();});
    this.timer=setTimeout(()=>this.stop('对战超时，学生已返回桌面'),90000);
    win.loadURL('pet://app/duel.html').catch(failed);
    host.publish();return {ok:true};
  }
  ready(){
    if(!this.session||this.session.ready)return;
    this.session.ready=true;
    this.session.started = performance.now();
    for(const entry of this.session.actors){const a=this.scene.actor(entry.id);if(a){this.scene.send(a,'pet:action','suspend');a.win.hide();}}
    this.session.win.showInactive();this.scene.host.publish();
  }
  settle(){
    const active = this.session;
    if (!active?.ready || active.result) return { ok: false };
    const { turns, winner } = active.plan;
    // Lower bound from the opening, attack clips and pauses in duelSequence.
    // The renderer may only signal completion, never choose wins or rewards.
    if (performance.now() - active.started < 1500 + turns.length * 400 + (turns.length - 1) * 400) return { ok: false };
    this.sync();
    if (this.session !== active) return { ok: false };
    const ids = active.actors.map(actor => actor.characterId);
    const saved = this.scene.host.care().recordDuel(ids, winner);
    if (!saved.ok) return saved;
    active.result = this.last = { ids, winner, gains: saved.gains, hits: turns.length };
    this.scene.host.saveCare();
    this.scene.host.publish();
    return { ok: true, ...active.result };
  }
  sync(){
    const active=this.session;if(!active)return;
    const s=this.scene;
    if(s.closed||s.host.hidden()||s.host.suspended()||s.settings().paused||active.uiLocale!==s.settings().uiLocale||active.size!==s.settings().size||active.actors.some(a=>s.actor(a.id)?.characterId!==a.characterId)){this.stop();return;}
    active.win.setAlwaysOnTop(s.settings().alwaysOnTop,s.host.platform.topLevel);
  }
  stop(error=''){
    const active=this.session;if(!active)return;
    this.session=null;this.error=error;clearTimeout(this.timer);
    if(!active.win.isDestroyed())active.win.destroy();
    for(const entry of active.actors){const a=this.scene.actor(entry.id);if(!a||a.win.isDestroyed())continue;
      a.world.interact(3);this.scene.send(a,'pet:action','recover');
      if(!this.scene.closed&&!this.scene.host.hidden()&&!this.scene.host.suspended()){
        this.scene.send(a,'pet:action','resume');if(a.ready)a.win.showInactive();
      }
    }
    if(!this.scene.closed)this.scene.host.publish();
  }
  invoke(channel,action){
    if(channel==='pet:state')return this.state();
    if(channel==='pet:scene'){
      if(action==='duel-ready'){this.ready();return {ok:true};}
      if(action==='duel-result')return this.settle();
      if(action==='duel-stop'){this.stop();return {ok:true};}
      if(action==='duel-error'){this.stop('对战加载失败，学生已返回桌面');return {ok:true};}
    }
    return {ok:false};
  }
}
module.exports={DesktopDuel};
