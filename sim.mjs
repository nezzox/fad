export const W=26,H=22, DT=.1, BUILD='0.1.5', waves=4;
const d2=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cell=(x,y)=>y*W+x;
const inside=(x,y)=>Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<W&&y<H;
export const radius=type=>spec[type]?.factory?1:0;
export const at=(a,x,y)=>Math.abs(Math.round(a.x)-x)<=radius(a.type)&&Math.abs(Math.round(a.y)-y)<=radius(a.type);
function tiles(x,y,r){
 const cells=[];
 for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++)cells.push([x+dx,y+dz]);
 return cells;
}
function edge(x,y,r){
 const cells=[];
 for(let d=0;d<=r;d++)for(const q of d?[d,-d]:[0])cells.push([x+r+1,y+q],[x+q,y+r+1],[x-r-1,y+q],[x+q,y-r-1]);
 return cells;
}
function range(a,b){
 const r=radius(b.type);
 return r?Math.hypot(Math.max(0,Math.abs(a.x-b.x)-r),Math.max(0,Math.abs(a.y-b.y)-r)):d2(a,b);
}
const owned=(s,team)=>s.entities.filter(e=>e.team===team);
const get=(s,id)=>s.entities.find(e=>e.id===id);
export const spec={
 commander:{label:'Commander',hp:370,speed:1.75,range:3.3,hit:23,build:true},
 builder:{label:'Foundry Builder',hp:116,speed:1.83,m:42,e:36,sec:6.4,build:true},
 core:{label:'Core Hub',hp:600},
 power:{label:'Power Plant',hp:175,m:0,e:34,sec:5,outE:8},
 mine:{label:'Metal Extractor',hp:150,m:32,e:45,sec:7,outM:4},
 mecworks:{label:'Mec Factory',hp:270,m:72,e:75,sec:10,factory:'mec'},
 vehicleworks:{label:'Vehicle Factory',hp:265,m:70,e:70,sec:10,factory:'vehicle'},
 airworks:{label:'Air Factory',hp:240,m:84,e:86,sec:11,factory:'air'},
 turret:{label:'Defense Turret',hp:200,m:40,e:48,sec:7,range:5,hit:22},
 mec:{label:'Mec',hp:125,m:28,e:28,sec:5,speed:1.9,range:3.8,hit:19},
 vehicle:{label:'Tracked Vehicle',hp:94,m:24,e:26,sec:5,speed:2.6,range:3.4,hit:14},
 air:{label:'Aircraft',hp:100,m:43,e:52,sec:7,speed:2.8,range:3.6,hit:16,fly:true},
 crawler:{label:'Swarm Crawler',hp:54,speed:1.9,range:.85,hit:12},
 brute:{label:'Swarm Brute',hp:118,speed:1.42,range:1,hit:24},
 queen:{label:'Swarm Queen',hp:420,speed:1.09,range:1.55,hit:34}
};
export const products=type=>spec[type]?.factory?(type==='mecworks'?['mec','builder']:[spec[type].factory]):[];
export const buildables=['mine','power','mecworks','vehicleworks','airworks','turret'];
export function rng(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296}}
export function grid(seed,mode){
 const r=rng(seed), water=[],rocks=[],bridges=new Set([4+Math.floor(r()*2),10+Math.floor(r()*2),16+Math.floor(r()*2)]);
 for(let y=0;y<H;y++)if(!bridges.has(y))water.push(cell(12,y),cell(13,y));
 const startY=9+Math.floor(r()*4);
 const deposits=[[4,startY-3],[21,startY-3],[7,startY+3],[18,startY+3],[10,5],[15,5],[10,17],[15,17],[3,17],[22,17]];
 for(let y=1;y<H-1;y++)for(let x=2;x<12;x++){
  if(r()>.105||Math.abs(y-startY)<=1||[...bridges].some(a=>Math.abs(a-y)<=1)||
    (x<=9&&Math.abs(y-startY)<4)||deposits.some(([a,b])=>a===x&&b===y))continue;
  for(const a of [x,W-1-x])rocks.push({id:'R'+cell(a,y),x:a,y,hp:72});
 }
 return {seed,mode,water,rocks,deposits,startY,bridges:[...bridges]};
}
function spawn(s,type,team,x,y,extra={}){
 const row=spec[type], fac=s.factions[team];
 let hp=type==='air'?(fac===0?137:78):row.hp;
 const e={id:s.next++,type,team,x,y,hp,max:hp,progress:1,orders:[],queue:[],cool:0,...extra};s.entities.push(e);return e;
}
export function create({seed=Date.now()>>>0,mode='invasion',faction=0}={}){
 const map=grid(seed,mode); const side=faction===1?1:0;
 const s={map,mode,factions:[side,1-side],entities:[],bank:[0,1].map(()=>({metal:145,energy:160,incomeM:1,incomeE:3,spentM:0,spentE:0})),next:1,
  t:0,wave:0,nextWave:36,result:null,fx:[],wrecks:[],seen:[new Array(W*H).fill(false),new Array(W*H).fill(false)],vis:[],known:[map.rocks.map(r=>r.id),map.rocks.map(r=>r.id)]};
 spawn(s,'commander',0,4,map.startY);
 if(mode==='duel')spawn(s,'commander',1,W-5,map.startY);
 else spawn(s,'core',0,3,map.startY+1);
 updateSight(s);return s;
}
function blocks(s,ignore=0){
 const bad=new Set(s.map.water);
 for(const r of s.map.rocks)if(r.hp>0)bad.add(cell(r.x,r.y));
 for(const b of s.entities)if(b.id!==ignore&&b.hp>0&&!spec[b.type].speed)for(const [x,y] of tiles(b.x,b.y,radius(b.type)))bad.add(cell(x,y));
 return bad;
}
const nbr=[[1,0],[0,1],[-1,0],[0,-1]];
function searchRoute(start,bad,end=-1){
 const prev=new Int16Array(W*H).fill(-1);prev[start]=start;
 const q=[start];for(let i=0;i<q.length;i++){
  const p=q[i],x=p%W,y=Math.floor(p/W); if(p===end)break;
  for(const [a,b] of nbr){let n=cell(x+a,y+b);if(inside(x+a,y+b)&&prev[n]===-1&&!bad.has(n)){prev[n]=p;q.push(n)}}
 }
 return prev;
}
function unroll(prev,start,end){
 if(prev[end]===-1)return [];
 const out=[];for(let p=end;p!==start;p=prev[p])out.unshift([p%W,Math.floor(p/W)]);return out;
}
function route(start,end,bad){return unroll(searchRoute(start,bad,end),start,end)}
export function path(s,x,y,gx,gy,ignore=0){
 return inside(x,y)&&inside(gx,gy)?route(cell(x,y),cell(gx,gy),blocks(s,ignore)):[];
}
function travel(s,e,x,y,near=false,r=0){
 const sx=Math.round(e.x),sy=Math.round(e.y);
 if(spec[e.type].fly)return [[x,y]];
 const bad=blocks(s,e.id);
 if(near&&r)for(const [a,b] of tiles(x,y,r))bad.add(cell(a,b));
 const options=near?edge(x,y,r).filter(([a,b])=>inside(a,b)&&!bad.has(cell(a,b))):[[x,y]];
 let best=null;
 for(const [a,b] of options){
  if(sx===a&&sy===b)return [[a,b]];
  const q=route(cell(sx,sy),cell(a,b),bad);
  if(q.length&&(!best||q.length<best.length))best=q;
 }
 return best;
}
function formationAnchor(e,shift){
 const p=shift&&e.orders?.at(-1)?.p?.at(-1);
 return p&&inside(...p)?p:[Math.round(e.x),Math.round(e.y)];
}
// Shared by the preview and authoritative order validation. The server supplies
// real terrain/units and never receives or trusts client-selected slots/routes.
export function planFormation(s,team,ids,from,to,shift=false){
 if(!Array.isArray(ids)||ids.length>60||!Array.isArray(from)||from.length!==2||
    !Array.isArray(to)||to.length!==2||!inside(...from)||!inside(...to))return [];
 const length=Math.hypot(to[0]-from[0],to[1]-from[1]);
 if(!length)return [];
 const ux=(to[0]-from[0])/length,uy=(to[1]-from[1])/length;
 const mx=(from[0]+to[0])*.5,my=(from[1]+to[1])*.5;
 const mobiles=owned(s,team).filter(e=>ids.includes(e.id)&&e.hp>0&&e.progress===1&&spec[e.type].speed);
 if(mobiles.length<2)return [];
 const ready=mobiles.filter(e=>!shift||!e.orders||e.orders.length<12).map(e=>({e,start:formationAnchor(e,shift)}));
 const chosen=new Set(ready.map(({e})=>e.id)), reserved=new Set();
 const terrain=blocks(s);
 for(const e of s.entities)if(e.hp>0&&!chosen.has(e.id)&&spec[e.type].speed){
  const x=Math.round(e.x),y=Math.round(e.y);
  if(inside(x,y))reserved.add(cell(x,y));
 }
 // Grow a very short line a little, then spill into ranks for larger groups.
 const span=Math.max(length,Math.min(length+5,ready.length-1));
 const cols=Math.floor(span)+1;
 const ranks=Math.ceil(ready.length/cols);
 ready.sort((a,b)=>a.start[0]*ux+a.start[1]*uy-b.start[0]*ux-b.start[1]*uy||a.e.id-b.e.id);
 const requests=ready.map((unit,i)=>{
  const rank=Math.floor(i/cols),col=i%cols,count=Math.min(cols,ready.length-rank*cols);
  const xoff=span*(count>1?col/(count-1)-.5:0), yoff=(rank-(ranks-1)*.5)*1.4;
  return {...unit,i,x:mx+ux*xoff-uy*yoff,y:my+uy*xoff+ux*yoff};
 });
 // Ground units have more constrained routes than air. Reserve their legal
 // slots first, but return the final preview in original drag order.
 requests.sort((a,b)=>Number(!!spec[a.e.type].fly)-Number(!!spec[b.e.type].fly)||a.i-b.i);
 const result=[];
 for(const a of requests){
  if(!inside(...a.start))continue;
  const air=spec[a.e.type].fly, start=cell(...a.start);
  const prev=air?null:searchRoute(start,terrain);
  let min=Infinity, end=-1;
  for(let y=Math.max(0,Math.floor(a.y)-3);y<=Math.min(H-1,Math.ceil(a.y)+3);y++){
   for(let x=Math.max(0,Math.floor(a.x)-3);x<=Math.min(W-1,Math.ceil(a.x)+3);x++){
    const c=cell(x,y), dx=x-a.x,dy=y-a.y;
    if(terrain.has(c)||reserved.has(c)||(!air&&prev[c]===-1))continue;
    const cost=dx*dx+dy*dy+.3*(dx*uy-dy*ux)**2;
    if(cost<min){min=cost;end=c}
   }
  }
  if(end<0)continue;
  const x=end%W,y=Math.floor(end/W);
  reserved.add(end);
  result.push({id:a.e.id,x,y,p:air||end===start?[[x,y]]:unroll(prev,start,end),i:a.i});
 }
 return result.sort((a,b)=>a.i-b.i).map(({i,...a})=>a);
}
function explored(s,team,x,y){return !!s.vis[team]?.[cell(Math.round(x),Math.round(y))]}
export function checkBuild(s,team,type,x,y){
 if(!buildables.includes(type)||!inside(x,y))return 'Invalid build site.';
 const r=radius(type), site=tiles(x,y,r), bad=blocks(s);
 if(site.some(([a,b])=>!inside(a,b)))return 'The entire footprint must fit on the map.';
 if(site.some(([a,b])=>!explored(s,team,a,b)))return 'The build site must be in sight.';
 if(site.some(([a,b])=>bad.has(cell(a,b))||s.entities.some(e=>at(e,a,b))))return 'This build site is blocked.';
 const metal=site.some(([x,y])=>s.map.deposits.some(([a,b])=>x===a&&y===b));
 if(metal!==(type==='mine'))return metal?'Reserved for a Metal Extractor.':'Choose a marked metal deposit.';
 if(r&&!edge(x,y,r).some(([a,b])=>inside(a,b)&&!bad.has(cell(a,b))))return 'The factory needs a clear exit.';
 return '';
}
const good=(msg='')=>({ok:true,msg});const no=(msg)=>({ok:false,msg});
function cancelBuild(s,b){
 if(b.progress>0)s.wrecks.push({id:'W'+s.next++,x:b.x,y:b.y,metal:Math.floor(spec[b.type].m*b.progress*.55)});
 s.entities=s.entities.filter(e=>e.id!==b.id);
}
export function issue(s,team,c){
 if(s.result)return no('The match is over.');
 if(!c||!Array.isArray(c.ids)||c.ids.length>60||!s.bank[team])return no('Invalid order.');
 let list=owned(s,team).filter(e=>c.ids.includes(e.id)&&e.hp>0);
 if(!list.length)return no('Select one of your units.');
 const {op,type,x,y}=c;
 if(op==='build'){
  const e=list.find(e=>spec[e.type].build&&e.progress===1);if(!e)return no('Select a construction unit.');
  const blocked=checkBuild(s,team,type,x,y);if(blocked)return no(blocked);
  const p=travel(s,e,x,y,true,radius(type));if(!p)return no('The construction unit cannot reach the build site.');
  if(owned(s,team).length>=50)return no('Unit cap reached.');
  const b=spawn(s,type,team,x,y,{progress:0,hp:spec[type].hp*.24});
  if(!c.shift)e.orders=[];
  e.orders.push({kind:'build',id:b.id,x,y,p});return good('Construction ordered.');
 }
 if(op==='queue'){
  const f=list.find(e=>products(e.type).includes(type)&&e.progress===1);
  if(!f||f.queue.length>=8||owned(s,team).length>=50)return no('Wrong factory, production queue full, or unit cap reached.');
  f.queue.push({type,progress:0});return good('Unit queued.');
 }
 if(op==='cancel'){
  const e=list[0];
  if(e.progress<1){cancelBuild(s,e);return good('Construction canceled.')}
  if(!e.queue.length)return no('The production queue is empty.');
  const q=e.queue.pop();s.bank[team].metal=Math.min(500,s.bank[team].metal+spec[q.type].m*q.progress);return good('Removed the last unit from the queue.');
 }
 if(op==='formation'){
  const positions=planFormation(s,team,c.ids,c.from,c.to,c.shift===true);
  if(!positions.length)return no('No formation route. Drag on clear ground with two or more units.');
  for(const {id,x,y,p} of positions){
   const e=get(s,id);
   if(c.shift!==true)e.orders=[];
   e.orders.push({kind:'move',x,y,p});
  }
  return good('Formation ordered for '+positions.length+(positions.length===1?' unit.':' units.'));
 }
 if(op==='rally'||op==='move'||op==='target'){
  if(!inside(x,y))return no('Choose a tile on the map.');
  let count=0;
  for(const e of list){
   if(op==='rally'||spec[e.type].factory){
    if(spec[e.type].factory){e.rally=[x,y];count++}continue;
   }
   if(!spec[e.type].speed)continue;
   const obj=op==='target'&&explored(s,team,x,y)?[...s.entities,...s.map.rocks,...s.wrecks].find(t=>t.id===c.target&&at(t,x,y)&&t.team!==team):null;
   const kind=obj?(obj.metal!==undefined?(spec[e.type].build?'reclaim':'move'):(spec[e.type].hit?'attack':'move')):'move';
   const p=travel(s,e,obj?Math.round(obj.x):x,obj?Math.round(obj.y):y,kind!=='move',radius(obj?.type));
   if(!p&&kind!=='attack')continue;
   if(!c.shift)e.orders=[];
   if(e.orders.length<12){e.orders.push({kind,x,y,id:obj?.id,p});count++}
  }return count?good():no('No route to the target.');
 }
 if(op==='stop'){list.forEach(e=>e.orders=[]);return good()}
 return no('Unknown order.');
}
function walk(s,e,o,dt){
 if(!o.p?.length)return true;
 let [x,y]=o.p[0];
 if(!spec[e.type].fly&&s.entities.some(b=>b.hp>0&&radius(b.type)&&at(b,x,y))){
  const target=get(s,o.id);
  o.p=travel(s,e,o.x,o.y,o.kind!=='move',radius(target?.type));
  if(!o.p?.length)return true;
  [x,y]=o.p[0];
 }
 const len=Math.hypot(x-e.x,y-e.y);
 const v=e.type==='air'?(s.factions[e.team]===0?2.16:3.6):spec[e.type].speed;
 e.heading=Math.atan2(y-e.y,x-e.x);
 if(len<=v*dt){e.x=x;e.y=y;o.p.shift()}else{e.x+=(x-e.x)*v*dt/len;e.y+=(y-e.y)*v*dt/len}
 return !o.p.length;
}
function updateSight(s){
 s.vis=[0,1].map(team=>{
  const v=new Array(W*H).fill(false), known=new Set(s.known[team]);
  for(const e of owned(s,team)){if(e.hp<=0||e.progress<1)continue;const r=e.type==='commander'?7:spec[e.type].fly?7:4;
   const x0=Math.round(e.x),y0=Math.round(e.y);
   for(let y=y0-r;y<=y0+r;y++)for(let x=x0-r;x<=x0+r;x++)if(inside(x,y)&&d2(e,{x,y})<=r){v[cell(x,y)]=true;s.seen[team][cell(x,y)]=true}
  }
  for(const r of s.map.rocks)if(v[cell(r.x,r.y)]){if(r.hp<=0)known.delete(r.id);else known.add(r.id)}
  s.known[team]=[...known];return v;
 });
}
function hit(s,e,t){const row=spec[e.type];t.hp-=row.hit;e.cool=e.type==='commander'?.87:1.08;s.fx.push({id:e.id+'@'+s.t.toFixed(3),a:[e.x,e.y],b:[t.x,t.y],team:e.team,air:e.type==='air',ttl:.3})}
function beginWave(s){
 s.wave++;s.nextWave=s.t+42;
 const r=rng(s.map.seed+s.wave*909);
 for(let i=0;i<2+s.wave*2;i++){
  const side=i%2;const x=21+Math.floor(r()*4);const y=side?2+Math.floor(r()*5):15+Math.floor(r()*5);
  spawn(s,(s.wave>=2&&i%3===0)?'brute':'crawler',2,x,y);
 }
 if(s.wave===waves){
  const y=s.map.startY;
  const x=[23,24,22,21].find(x=>!blocks(s).has(cell(x,y))&&!s.entities.some(e=>at(e,x,y)))??24;
  spawn(s,'queen',2,x,y,{nextSummon:s.t+10,summonUntil:0});
 }
}
function brood(s,e,bad){
 if(s.t<e.nextSummon)return s.t<e.summonUntil;
 const active=s.entities.filter(x=>x.hp>0&&x.summonedBy===e.id).length;
 e.nextSummon=s.t+(active>=9?3:12.5);
 if(active>=9)return false;
 const a=Math.round(e.x),b=Math.round(e.y);
 const places=[...edge(a,b,1),...edge(a,b,2)]
  .filter(([x,y])=>inside(x,y)&&!bad.has(cell(x,y))&&!s.entities.some(t=>t.hp>0&&at(t,x,y))&&path(s,a,b,x,y,e.id).length);
 for(const [x,y] of places.slice(0,Math.min(3,9-active)))spawn(s,'crawler',2,x,y,{summonedBy:e.id});
 if(places.length)e.summonUntil=s.t+1.15;
 return places.length>0;
}
export function step(s,dt=DT){
 if(s.result)return;
 s.t+=dt;s.fx=s.fx.filter(f=>(f.ttl-=dt)>0);
 if(s.mode==='invasion'&&s.wave<waves&&s.t>=s.nextWave)beginWave(s);
 const bad=blocks(s), jobs=[[],[]];
 for(const e of s.entities){
  if(e.hp<=0||e.progress<1)continue;
  const row=spec[e.type];e.cool-=dt;
  if(e.type==='queen'&&brood(s,e,bad))continue;
  const enemies=s.entities.filter(t=>t.team!==e.team&&t.hp>0);
  let o=e.orders[0];
  if(e.team===2&&(!o||Math.floor((s.t-dt)/2)!==Math.floor(s.t/2))){
   const target=enemies.reduce((a,b)=>!a||d2(e,b)<d2(e,a)?b:a,null);
   if(target){const x=Math.round(target.x),y=Math.round(target.y);e.orders=[{kind:'attack',id:target.id,x,y,p:travel(s,e,x,y,true,radius(target.type))}]}
   o=e.orders[0];
  }
  let target=o?.kind==='attack'?(get(s,o.id)||s.map.rocks.find(t=>t.id===o.id)):null;
  if(target?.hp<=0)target=null;
  const inRange=target&&range(e,target)<=row.range;
  const auto=row.hit&&enemies.find(t=>range(e,t)<=row.range&&(e.team===2||explored(s,e.team,t.x,t.y)));
  if(e.cool<=0&&(inRange||auto))hit(s,e,inRange?target:auto);
  if(o){
   if(o.kind==='build'){
    const b=get(s,o.id);
    if(!b||b.progress>=1)e.orders.shift();
    else if(range(e,b)<=1.44){if(!jobs[b.team].some(j=>j.b===b))jobs[b.team].push({b,row:spec[b.type]})}
    else if(walk(s,e,o,dt))e.orders.shift();
   }else if(o.kind==='reclaim'){
    const w=s.wrecks.find(a=>a.id===o.id);
    if(!w||w.metal<=0)e.orders.shift();
    else if(d2(e,w)<=1.4){const a=Math.min(w.metal,6*dt);w.metal-=a;s.bank[e.team].metal=Math.min(500,s.bank[e.team].metal+a)}
    else walk(s,e,o,dt);
   }else if(o.kind==='attack'){
    if(!target)e.orders.shift();
    else if(!inRange){
     if(!o.p?.length||Math.floor((s.t-dt)/1.5)!==Math.floor(s.t/1.5))o.p=travel(s,e,Math.round(target.x),Math.round(target.y),true,radius(target.type));
     walk(s,e,o,dt);
    }
   }else if(walk(s,e,o,dt))e.orders.shift();
  }
  if(row.factory&&e.queue.length)jobs[e.team].push({b:e.queue[0],row:spec[e.queue[0].type],factory:e});
 }
 for(let team=0;team<2;team++){
  const b=s.bank[team];const buildings=owned(s,team).filter(e=>e.progress===1&&e.hp>0);
  b.incomeM=1+buildings.reduce((n,e)=>n+(spec[e.type].outM||0),0);
  b.incomeE=3+buildings.reduce((n,e)=>n+(spec[e.type].outE||0),0);
  b.metal=Math.min(500,b.metal+b.incomeM*dt);b.energy=Math.min(600,b.energy+b.incomeE*dt);b.spentM=b.spentE=0;
  let m=0,en=0;
  for(const j of jobs[team]){j.part=Math.min(1-j.b.progress,dt/j.row.sec);m+=j.part*j.row.m;en+=j.part*j.row.e}
  const fm=m?Math.min(1,b.metal/m):1,fe=en?Math.min(1,b.energy/en):1;
  for(const {b:p,row,part,factory} of jobs[team]){
   const n=part*Math.min(row.m?fm:1,row.e?fe:1);
   p.progress+=n;b.metal=Math.max(0,b.metal-n*row.m);b.energy=Math.max(0,b.energy-n*row.e);b.spentM+=n*row.m/dt;b.spentE+=n*row.e/dt;
   if(!factory)p.hp=Math.min(p.max,p.hp+n*p.max*.76);
   if(p.progress>1-1e-8){
    p.progress=1;
    if(factory){
     const out=edge(factory.x,factory.y,radius(factory.type)).find(([x,y])=>inside(x,y)&&!bad.has(cell(x,y))&&!s.entities.some(e=>at(e,x,y)));
     if(out&&owned(s,team).length<50){
      const e=spawn(s,p.type,team,...out); factory.queue.shift();
      if(factory.rally) issue(s,team,{op:'move',ids:[e.id],x:factory.rally[0],y:factory.rally[1]});
     }
    }
   }
  }
 }
 for(const e of s.entities.filter(e=>e.hp<=0&&e.team<2&&spec[e.type].m))s.wrecks.push({id:'W'+s.next++,x:Math.round(e.x),y:Math.round(e.y),metal:Math.floor(spec[e.type].m*.48*e.progress)});
 s.entities=s.entities.filter(e=>e.hp>0);s.wrecks=s.wrecks.filter(w=>w.metal>0);
 if(s.mode==='duel'){
  const l=[0,1].map(team=>owned(s,team).some(e=>e.type==='commander'));
  if(!l.every(Boolean))s.result={winner:l[0]?0:l[1]?1:null,reason:'Commander destroyed'};
 }else if(!s.entities.some(e=>e.type==='commander')||!s.entities.some(e=>e.type==='core')){
  s.result={winner:2,reason:'The Swarm broke through'};
 }else if(s.wave===waves&&!s.entities.some(e=>e.team===2))s.result={winner:0,reason:'All waves repelled'};
 updateSight(s);
}
export function view(s,team){
 const visible=(e)=>explored(s,team,e.x,e.y);
 const rocks=s.map.rocks.filter(r=>s.known[team].includes(r.id)).map(r=>visible(r)?{...r}:{id:r.id,x:r.x,y:r.y});
 const {rocks:_hidden,...map}=s.map;
 return {map,team,factions:s.factions,entities:s.entities.filter(e=>e.team===team||visible(e)).map(e=>e.team===team?{...e}:{id:e.id,type:e.type,team:e.team,x:e.x,y:e.y,hp:e.hp,max:e.max,heading:e.heading,progress:e.progress,working:!!e.queue?.length||(e.summonUntil??0)>s.t}),
  rocks,wrecks:s.wrecks.filter(visible),t:s.t,wave:s.wave,nextWave:s.nextWave,result:s.result,bank:s.bank[team],vis:s.vis[team],seen:s.seen[team],fx:s.fx.filter(f=>visible({x:f.a[0],y:f.a[1]})&&visible({x:f.b[0],y:f.b[1]}))};
}
