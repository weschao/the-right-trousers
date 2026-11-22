import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

for(const name of ['veo_view_model.js','veo_field_model.js'])vm.runInThisContext(fs.readFileSync(new URL(`../web/${name}`,import.meta.url),'utf8'));
const {VeoField}=globalThis;

// a distortion-free Veo-like rig: two lenses 3 inches apart, turned 45 degrees left and right, 60 degrees across
// each side of their axes, so they overlap by 30 degrees straight ahead
function turned(yaw,x){const c=Math.cos(yaw),s=Math.sin(yaw);return [[c,0,s,x],[0,1,0,0],[-s,0,c,0],[0,0,0,1]];}
const lens={horizontalScale:3840/2048,verticalMapping:{...VeoField.VEO_ROW_PACKING},
 cameraMatrices:[0,1].map(()=>[[1100,0,1920],[0,1100,1080],[0,0,1]]),distortions:[0,1].map(()=>Array(8).fill(0)),
 lensToRig:[turned(-Math.PI/4,-0.0381),turned(Math.PI/4,0.0381)]};
const toward=(yawDegrees,pitchDegrees)=>{const yaw=yawDegrees*Math.PI/180,pitch=pitchDegrees*Math.PI/180;return [Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];};
const shareOf=(samples,index)=>samples.find(sample=>sample.lens===index)?.weight??0;

test('inside the overlap each side of the seam comes from one lens, not an average of both',()=>{
 for(const [yaw,heaviest] of [[-12,0],[-3,0],[3,1],[12,1]]){
  const samples=VeoField.sampleDirection(lens,toward(yaw,5),null);
  assert.equal(samples.length,2,`both lenses see ${yaw} degrees`);
  assert.equal(samples[0].lens,heaviest);
  assert.ok(samples[0].weight>0.99,`${yaw} degrees: ${samples[0].weight}`);
 }
 const middle=VeoField.sampleDirection(lens,toward(0,5),null);
 assert.ok(Math.abs(shareOf(middle,0)-0.5)<1e-9&&Math.abs(shareOf(middle,1)-0.5)<1e-9);
 // where only one lens sees, it is used whichever side of the seam the point is
 assert.deepEqual(VeoField.sampleDirection(lens,toward(-40,5),null).map(sample=>[sample.lens,sample.weight]),[[0,1]]);
});

test('the seam blends across 0.3 m at the ground point, as in Veo\'s player',()=>{
 const ground={down:[0,1,0],heightMetres:5};
 // ground points 10 m ahead, offset sideways from the seam plane
 for(const [offset,second] of [[-0.2,0],[-0.15,0],[-0.075,0.25],[0,0.5],[0.075,0.75],[0.15,1],[0.2,1]]){
  const point=[offset,5,10],length=Math.hypot(...point),direction=point.map(value=>value/length);
  const samples=VeoField.sampleDirection(lens,direction,ground);
  assert.equal(samples.length,2);
  // the 0.001 floor leaves a lens fully off the seam a thousandth of the weight
  assert.ok(Math.abs(shareOf(samples,1)-second)<0.0011,`${offset} m: ${shareOf(samples,1)}`);
 }
 // with no ground known, or beyond 20 m, the strip is 0.3 m at 20 m out: 0.43 degrees either side
 const strip=Math.atan(0.15/20)*180/Math.PI;
 assert.ok(shareOf(VeoField.sampleDirection(lens,toward(strip*1.01,5),null),1)>0.998);
 assert.ok(Math.abs(shareOf(VeoField.sampleDirection(lens,toward(strip/2,5),null),1)-0.75)<0.001);
 assert.ok(shareOf(VeoField.sampleDirection(lens,toward(strip*1.01,-2),ground),1)>0.998);
});

test('the lens file gives Veo\'s own ground: down is camera2world\'s second row, height minus its y',()=>{
 // the alignment block of a real .veo file (Lotus 9/26), cut to what lensFromVeoFile reads
 const alignment={lens_left2camera:'0.70292115,0.18238118,-0.68748772,-0.039,0,0.966,0.258,0,0.711,-0.184,0.679,0,0,0,0,1',
  lens_right2camera:'0.704,-0.18,0.687,0.039,0,0.967,0.255,0,-0.71,-0.18,0.681,0,0,0,0,1',
  distortion_left:'0.8,0.109,0,0,0.0013,1.155,0.297,0.0127,0,0,0,0,0,0',distortion_right:'0.8,0.109,0,0,0.0013,1.155,0.297,0.0127,0,0,0,0,0,0',
  intrinsic_left:'2248.7,0,1915.7,0,2248.7,1065.2,0,0,1',intrinsic_right:'2243.4,0,1939.8,0,2243.4,1066.8,0,0,1',
  camera2world:'0.99631566,0.01605469,-0.08423197,-0.05128174,-0.01914318,0.99918735,-0.03542826,-5.61930847,0.08358347,0.03690948,0.99581722,-24.32151031,0,0,0,1'};
 const lens=VeoField.lensFromVeoFile({calibration_version:'6.2',alignment});
 assert.ok(Math.abs(lens.groundPlane.heightMetres-5.6193)<1e-4);
 const expected=[-0.01914318,0.99918735,-0.03542826],length=Math.hypot(...expected);
 assert.ok(lens.groundPlane.down.every((value,axis)=>Math.abs(value-expected[axis]/length)<1e-12));
 const {camera2world,...withoutPose}=alignment;
 assert.equal(VeoField.lensFromVeoFile({calibration_version:'6.2',alignment:withoutPose}).groundPlane,null);
 assert.throws(()=>VeoField.lensFromVeoFile({calibration_version:'6.2',alignment:{...alignment,camera2world:'1,0,0,0,0,1,0,2,0,0,1,0,0,0,0,1'}}),/above the ground/);
});

test('both renderers set every uniform the two-lens shader reads',()=>{
 const clicker=fs.readFileSync(new URL('../web/veo_field_clicker.html',import.meta.url),'utf8');
 const exporter=fs.readFileSync(new URL('../web/footage-export.js',import.meta.url),'utf8');
 const shader=clicker.slice(clicker.indexOf('const FRAGMENT_SHADER'),clicker.indexOf('let gl = null'));
 const names=[...shader.matchAll(/uniform \w+ (\w+)/g)].map(match=>match[1]);
 assert.ok(names.includes('seamBlend')&&names.includes('seamReach'));
 // an unset float uniform reads 0: a seam blend of 0 divides by zero and blacks out the overlap
 for(const name of names){
  // switches left at 0 on purpose: the clicker never draws the export's sphere, the export needs no pitch and
  // never draws flat or from a 360 file
  if(name!=='sphericalProjection')assert.match(clicker,new RegExp(`uniforms\\.${name}\\b`),`the clicker never sets ${name}`);
  if(!['tanPitch','flatProjection','equirectangular'].includes(name))assert.match(exporter,new RegExp(`at\\('${name}'\\)`),`the export never sets ${name}`);
 }
});
