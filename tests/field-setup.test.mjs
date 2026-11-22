import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {FIELD,FIELD_PRESETS,fieldPresetId,fieldProblem,pullMetrics} from '../web/core.js';

test('field presets: 7v7 grass is the default field and 5v5 beach is WFDF 75 x 25 m with 15 m end zones in yards',()=>{
 assert.deepEqual(FIELD_PRESETS.map(preset=>preset.id),['grass','beach']);
 assert.equal(FIELD_PRESETS[0].field,FIELD);
 assert.deepEqual(FIELD_PRESETS[1].field,{length:82,width:27.3,endzone:16.4,brick:16.4,unit:'yd'});
 assert.equal(fieldPresetId({...FIELD}),'grass');
 assert.equal(fieldPresetId({...FIELD_PRESETS[1].field}),'beach');
 assert.equal(fieldPresetId({...FIELD,width:37}),'custom');
});
test('a field needs end zones that fit inside its length and a positive width',()=>{
 assert.equal(fieldProblem(FIELD),null);
 for(const field of [{...FIELD,endzone:55},{...FIELD,endzone:0},{...FIELD,width:0},{...FIELD,length:Number('')||NaN}])assert.ok(fieldProblem(field),JSON.stringify(field));
});
test('the out-of-bounds pull brick follows the field brick distance',()=>{
 const beach=FIELD_PRESETS[1].field,point={direction:1};
 const at=x=>pullMetrics({side:'them',location:{x,y:beach.width/2}},point,beach).outOfBounds;
 const brickX=[beach.endzone+beach.brick,beach.length-beach.endzone-beach.brick];
 assert.ok(brickX.some(x=>at(x)));
 assert.ok(!at(FIELD.endzone+FIELD.brick)&&!at(beach.length-FIELD.endzone-FIELD.brick));
});

// the real VeoTracker.connect with the page's DOM and actions stubbed
const source=fs.readFileSync(new URL('../web/veo_field_clicker.html',import.meta.url),'utf8');
function connectWith(connection){
 const calls=[],stub=()=>({hidden:false,disabled:false,style:{},firstChild:{},append(){},setAttribute(){},value:''});
 const context=vm.createContext({window:{},state:{field:{length:110,width:40,endzone:20,aSide:'right',yZeroSide:'near'}},stage:{style:{},append(){}},document:{body:{classList:{add(){}}}},element:stub,setScoreboard(){},trackerRefresh(){},say(){},refresh(){},
  ACTIONS:{importSession(record){calls.push(['importSession']);context.state.field={...record.field_yards};},setField(changes){calls.push(['setField',changes]);context.state.field={...context.state.field,...changes};},loadEquirectangular(){},enterLinks:async()=>{},loadLocalFile(){}}});
 const start=source.indexOf('window.VeoTracker = {'),end=source.indexOf('  setClickToPlay(',start);
 vm.runInContext('let trackerConnection,trackerOpening,trackerPendingSeek,trackerDirty=false;'+source.slice(start,end)+'};globalThis.dirty=()=>trackerDirty;',context);
 context.window.VeoTracker.connect(connection);
 return {calls,field:context.state.field,dirty:context.dirty()};
}
test('Video setup copies the game field over the size saved in the session and keeps the session orientation',()=>{
 const session={field_yards:{length:110,width:40,endzone:20,aSide:'left',yZeroSide:'far'},video_time:0};
 const beach=connectWith({session,field:FIELD_PRESETS[1].field});
 assert.deepEqual(beach.field,{length:82,width:27.3,endzone:16.4,aSide:'left',yZeroSide:'far'});
 assert.equal(beach.dirty,true,'the corrected session is saved back to the game');
 const same=connectWith({session,field:FIELD});
 assert.deepEqual(same.calls,[['importSession']]);assert.equal(same.dirty,false);
 const fresh=connectWith({url:'https://app.veo.co/x',field:FIELD_PRESETS[1].field});
 assert.equal(fresh.field.width,27.3);
});

test('a brick mark must sit between its goal line and midfield, and a changed brick is a custom field',()=>{
 assert.equal(fieldProblem({...FIELD,brick:35}),null);
 assert.match(fieldProblem({...FIELD,brick:35.1}),/at most 35 yd/);
 assert.match(fieldProblem({...FIELD,brick:0}),/brick/);
 assert.equal(fieldPresetId({...FIELD,brick:18}),'custom');
});
