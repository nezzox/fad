import * as T from './vendor/three.module.js';
import {W,H,spec,rng,radius} from './sim.mjs';
const world=document.querySelector('#world'), canvas=document.querySelector('#minimap');
export const gfx=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
gfx.setPixelRatio(Math.min(1.7,devicePixelRatio));gfx.setClearColor(0x181e23);
gfx.toneMapping=T.ACESFilmicToneMapping;gfx.toneMappingExposure=1.28;
gfx.shadowMap.enabled=true;gfx.shadowMap.type=T.PCFSoftShadowMap;
world.append(gfx.domElement);
const scene=new T.Scene();scene.background=new T.Color('#222a2e');scene.fog=new T.FogExp2('#303b40',.013);
scene.add(new T.HemisphereLight('#c3d6e5','#5f4b39',1.55));
const sun=new T.DirectionalLight('#f0b87f',2.5);sun.position.set(-15,11,7);
sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:1,far:62});sun.shadow.normalBias=.015;
sun.target.position.set(W/2,0,H/2);sun.position.add(sun.target.position);scene.add(sun,sun.target);
const camera=new T.OrthographicCamera(); camera.near=.1;camera.far=140;
const center=new T.Vector3(8,0,10), off=new T.Vector3(23,26,23), ray=new T.Raycaster();
const plane=new T.Plane(new T.Vector3(0,1,0),0), temp=new T.Vector3(), obj=new T.Object3D();
let zoom=16, mapGroup, marker, lastMap, height=()=>0, rockMeshes=new Map(), units=new Map(), geometries={};
const fogPixels=new Uint8Array(W*H);
const fogTex=new T.DataTexture(fogPixels,W,H,T.RedFormat);
fogTex.minFilter=fogTex.magFilter=T.LinearFilter;
const climate={value:0};
const gritNoise=`
 float grainHash(vec3 v){v=fract(v*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
 float grain(vec3 p){
  vec3 v=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(grainHash(v),grainHash(v+vec3(1,0,0)),f.x),mix(grainHash(v+vec3(0,1,0)),grainHash(v+vec3(1,1,0)),f.x),f.y),
    mix(mix(grainHash(v+vec3(0,0,1)),grainHash(v+vec3(1,0,1)),f.x),mix(grainHash(v+vec3(0,1,1)),grainHash(v+vec3(1,1,1)),f.x),f.y),f.z);
 }
 vec3 reliefNormal(vec3 surf,vec3 n,float f,float amp){
  vec3 sx=dFdx(surf),sy=dFdy(surf),r1=cross(sy,n),r2=cross(n,sx);
  float d=dot(sx,r1);
  return normalize(max(abs(d),.000001)*n-sign(d)*(dFdx(f)*r1+dFdy(f)*r2)*amp);
 }
`;
function surface(c,kind='plain',vertices=false){
 const mat=new T.MeshStandardMaterial({color:c,vertexColors:vertices,roughness:kind==='water'?.52:kind==='paint'?.68:.88,metalness:kind==='water'?.12:kind==='paint'?.13:.025});
 if(kind==='plain')return mat;
 mat.customProgramCacheKey=()=>kind;
 mat.onBeforeCompile=shader=>{
  shader.uniforms.fadSight={value:fogTex};shader.uniforms.fadClimate=climate;
  const isMap=kind==='earth'||kind==='water';
  shader.vertexShader='varying vec3 fadSurface;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nfadSurface='+(isMap?'(modelMatrix*vec4(position,1.0)).xyz':'position')+';');
  const paint=`
    float pits=grain(fadSurface*65.);
    float panel=grain(fadSurface*7.);
    float runs=grain(fadSurface*vec3(46.,6.,46.));
    float oxidized=smoothstep(.58,.88,panel*.78+runs*.22);
    float baseLuma=dot(diffuseColor.rgb,vec3(.21,.72,.07));
    float metalWear=smoothstep(.58,.90,grain(fadSurface*38.))*smoothstep(.006,.22,baseLuma);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.052,.031,.023),oxidized*.42);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.18,.15),metalWear*.16);
    diffuseColor.rgb*=.71+.36*pits+.18*panel;
    float micro=panel*.22+pits*.4+runs*.21;
  `;
  const earth=`
    vec3 p=fadSurface;
    float fields=grain(p*vec3(1.54,8.0,1.37))+grain(p*vec3(3.12,3.8,4.2))*.38;
    float tiny=grain(p*54.), groundGrain=grain(p*14.);
    float mud=smoothstep(.59,.91,fields*.81+groundGrain*.19);
    float low=1.-smoothstep(-.05,.26,p.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.071,.058,.044),mud*.60+low*.17);
    diffuseColor.rgb*=.69+.38*groundGrain+.24*tiny;
    float fleck=smoothstep(.82,.96,tiny)*smoothstep(.42,.85,groundGrain);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.165,.141,.107),fleck*.55);
    float micro=groundGrain*.21+tiny*.46;
  `;
  const water=`
    vec3 p=fadSurface;
    float flow=fadClimate*.29;
    float wav=sin(p.z*25.4+sin(p.x*19.1+p.z*2.7)*1.3-flow*7.);
    float wav2=sin(p.z*46.+p.x*14.+flow*4.)*.52;
    float beat=grain(vec3(p.x*15.,0.,p.z*6.-flow));
    float reflected=smoothstep(.15,.83,beat*.68+(wav*.35+wav2*.15)*.47);
    diffuseColor.rgb=mix(vec3(.016,.039,.043),vec3(.088,.120,.123),reflected);
    float gleam=smoothstep(.91,1.03,wav*.64+wav2*.23+beat*.38);
    diffuseColor.rgb+=gleam*vec3(.11,.12,.105);
    float micro=(wav*.34+wav2*.36)*.38;
  `;
  shader.fragmentShader='varying vec3 fadSurface; uniform sampler2D fadSight; uniform float fadClimate;\n'+gritNoise+shader.fragmentShader
   .replace('#include <color_fragment>','#include <color_fragment>\n'+(kind==='paint'?paint:kind==='earth'?earth:water))
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\nnormal=reliefNormal(-vViewPosition,normal,micro,'+(kind==='water'?'.0025':kind==='paint'?'.009':'.016')+');');
  if(isMap)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec2 pUv=(fadSurface.xz+.5)/vec2(${W}.0,${H}.0);
   float veil=texture2D(fadSight,pUv).r;
   float edge=smoothstep(-.8,.85,min(min(fadSurface.x+.5,${W}.0-.5-fadSurface.x),min(fadSurface.z+.5,${H}.0-.5-fadSurface.z)));
   outgoingLight=mix(outgoingLight,outgoingLight*vec3(.40,.58,.67),veil*edge*.68);
   #include <opaque_fragment>`);
 };
 return mat;
}
const theme=['#b1663a','#528589','#713630'];
const color=(h)=>new T.Color(h);
const material=(c)=>surface(c);
const assetMat=surface('#fff','paint',true);
const inkMat=new T.MeshBasicMaterial({color:'#293448'});
const selectionMat=new T.MeshBasicMaterial({color:'#ffe29a',side:T.DoubleSide});
const greenMat=new T.MeshBasicMaterial({color:'#85e0b7'}), redMat=new T.MeshBasicMaterial({color:'#fc7f73'});
const previewMat=new T.MeshBasicMaterial({color:'#61f1b1',transparent:true,opacity:.43,side:T.DoubleSide,depthWrite:false});
const loadAssetFile=name=>fetch(new URL('./assets/'+name,import.meta.url)).then(r=>{if(!r.ok)throw Error('The model file is missing.');return r.json()});
const rigs={};
function geometryFrom(d){
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(Float32Array.from(d.p,x=>x/1000),3));
 g.setAttribute('color',new T.BufferAttribute(Float32Array.from(d.c,x=>x/255),3));
 g.computeVertexNormals();
 return g;
}
function rigSource(name,raw){
 const parts=raw.parts;
 const nodes={}, total={p:[],c:[]};
 for(const {key,parent,position} of parts){
  const [x,y,z]=position,o=parent?nodes[parent].origin:[0,0,0];
  const origin=[o[0]+x,o[1]+y,o[2]+z];
  const m=raw.meshes[key];
  const g=m?.p.length?geometryFrom(m):null;
  nodes[key]={origin,g};
  if(g){
   geometries[name+'-'+key]=g;
   for(let i=0;i<m.p.length;i++)total.p.push(m.p[i]+Math.round(origin[i%3]*1000));
   for(const c of m.c)total.c.push(c);
  }
 }
 geometries[name+'-neutral']=geometryFrom(total);
 rigs[name]={parts,nodes,width:raw.bounds.width};
}
export const assets=Promise.all([
 Promise.all(['blackwater-units.json','metal-outcrops.json','industry.json','mec-foundry.json','queen-art.json','natural-bedrock.json'].map(loadAssetFile)),
 loadAssetFile('blackwater-builder-rig.json'),loadAssetFile('blackwater-mec-rigs.json')
]).then(([files,builder,combat])=>{
 for(const [key,d] of Object.entries(Object.assign({},...files)))geometries[key]=geometryFrom(d);
 rigSource('builder',builder);rigSource('mec0',combat[0]);rigSource('mec1',combat[1]);
 return true;
});
function buildRig(name,w){
 const data=rigs[name],root=new T.Group(),joints={},art=new T.Group(),neutral=shape(geometries[name+'-neutral'],assetMat);
 root.scale.setScalar(w/data.width);
 for(const {key,parent,position} of data.parts){
  const n=new T.Group();n.position.fromArray(position);
  const g=data.nodes[key].g;if(g)n.add(shape(g,assetMat));
  joints[key]=n;(parent?joints[parent]:art).add(n);
 }
 neutral.visible=false;root.add(art,neutral);
 return {root,art,neutral,joints,gait:0,walk:0,work:0};
}
const badgeTexture=(()=>{
 const b=document.createElement('canvas');b.width=b.height=48;const c=b.getContext('2d');
 c.fillStyle='#19282b';c.strokeStyle='#e2d7a8';c.lineWidth=2.2;
 c.beginPath();c.roundRect(4,4,40,40,9);c.fill();c.stroke();
 c.fillStyle='#e2d7a8';c.beginPath();c.moveTo(32,10);c.lineTo(27,17);c.lineTo(31,21);c.lineTo(38,17);c.quadraticCurveTo(39,29,28,30);c.lineTo(18,39);c.lineTo(12,33);c.lineTo(22,23);c.quadraticCurveTo(18,12,32,10);c.fill();
 const t=new T.CanvasTexture(b);t.colorSpace=T.SRGBColorSpace;return t;
})();
const badgeMat=new T.SpriteMaterial({map:badgeTexture,transparent:true,opacity:.91,depthWrite:false,toneMapped:false});
function box(w,h,d,m,x=0,y=0,z=0){const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;return mesh}
function shape(g,m,x=0,y=0,z=0){const a=new T.Mesh(g,m);a.position.set(x,y,z);a.castShadow=true;a.receiveShadow=true;return a}
function faux(c){return surface(c,'paint')}
function vec(x,y,h=0){return new T.Vector3(x,h,y)}
function inst(g,m,data,parent){
 const mesh=new T.InstancedMesh(g,m,data.length);
 for(let i=0;i<data.length;i++){const [x,y,z,sx,sy,sz,c,rot]=data[i];obj.position.set(x,y,z);obj.scale.set(sx,sy,sz);obj.rotation.set(...(rot??[0,0,0]));obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);if(c)mesh.setColorAt(i,color(c))}
 mesh.receiveShadow=true;parent.add(mesh);return mesh
}
function frame(){
 const w=world.clientWidth,h=world.clientHeight,ratio=w/h;
 camera.left=-zoom*ratio/2;camera.right=zoom*ratio/2;camera.top=zoom/2;camera.bottom=-zoom/2;
 camera.position.copy(center).add(off);camera.lookAt(center);camera.updateProjectionMatrix();camera.updateMatrixWorld();return {w,h}
}
function resize(){const {w,h}=frame();gfx.setSize(w,h,false)}
window.addEventListener('resize',resize);resize();
export function focus(x,y){center.set(T.MathUtils.clamp(x,0,W-1),0,T.MathUtils.clamp(y,0,H-1));frame()}
export function pan(x,y){focus(center.x+x,center.z+y)}
export function magnify(d){zoom=T.MathUtils.clamp(zoom+d,8,26);frame()}
export function coord(x,y){
 ray.setFromCamera({x:x/world.clientWidth*2-1,y:1-y/world.clientHeight*2},camera);
 for(let i=0;i<5;i++){if(!ray.ray.intersectPlane(plane,temp))return [-1,-1];plane.constant=-height(temp.x,temp.z)}
 plane.constant=0;return [Math.round(temp.x),Math.round(temp.z)]
}
export function screen(x,y,h=0){const p=vec(x,y,height(x,y)+h).project(camera);return [(p.x+1)*world.clientWidth/2,(1-p.y)*world.clientHeight/2]}
export function modelHit(px,py,ids){
 if(!ids.length)return null;
 ray.setFromCamera({x:px/world.clientWidth*2-1,y:1-py/world.clientHeight*2},camera);
 const targets=ids.map(id=>units.get(id)?.ch).filter(Boolean);
 const hit=ray.intersectObjects(targets,true)[0];
 if(!hit)return null;
 let parent=hit.object;
 while(parent&&!targets.includes(parent))parent=parent.parent;
 return parent?.userData.unitId??null;
}
function dispose(g){
 g.traverse(o=>{if(o.geometry&&!Object.values(geometries).includes(o.geometry))o.geometry.dispose()});
}
// Folded individual leaf cards; never shade them as smooth spheres.
function foliageGeometry(){
 const r=rng(391857),pts=[],colors=[];
 const geometry=new T.BufferGeometry();
 for(let i=0;i<30;i++){
  const t=(i+.45)/30, angle=i*2.399963, up=t*2-1;
  const h=Math.sqrt(1-up*up),sc=.37+.50*Math.pow(r(),.54);
  const a=new T.Vector3(Math.cos(angle)*h*sc,up*sc,Math.sin(angle)*h*sc);
  const dir=a.clone().normalize().add(new T.Vector3((r()-.5)*.8,.22,(r()-.5)*.8)).normalize();
  const wing=new T.Vector3().crossVectors(dir,new T.Vector3(.12,.98,.14)).normalize();
  const stalk=a.clone().addScaledVector(dir,-.26);
  const tip=a.clone().addScaledVector(dir,.58+r()*.21);
  const s=a.clone().addScaledVector(dir,.15);
  const left=s.clone().addScaledVector(wing,.21+r()*.14);
  const right=s.clone().addScaledVector(wing,-.21-r()*.14);
  const fold=s.clone().add(new T.Vector3(0,.09,0));
  const shade=.64+r()*.35;
  for(const [p,f] of [[stalk,.74],[left,.80],[fold,1.04],[left,.84],[tip,1.02],[fold,1.04],
                      [stalk,.68],[fold,.98],[right,.84],[fold,1.01],[tip,1.07],[right,.89]]){
   pts.push(p.x,p.y,p.z);colors.push(shade*f,shade*f,shade*f*.86);
  }
 }
 geometry.setAttribute('position',new T.Float32BufferAttribute(pts,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();
 return geometry;
}
function mapArt(v){
 if(mapGroup){scene.remove(mapGroup);dispose(mapGroup)}
 for(const {group} of units.values()){scene.remove(group);dispose(group)}
 units.clear();rockMeshes.clear();mapGroup=new T.Group();scene.add(mapGroup);
 const crossings=v.map.bridges,r=rng(v.map.seed);
 const rand=(a,b)=>a+(b-a)*r(), pick=a=>a[Math.floor(r()*a.length)], smooth=T.MathUtils.smoothstep;
 const phase=(v.map.seed%173)*.141, start=v.map.startY;
 const creek=z=>12.5+.23*Math.sin(z*.53+phase)+.17*Math.sin(z*1.14-phase);
 const riverHalf=z=>.79+.10*Math.sin(z*.65+phase)+.09*Math.cos(z*1.14);
 const ford=z=>Math.max(...crossings.map(y=>1-smooth(Math.abs(y-z),.27,.53)));
 const hill=(x,z,cx,cz,rx,rz)=>Math.exp(-(((x-cx)/rx)**2+((z-cz)/rz)**2));
 height=(x,z)=>{
  const d=Math.abs(x-creek(z)), bank=smooth(d,riverHalf(z)-.31,riverHalf(z)+.88);
  const relief=.36+.74*hill(x,z,1.1,4,4.0,5.1)+.59*hill(x,z,7.1,18,3.8,4.2)
   +.85*hill(x,z,20.0,2.1,4.5,4.8)+.94*hill(x,z,23,17,5.0,5.1)
   +.90*hill(x,z,-4,12,4.8,7.6)+1.85*hill(x,z,30,11,5.1,8.2);
  const flatten=Math.max(hill(x,z,4,start,4.0,3.3),hill(x,z,21,start,4.0,3.3));
  const sway=(.11*Math.sin(x*.71+z*.55+phase)+.13*Math.cos(x*.43-z*.41+phase*.6))*(1-flatten*.9);
  return -.27+(relief+sway)*bank+ford(z)*.36*(1-bank);
 };
 const terrain=new T.PlaneGeometry(W+18,H+18,(W+18)*5,(H+18)*5);
 terrain.rotateX(-Math.PI/2);terrain.translate((W-1)/2,0,(H-1)/2);
 const pos=terrain.attributes.position, colors=[];
 const c=new T.Color(), lo=new T.Color('#4a5441'), hi=new T.Color('#788064'), sand=new T.Color('#9b876e'), deep=new T.Color('#5f5148');
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i),z=pos.getZ(i),h=height(x,z),d=Math.abs(x-creek(z));
  const groundGrain=.44+.17*Math.sin(x*.55+z*.30+phase)+.17*Math.sin(z*1.31+x*.61)+.10*Math.sin(z*2.73-x*1.64)+.034*Math.sin(x*11+z*9.31);
  c.copy(lo).lerp(hi,groundGrain);
  c.lerp(sand,(1-smooth(d,riverHalf(z)+.17,riverHalf(z)+.54))*.9);
  c.lerp(deep,(1-smooth(h,-.23,-.03))*.6);
  colors.push(c.r,c.g,c.b);pos.setY(i,h);
 }
 terrain.setAttribute('color',new T.Float32BufferAttribute(colors,3));terrain.computeVertexNormals();
 const earth=shape(terrain,surface('#ffffff','earth',true));earth.castShadow=false;mapGroup.add(earth);
 const river=new T.PlaneGeometry(3.2,H+18,1,(H+18)*4);
 river.rotateX(-Math.PI/2);river.translate(0,-.045,(H-1)/2);
 const riverPos=river.attributes.position;
 for(let i=0;i<riverPos.count;i++)riverPos.setX(i,riverPos.getX(i)+creek(riverPos.getZ(i)));
 const riverSurface=shape(river,surface('#4e9b9f','water'));
 riverSurface.receiveShadow=false;riverSurface.castShadow=false;mapGroup.add(riverSurface);
 const grass=[],trunks=[],crowns=[],reefs=[],pebbles=[],litter=[],reeds=[],brush=[];
 const silt=['#9d9685','#817b6e','#b4aa94','#827464','#656762'];
 const leaf=['#3b4b37','#5c6850','#6c7152','#344c41','#465641'];
 const grassColors=['#4c5844','#64715a','#776e48','#9c8b63'];
 const blade=new T.BufferGeometry();
 blade.setAttribute('position',new T.Float32BufferAttribute([
  -.18,0,0,.08,0,.015,-.14,.6,0, -.01,0,-.045,.055,0,.04,.16,.9,.09,
  -.013,0,.04,.09,0,.07,.07,.65,.25
 ],3));blade.computeVertexNormals();
 for(let z=-6;z<H+6;z++)for(let x=-6;x<W+6;x++){
  const nearStart=(x<8||x>17)&&Math.abs(start-z)<4.5;
  for(let i=0;i<11;i++){
   const xx=x+rand(-.48,.48),zz=z+rand(-.48,.48);
   const h=height(xx,zz), d=Math.abs(xx-creek(zz));
   if(h<-.08){
    if(r()<.09&&Math.abs(xx-creek(zz))>riverHalf(zz)*.80)reefs.push([xx,h+.038,zz,rand(.09,.18),rand(.047,.075),rand(.08,.15),'#6b7064',[0,r()*6.28,0]]);
    continue;
   }
   if(d<riverHalf(zz)+.42){
    if(r()<.29){const k=rand(.024,.135);pebbles.push([xx,h,zz,k,k*rand(.29,.75),k*rand(.75,1.8),pick(silt),[rand(-.4,.4),r()*6.28,0]])}
    if(h>-.025&&r()<.21){
     for(let q=0;q<4;q++){
      const tx=xx+rand(-.11,.11),tz=zz+rand(-.11,.11),s=rand(.18,.42);
      reeds.push([tx,height(tx,tz)-.02,tz,s*.52,s,s*.66,pick(grassColors),[rand(-.18,.18),r()*6.28,rand(-.14,.14)]]);
     }
    }
    continue;
   }
   const wave=.65+.35*Math.sin(xx*2+zz*1.2);
   if(r()<wave){const f=rand(.14,.37)*(nearStart?.8:1);
    grass.push([xx,h-.008,zz,f,f*rand(.37,.84),f,pick(grassColors),[0,r()*6.28,0]])}
   if(r()<(.025+(nearStart?0:.027))){
    const k=rand(.027,.104);
    litter.push([xx,h-.015,zz,k,k*rand(.26,.65),k*1.24,pick(silt),[0,r()*6.28,0]]);
   }
  }
 }
 const branch=(a,b,w,shade)=>{
  const t=new T.Vector3(...a),d=new T.Vector3(...b).sub(t),center=t.clone().addScaledVector(d,.5);
  const ang=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.clone().normalize()));
  trunks.push([center.x,center.y,center.z,w,d.length(),w,shade,[ang.x,ang.y,ang.z]]);
 };
 const tree=(x,z,h,conifer=false)=>{
  const y=height(x,z)-.028,lean=rand(-.17,.16);
  branch([x,y,z],[x+h*lean,y+h*(conifer?1.57:1.04),z+.06*h],h*.062,'#5f4b39');
  const spin=r()*6.283;
  for(let j=0;j<(conifer?6:9);j++){
   const a=j*2.39996+spin,level=(j+.75)/(conifer?6:9);
   const spread=conifer?.40*(1-level*.74):.18+rand(.07,.22);
   const b=conifer?.42+level*1.02:.67+level*.49;
   const ex=x+h*(lean*b+Math.cos(a)*spread),ez=z+h*(Math.sin(a)*spread+.05*b);
   branch([x+h*lean*b,y+h*b*.79,z+h*.03],[ex,y+h*b,ez],h*(.025-level*.011),'#635241');
   for(let leafN=0;leafN<(conifer?3:4);leafN++){
    const u=h*rand(.14,.265)*(conifer?1.10-level*.45:1);
    const lx=ex+rand(-.15,.15)*h,lz=ez+rand(-.15,.15)*h,ly=y+h*b+u*.36+rand(-.08,.12)*h;
    crowns.push([lx,ly,lz,u*rand(.73,1.23),u*rand(.81,1.47),u*rand(.76,1.21),pick(leaf),[rand(-.2,.2),r()*6.28,rand(-.2,.2)]]);
   }
  }
 };
 // Mature trees frame the outer slopes. In play space, keep trees on
 // obstructions only, and layer low undergrowth without blocking paths.
 for(let z=-6;z<H+6;z++)for(let x=-6;x<W+6;x++){
  if(x>=0&&x<W&&z>=0&&z<H)continue;
  const grove=.23+.17*Math.sin(x*.71+z*.77+phase);
  if(Math.abs(x-creek(z))<2.1||r()>grove)continue;
  tree(x+rand(-.29,.29),z+rand(-.29,.29),rand(.83,1.89),r()>.39);
 }
 for(const spot of v.rocks){
  if(r()<.55)tree(spot.x+rand(-.33,.33),spot.y+rand(-.33,.33),rand(.79,1.23),r()>.56);
  for(let j=0;j<7;j++){
   const a=r()*6.28,k=rand(.28,.64),x=spot.x+k*Math.cos(a),z=spot.y+k*Math.sin(a),s=rand(.07,.18);
   brush.push([x,height(x,z)+s*.27,z,s*1.3,s*.65,s,pick(leaf),[0,a,0]]);
  }
 }
 const white=material('#ffffff'),grassMat=material('#ffffff');grassMat.side=T.DoubleSide;
 const foliageMat=new T.MeshStandardMaterial({color:'#fff',vertexColors:true,side:T.DoubleSide,roughness:.93});
 inst(blade,grassMat,grass,mapGroup);
 const stoneShape=new T.DodecahedronGeometry(1,0);
 inst(stoneShape,white,pebbles,mapGroup);inst(stoneShape,white,litter,mapGroup);inst(stoneShape,white,reefs,mapGroup);
 inst(blade,grassMat,reeds,mapGroup);
 inst(new T.IcosahedronGeometry(1,0),white,brush,mapGroup);
 inst(new T.CylinderGeometry(.63,1,1,8),white,trunks,mapGroup).castShadow=true;
 const foliage=foliageGeometry(),clusters=new Map();
 for(const a of crowns){
  const k=[Math.floor(a[0]/7),Math.floor(a[2]/7)].join(',');
  if(!clusters.has(k))clusters.set(k,[]);
  clusters.get(k).push(a);
 }
 for(const values of clusters.values())inst(foliage,foliageMat,values,mapGroup).castShadow=true;
 // Exposed shelves on the outer hill shoulders; terrain along routes and in
 // starting clearings stays unobstructed. Scatter is stable for each map seed.
 for(const [x,z,w,ang] of [[-2.0,3.8,3.28,-.35],[-2.8,6.6,2.52,.83],[-1.9,14.4,2.34,.27],
   [2.4,-2.1,3.60,.78],[6.3,-1.95,2.87,.11],[19.9,-2.0,3.15,-.38],[27.2,5.3,3.30,.74],
   [27.2,15.9,3.75,.65],[21.5,23.5,3.6,.37],[8.2,23.9,3.46,-.46]]){
  const at=z+.25*Math.sin(phase+x), rock=asset('bedrockArt',w);
  if(!rock)continue;
  rock.position.set(x,height(x,at)-.036,at);
  rock.rotation.set(.08*Math.sin(z),ang+phase*.06,.07*Math.cos(x));
  mapGroup.add(rock);
  for(let i=0;i<3;i++){
   const sx=x+(i-1)*.86,sz=at+.6+i*.28,scree=asset('screeArt',.56+.12*i);
   if(scree){scree.position.set(sx,height(sx,sz)-.018,sz);scree.rotation.y=ang+i*.91;mapGroup.add(scree)}
  }
 }
 for(const [x,z] of v.map.deposits){
  const n=rng((v.map.seed^Math.imul(x+23,35689)^Math.imul(z+29,70709))>>>0);
  const outcrop=asset('ore'+Math.floor(n()*3),.81+.14*n());
  if(outcrop){
   outcrop.position.set(x,height(x,z)-.009,z);
   outcrop.rotation.y=n()*Math.PI*2;
   mapGroup.add(outcrop);
  }
  // Keep the deposit unobstructed in the build view; no collision or resource changes.
 }
 marker=new T.Group();
 for(let i=0;i<9;i++){const m=box(.95,.025,.95,previewMat);m.castShadow=false;m.renderOrder=12;marker.add(m)}
 marker.visible=false;mapGroup.add(marker);
}
export function reset(v){
 particles.length=0;previousShots.clear();lastMap=null;zoom=16;focus(v.team?21:4,v.map.startY);update(v,new Set(),null)
}
function asset(key,width){
 if(!geometries[key])return null;
 const g=geometries[key];g.computeBoundingBox();
 const o=shape(g,assetMat);const s=g.boundingBox.getSize(new T.Vector3());
 o.scale.setScalar(width/Math.max(s.x,s.z));return o
}
function unit(e,fac){
 const group=new T.Group(),kind=e.type,row=spec[kind],m=surface(theme[fac],'paint'), dark=surface('#293033','paint'), steel=surface('#6e7878','paint'),glow=new T.MeshBasicMaterial({color:theme[fac]});
 const ch=new T.Group();ch.userData.unitId=e.id;group.add(ch);let main,rig;
 if(kind==='commander')main=asset('commanderArt'+fac,fac===0?.99:.82);
 else if(kind==='mec'){rig=buildRig('mec'+fac,fac===0?.93:.72);main=rig.root;}
 else if(kind==='vehicle')main=asset('vehicleArt'+fac,fac===0?1.02:.95);
 else if(row.factory)main=asset(kind==='airworks'?kind+'Art'+fac:kind+'Art',2.76);
 else if(kind==='builder'){rig=buildRig('builder',1.38);main=rig.root;}
 else if(kind==='queen')main=asset('queenArt',3.6);
 else if(['power','mine','turret'].includes(kind))main=asset(kind+'Art',.93);
 else if(kind==='core')main=asset('coreArt',.96);
 else if(['crawler','brute'].includes(kind))main=asset(kind+'Art',kind==='brute'?1.15:.72);
 else if(kind==='air')main=asset(fac===0?'zeppelinBody':'planeBody',fac===0?1.50:1.04);
 const props=[];
 if(kind==='air'&&main){
  const rig=fac===0?['zeppelinProp',[[-.707,-.125,.875],[.707,-.125,.875]]]:['planeProp',[[0,.041,1.395]]];
  for(const [x,y,z] of rig[1]){
   const g=geometries[rig[0]],p=shape(g,assetMat,x,y,z);
   p.castShadow=false;main.add(p);props.push(p);
  }
 }
 if(main){
  ch.add(main);
 }else if(kind==='crawler'||kind==='brute'){
  const size=kind==='brute'?1.24:.84;
  ch.add(shape(new T.IcosahedronGeometry(.29,1),m,0,.32,0),shape(new T.IcosahedronGeometry(.19,0),dark,0,.22,.25));
  for(let i=-1;i<=1;i++)for(const q of [-1,1]){
   const leg=box(.49,.052,.061,dark,q*.26,.16,i*.16);leg.rotation.z=q*.32;leg.rotation.y=i*.44;ch.add(leg);
  }
  ch.scale.setScalar(size);
 }else if(kind==='vehicle'){
  ch.add(box(.65,.16,.74,dark,0,.11),box(.52,.18,.61,m,0,.25),box(.26,.17,.34,steel,0,.39),box(.07,.08,.42,m,0,.39,.27));
  for(const s of [-1,1])ch.add(box(.13,.22,.72,dark,s*.29,.14));
 }else{
  ch.add(box(.80,.12,.76,dark,0,.07));
  if(kind==='turret'){
   ch.add(shape(new T.CylinderGeometry(.22,.31,.32,8),steel,0,.24),box(.32,.23,.31,m,0,.52),box(.095,.093,.37,dark,0,.54,.24));
  }else{
   ch.add(shape(new T.CylinderGeometry(.21,.34,.31,6),m,0,.24),shape(new T.OctahedronGeometry(.18),glow,0,.5));
  }
 }
 let top=0;
 if(row.factory){
  const depths=[-1.42,0,1.42].flatMap(a=>[-1.42,0,1.42].map(b=>height(e.x+a,e.y+b)-height(e.x,e.y)));
  top=Math.max(.025,...depths)+.025;const bottom=Math.min(-.20,...depths)-.03;
  const drop=box(2.94,top-bottom,2.94,dark,0,(top+bottom)/2,0);
  ch.children.forEach(o=>o.position.y+=top);
  ch.add(drop,box(2.96,.07,2.96,m,0,top-.028,0));
 }else if(!row.speed)ch.add(box(.91,.065,.91,m,0,.038,0));
 const ring=shape(new T.RingGeometry(radius(kind)?2.10:.48,radius(kind)?2.16:.54,radius(kind)?4:32,1,radius(kind)?Math.PI/4:0),selectionMat);ring.rotation.x=-Math.PI/2;ring.position.y=radius(kind)?Math.max(.025,...[-1.42,0,1.42].flatMap(a=>[-1.42,0,1.42].map(b=>height(e.x+a,e.y+b)-height(e.x,e.y))))+.107:.044;ring.visible=false;ring.castShadow=false;group.add(ring);
 const health=shape(new T.PlaneGeometry(radius(kind)?1.32:.67,.05),greenMat,0,kind==='commander'?1.72:kind==='air'?1.83:radius(kind)?2.8:kind==='builder'?1.46:kind==='queen'?1.51:1.03);health.castShadow=false;health.visible=false;group.add(health);
 let badge;
 if(kind==='builder'){
  badge=new T.Sprite(badgeMat);badge.position.set(-.31,1.53,0);badge.scale.set(.29,.29,.29);badge.visible=false;group.add(badge);
 }
 group.position.set(e.x,height(e.x,e.y),e.y);scene.add(group);
 return {group,ch,ring,health,target:vec(e.x,e.y,height(e.x,e.y)),top,e,props,rig,badge,nextFx:0,shotAt:-99};

}
const ctx=canvas.getContext('2d');let mini;
export function update(v,selected,preview){
 if(lastMap!==v.map.seed||!mapGroup){mapArt(v);lastMap=v.map.seed}
 const present=new Set();
 for(const r of v.rocks){
  present.add(r.id);if(!rockMeshes.has(r.id)){
   const stone=shape(new T.DodecahedronGeometry(.46,1),faux('#6c6570'),r.x,height(r.x,r.y)+.22,r.y);stone.rotation.y=r.x*r.y;stone.scale.set(1,.95,1);rockMeshes.set(r.id,stone);mapGroup.add(stone)
  }
 }
 for(const w of v.wrecks){present.add(w.id);if(!rockMeshes.has(w.id)){const a=box(.45,.15,.38,inkMat,w.x,height(w.x,w.y)+.066,w.y);a.rotation.set(.12,w.x,.25);rockMeshes.set(w.id,a);mapGroup.add(a)}}
 for(const [id,m] of rockMeshes)if(!present.has(id)){mapGroup.remove(m);m.geometry.dispose();if(m.material!==inkMat)m.material.dispose();rockMeshes.delete(id)}
 const ids=new Set();
 for(const e of v.entities){
  ids.add(e.id);const s=spec[e.type];
  if(!units.has(e.id))units.set(e.id,unit(e,v.factions[e.team]??2));
  const instance=units.get(e.id),{ch,ring,health,target,badge}=instance;instance.e=e;
  if(badge)badge.visible=e.team===v.team;
  target.set(e.x,height(e.x,e.y),e.y);
  ch.position.y=s.fly?1.10:0;
  if(s.speed&&e.heading!==undefined)ch.rotation.y=Math.PI/2-e.heading;
  ch.scale.y=e.progress<1?Math.max(.18,e.progress):1;
  ring.visible=selected.has(e.id);
  health.visible=ring.visible||e.hp<e.max;health.scale.x=T.MathUtils.clamp(e.hp/e.max,.02,1);health.quaternion.copy(camera.quaternion);health.material=e.team===v.team?greenMat:redMat;
  ch.visible=true;
 }
 for(const [id,a] of units)if(!ids.has(id)){scene.remove(a.group);dispose(a.group);units.delete(id)}
 let fogChanged=false;
 for(let i=0;i<W*H;i++){
  const value=v.vis[i]?0:v.seen[i]?123:217;
  if(fogPixels[i]!==value){fogPixels[i]=value;fogChanged=true}
 }
 if(fogChanged)fogTex.needsUpdate=true;
 marker.visible=!!preview;
 if(preview){
  previewMat.color.set(preview.valid?'#61f1b1':'#ff716a');
  marker.children.forEach((m,i)=>{
   const dx=i%3-1,dz=Math.floor(i/3)-1,x=preview.x+dx,z=preview.y+dz;
   m.visible=Math.abs(dx)<=preview.r&&Math.abs(dz)<=preview.r;
   m.position.set(x,height(x,z)+.068,z);
  });
 }
 mini=v;
}
const FX_LIMIT=520, particles=[], previousShots=new Map();
let fxClock=0;
const fxGeometry=new T.BufferGeometry();
const fxAttrs={position:3,pigment:3,diameter:1,alpha:1,style:1};
for(const [key,n] of Object.entries(fxAttrs))fxGeometry.setAttribute(key,new T.BufferAttribute(new Float32Array(FX_LIMIT*n),n).setUsage(T.DynamicDrawUsage));
const fxMat=new T.ShaderMaterial({
 uniforms:{pixels:{value:1}},transparent:true,depthWrite:false,
 vertexShader:`
  uniform float pixels;
  attribute vec3 pigment; attribute float diameter; attribute float alpha; attribute float style;
  varying vec3 vColor; varying float vAlpha; varying float vStyle;
  void main(){vColor=pigment; vAlpha=alpha;vStyle=style;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(diameter*pixels,1.,90.);}
 `,
 fragmentShader:`
  varying vec3 vColor; varying float vAlpha; varying float vStyle;
  void main(){
   vec2 p=gl_PointCoord*2.-1.;
   float d=length(p);
   float edge=1.-smoothstep(.48,.99,d);
   if(vStyle>0.5){d=length(vec2(p.x*1.72,p.y));edge=1.-smoothstep(.24,.94,d);}
   if(vStyle>1.5){d=length(vec2(p.x*2.35,p.y));edge=1.-smoothstep(.18,.93,d);}
   if(edge<.013)discard;
   float hot=vStyle>0.5?(1.-smoothstep(.04,.67,d))*.24:0.;
   gl_FragColor=vec4(mix(vColor,vec3(1.,.80,.46),hot),vAlpha*edge);
   #include <colorspace_fragment>
  }
 `
});
const hearths=Array.from({length:3},()=>{const l=new T.PointLight('#ff8c35',0,2.1,2.0);scene.add(l);return l});
const fxPoints=new T.Points(fxGeometry,fxMat);fxPoints.frustumCulled=false;fxPoints.renderOrder=15;scene.add(fxPoints);
const tone={
 air:[.57,.58,.55], soot:[.18,.16,.17], white:[.80,.79,.69],
 ember:[.99,.23,.023], fire:[.98,.40,.033], dust:[.39,.31,.23],
 tracer:[.99,.51,.12]
};
const fxRnd=Math.random;
function particle(x,y,z,look,life,size,vx,vy,vz,grow=0,style=0,op=.72,fall=0){
 if(particles.length>=FX_LIMIT)return;
 particles.push({x,y,z,look,life,max:life,size,vx,vy,vz,grow,style,op,fall});
}
function chimney(x,y,z,hot=false){
 const look=hot&&fxRnd()<.57?tone.soot:tone.air;
 const a=.43+fxRnd()*.52;
 particle(x+(fxRnd()-.5)*.11,y,z+(fxRnd()-.5)*.1,look,.79+a*1.25,.25+fxRnd()*.17,
  -.30+(fxRnd()-.5)*.16,.60+fxRnd()*.41,.14,.42,0,.62);
 if(hot&&fxRnd()>.42)particle(x,y+.005,z,tone.ember,.35+fxRnd()*.28,.08,
  -.31+(fxRnd()-.5)*.4,.85+fxRnd()*.51,.16,.04,2,.97,1.82);
}
function flare(x,y,z,look=tone.fire){
 for(let i=0;i<5;i++){
  const t=fxRnd()*Math.PI*2,k=.11+fxRnd()*.76;
  particle(x,y,z,look,.20+fxRnd()*.34,.066+fxRnd()*.076,Math.cos(t)*k,.50+fxRnd()*.8,Math.sin(t)*k,.08,1,.97,2.1);
 }
}
const workTip=new T.Vector3(), moveAim=new T.Vector3();
function poseRig(actor,dt,full){
 const {rig,e,ch,group,target}=actor;
 if(!rig)return;
 rig.art.visible=full;rig.neutral.visible=!full;
 if(!full)return;
 const d=Math.hypot(target.x-group.position.x,target.z-group.position.z);
 const moving=d>.022;
 const b=e.type==='builder';
 const op=e.orders?.[0],job=b&&op?.kind==='build'?units.get(op.id)?.e:null;
 const reach=job?radius(job.type)+1.55:0;
 const task=!!job&&job.progress<1&&Math.hypot(job.x-e.x,job.y-e.y)<reach;
 const blend=1-Math.exp(-dt*12);
 rig.walk+=((moving?1:0)-rig.walk)*blend;
 rig.work+=((task?1:0)-rig.work)*blend;
 const speed=spec[e.type].speed||1;
 rig.gait+=dt*(5.2+speed*2.35)*(.23+.77*rig.walk);
 const w=rig.walk,s=Math.sin(rig.gait),work=rig.work,j=rig.joints,t=fxClock;
 const kick=Math.max(0,1-(t-actor.shotAt)*6.7);
 if(task){
  moveAim.set(job.x-e.x,0,job.y-e.y);
  const angle=Math.atan2(moveAim.x,moveAim.z);
  ch.rotation.y+=Math.atan2(Math.sin(angle-ch.rotation.y),Math.cos(angle-ch.rotation.y))*blend;
 }
 j.body.position.y=.052*w*Math.abs(s)+.006*Math.sin(t*3);
 j.torso.rotation.set(.049*w+.16*work-kick*.12,w*.13*s,.074*s*w);
 for(const [side,sign] of [['L',1],['R',-1]]){
  const gait=s*sign,hip=j['hip'+side],knee=j['knee'+side],foot=j['foot'+side];
  hip.rotation.x=.39*w*gait;
  knee.rotation.x=-.48*w*Math.max(0,-gait)+.059*work;
  foot.rotation.x=-hip.rotation.x-knee.rotation.x;
  const sh=j['shoulder'+side],el=j['elbow'+side];
  sh.rotation.x=-.22*w*gait-kick*(side==='R'?.42:.12)-work*(side==='L'?.83:.44);
  sh.rotation.z=sign*(.043+.11*work);
  el.rotation.x=-.15*w*Math.max(0,gait)+work*(-.28+.19*Math.sin(t*5.7+sign));
 }
 if(b){
  j.jawA.rotation.y=.27*work*(.58+.42*Math.sin(t*7.2));
  j.jawB.rotation.y=-j.jawA.rotation.y;
  j.toolL.rotation.z=.14*work*Math.sin(t*11);
 }
}
function activityFX(a){
 const e=a.e,{x,y,z}=a.group.position;
 if(fxClock<a.nextFx)return;
 const working=e.queue?.length||e.working;
 a.nextFx=fxClock+.18+fxRnd()*.19;
 if(e.progress<1){
  if(e.progress>.12&&fxRnd()>.39)flare(x+(fxRnd()-.5)*.6,y+.23+e.progress*.7,z+.28);
  return;
 }
 if(e.type==='queen'&&((e.summonUntil??0)>mini?.t||e.working)){
  for(let i=0;i<5;i++){const a=i*Math.PI*.4+fxRnd()*.4;particle(x+Math.cos(a)*.5,y+.2,z+Math.sin(a)*.5,tone.dust,.56,.27,Math.cos(a)*1.5,.42,Math.sin(a)*1.5,.33,0,.50);}
 }else if(e.type==='power'){
  chimney(x+.245,y+.87,z-.23,true);
  chimney(x-.29,y+.75,z-.20);
  if(fxRnd()>.30)flare(x,y+.155,z+.44,tone.ember);
 }else if(e.type==='mecworks'){
  chimney(x-.935,y+a.top+2.406,z-.728,true);
  if(working||fxRnd()>.38)chimney(x+1.014,y+a.top+1.526,z-.709,false);
  if(working&&fxRnd()>.24)flare(x+(fxRnd()-.5)*.8,y+a.top+.27,z+1.03);
 }else if(spec[e.type].factory){
  chimney(x-1.04,y+a.top+1.47,z-.74,!!working);
  if(working)chimney(x+1.04,y+a.top+1.47,z-.74,true);
 }else if(e.type==='mine'&&fxRnd()>.25){
  particle(x+(fxRnd()-.5)*.24,y+.19,z,tone.dust,.6,.21,-.19,.25,.13,.29,0,.45);
 }else if(e.type==='builder'&&a.rig?.work>.6){
  if(a.rig.art.visible){
   a.rig.joints.toolL.getWorldPosition(workTip);
   flare(workTip.x,workTip.y-.11,workTip.z+.09);
  }
  if(fxRnd()>.53)chimney(x-.24,y+1.05,z);
 }
}
function shotFX(f){
 const y0=height(...f.a)+(f.air?1.36:.52),y1=height(...f.b)+.31;
 const x=f.a[0],z=f.a[1], dx=f.b[0]-x,dz=f.b[1]-z;
 if(f.team!==2){
  for(const a of units.values())if(a.e.team===f.team&&Math.hypot(a.e.x-x,a.e.y-z)<.19){a.shotAt=fxClock;break}
  flare(x,y0,z);
  chimney(x,y0+.05,z);
  particle(x,y0,z,tone.tracer,.14,.08,dx/.14,(y1-y0)/.14,dz/.14,.025,1,.98);
 }
 for(let i=0;i<4;i++){const a=i*Math.PI/2+fxRnd()*.8;
  particle(f.b[0],y1,f.b[1],f.team===2?tone.dust:tone.fire,.27+fxRnd()*.25,.095,Math.cos(a)*1.3,1.1,Math.sin(a)*1.3,.10,2,.83,3.8);
 }
}
export function draw(fx,dt=.016){
 fxClock+=dt;climate.value=fxClock;
 const work=[];
 const unitsInFrame=Array.from(units.values());
 if(unitsInFrame.length>32)unitsInFrame.sort((a,b)=>a.group.position.distanceToSquared(center)-b.group.position.distanceToSquared(center));
 let rigBudget=30;
 for(const a of unitsInFrame){
  if(a.rig)poseRig(a,dt,zoom<24&&rigBudget-->0&&a.group.position.distanceToSquared(center)<(zoom*.94)**2);
  a.group.position.lerp(a.target,Math.min(1,dt*14));
  for(const [i,p] of a.props.entries())p.rotation.z+=dt*(i%2?-1:1)*27;
  activityFX(a);
  if(a.e.progress>=1&&(a.e.type==='power'||(a.e.type==='mecworks'&&(a.e.working||a.e.queue?.length))))work.push(a);
 }
 work.sort((a,b)=>a.group.position.distanceToSquared(center)-b.group.position.distanceToSquared(center));
 for(let j=0;j<hearths.length;j++){
  const l=hearths[j],a=work[j];
  if(a){const {x,y,z}=a.group.position;const fire=a.e.type==='power';
   l.position.set(x,y+a.top+(fire?.23:.32),z+(fire?.48:1.35));
   l.intensity=(fire?3.9:5.2)*(.91+.09*Math.sin(fxClock*15+j)*Math.cos(fxClock*11));}
  else l.intensity=0;
 }
 for(const f of fx){
  const key=f.id??(f.team+'|'+f.a.join(',')+'|'+f.b.join(',')+'|'+((mini?.t??0)+f.ttl).toFixed(2));
  if(!previousShots.has(key)){shotFX(f);previousShots.set(key,fxClock+1.2)}
 }
 for(const [key,end] of previousShots)if(end<fxClock)previousShots.delete(key);
 let i=0;
 for(let j=particles.length-1;j>=0;j--){
  const p=particles[j];p.life-=dt;
  if(p.life<=0){particles[j]=particles.at(-1);particles.pop();continue}
  p.x+=dt*p.vx;p.y+=dt*p.vy;p.z+=dt*p.vz;p.vy-=dt*p.fall;p.size+=dt*p.grow;
  const u=p.life/p.max;
  fxGeometry.attributes.position.setXYZ(i,p.x,p.y,p.z);
  fxGeometry.attributes.pigment.setXYZ(i,...p.look);
  fxGeometry.attributes.diameter.setX(i,p.size);
  fxGeometry.attributes.alpha.setX(i,p.op*Math.min(1,(1-u)*7)*Math.pow(u,.74));
  fxGeometry.attributes.style.setX(i,p.style);
  i++;
 }
 for(const key of Object.keys(fxAttrs))fxGeometry.attributes[key].needsUpdate=true;
 fxGeometry.setDrawRange(0,i);
 fxMat.uniforms.pixels.value=gfx.domElement.height/zoom;
 gfx.render(scene,camera);
}
export function mapDraw(){
 if(!mini)return;
 const cw=canvas.width/W,ch=canvas.height/H;
 ctx.fillStyle='#4e6947';ctx.fillRect(0,0,canvas.width,canvas.height);
 for(const a of mini.map.water){ctx.fillStyle='#386e86';ctx.fillRect(a%W*cw,Math.floor(a/W)*ch,cw+.3,ch+.3)}
 for(let i=0;i<mini.vis.length;i++)if(!mini.vis[i]){ctx.fillStyle=mini.seen[i]?'#141c3190':'#101522c0';ctx.fillRect(i%W*cw,Math.floor(i/W)*ch,cw+.4,ch+.4)}
 for(const [x,y] of mini.map.deposits){ctx.fillStyle='#e8ca85';ctx.fillRect((x+.4)*cw,(y+.4)*ch,2,2)}
 for(const u of mini.entities){ctx.fillStyle=u.team===mini.team?'#ffcf84':'#ff8992';ctx.fillRect((u.x+.2)*cw,(u.y+.2)*ch,4,4)}
 ctx.strokeStyle='#c9d5d9';ctx.strokeRect((center.x-3.5)*cw,(center.z-3.5)*ch,8*cw,8*ch);
}
