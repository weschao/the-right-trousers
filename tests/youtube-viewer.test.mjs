import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {videoSource} from '../web/video.js';
import {enhancedEnabled,enhancedMarkup,EnhancedConnection} from '../web/enhanced-tracker.js';
import {playerProjection} from '../web/player-projection.js';
import {zoomSphere,panSphere,clampSphere,wholeFlat,clampFlat,zoomFlat,panFlat,FIELD_OF_VIEW_RANGE,FLAT_SCALE_RANGE} from '../web/youtube-view.js';

// runs the viewer's module script against a fake DOM and a fake YouTube IFrame API
function viewer({spherical=true,storage={}}={}){
 const html=fs.readFileSync(new URL('../web/youtube_viewer.html',import.meta.url),'utf8');
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm,'');
 const fakeElement=()=>({style:{},textContent:'',value:'',disabled:false,listeners:{},classes:new Set(),classList:{add(){},remove(){},toggle(name,on){this.owner.classes[on?'add':'delete'](name);}},attributes:{},setAttribute(name,value){this.attributes[name]=value;},addEventListener(type,handler){this.listeners[type]=handler;},getBoundingClientRect:()=>({left:0,top:0,width:800,height:400}),focus(){this.focused=true;},setPointerCapture(){}});
 const elements={},calls=[],head=[],resizeCallbacks=[],documentListeners={};let youtubeTime=0,state=-1,rate=1,options,sphere={yaw:0,pitch:0,roll:0,fov:100};
 const YT={PlayerState:{PLAYING:1},Player:class{constructor(id,playerOptions){options=playerOptions;calls.push(['create',id,playerOptions.videoId]);}
  seekTo(seconds){youtubeTime=seconds;calls.push(['seek',seconds]);}getCurrentTime(){return youtubeTime;}getDuration(){return 600;}getPlayerState(){return state;}
  playVideo(){state=1;calls.push(['play']);}pauseVideo(){state=2;calls.push(['pause']);}getPlaybackRate(){return rate;}loadModule(name){calls.push(['load',name]);}unloadModule(name){calls.push(['unload',name]);}setPlaybackRate(value){rate=value;calls.push(['rate',value]);}getAvailableQualityLevels(){return ['hd2160','hd1080','auto'];}getPlaybackQuality(){return 'hd2160';}
  getSphericalProperties(){return spherical?{...sphere}:{};}setSphericalProperties(value){calls.push(['sphere',value]);}}};
 const window={};
 const document={getElementById:id=>elements[id]??=(element=>(element.classList.owner=element,element))(fakeElement()),addEventListener(type,handler){documentListeners[type]=handler;},createElement:()=>({}),head:{append(node){head.push(node);window.YT=YT;window.onYouTubeIframeAPIReady();}}};
 const context=vm.createContext({window,document,location:{protocol:'http:',origin:'http://localhost:4174'},performance:{now:()=>Date.now()},localStorage:{getItem:key=>storage[key]??null,setItem(key,value){storage[key]=value;}},ResizeObserver:class{constructor(callback){resizeCallbacks.push(callback);}observe(){}},setInterval:()=>0,
  videoSource,zoomSphere,panSphere,wholeFlat,clampFlat,zoomFlat,panFlat,Promise,Error,Math,Number,String});
 vm.runInContext(script,context);
 // a real ResizeObserver reports the stage once on load
 resizeCallbacks.forEach(callback=>callback());
 const key=(name,extra={})=>{let prevented=false;documentListeners.keydown({key:name,target:{id:'',closest:()=>null},preventDefault(){prevented=true;},...extra});return prevented;};
 return {api:window.VeoTracker,actions:window.YoutubeViewer,calls,elements,head,key,storage,stateChange:data=>options.events.onStateChange({data}),ready:()=>options.events.onReady(),error:code=>options.events.onError({data:code}),setTime:value=>{youtubeTime=value;},options:()=>options};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));

