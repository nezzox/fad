// Local, per-seat UI state. The authoritative simulation owns every unit.
const validId=n=>Number.isSafeInteger(n)&&n>0;
const validSlot=n=>Number.isInteger(n)&&n>=0&&n<=9;
export class ControlGroups{
 constructor(saved){
  this.high=validId(saved?.high)?saved.high:0;
  this.slots=Array.from({length:10},(_,i)=>{
   const s=saved?.slots?.[i];
   return {ids:new Set(Array.isArray(s?.ids)?s.ids.filter(validId).slice(0,60):[]),
    types:new Set(Array.isArray(s?.types)?s.types.filter(x=>typeof x==='string').slice(0,20):[])};
  });
  this.live=new Map();
 }
 sync(units){
  const high=this.high;
  this.live=new Map(units.filter(u=>validId(u.id)&&u.hp>0).map(u=>[u.id,u]));
  let modified=false;
  for(const s of this.slots){
   for(const id of s.ids)if(!this.live.has(id)){s.ids.delete(id);modified=true}
   for(const [id,u] of this.live)if(id>high&&u.progress===1&&s.types.has(u.type)&&!s.ids.has(id)){
    s.ids.add(id);modified=true;
   }
  }
  for(const id of this.live.keys())this.high=Math.max(this.high,id);
  return modified||high!==this.high;
 }
 add(slot,ids){
  if(!validSlot(slot))return 0;
  const s=this.slots[slot];let n=0;
  for(const id of ids)if(this.live.has(id)&&!s.ids.has(id)){s.ids.add(id);n++}
  return n;
 }
 auto(slot,id){
  const u=this.live.get(id);
  if(!u||!validSlot(slot))return null;
  const s=this.slots[slot];
  const enabled=!s.types.has(u.type);
  if(enabled){s.types.add(u.type);s.ids.add(id)}else s.types.delete(u.type);
  return {enabled,type:u.type};
 }
 ids(slot){return validSlot(slot)?[...this.slots[slot].ids]:[]}
 types(slot){return validSlot(slot)?[...this.slots[slot].types]:[]}
 serialize(){return {high:this.high,slots:this.slots.map(({ids,types})=>({ids:[...ids],types:[...types]}))}}
}
export function digitAction(e){
 if(e.metaKey||e.shiftKey||(e.ctrlKey&&e.altKey))return null;
 const n=/^(?:Digit|Numpad)([0-9])$/.exec(e.code)?.[1];
 if(n===undefined)return null;
 return {slot:Number(n),mode:e.ctrlKey?'add':e.altKey?'auto':'recall'};
}
