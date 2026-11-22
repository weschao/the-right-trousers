import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {enhancedEnabled,enhancedMarkup} from '../web/enhanced-tracker.js';

// the geometry files are plain scripts that attach themselves to the global object, as in the page
for(const name of ['veo_view_model.js','veo_field_model.js'])vm.runInThisContext(fs.readFileSync(new URL(`../web/${name}`,import.meta.url),'utf8'));
const {VeoView,VeoField}=globalThis;
const lens=VeoField.equirectangularLens();

// a synthetic 360 camera 3.5 yd up, 5 yd behind the y = 0 sideline at midfield, turned 0.7 rad off the field's
// centre so the field does not sit in the middle of the frame. field frame: x along the field, y across, z up
const field={length:110,width:40,endzone:20,aSide:'left',yZeroSide:'near'};
const camera={x:55,y:-5,height:3.5,yaw:0.7};
function rigDirection(point){
 const world=[point.x-camera.x,point.y-camera.y,-camera.height];
 const right=[Math.cos(camera.yaw),Math.sin(camera.yaw),0],down=[0,0,-1],forward=[-Math.sin(camera.yaw),Math.cos(camera.yaw),0];
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 return [dot(world,right),dot(world,down),dot(world,forward)];
}
const pixelOf=point=>VeoView.directionToEquirectangular(rigDirection(point));

test('equirectangular pixels and directions round-trip in 2048-unit coordinates',()=>{
 for(const [u,v] of [[1024,1024],[0.5,700],[2047.5,1500],[300,10],[1800,2040]]){
  const back=VeoView.directionToEquirectangular(VeoView.equirectangularDirection(u,v));
  assert.ok(Math.abs(back.u-u)<1e-9&&Math.abs(back.v-v)<1e-9,`${u},${v} came back as ${back.u},${back.v}`);
 }
 // straight ahead is the frame's centre, straight down its bottom edge, the rig's right a quarter turn right
 assert.deepEqual(VeoView.directionToEquirectangular([0,0,1]),{u:1024,v:1024});
 assert.equal(VeoView.directionToEquirectangular([0,1,0]).v,2048);
 assert.equal(VeoView.directionToEquirectangular([1,0,0]).u,1536);
 const sample=VeoField.sampleDirection(lens,[1,0,0],{down:[0,1,0],heightMetres:3});
 assert.equal(sample.length,1);assert.equal(sample[0].weight,1);assert.equal(sample[0].u,1536);
 assert.deepEqual(VeoField.pixelToViewDirection(lens,1536,1024,{down:[0,1,0],heightMetres:3}).map(v=>Math.round(v*1e9)/1e9+0),[1,0,0]);
});

test('cones clicked on a 360 video fit the camera and map clicks to the right yards',()=>{
 const positions=VeoField.conePositions(field);
 for(const names of [['A_goal_near','A_back_far','B_goal_far','B_back_near'],Object.keys(positions)]){
  const cones=Object.fromEntries(names.map(name=>[name,{...pixelOf(positions[name]),seconds:1}]));
  const fit=VeoField.fitField(lens,cones,field,null);
  assert.ok(Math.abs(fit.camera.heightYards-camera.height)<1e-6,`height ${fit.camera.heightYards}`);
  assert.ok(Math.max(...Object.values(fit.misses))<1e-6);
  for(const point of [{x:55,y:20},{x:3,y:38},{x:104,y:1},{x:37.5,y:12.25}]){
   const pixel=pixelOf(point),found=VeoField.pixelToField(lens,fit,null,1,pixel.u,pixel.v);
   assert.ok(Math.hypot(found.x-point.x,found.y-point.y)<1e-6,`${JSON.stringify(point)} -> ${JSON.stringify(found)}`);
   const direction=VeoField.fieldToDirection(fit,null,1,point),expected=rigDirection(point),length=Math.hypot(...expected);
   assert.ok(direction.every((value,axis)=>Math.abs(value-expected[axis]/length)<1e-9));
  }
  // the sky is not the ground
  assert.equal(VeoField.pixelToField(lens,fit,null,1,1024,500),null);
 }
 // labels mirrored near-for-far are caught, as for the Veo
 const mirrored=Object.fromEntries(Object.entries(positions).map(([name,point])=>[name.replace(/near|far/,side=>side==='near'?'far':'near'),{...pixelOf(point),seconds:1}]));
 assert.throws(()=>VeoField.fitField(lens,mirrored,field,null),/below the ground/);
});

test('a 360 view shows the whole horizon and turns all the way round',()=>{
 const whole=VeoField.wholeView(1200,600,true);
 assert.equal(whole.sphere,true);assert.ok(Math.abs(whole.fieldOfView-2*Math.PI)<1e-12);
 assert.ok(VeoField.wholeView(1200,600).fieldOfView<2*Math.PI);
 const turned=VeoField.clampView({...whole,fieldOfView:1,yaw:3.5});
 assert.ok(Math.abs(turned.yaw-(3.5-2*Math.PI))<1e-12);
 assert.equal(VeoField.clampView({...whole,sphere:false,yaw:3.5}).yaw,VeoField.LIMITS.yaw);
 // a drag across the seam behind the camera keeps the picked-up point under the cursor
 const view={...whole,fieldOfView:1.2,yaw:Math.PI-0.05};
 const held=VeoField.screenToDirection(view,600,300),panned=VeoField.panBy(view,600,300,300,300),at=VeoField.directionToScreen(panned,held);
 assert.ok(Math.hypot(at.x-300,at.y-300)<0.01,JSON.stringify(at));
});

test('local footage turns on the tracker without a Veo link and keys the viewer by file name',()=>{
 const game={id:'g1',enhancedTracker:true,localFootage:{name:'game-360.mp4',size:10},videoLink:'https://youtu.be/abcdefghijk'};
 assert.equal(enhancedEnabled(game),true);
 assert.equal(enhancedEnabled({...game,enhancedTracker:false}),false);
 assert.match(enhancedMarkup(game),/data-enhanced-link="local:game-360.mp4"/);
});