test('YouTube viewer seeks on the charted clock: veo seconds minus the video start offset',async()=>{
 const h=viewer(),readies=[];
 h.api.connect({youtube:'https://youtu.be/abcdefghijk',session:{video_start_veo_seconds:30},onReady:ready=>readies.push(ready)});
 h.api.seekVeo(100);await flush();
 assert.deepEqual(h.calls[0],['create','player','abcdefghijk']);
 assert.equal(h.api.ready(),false);assert.deepEqual(readies,[]);
 h.ready();
 assert.deepEqual(h.calls.slice(1),[['seek',70],['unload','captions']]);assert.deepEqual(readies,[true]);assert.equal(h.api.ready(),true);assert.equal(h.elements.notice.textContent,'');
 h.api.seekVeo(45.5);assert.deepEqual(h.calls.at(-1),['seek',15.5]);
 h.api.seekVeo(10);assert.deepEqual(h.calls.at(-1),['seek',0]);
 h.setTime(12);assert.equal(h.api.seconds(),42);
 assert.equal(h.api.handlePlaybackKey('ArrowRight',true),true);assert.deepEqual(h.calls.at(-1),['seek',72]);
 assert.equal(h.api.handlePlaybackKey(' '),true);assert.deepEqual(h.calls.at(-1),['play']);
 assert.equal(h.api.handlePlaybackKey(' '),true);assert.deepEqual(h.calls.at(-1),['pause']);
 assert.equal(h.api.handlePlaybackKey('>'),true);assert.deepEqual(h.calls.at(-1),['rate',1.25]);
 assert.equal(h.api.handlePlaybackKey('x'),false);
 h.error(150);assert.equal(h.elements.notice.textContent,'The video owner does not allow embedding.');
});

test('YouTube viewer rejects a link that is not a YouTube video and loads nothing',()=>{
 const h=viewer();h.api.connect({youtube:'https://app.veo.co/matches/game/'});
 assert.equal(h.head.length,0);assert.equal(h.elements.notice.textContent,'The YouTube link is not valid.');
 assert.equal(h.api.handlePlaybackKey(' '),false);
});

