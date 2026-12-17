import {BUILD,W,H,DT,waves,buildables,spec,create,step,issue,view,at,radius,checkBuild,products,planFormation} from './sim.mjs';
import * as art from './render.mjs';
import {ControlGroups,digitAction} from './control_groups.mjs';
const $=s=>document.querySelector(s), terminal=$('#menu'), world=$('#world');
const names=['Ash Covenant','Sky Syndicate'];
let side=0, sim, v, selected=new Set(), placing='', running=false, peer, poll=0, timer=0, uiKey='', startPoint=null, drag=null, msgTime=0, desired=null;
const keys=new Set();
let groups=new ControlGroups(),groupMode='recall',groupStripKey='';
const demo=document.documentElement.dataset.playtest==='solo';
let explicitServer=false,apiBase=location.origin;
try{
 const server=new URL(location.href).searchParams.get('server');
 const base=new URL(server||location.origin);
 if(base.protocol==='https:'||['127.0.0.1','localhost'].includes(base.hostname)){apiBase=base.origin;explicitServer=!!server;}
}catch{}
const storageKey='fad/'+BUILD+'/'+apiBase;
function show(s){$('#message').textContent=s;clearTimeout(msgTime);msgTime=setTimeout(()=>$('#message').textContent='',3350)}
function panel(s){$('#menuStatus').textContent=s}
function openMenu(){cancelFormation();if(!terminal.open)terminal.showModal();$('#closeMenu').hidden=!v||Boolean(v.result)}
function closeMenu(){if(v&&!v.result)terminal.close()}
function choose(s){side=s;$('#ash').classList.toggle('selected',s===0);$('#sky').classList.toggle('selected',s===1);$('#ash').setAttribute('aria-pressed',String(s===0));$('#sky').setAttribute('aria-pressed',String(s===1))}
function unitName(type,team){return type==='air'?(v.factions[team]===0?'Zeppelin':'Propeller Fighter'):spec[type].label}
function focused(){return v?.entities.filter(e=>selected.has(e.id))||[]}
function pick(ids){cancelFormation();selected=new Set(ids);placing='';world.classList.remove('placing');uiKey=''}
function changePlacement(type){placing=placing===type?'':type;world.classList.toggle('placing',!!placing);uiKey=''}
function init(s){
 v=s;running=true;$('#closeMenu').hidden=false;
 groups=new ControlGroups(peer?.groups);groupMode='recall';groupStripKey='';$('#controlGroups').hidden=false;
 const e=v.entities.find(e=>e.team===v.team&&e.type==='commander');pick(e?[e.id]:[]);
 art.reset(v);refresh();if(terminal.open)terminal.close()
}
function solo(){
 clearTimeout(poll);peer=null;localStorage.removeItem(storageKey);
 sim=create({mode:'invasion',faction:side,seed:crypto.getRandomValues(new Uint32Array(1))[0]});init(view(sim,0))
}
async function request(path,data,token){
 const opts={method:data?'POST':'GET',headers:{},signal:AbortSignal.timeout(4500)};
 if(data){opts.body=JSON.stringify(data);opts.headers['Content-Type']='application/json'}
 if(token)opts.headers.Authorization='Bearer '+token;
 const r=await fetch(apiBase+'/api/'+path,opts);const answer=await r.json().catch(()=>({error:'No FAD multiplayer server at this address.'}));
 if(!r.ok)throw Object.assign(Error(answer.error||'The server did not respond.'),{status:r.status});return answer
}
function keep(p){localStorage.setItem(storageKey,JSON.stringify(p))}
async function online(action){
 const room=$('#room').value.trim().toUpperCase();
 try{
  $('#host').disabled=$('#join').disabled=true;panel('Connecting to the multiplayer server…');
  const p=await request(action,{room,faction:side,build:BUILD});
  clearTimeout(poll);peer={...p,seq:0,outbox:[]};keep(peer);running=false;sim=null;v=null;uiKey='';await listen(peer)
 }catch(e){panel(e.message)}finally{$('#host').disabled=$('#join').disabled=false}
}
async function listen(p){
 if(peer!==p)return;
 try{
  const a=await request('state/'+p.room,null,p.token);
  if(peer!==p)return;
  if(a.waiting){panel('Room '+p.room+' · Share the code with player two.');$('#room').value=p.room}
  else{
   if(!v)init(a.view);
   else v=a.view;
  }
  if(p.outbox.length){
   const f=p.outbox[0]; const ack=await request('cmd/'+p.room,f,p.token);
   if(peer!==p)return;
   p.outbox.shift();p.seq=ack.seq;keep(p);
   if(ack.msg)show(ack.msg)
  }
  if(peer===p)poll=setTimeout(()=>listen(p),140);
 }catch(e){
  if(peer!==p)return;
  const message=e.status===401||e.status===404?'This room is no longer available.':'Connection lost. Reconnecting…';
  if(v)show(message);else panel(message);
  if(e.status===401||e.status===404){localStorage.removeItem(storageKey);peer=null;openMenu()}
  else poll=setTimeout(()=>listen(p),950);
 }
}
function command(cmd){
 if(!v||v.result)return;
 if(sim){const ack=issue(sim,0,cmd);v=view(sim,0);refresh();if(ack.msg)show(ack.msg);return ack.ok}
 if(peer&&peer.outbox.length<10){peer.outbox.push({seq:peer.seq+peer.outbox.length+1,cmd});keep(peer);return true}
 return false
}
function button(label,sub,fn,active=false){
 const el=document.createElement('button');el.classList.toggle('selected',active);el.textContent=label;
 if(sub){const s=document.createElement('small');s.textContent=sub;el.append(s)}
 el.onclick=fn;$('#orders').append(el);
}
const groupStrip=$('#controlGroups'),groupSlots=$('#groupSlots');
for(const n of [1,2,3,4,5,6,7,8,9,0]){
 const b=document.createElement('button');b.type='button';b.dataset.group=n;
 b.addEventListener('click',e=>groupOrder(e.ctrlKey?'add':e.altKey?'auto':groupMode,n));
 groupSlots.append(b);
}
$('#groupAdd').onclick=()=>toggleGroupMode('add');
$('#groupAuto').onclick=()=>toggleGroupMode('auto');
function toggleGroupMode(mode){
 if(!v||v.result||terminal.open)return;
 groupMode=groupMode===mode?'recall':mode;groupRefresh();
}
function saveGroups(){
 if(!peer)return;
 peer.groups=groups.serialize();
 try{keep(peer)}catch{}
}
function groupRefresh(){
 if(!v)return;
 if(groups.sync(v.entities.filter(e=>e.team===v.team)))saveGroups();
 const live=groups.live,hadSelection=selected.size>0;
 for(const id of selected)if(!live.has(id))selected.delete(id);
 if(hadSelection&&!selected.size)pick([]);
 const key=groupMode+'|'+[...groupSlots.children].map(b=>{
  const n=Number(b.dataset.group);return groups.ids(n).length+':'+groups.types(n).join(',');
 }).join('|');
 if(key===groupStripKey)return;
 groupStripKey=key;
 for(const b of groupSlots.children){
  const n=Number(b.dataset.group),count=groups.ids(n).length, auto=groups.types(n);
  const title='Group '+n+' · '+count+(count===1?' unit':' units')+(auto.length?' · Auto: '+auto.map(t=>spec[t]?.label||t).join(', '):'');
  b.textContent=n+(count?'·'+count:'')+(auto.length?'*':'');
  b.setAttribute('aria-label',title);b.title=title;b.classList.toggle('filled',count>0||auto.length>0);
 }
 for(const [id,mode] of [['groupAdd','add'],['groupAuto','auto']]){
  const b=$('#'+id);b.classList.toggle('selected',groupMode===mode);b.setAttribute('aria-pressed',String(groupMode===mode));
 }
}
function groupOrder(mode,n){
 if(!v||v.result||terminal.open)return;
 groupRefresh();
 if(mode==='recall'){
  const ids=groups.ids(n);
  if(ids.length)pick(ids);else show('Group '+n+' is empty.');
 }else if(mode==='add'){
  if(!selected.size){show('Select units to add to group '+n+'.');return}
  const k=groups.add(n,selected);
  if(k)saveGroups();
  show(k?k+(k===1?' unit added':' units added')+' to group '+n+'.':'Those units are already in group '+n+'.');
 }else if(mode==='auto'){
  const es=focused(),e=es[0];
  if(es.length!==1||!spec[e.type].speed||e.type==='commander'||e.progress!==1){
   show('Select one produced unit to set Auto.');return
  }
  const {enabled,type}=groups.auto(n,e.id);saveGroups();
  show('Group '+n+(enabled?' will collect new ':' no longer auto-collects ')+unitName(type,e.team)+'.');
 }
 groupMode='recall';groupRefresh();
}
function refresh(){
 if(!v)return;
 groupRefresh();
 const b=v.bank;
 $('#metal').textContent=Math.floor(b.metal);$('#energy').textContent=Math.floor(b.energy);
 $('#mrate').textContent='+'+b.incomeM+' / −'+b.spentM.toFixed(1)+' per s';
 $('#erate').textContent='+'+b.incomeE+' / −'+b.spentE.toFixed(1)+' per s';
 $('#mapSeed').textContent='SEED '+v.map.seed;
 const hostile=v.entities.filter(e=>e.team!==v.team).length;
 $('#objective').textContent=v.map.mode==='duel'?'Duel · Room '+(peer?.room||''):'Invasion · Wave '+v.wave+' / '+waves;
 $('#statusLine').textContent=v.result?v.result.reason:v.map.mode==='duel'?'Destroy the enemy commander.':(v.wave<waves?'Next wave in '+Math.max(0,Math.ceil(v.nextWave-v.t))+' s':(v.entities.some(e=>e.type==='queen')?'Final wave · Swarm Queen':'Final wave'))+' · '+hostile+(hostile===1?' enemy in sight':' enemies in sight');
 const es=focused(),e=es[0], row=e&&spec[e.type];
 const key=[es.map(e=>e.id).join('/'),placing,row?.label,e?.progress===1,e?.queue?.length,v.result?.reason].join('|');
 $('#unitTitle').textContent=es.length>1?es.length+' units':(e?unitName(e.type,e.team):'No unit selected');
 $('#unitInfo').textContent=e?names[v.factions[v.team]]+' · '+(e.progress<1?'Building: '+Math.floor(e.progress*100)+' %':e.queue?.length?'Queue: '+e.queue.length+' · '+Math.floor(e.queue[0].progress*100)+' %':Math.ceil(e.hp)+' / '+e.max+' HP'):'Select a unit on the map';
 $('#life').style.width=e?100*Math.max(0,e.hp/e.max)+'%':'0';
 if(key!==uiKey){
  uiKey=key;$('#orders').replaceChildren();$('#placement').textContent=placing?'Click to place · Esc to cancel':'';
  if(e&&e.progress<1)button('Cancel Construction','Leaves salvage',()=>command({op:'cancel',ids:[e.id]}));
  else if(es.length===1&&row.factory){
   for(const type of products(e.type)){
    const u=spec[type];
    button('Queue '+unitName(type,e.team),u.m+' M · '+u.e+' E',()=>command({op:'queue',ids:[e.id],type}));
   }
   if(e.queue.length)button('Remove Last','Production queue',()=>command({op:'cancel',ids:[e.id]}));
   button('Rally Point','Right-click the map',()=>show('Right-click where new units should rally.'));
  }else if(es.some(e=>spec[e.type].build)){
   for(const type of buildables){
    const row=spec[type];button(row.label,row.m+' M · '+row.e+' E',()=>changePlacement(type),placing===type)
   }
  }else if(es.some(e=>spec[e.type].speed))button('Stop','Clear orders',()=>command({op:'stop',ids:[...selected]}));
 }
 if(v.result&&running){
  running=false;
  panel((v.result.winner===v.team?'Victory':v.result.winner===null?'Draw':'Defeat')+' · '+v.result.reason+' · '+Math.floor(v.t)+' s.');openMenu()
 }
}
function pos(e){return art.coord(e.clientX,e.clientY)}
function occupant(cx,cy,mine=false){
 if(!v)return null;
 return v.entities.find(e=>(!mine||e.team===v.team)&&at(e,cx,cy));
}
function hitUnit(px,py,mine=false){
 if(!v)return null;
 const candidates=v.entities.filter(e=>!mine||e.team===v.team);
 const direct=art.modelHit(px,py,candidates.map(e=>e.id));
 if(direct!==null)return candidates.find(e=>e.id===direct);
 return candidates.map(e=>{
  const [x,y]=art.screen(e.x,e.y,e.type==='air'?1.18:e.type==='commander'?.62:radius(e.type)?1.21:.26);return [Math.hypot(x-px,y-py),e]
 }).sort((a,b)=>a[0]-b[0]).find(([d])=>d<22)?.[1];
}
function mark(e,add){
 const next=add?new Set(selected):new Set();
 if(e?.team===v.team)next.add(e.id);
 pick(next)
}
function left(e){
 const [x,y]=pos(e);
 if(placing){
  if(command({op:'build',ids:[...selected],type:placing,x,y,shift:e.shiftKey})&&!e.shiftKey)changePlacement(placing);
  return
 }
 const a=hitUnit(e.clientX,e.clientY,true)||occupant(x,y,true);mark(a,e.shiftKey)
}
function right(e){
 const [x,y]=pos(e);
 if(placing){changePlacement(placing);return}
 const a=hitUnit(e.clientX,e.clientY)||occupant(x,y)||v?.rocks.find(r=>r.x===x&&r.y===y)||v?.wrecks.find(r=>r.x===x&&r.y===y);
 if(a&&a.team!==v.team){command({op:'target',ids:[...selected],target:a.id,x:Math.round(a.x),y:Math.round(a.y),shift:e.shiftKey});return}
 const es=focused();
 if(!occupant(x,y)&&v.vis[y*W+x]&&v.map.deposits.some(([a,b])=>a===x&&b===y)&&
    es.some(u=>u.progress===1&&spec[u.type].build)&&!es.some(u=>spec[u.type].factory)){
  command({op:'build',ids:[...selected],type:'mine',x,y,shift:e.shiftKey});return
 }
 command({op:'move',ids:[...selected],x,y,shift:e.shiftKey})
}
const svgNS='http://www.w3.org/2000/svg';
function createFormationOverlay(){
 const e=document.createElementNS(svgNS,'svg');e.id='formation-preview';
 e.setAttribute('aria-hidden','true');
 Object.assign(e.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',overflow:'hidden'});
 world.append(e);return e;
}
let formation=null, formationOverlay;
function formationMobiles(){
 return focused().filter(e=>e.team===v.team&&e.hp>0&&e.progress===1&&spec[e.type].speed);
}
function cancelFormation(){
 if(!formation)return;
 formation=null;
 formationOverlay?.replaceChildren();
 if(formationOverlay)formationOverlay.dataset.slots='0';
}
function formationEnd(e){
 const [x,y]=pos(e);
 return [Math.max(0,Math.min(W-1,x)),Math.max(0,Math.min(H-1,y))];
}
function paintFormation(){
 if(!formation?.dragged||!v||terminal.open)return;
 const t=formation;
 const ids=formationMobiles().map(e=>e.id);
 const known={map:{...v.map,rocks:v.rocks.map(q=>({...q,hp:q.hp??1}))},entities:v.entities};
 const to=formationEnd(t.last);
 const slots=planFormation(known,v.team,ids,t.from,to,t.last.shiftKey);
 formationOverlay??=createFormationOverlay();
 const svg=formationOverlay;
 svg.dataset.slots=String(slots.length);
 svg.replaceChildren();
 const color=slots.length?'#94efd4':'#ffb18e';
 function shape(tag,attrs){
  const e=document.createElementNS(svgNS,tag);
  for(const [name,value] of Object.entries(attrs))e.setAttribute(name,String(value));
  svg.append(e);
 }
 const [ax,ay]=art.screen(...t.from,.08),[bx,by]=art.screen(...to,.08);
 shape('line',{x1:ax,y1:ay,x2:bx,y2:by,stroke:color,'stroke-width':2,'stroke-dasharray':'5 5',opacity:.8});
 for(const s of slots){
  const [cx,cy]=art.screen(s.x,s.y,.12);
  shape('circle',{cx,cy,r:8,fill:'#152120',stroke:color,'stroke-width':2});
  shape('circle',{cx,cy,r:2.7,fill:color});
 }
}
function updateFormation(e){
 formation.last=e;
 formation.dragged ||= Math.hypot(e.clientX-formation.first.clientX,e.clientY-formation.first.clientY)>=8;
}
world.addEventListener('contextmenu',e=>e.preventDefault());
world.addEventListener('pointerdown',e=>{
 if(!v||terminal.open)return;
 world.focus({preventScroll:true}); const [x,y]=pos(e);desired={x,y};
 if(e.button===2){
  if(!placing&&e.pointerType==='mouse'&&formationMobiles().length>1&&x>=0&&x<W&&y>=0&&y<H){
   formation={id:e.pointerId,from:[x,y],first:e,last:e,dragged:false};
   world.setPointerCapture(e.pointerId);
  }else right(e);
  return;
 }
 if(e.button!==0)return;
 startPoint={x:e.clientX,y:e.clientY,id:e.pointerId};
 world.setPointerCapture(e.pointerId)
});
world.addEventListener('pointermove',e=>{
 const [x,y]=pos(e);desired={x,y};
 if(formation?.id===e.pointerId){updateFormation(e);return}
 if(!startPoint||placing||Math.hypot(e.clientX-startPoint.x,e.clientY-startPoint.y)<7)return;
 if(!drag){drag=document.createElement('div');drag.id='drag';document.body.append(drag)}
 const x0=Math.min(e.clientX,startPoint.x),y0=Math.min(e.clientY,startPoint.y);
 Object.assign(drag.style,{left:x0+'px',top:y0+'px',width:Math.abs(e.clientX-startPoint.x)+'px',height:Math.abs(e.clientY-startPoint.y)+'px'});
});
world.addEventListener('pointerup',e=>{
 if(formation?.id===e.pointerId){
  updateFormation(e);
  const {first,from,dragged}=formation;
  const to=formationEnd(e);
  cancelFormation();
  if(!v||terminal.open)return;
  if(!dragged||from[0]===to[0]&&from[1]===to[1])right(first);
  else command({op:'formation',ids:formationMobiles().map(u=>u.id),from,to,shift:e.shiftKey});
  return;
 }
 if(!startPoint||!v)return;
 if(drag){
  const r=drag.getBoundingClientRect();const ids=e.shiftKey?[...selected]:[];
  for(const u of v.entities.filter(e=>e.team===v.team&&spec[e.type].speed)){
   const [x,y]=art.screen(u.x,u.y,u.type==='air'?1.12:.22);
   if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)ids.push(u.id)
  }pick(ids);drag.remove();drag=null;
 }else if(e.pointerType==='touch'&&selected.size&&!placing&&!hitUnit(e.clientX,e.clientY,true))right(e);
 else left(e);
 startPoint=null
});
world.addEventListener('pointercancel',()=>{cancelFormation();startPoint=null;drag?.remove();drag=null});
world.addEventListener('lostpointercapture',e=>{if(formation?.id===e.pointerId)cancelFormation()});
window.addEventListener('blur',cancelFormation);
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&formation){cancelFormation();e.preventDefault();e.stopImmediatePropagation()}
},true);
world.addEventListener('wheel',e=>{e.preventDefault();art.magnify(Math.sign(e.deltaY)*1.45)},{passive:false});
$('#minimap').onclick=e=>{const r=e.target.getBoundingClientRect();art.focus((e.clientX-r.left)/r.width*W-.5,(e.clientY-r.top)/r.height*H-.5)};
window.addEventListener('keydown',e=>{
 if(terminal.open||!v||e.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
 const action=digitAction(e);
 if(action){e.preventDefault();if(!e.repeat)groupOrder(action.mode,action.slot);return}
 if(e.ctrlKey||e.altKey||e.metaKey)return;
 const k=e.key.toLowerCase();if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)){e.preventDefault();keys.add(k)}
 if(k==='c'){const a=v.entities.find(e=>e.team===v.team&&e.type==='commander');if(a){pick([a.id]);art.focus(a.x,a.y)}}
 if(k==='escape'){if(groupMode!=='recall'){groupMode='recall';groupRefresh()}else if(placing)changePlacement(placing);else openMenu()}
 if(k===' '&&!peer)openMenu()
});
window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
window.addEventListener('blur',()=>keys.clear());
terminal.addEventListener('cancel',e=>{e.preventDefault();closeMenu()});
$('#menuToggle').onclick=openMenu;$('#closeMenu').onclick=closeMenu;$('#solo').onclick=solo;
$('#ash').onclick=()=>choose(0);$('#sky').onclick=()=>choose(1);
$('#host').onclick=()=>online('host');$('#join').onclick=()=>online('join');
function preview(){
 if(!placing||!desired)return null;
 const {x,y}=desired;if(x<0||y<0||x>=W||y>=H)return null;
 const site={map:{...v.map,rocks:v.rocks},vis:{[v.team]:v.vis},entities:v.entities};
 return {x,y,r:radius(placing),valid:!checkBuild(site,v.team,placing,x,y)}
}
function loop(ms){
 requestAnimationFrame(loop);
 if(!v)return;
 const delta=Math.min(.09,(ms-(timer||ms))/1000);timer=ms;
 const speed=delta*8;
 let a=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));
 let b=Number(keys.has('s')||keys.has('arrowdown'))-Number(keys.has('w')||keys.has('arrowup'));
 if(a||b)art.pan((a+b)*speed,(b-a)*speed);
 if(sim&&running&&!terminal.open){
  carry+=delta;
  while(carry>=DT){step(sim,DT);carry-=DT}
  v=view(sim,0)
 }
 if(ms-lastUi>82){refresh();art.update(v,selected,preview());art.mapDraw();paintFormation();lastUi=ms}
 art.draw(v.fx,delta)
}
let carry=0,lastUi=0;
openMenu();choose(0);
if(demo&&!explicitServer){$('#network').hidden=true;panel('Solo web playtest · Four waves · Two factions');}
for(const id of ['#solo','#host','#join'])$(id).disabled=true;
try{
 await art.assets;
 for(const id of ['#solo','#host','#join'])$(id).disabled=false;
 try{const p=JSON.parse(localStorage.getItem(storageKey));if((!demo||explicitServer)&&p?.token&&p.room&&Array.isArray(p.outbox)){peer=p;listen(p)}}catch{}
 requestAnimationFrame(loop);
}catch(e){panel('Could not load the Blender models: '+e.message)}