test('the viewer exposes every part of the clicker API the app calls',()=>{
 const h=viewer(),clicker=fs.readFileSync(new URL('../web/veo_field_clicker.html',import.meta.url),'utf8');
 const surface=clicker.slice(clicker.indexOf('window.VeoTracker = {'),clicker.indexOf("element('close-setup-panel').addEventListener"));
 const names=[...surface.matchAll(/^\s{2}(\w+)(?=[(:,])/gm)].map(match=>match[1]);
 assert.ok(names.length>15);
 for(const name of names)assert.ok(name in h.api,`missing ${name}`);
});

test('a YouTube embed enables the enhanced viewer and swaps in the YouTube player',()=>{
 const game={id:'g1',videoLink:'',finished:true,enhancedTracker:true,youtubeEmbedLink:'https://www.youtube.com/watch?v=abcdefghijk'};
 assert.equal(enhancedEnabled(game),true);assert.equal(enhancedEnabled({...game,enhancedTracker:false}),false);
 // reopened: view only cannot chart, so the game goes back to the plain pitch or its Veo video
 assert.equal(enhancedEnabled({...game,finished:false}),false);
 const reopened=enhancedMarkup({...game,finished:false,videoLink:'https://app.veo.co/matches/game/'});
 assert.match(reopened,/src="\.\/veo_field_clicker\.html"/);assert.match(reopened,/data-enhanced-link="https:\/\/app\.veo\.co/);
 const markup=enhancedMarkup(game);
 assert.match(markup,/src="\.\/youtube_viewer\.html"/);assert.match(markup,/data-enhanced-link="youtube:https/);
 const veo=enhancedMarkup({...game,youtubeEmbedLink:undefined,videoLink:'https://app.veo.co/matches/game/'});
 assert.match(veo,/src="\.\/veo_field_clicker\.html"/);
 let connected;const frame={addEventListener(){},contentWindow:{VeoTracker:{connect:value=>{connected=value;},seekVeo(){}}}};
 new EnhancedConnection(frame,game).start();
 assert.equal(connected.youtube,game.youtubeEmbedLink);
});

test('the cloud player offers the native viewer for YouTube-embedded games',()=>{
 const game=(id,extra)=>({id,teamId:'t',opponentTeamId:null,opponent:'Them',date:'2026-11-01',finished:true,enhancedTracker:true,field:{length:110,width:40,endzone:20,brick:20},events:[],opponents:[],...extra});
 const library={teams:[{id:'t',name:'Us',players:[{id:'p',name:'Player'}]}],games:[
  game('youtube',{videoLink:'',youtubeEmbedLink:'https://youtu.be/abcdefghijk',veoSession:{video_start_veo_seconds:30}}),
  game('veo',{videoLink:'https://app.veo.co/matches/game/'}),
  game('plain',{videoLink:'https://youtu.be/abcdefghijk'}),
  game('reopened',{finished:false,videoLink:'',youtubeEmbedLink:'https://youtu.be/abcdefghijk'})]};
 const viewers=playerProjection(library,'t','p').viewers;
 assert.deepEqual(Object.keys(viewers).sort(),['veo','youtube']);
 assert.equal(viewers.youtube.youtubeEmbedLink,'https://youtu.be/abcdefghijk');assert.equal(viewers.youtube.veoSession.video_start_veo_seconds,30);
 assert.equal(enhancedMarkup(viewers.youtube).includes('youtube_viewer.html'),true);
});

test('YouTube viewer hides YouTube controls and steers 360 video through its spherical view',async()=>{
 const h=viewer();h.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();h.ready();
 assert.equal(h.options().playerVars.controls,0);assert.equal(h.elements.play.disabled,false);
 const gesture=h.elements.gesture;
 gesture.listeners.pointerdown({button:0,clientX:400,clientY:200,pointerId:1,preventDefault(){}});
 gesture.listeners.pointermove({clientX:500,clientY:200});gesture.listeners.pointerup({});
 const turned=h.calls.filter(call=>call[0]==='sphere').at(-1)[1];
 assert.ok(turned.yaw>0&&turned.yaw<90,`dragging right turns YouTube's yaw up (scene follows the cursor): ${turned.yaw}`);
 assert.ok(!h.calls.some(call=>call[0]==='play'),'a drag is not a click');
 let wheelPrevented=false;gesture.listeners.wheel({clientX:400,clientY:200,deltaY:-100,preventDefault(){wheelPrevented=true;}});
 // the second gesture builds on the view just sent, not on YouTube's stale reading
 const zoomed=h.calls.filter(call=>call[0]==='sphere').at(-1)[1];
 assert.equal(wheelPrevented,true);assert.ok(Math.abs(zoomed.fov-100/1.077)<1e-9);assert.ok(Math.abs(zoomed.yaw-turned.yaw)<1e-9);
 gesture.listeners.pointerdown({button:0,clientX:300,clientY:100,pointerId:1,preventDefault(){}});gesture.listeners.pointerup({});
 assert.deepEqual(h.calls.at(-1),['play'],'a click toggles playback');
 assert.equal(h.api.handlePlaybackKey('r'),false,'the app never forwards R');assert.equal(h.key('r'),true);assert.deepEqual(JSON.parse(JSON.stringify(h.calls.filter(call=>call[0]==='sphere').at(-1)[1])),{yaw:0,pitch:0,roll:0,fov:100});
});

test('YouTube viewer zooms a flat video by enlarging the player about the cursor',async()=>{
 const h=viewer({spherical:false});h.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();h.ready();
 h.elements.gesture.listeners.wheel({clientX:200,clientY:100,deltaY:-300,preventDefault(){}});
 const scale=Math.pow(1.077,3),style=h.elements['player-frame'].style;
 assert.equal(style.width,800*scale+'px');assert.equal(style.left,200-200*scale+'px');assert.equal(style.top,100-100*scale+'px');
 assert.ok(!h.calls.some(call=>call[0]==='sphere'));
 h.actions.resetView();assert.equal(style.width,'800px');assert.equal(style.left,'0px');
});

test('sphere pan and zoom: the point under the cursor stays there, and the view stays in range',()=>{
 const view={yaw:10,pitch:0,roll:0,fov:100,width:900,height:600},focal=450/Math.tan(50*Math.PI/180),angle=pixels=>Math.atan(pixels/focal)*180/Math.PI;
 const panned=panSphere(view,300,300,450,300);
 assert.ok(Math.abs(panned.yaw-(10+angle(150)))<1e-9);assert.equal(panned.pitch,0);
 assert.ok(Math.abs(panSphere(view,450,200,450,300).pitch-angle(100))<1e-9,'dragging down looks up');
 assert.ok(Math.abs(panSphere({...view,yaw:350},450,300,300,300).yaw-(350-angle(150)))<1e-9);
 assert.ok(Math.abs(panSphere({...view,yaw:1},300,300,450,300).yaw-((1+angle(150))%360))<1e-9);
 assert.equal(panSphere(view,450,0,450,600).pitch<=90,true);
 const zoomedAtCentre=zoomSphere(view,450,300,-100);
 assert.ok(Math.abs(zoomedAtCentre.fov-100/1.077)<1e-9);assert.equal(zoomedAtCentre.yaw,10);
 // a trackpad swipe counts as at most three notches
 assert.ok(Math.abs(zoomSphere(view,450,300,-5000).fov-100/Math.pow(1.077,3))<1e-9);
 const offCentre=zoomSphere(view,700,300,-100),newFocal=450/Math.tan(offCentre.fov/2*Math.PI/180);
 assert.ok(Math.abs((offCentre.yaw-10)+(angle(250)-Math.atan(250/newFocal)*180/Math.PI))<1e-9,'zooming right of centre turns right (YouTube yaw falls) by the angle the cursor point would have slid');
 let limit=view;for(let i=0;i<100;i++)limit=zoomSphere(limit,450,300,-300);assert.equal(limit.fov,FIELD_OF_VIEW_RANGE[0]);
 for(let i=0;i<100;i++)limit=zoomSphere(limit,450,300,300);assert.equal(limit.fov,FIELD_OF_VIEW_RANGE[1]);
 assert.deepEqual(clampSphere({yaw:-30,pitch:120,fov:10}),{yaw:330,pitch:90,fov:30});
});

test('flat pan and zoom keep the cursor point fixed and the stage covered',()=>{
 const whole=wholeFlat(800,400),zoomed=zoomFlat(whole,200,100,-200),scale=1.077**2;
 assert.ok(Math.abs(zoomed.scale-scale)<1e-12);
 assert.ok(Math.abs((200-zoomed.x)/zoomed.scale-200)<1e-9&&Math.abs((100-zoomed.y)/zoomed.scale-100)<1e-9,'source point under the cursor is unchanged');
 assert.deepEqual(panFlat(whole,0,0,50,50),whole,'nothing to pan at scale 1');
 const panned=panFlat(zoomed,0,0,-1e6,-1e6);assert.equal(panned.x,800*(1-zoomed.scale));assert.equal(panned.y,400*(1-zoomed.scale));
 let out=zoomed;for(let i=0;i<100;i++)out=zoomFlat(out,0,0,300);assert.deepEqual(out,whole);
 for(let i=0;i<100;i++)out=zoomFlat(out,0,0,-300);assert.equal(out.scale,FLAT_SCALE_RANGE[1]);
 assert.deepEqual(clampFlat({...whole,scale:0.5,x:20,y:20}),whole);
});

test('embedding YouTube fills an empty video link and never replaces an existing one',()=>{
 const source=fs.readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('function embedYoutube()'),source.indexOf('// the file stays on this device')>0?source.indexOf('// The file stays on this device'):undefined);
 const save=body.match(/const save=async link=>\{(.*?)closeModal\(\);/)[1];
 const run=(game,link)=>{vm.runInContext(save,vm.createContext({g:game,link,Date}));return game;};
 assert.equal(run({videoLink:''},'https://youtu.be/abcdefghijk').videoLink,'https://youtu.be/abcdefghijk');
 assert.equal(run({},'https://youtu.be/abcdefghijk').videoLink,'https://youtu.be/abcdefghijk');
 assert.equal(run({videoLink:'https://app.veo.co/matches/game/'},'https://youtu.be/abcdefghijk').videoLink,'https://app.veo.co/matches/game/');
 const removed=run({videoLink:'https://youtu.be/abcdefghijk',youtubeEmbedLink:'https://youtu.be/abcdefghijk'},null);
 assert.equal('youtubeEmbedLink' in removed,false);assert.equal(removed.videoLink,'https://youtu.be/abcdefghijk');
});

test('frame and speed keys: one frame at the export rate, shift for ten, speed shown in the bar',async()=>{
 const h=viewer();h.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();h.ready();
 const frame=1001/30000;h.setTime(10*frame+0.01);
 assert.equal(h.api.handlePlaybackKey('.'),true);assert.deepEqual(h.calls.at(-2),['pause']);
 assert.ok(Math.abs(h.calls.at(-1)[1]-11.5*frame)<1e-9,'lands mid-frame on the next frame');
 h.setTime(h.calls.at(-1)[1]);h.api.handlePlaybackKey(',',true);assert.ok(Math.abs(h.calls.at(-1)[1]-1.5*frame)<1e-9,'shift steps ten frames');
 h.setTime(0.2*frame);h.api.handlePlaybackKey(',');assert.ok(Math.abs(h.calls.at(-1)[1]-0.5*frame)<1e-9,'never before the first frame');
 h.api.handlePlaybackKey('>');assert.deepEqual(h.calls.at(-1),['rate',1.25]);assert.equal(h.elements['speed-button'].textContent,'1.25x');assert.equal(h.elements['speed-slider'].value,'1.25');
 h.actions.setSpeed(1.1);assert.equal(h.elements['speed-button'].textContent,'1.1x');
 h.api.handlePlaybackKey('>');assert.deepEqual(h.calls.at(-1),['rate',1.25],'to the next 0.25 step, as the clicker does');
 h.api.handlePlaybackKey('<');h.api.handlePlaybackKey('<');assert.deepEqual(h.calls.at(-1),['rate',0.75]);
 h.actions.setSpeed(1.97);assert.deepEqual(h.calls.at(-1),['rate',1.95],'the slider rounds to 0.05');
 h.api.handlePlaybackKey('>');h.api.handlePlaybackKey('>');assert.deepEqual(h.calls.at(-1),['rate',2],'stays at the fastest rate');
 h.actions.setSpeed(0.1);assert.deepEqual(h.calls.at(-1),['rate',0.25]);h.api.handlePlaybackKey('<');assert.deepEqual(h.calls.at(-1),['rate',0.25],'and the slowest');
 h.actions.setSpeed(2);h.setTime(100);h.api.handlePlaybackKey('ArrowLeft');assert.deepEqual(h.calls.at(-1),['seek',90],'skips scale with speed');
});

test('the player is laid out big enough for the best quality on offer and scaled down to fit',async()=>{
 const h=viewer();h.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();h.ready();
 // stage 800 x 400: the 16:9 picture is 400 tall, so 2160 needs 5.4x
 const render=h.elements['player-render'].style;
 assert.equal(render.width,800*5.4+'px');assert.equal(render.height,400*5.4+'px');assert.equal(render.transform,`scale(${1/5.4})`);
 h.elements.gesture.listeners.wheel({clientX:0,clientY:0,deltaY:-300,preventDefault(){}});
 assert.equal(h.actions.probe().renderScale,5.4,'a 360 zoom does not enlarge the player');
 const flat=viewer({spherical:false});flat.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();flat.ready();
 flat.elements.gesture.listeners.wheel({clientX:0,clientY:0,deltaY:-300,preventDefault(){}});
 const zoom=Math.pow(1.077,3);assert.ok(Math.abs(flat.actions.probe().renderScale-5.4/zoom)<1e-9,'an enlarged flat player needs less boost');
});

test('the viewer reports hover so the app forwards playback keys, including frame steps',()=>{
 const html=fs.readFileSync(new URL('../web/youtube_viewer.html',import.meta.url),'utf8'),tracker=fs.readFileSync(new URL('../web/enhanced-tracker.js',import.meta.url),'utf8');
 assert.match(html,/stage\.addEventListener\('pointerenter', \(\) => connection\?\.onHover\?\.\(true\)\)/);
 assert.match(tracker,/\['ArrowLeft','ArrowRight','<','>',',','\.'\]\.includes\(event\.key\)/);
});

test('the Veo clicker steps frames from its playback keys, so forwarded keys step it too',()=>{
 const html=fs.readFileSync(new URL('../web/veo_field_clicker.html',import.meta.url),'utf8');
 const source=html.slice(html.indexOf('function handlePlaybackKey'),html.indexOf("document.addEventListener('keydown'",html.indexOf('function handlePlaybackKey')));
 const steps=[],context=vm.createContext({video:{playbackRate:1,currentTime:0},ACTIONS:{stepFrames:count=>steps.push(count),seek(){},togglePlay(){}},setPlaybackSpeed(){}});
 vm.runInContext(source,context);
 assert.equal(vm.runInContext("handlePlaybackKey('.')",context),true);assert.equal(vm.runInContext("handlePlaybackKey(',',true)",context),true);
 assert.deepEqual(steps,[1,-10]);
});

test('captions stay off until turned on, whatever YouTube loads, and the choice is remembered',async()=>{
 const h=viewer();h.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();h.ready();
 assert.deepEqual(h.calls.at(-1),['unload','captions']);assert.equal(h.elements.captions.classes.has('on'),false);assert.equal(h.elements.captions.attributes['aria-pressed'],'false');
 h.calls.length=0;h.stateChange(1);assert.deepEqual(h.calls,[['unload','captions']],'captions YouTube turns on by itself are turned off once playing');
 h.calls.length=0;h.stateChange(2);assert.deepEqual(h.calls,[]);
 h.elements.captions.listeners.click();assert.deepEqual(h.calls.at(-1),['load','captions']);assert.equal(h.elements.captions.classes.has('on'),true);assert.equal(h.storage['youtube-viewer-captions'],'on');
 h.calls.length=0;h.stateChange(1);assert.deepEqual(h.calls,[],'left alone while on');
 assert.equal(h.key('c'),true);assert.deepEqual(h.calls.at(-1),['unload','captions']);assert.equal(h.storage['youtube-viewer-captions'],'off');
 assert.equal(h.api.handlePlaybackKey('c'),false,'the app never forwards C');
 const again=viewer({storage:{'youtube-viewer-captions':'on'}});again.api.connect({youtube:'https://youtu.be/abcdefghijk'});await flush();again.ready();
 assert.deepEqual(again.calls.at(-1),['load','captions']);assert.equal(again.elements.captions.classes.has('on'),true);
});

test('the bar matches the Veo clicker: speed button and Help at the right, Help lists only keys the viewer handles',()=>{
 const html=fs.readFileSync(new URL('../web/youtube_viewer.html',import.meta.url),'utf8');
 const bar=html.match(/<div id="bar">([\s\S]*?)<\/div>\n/)[1],order=[...bar.matchAll(/id="([\w-]+)"/g)].map(match=>match[1]);
 assert.deepEqual(order.slice(0,6),['play','time','seek','speed-button','captions','shortcut-help']);
 const listed=[...html.match(/<dialog id="shortcut-dialog"[\s\S]*?<\/dialog>/)[0].matchAll(/<dt>(.*?)<\/dt>/g)].map(match=>match[1]);
 assert.deepEqual(listed,['Space','← / →','Shift + ← / →','&lt; / &gt;',', / .','Shift + , / .','C','R','Escape']);
 const h=viewer();h.api.connect({youtube:'https://youtu.be/abcdefghijk'});
 return flush().then(()=>{h.ready();
  for(const [name,shiftKey] of [[' '],['ArrowLeft'],['ArrowRight',true],['<'],['>'],[','],['.',true],['c'],['r']])assert.equal(h.key(name,{shiftKey}),true,name);
  assert.equal(h.key('p'),false,'nothing else is handled');
  const calls=h.calls.length;assert.equal(h.key(' ',{target:{id:'',closest:selector=>selector==='#shortcut-dialog'?{}:null}}),false,'keys pressed in the Help dialog are its own');assert.equal(h.calls.length,calls);
 });
});
