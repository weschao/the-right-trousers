import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {pointsOf} from '../web/core.js';import {addMissingGoals,FIELD,EDGE_YARD_VALUE,EDGE_GOAL_VALUE,OSE,PER_GAME_OSE_TEAM,gameScoringEfficiency,gameOse,clearGameOseSetting,emptyData,event,mirrorGame,isBreak,pullMetrics,advancedStatsFor,UNGUARDED,UNGUARDED_VERSION,UNKNOWN_MATCHUP,applyUnguarded,clearBlankPlayerIds,recomputeBreaks,setPointDirection,passMetrics,passEdge,matchupBreakdown,matchupCoverage,pointMatchups,statsFor,gameState,mergeData,validateData,playersForGroup,lineSlots,teamRates,gamesForTeam,gamesFromEverySide,throwsPerPossession,scoringByCompletions,possessionsOf,linearRegression,goalRegression,moveEventLocation,deletePass,insertPassAfter} from '../web/core.js';import {readStattoZip,convertStatto} from '../web/statto.js';
const team={id:'t',name:'Team',players:Array.from({length:7},(_,i)=>({id:'p'+i,name:'Player '+i,number:String(i)}))};
const make=()=>({id:'g',teamId:'t',opponent:'Other',opponents:[],field:FIELD,events:[]});
const start=(g,starting='O',direction=1)=>g.events.push(event('point_start',{line:team.players.map(p=>p.id),starting,direction}));
const pickup=(g,side,playerId,location={x:25,y:20})=>g.events.push(event('possession_start',{side,playerId,location}));
const pass=(g,props)=>g.events.push(event('pass',{side:'us',throwerId:'p0',receiverId:'p1',from:{x:25,y:20},to:{x:28,y:24},outcome:'complete',...props}));
const stats=g=>Object.fromEntries(statsFor([team],[g]).map(p=>[p.id,p]));
test('completed yardage, backward gain, goal and secondary assist are derived',()=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2',from:{x:28,y:24},to:{x:24,y:24}});pass(g,{throwerId:'p2',receiverId:'p3',from:{x:24,y:24},to:{x:92,y:24},outcome:'goal'});const s=stats(g);assert.equal(s.p0.throwDistance,5);assert.equal(s.p0.throwGain,3);assert.equal(s.p1.catchDistance,5);assert.equal(s.p1.throwGain,-4);assert.equal(s.p1.secondaryAssists,1);assert.equal(s.p0.secondaryAssists,0);assert.equal(s.p2.assists,1);assert.equal(s.p3.goals,1);assert.equal(s.p0.initiated,1);assert.deepEqual(gameState(g).score,[1,0]);assert.equal(gameState(g).nextStarting,'D');assert.equal(s.p6.opportunities,1);});
test('opponent receiver defender becomes next marker; defense metrics',()=>{const g=make();start(g,'D');pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:'opp1',markerId:'p0',receiverDefenderId:'p1'});let state=gameState(g);assert.equal(state.marker,'p1');assert.equal(state.holder,'opp1');pass(g,{side:'them',throwerId:'opp1',receiverId:null,from:{x:28,y:24},to:{x:18,y:24},markerId:state.marker,receiverDefenderId:'p2',outcome:'goal'});const s=stats(g);assert.equal(s.p0.throwAllowed,5);assert.equal(s.p1.receiveAllowed,5);assert.equal(s.p1.throwAllowed,10);assert.equal(s.p1.assistsAllowed,1);assert.equal(s.p2.goalsAllowed,1);assert.equal(s.p2.targets,1);assert.equal(s.p6.opportunities,0);assert.equal(gameState(g).nextStarting,'O');});
test('turnovers award defensive opportunity once and exclude incomplete yardage',()=>{const g=make();start(g,'D');pickup(g,'them',null);pass(g,{side:'them',markerId:'p4',receiverDefenderId:'p3',outcome:'throwaway'});assert.equal(gameState(g).needsPickup,true);assert.equal(gameState(g).side,'us');pickup(g,'us','p2');pass(g,{throwerId:'p2',receiverId:'p1',outcome:'drop'});pickup(g,'them',null);pass(g,{side:'them',markerId:'p0',receiverDefenderId:'p1',blockerId:'p5',outcome:'block'});const s=stats(g);assert.equal(s.p4.forcedThrowaways,1);assert.equal(s.p3.targets,1);assert.equal(s.p4.throwAllowed,0);assert.equal(s.p2.throwDistance,0);assert.equal(s.p1.drops,1);assert.equal(s.p2.throwaways,0);assert.equal(s.p5.blocks,1);assert.equal(s.p6.opportunities,1);});
test('reverse direction produces positive forward gain and undo recalculates score',()=>{const g=make();start(g,'O',-1);pickup(g,'us','p0');pass(g,{from:{x:35,y:20},to:{x:15,y:20},outcome:'goal'});assert.equal(stats(g).p0.throwGain,20);g.events.pop();assert.equal(stats(g).p1.goals,0);assert.deepEqual(gameState(g).score,[0,0]);assert.equal(gameState(g).active,true);});
test('a turnover breaks the secondary assist chain',()=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',outcome:'throwaway'});pickup(g,'us','p2');pass(g,{throwerId:'p2',receiverId:'p3',outcome:'goal'});assert.equal(stats(g).p0.secondaryAssists,0);});
test('rate summary derives holds, breaks, turnovers, and hucks from play-by-play',()=>{const g=make();start(g,'O');pickup(g,'us','p0',{x:20,y:20});pass(g,{from:{x:20,y:20},to:{x:60,y:20},outcome:'complete'});g.events.push(event('point_end',{winner:'us'}));start(g,'O');pickup(g,'us','p0');pass(g,{outcome:'throwaway'});g.events.push(event('point_end',{winner:'them'}));start(g,'D');pickup(g,'them',null);pass(g,{side:'them',outcome:'throwaway'});pickup(g,'us','p0');pass(g,{outcome:'goal'});g.events.push(event('point_end',{winner:'us'}));const r=teamRates([g],35);assert.deepEqual(r,{offense:2,holds:1,cleanHolds:1,defense:1,turns:1,breaks:1,huckAttempts:1,huckCompletions:1});});
test('hucks are judged by downfield gain, so negative thresholds count backward throws',()=>{const g=make();start(g,'O',-1);pickup(g,'us','p0',{x:80,y:5});pass(g,{from:{x:80,y:5},to:{x:60,y:35}});pass(g,{throwerId:'p1',receiverId:'p2',from:{x:60,y:35},to:{x:65,y:35}});pass(g,{throwerId:'p2',receiverId:'p3',from:null,to:null});const at=yards=>Object.fromEntries(statsFor([team],[g],yards).map(player=>[player.id,player]));let s=at(25);assert.equal(s.p0.huckAttempts,0,'36 yd diagonal with 20 yd gain is not a 25 yd huck');s=at(15);assert.equal(s.p0.huckAttempts,1);assert.equal(s.p1.huckAttempts,0);s=at(-10);assert.equal(s.p0.huckAttempts,1);assert.equal(s.p1.huckAttempts,1,'5 yd backward throw clears a -10 yd threshold');assert.equal(s.p2.huckAttempts,0,'unpositioned pass never counts');assert.equal(teamRates([g],-10).huckAttempts,2);assert.equal(teamRates([g],-3).huckAttempts,1);});
test('player huck completion rate follows the configured distance threshold',()=>{const g=make();start(g);pickup(g,'us','p0',{x:10,y:20});pass(g,{from:{x:10,y:20},to:{x:50,y:20},outcome:'complete'});pass(g,{throwerId:'p1',from:{x:50,y:20},to:{x:90,y:20},outcome:'throwaway'});let s=stats(g);assert.equal(s.p0.huckCompletionRate,1);assert.equal(s.p1.huckCompletionRate,0);s=Object.fromEntries(statsFor([team],[g],45).map(player=>[player.id,player]));assert.equal(s.p0.huckAttempts,0);assert.equal(s.p1.huckAttempts,0);});
test('JSON round trip and idempotent game merge',()=>{const g=make();start(g);const d={...emptyData(),teams:[team],games:[g]};validateData(d);const round=JSON.parse(JSON.stringify(d));assert.deepEqual(statsFor(d.teams,d.games),statsFor(round.teams,round.games));const a=mergeData(emptyData(),round);const b=mergeData(a.data,round);assert.equal(a.added,1);assert.equal(b.added,0);assert.equal(b.skipped,1);assert.equal(b.data.teams[0].players.length,7);});
test('invalid imports are rejected',()=>{assert.throws(()=>validateData({format:'righttrousers',version:4}));const g=make();start(g);pass(g,{to:{x:NaN,y:1}});assert.throws(()=>validateData({...emptyData(),teams:[team],games:[g]}),/coordinates/);});
test('player groups filter the roster without changing roster order',()=>{const grouped={...team,groups:[{id:'o-line',name:'O-line',playerIds:['p4','p1','p6']}]};assert.deepEqual(playersForGroup(grouped,'o-line').map(player=>player.id),['p1','p4','p6']);assert.equal(playersForGroup(grouped,'all').length,7);assert.deepEqual(playersForGroup(grouped,'missing'),[]);validateData({...emptyData(),teams:[grouped]});});
test('short lines are padded with Unknown slots and capped at seven',()=>{const slots=lineSlots(team.players,['p0','p2']);assert.equal(slots.length,7);assert.deepEqual(slots.slice(0,2).map(player=>player.id),['p0','p2']);assert.equal(slots.filter(player=>player===null).length,5);assert.equal(lineSlots(team.players,team.players.map(player=>player.id).concat('extra')).length,7);const g=make();g.events.push(event('point_start',{line:['p0'],opponentLine:['opp'],starting:'O',direction:1}));validateData({...emptyData(),teams:[team],games:[g]});});
test('substitutions update the active line and credit everyone who appeared',()=>{const expanded={...team,players:[...team.players,{id:'p7',name:'Player 7',number:'7'}]},g=make();start(g);g.events.push(event('substitution',{side:'us',outId:'p6',inId:'p7'}));const s=Object.fromEntries(statsFor([expanded],[g]).map(player=>[player.id,player]));assert.equal(gameState(g).point.line.includes('p6'),false);assert.equal(gameState(g).point.line.includes('p7'),true);assert.equal(s.p6.points,1);assert.equal(s.p7.points,1);validateData({...emptyData(),teams:[expanded],games:[g]});});
test('a substitution can fill an open line slot',()=>{const expanded={...team,players:[...team.players,{id:'p7',name:'Player 7',number:'7'}]},g=make();g.events.push(event('point_start',{line:['p0'],starting:'O',direction:1}));g.events.push(event('substitution',{side:'us',outId:null,inId:'p7'}));assert.deepEqual(gameState(g).point.line,['p0','p7']);validateData({...emptyData(),teams:[expanded],games:[g]});});
test('group imports merge once and reject missing player references',()=>{const grouped={...team,groups:[{id:'o-line',name:'O-line',playerIds:['p0']}]},incoming={...emptyData(),teams:[grouped]};const first=mergeData({...emptyData(),teams:[{...team,groups:[]}]},incoming),second=mergeData(first.data,incoming);assert.equal(first.data.teams[0].groups.length,1);assert.equal(second.data.teams[0].groups.length,1);assert.throws(()=>validateData({...emptyData(),teams:[{...grouped,groups:[{id:'bad',name:'Bad',playerIds:['absent']}]}]}),/missing player/);});
test('Statto converter rotates coordinates, preserves raw source, and derives score',()=>{const raw={filename:'sample',teams:[{data:{team:{uuid:'t',name:'Team'},relations:{players:team.players.map(p=>({uuid:p.id,name:p.name,number:Number(p.number)})),games:[{uuid:'g',opponent:'Other',isFinished:true,pitchKind:0}],points:[{uuid:'pt',gameUUID:'g',isOffense:true,result:1,playerUUIDs:team.players.map(p=>p.id)}],possessions:[{uuid:'pos',pointUUID:'pt',initiatorUUID:'p0',startX:.5,startY:.8,createdAt:'2025-01-01T00:00:01Z'}],passes:[{uuid:'pass',possessionUUID:'pos',throwerUUID:'p0',receiverUUID:'p1',startX:.5,startY:.8,endX:.5,endY:.1,isAssist:true,createdAt:'2025-01-01T00:00:02Z'}]}}}]};const d=convertStatto(raw);const p=d.games[0].events.find(e=>e.type==='pass');assert.equal(p.to.x,99);assert.equal(p.to.y,20);assert.deepEqual(gameState(d.games[0]).score,[1,0]);assert.equal(statsFor(d.teams,d.games).find(p=>p.id==='p1').goals,1);assert.equal(d.sources[0].original,raw);assert.equal(d.games[0].events.some(e=>e.type==='unattributed_goal'),false,'a recorded goal needs no unattributed one');});
test('Statto converter gives an opponent goal, recorded only as the point result, an unattributed goal',()=>{const raw={filename:'lost',teams:[{data:{team:{uuid:'t',name:'Team'},relations:{players:team.players.map(p=>({uuid:p.id,name:p.name})),games:[{uuid:'g',opponent:'Other',isFinished:true,pitchKind:0}],points:[{uuid:'pt',gameUUID:'g',isOffense:true,result:-1,playerUUIDs:team.players.map(p=>p.id),createdAt:'2025-01-01T00:00:00Z'}],possessions:[{uuid:'pos',pointUUID:'pt',initiatorUUID:'p0',startX:.5,startY:.8,createdAt:'2025-01-01T00:00:01Z'}],passes:[{uuid:'pass',possessionUUID:'pos',throwerUUID:'p0',receiverUUID:'p1',startX:.5,startY:.8,endX:.5,endY:.5,isThrowerError:true,createdAt:'2025-01-01T00:00:02Z'}]}}}]};
 const events=convertStatto(raw).games[0].events;assert.deepEqual(events.map(e=>e.type),['point_start','possession_start','pass','unattributed_goal','point_end']);assert.equal(events[3].side,'them');assert.equal(events[3].id,'statto:pt:goal');});
const sample=process.env.STATTO_SAMPLE;
test('Statto converter stores a missing player written as {} as null',()=>{const raw={filename:'blank',teams:[{data:{team:{uuid:'t',name:'Team'},relations:{players:[{uuid:'p0',name:'A'}],games:[{uuid:'g',opponent:'Other',pitchKind:0}],points:[{uuid:'pt',gameUUID:'g',isOffense:true,playerUUIDs:['p0']}],possessions:[{uuid:'pos',pointUUID:'pt',initiatorUUID:{},startX:.5,startY:.5,createdAt:'2025-01-01T00:00:01Z'}],passes:[{uuid:'pass',possessionUUID:'pos',throwerUUID:'p0',receiverUUID:{},startX:.5,startY:.5,endX:.5,endY:.1,isThrowerError:true,createdAt:'2025-01-01T00:00:02Z'}],defensiveBlocks:[{uuid:'b',pointUUID:'pt',playerUUID:{},locationX:.5,locationY:.5,createdAt:'2025-01-01T00:00:03Z'}]}}}]};const events=convertStatto(raw).games[0].events;
 assert.equal(events.find(e=>e.type==='possession_start').playerId,null);assert.equal(events.find(e=>e.type==='pass').receiverId,null);assert.equal(events.find(e=>e.type==='turnover').blockerId,null);});
test('blank {} player ids from older Statto imports become null, on load and on JSON import',()=>{const game={id:'blank',teamId:'t',opponent:'O',date:'2025-01-01',opponents:[],field:FIELD,events:[{id:'s1',type:'point_start',line:['p0'],starting:'O',direction:1},{id:'e1',type:'pass',side:'us',throwerId:'p0',receiverId:{},markerId:null,from:{x:1,y:1},to:{x:2,y:2},outcome:'throwaway'},{id:'e2',type:'turnover',side:'them',reason:'block',blockerId:{}}]},copy=structuredClone(game);
 assert.equal(clearBlankPlayerIds(game),true);assert.equal(game.events[1].receiverId,null);assert.equal(game.events[1].throwerId,'p0');assert.equal(game.events[2].blockerId,null);assert.equal(clearBlankPlayerIds(game),false);
 const merged=mergeData(emptyData(),{...emptyData(),teams:[{id:'t',name:'T',players:[{id:'p0',name:'A'}]}],games:[copy]}).data.games[0];assert.equal(merged.events[1].receiverId,null);assert.equal(merged.events[2].blockerId,null);});
test('real Statto archive: all passes and points survive, raw metadata retained',{skip:!sample},async()=>{const b=await readFile(sample);const raw=await readStattoZip(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));const d=convertStatto(raw);assert.equal(d.teams.length,6);assert.equal(d.games.length,29);assert.equal(d.games.reduce((n,g)=>n+g.events.filter(e=>e.type==='pass').length,0),4113);assert.equal(d.games.reduce((n,g)=>n+g.events.filter(e=>e.type==='point_start').length,0),641);for(const t of raw.teams)for(const g of t.data.relations.games){const converted=d.games.find(x=>x.id===g.uuid),points=t.data.relations.points.filter(p=>p.gameUUID===g.uuid);assert.deepEqual(gameState(converted).score,[points.filter(p=>p.result===1).length,points.filter(p=>p.result===-1).length]);}assert.equal(d.sources[0].original.metadata.appVersion,'1.7.0');assert.deepEqual(statsFor(d.teams,d.games),statsFor(d.teams,JSON.parse(JSON.stringify(d.games))));});
test('our offense tracks the opponent defender chain after a turnover',()=>{const g=make();start(g,'D');g.events.push(event('possession_start',{side:'us',playerId:'p0',location:{x:25,y:20},opponentMarkerId:'opp0'}));assert.equal(gameState(g).marker,'opp0');pass(g,{opponentReceiverDefenderId:'opp1'});assert.equal(gameState(g).marker,'opp1');});
test('mirrored game gives the opponent a first-person view',()=>{const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'}];g.events.push(event('point_start',{line:['p0'],opponentLine:['opp0'],starting:'D',direction:1}));g.events.push(event('possession_start',{side:'them',playerId:'opp0',location:{x:25,y:20}}));g.events.push(event('pass',{side:'them',throwerId:'opp0',receiverId:null,from:{x:25,y:20},to:{x:25,y:20},outcome:'throwaway',markerId:'p0',receiverDefenderId:null}));const opponentTeam={id:'o',name:'Other',players:g.opponents},rows=Object.fromEntries(statsFor([opponentTeam],[mirrorGame(g)]).map(r=>[r.id,r]));assert.equal(rows.opp0.oPoints,1);assert.equal(rows.opp0.initiated,1);assert.equal(rows.opp0.throwaways,1);assert.equal(statsFor([team],[mirrorGame(g)]).find(r=>r.id==='p0').dPoints,0);});
test('break detection follows the force from the thrower facing their attacking end zone',()=>{const point={direction:1},throwTo=(side,force,dx,dy,fromY=20)=>isBreak({side,force,from:{x:50,y:fromY},to:{x:50+dx,y:fromY+dy}},point,FIELD);
 // attacking +x on screen, the thrower's right (forehand side) is +y
 assert.equal(throwTo('us','forehand',5,-6),true);assert.equal(throwTo('us','forehand',5,6),false);assert.equal(throwTo('us','forehand',5,-0.5),false);assert.equal(throwTo('us','forehand',-1,-10),false);assert.equal(throwTo('us','forehand',0,-10),true);
 assert.equal(throwTo('us','backhand',5,6),true);assert.equal(throwTo('us','backhand',5,-6),false);
 // opponent attacks -x, so their right is -y
 assert.equal(throwTo('them','forehand',-5,6),true);assert.equal(throwTo('them','forehand',-5,-6),false);
 // middle: thrower near y=5 is forced toward +y, so breaking goes toward the near sideline
 assert.equal(throwTo('us','middle',5,-0.5,5),false);assert.equal(throwTo('us','middle',5,-1.5,10),true);assert.equal(throwTo('us','middle',5,10,10),false);assert.equal(throwTo('us','middle',5,-6,30),false);assert.equal(throwTo('us','middle',5,6,30),true);
 assert.equal(isBreak({side:'us',force:null,from:{x:50,y:20},to:{x:60,y:5}},point,FIELD),false);});
test('recomputeBreaks rewrites saved flags from the current definition',()=>{const g=make();g.field=FIELD;start(g);pickup(g,'us','p0');pass(g,{force:'forehand',break:false,from:{x:50,y:20},to:{x:55,y:18},opponentMarkerId:'o1'});pass(g,{force:'forehand',break:true,from:{x:55,y:18},to:{x:60,y:18.5},opponentMarkerId:'o1'});assert.equal(recomputeBreaks(g),true);const flags=g.events.filter(e=>e.type==='pass').map(e=>e.break);assert.deepEqual(flags,[true,false]);assert.equal(recomputeBreaks(g),false);});
test('breaks credit the thrower and charge the marker',()=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{force:'forehand',break:true});pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:null,markerId:'p3',force:'backhand',break:true});const s=stats(g);assert.equal(s.p0.breaks,1);assert.equal(s.p3.breaksAllowed,1);assert.equal(s.p1.breaks,0);});
test('pull distances run from the pulling goal line and the brick marks an out-of-bounds pull',()=>{const g=make();g.events.push(event('point_start',{line:team.players.map(p=>p.id),starting:'D',direction:1}));g.events.push(event('possession_start',{side:'them',playerId:null,pullerId:'p0',location:{x:80,y:30}}));
 // we pull attacking +x from x=20, so a pickup at x=80 is 60 yd deep and 10 yd off centre
 let s=stats(g);assert.equal(s.p0.pulls,1);assert.equal(s.p0.pullVertical,60);assert.equal(s.p0.pullHorizontal,10);assert.equal(s.p0.pullsOutOfBounds,0);
 const brick=pullMetrics({side:'them',location:{x:FIELD.length-FIELD.endzone-20,y:FIELD.width/2}},{direction:1},FIELD);assert.equal(brick.outOfBounds,true);
 g.events.push(event('point_end',{winner:'us'}));g.events.push(event('point_start',{line:team.players.map(p=>p.id),starting:'D',direction:-1}));g.events.push(event('possession_start',{side:'them',playerId:null,pullerId:'p0',location:{x:FIELD.endzone+20,y:FIELD.width/2}}));
 s=stats(g);assert.equal(s.p0.pulls,2);assert.equal(s.p0.pullsOutOfBounds,1);assert.equal(s.p0.pullVertical,55);assert.equal(s.p0.pullHorizontal,5);
 g.events.push(event('point_end',{winner:'us'}));g.events.push(event('point_start',{line:team.players.map(p=>p.id),starting:'D',direction:1}));g.events.push(event('possession_start',{side:'them',playerId:null,pullerId:'p0',location:{x:80,y:10}}));s=stats(g);assert.equal(s.p0.pullHorizontal,20/3);});
test('substitutions do not rewrite the stored starting line',()=>{const g=make();start(g);g.events.push(event('substitution',{side:'us',outId:'p0',inId:'p9'}));const state=gameState(g);assert.ok(state.point.line.includes('p9'));assert.ok(g.events[0].line.includes('p0'));assert.ok(!g.events[0].line.includes('p9'));});
test('EDGE allowed charges the marker with the throw value and the receiver defender with the catch value',()=>{const g=make();start(g,'D');pickup(g,'them',null);
 // opponent attacks -x, so moving from x=60 to x=40 gains 20 yd for them
 pass(g,{side:'them',throwerId:null,receiverId:null,from:{x:60,y:20},to:{x:40,y:20},markerId:'p0',receiverDefenderId:'p1'});
 const rows=Object.fromEntries(advancedStatsFor(g,team).rows.map(r=>[r.id,r]));assert.ok(Math.abs(rows.p0.throwEdgeAllowed-20*EDGE_YARD_VALUE)<1e-9);assert.ok(Math.abs(rows.p1.receiveEdgeAllowed-20*EDGE_YARD_VALUE)<1e-9);assert.ok(Math.abs(rows.p1.edgeAllowed-20*EDGE_YARD_VALUE)<1e-9);assert.equal(rows.p2.edgeAllowed,0);});
test('turnovers cost oSE and incomplete throws earn no yards',()=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{throwerId:'p0',receiverId:'p1',from:{x:30,y:20},to:{x:60,y:20},outcome:'drop'});pickup(g,'us','p2');pass(g,{throwerId:'p2',receiverId:null,from:{x:30,y:20},to:{x:60,y:20},outcome:'throwaway'});pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:null,from:{x:60,y:20},to:{x:40,y:20},outcome:'drop',markerId:'p3',receiverDefenderId:'p4'});
 const rows=Object.fromEntries(advancedStatsFor(g,team,.5).rows.map(r=>[r.id,r]));assert.equal(rows.p0.throwingEdge,0);assert.equal(rows.p1.receivingEdge,-.5);assert.equal(rows.p2.throwingEdge,-.5);assert.equal(rows.p3.throwEdgeAllowed,0);assert.equal(rows.p4.receiveEdgeAllowed,-.5);});
test('matchup breakdown groups offense by defender and defense by the guarded player',()=>{const g=make();start(g);pickup(g,'us','p0');
 pass(g,{throwerId:'p0',receiverId:'p1',to:{x:35,y:20},opponentMarkerId:'o1',opponentReceiverDefenderId:'o2'});
 pass(g,{throwerId:'p1',receiverId:'p0',from:{x:35,y:20},to:{x:35,y:30},outcome:'drop',opponentMarkerId:'o2',opponentReceiverDefenderId:'o1'});
 pickup(g,'them',null);pass(g,{side:'them',throwerId:'o3',receiverId:'o4',from:{x:35,y:30},to:{x:25,y:30},markerId:'p0',receiverDefenderId:'p1'});
 pass(g,{side:'them',throwerId:'o4',receiverId:'o3',from:{x:25,y:30},to:{x:20,y:30},outcome:'block',markerId:'p2',receiverDefenderId:'p0',blockerId:'p0'});
 const {offense,defense}=matchupBreakdown(g,'p0','us',.5),byOpponent=rows=>Object.fromEntries(rows.map(row=>[row.opponentId,row]));
 assert.equal(byOpponent(offense).o1.throws,1);assert.equal(byOpponent(offense).o1.throwGain,10);assert.equal(byOpponent(offense).o1.drops,1);assert.ok(Math.abs(byOpponent(offense).o1.edge-(10*EDGE_YARD_VALUE-.5))<1e-9);
 assert.equal(byOpponent(defense).o3.throwsMarked,1);assert.equal(byOpponent(defense).o3.throwGainAllowed,10);assert.equal(byOpponent(defense).o3.targets,1);assert.equal(byOpponent(defense).o3.blocks,1);assert.equal(byOpponent(offense).o1.points,1);assert.ok(Math.abs(byOpponent(offense).o1.edgePerPoint-(10*EDGE_YARD_VALUE-.5))<1e-9);assert.equal(byOpponent(defense).o3.throwaways,0);});

test('matchups: coverage counts O and D points against assigned ones, and an assignment with no passes still shows in the breakdown',()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'},{id:'opp1',name:'Opp 1',number:'1'}];
 // point 1: start O, we hold, p0 matched with opp0 but no passes recorded
 g.events.push(event('point_start',{line:['p0','p1'],opponentLine:['opp0','opp1'],starting:'O',direction:1,matchups:[['p0','opp0']]}));pickup(g,'us','p0');pass(g,{outcome:'goal'});
 // point 2: start D, they turn it over to us (O for us), p1 marked by opp1 only through a recorded marker
 g.events.push(event('point_start',{line:['p0','p1'],opponentLine:['opp0','opp1'],starting:'D',direction:-1}));pickup(g,'them','opp0');pass(g,{side:'them',throwerId:'opp0',receiverId:'opp1',outcome:'throwaway',markerId:'p1'});
 const coverage=new Map([...matchupCoverage(g)].map(([id,{offenseMissing,defenseMissing,...counts}])=>[id,counts]));
 assert.deepEqual(coverage.get('p0'),{offensePoints:2,offenseAssigned:1,defensePoints:1,defenseAssigned:0});
 assert.deepEqual(coverage.get('p1'),{offensePoints:2,offenseAssigned:1,defensePoints:1,defenseAssigned:1});
 assert.deepEqual(coverage.get('opp0'),{offensePoints:1,offenseAssigned:1,defensePoints:2,defenseAssigned:2});assert.deepEqual(coverage.get('opp1'),{offensePoints:1,offenseAssigned:0,defensePoints:2,defenseAssigned:0});
 assert.deepEqual(matchupCoverage(g).get('p0').offenseMissing,[2]);assert.deepEqual(matchupCoverage(g).get('p0').defenseMissing,[2]);
 const {offense,defense}=matchupBreakdown(g,'p0','us',OSE);
 assert.equal(offense.find(row=>row.opponentId==='opp0').points,1);assert.equal(offense.find(row=>row.opponentId==='opp0').throws,0);
 assert.equal(defense.find(row=>row.opponentId==='opp0'),undefined);assert.equal(matchupBreakdown(g,'p1','us',OSE).defense.find(row=>row.opponentId==='opp0').points,1);
 const mirrored=matchupBreakdown(mirrorGame(g),'opp0','us',OSE);assert.equal(mirrored.defense.find(row=>row.opponentId==='p0').points,1);
});
test('matchups: explicit list wins, [id,null] suppresses a recorded marker',()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'},{id:'opp1',name:'Opp 1',number:'1'}];
 g.events.push(event('point_start',{line:['p0','p1'],opponentLine:['opp0','opp1'],starting:'O',direction:1,matchups:[['p0','opp1'],['p1',null]]}));pickup(g,'us','p0');g.events.at(-1).opponentMarkerId='opp0';pass(g,{receiverId:'p1',opponentReceiverDefenderId:'opp1'});
 assert.deepEqual(pointMatchups(pointsOf(g)[0]),[['p0','opp1']]);
});

const fixture=async()=>JSON.parse(await readFile(new URL('./fixtures/polar-bears-2026-10-06.json',import.meta.url)));
test('unguarded: unmarked first throws and the throws that follow an unguarded marker are attributed to unguarded, once',async()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'}];
 start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2'});pass(g,{throwerId:'p2',receiverId:'p3',opponentMarkerId:'opp0'});pass(g,{throwerId:'p3',receiverId:'p4'});
 assert.equal(applyUnguarded(g),true);
 const markers=g.events.filter(e=>e.type==='pass').map(e=>e.opponentMarkerId);
 assert.deepEqual(markers,[UNGUARDED,UNGUARDED,'opp0',undefined]);
 assert.deepEqual(g.events.filter(e=>e.type==='pass').map(e=>e.opponentReceiverDefenderId),[UNGUARDED,UNGUARDED,undefined,undefined]);
 assert.equal(applyUnguarded(g),false);
 assert.equal(statsFor([team],[g]).some(row=>row.id===UNGUARDED),false);
 const {offense}=matchupBreakdown(g,'p0','us',OSE);assert.equal(offense.find(row=>row.opponentId===UNGUARDED).throws,1);
});
test('unguarded: games without a known defending roster are left alone',()=>{
 const g=make();start(g);pickup(g,'us','p0');pass(g,{});
 applyUnguarded(g);assert.equal(g.events.at(-1).opponentMarkerId,undefined);
});
test('fixture game (Polar Bears) migrates and stays consistent',async()=>{
 const data=await fixture();validateData(data);const game=data.games[0];
 const unmarked=side=>game.events.filter(e=>e.type==='pass'&&e.side===side&&!(e.markerId||e.opponentMarkerId)).length;
 const before={us:unmarked('us'),them:unmarked('them')};
 assert.ok(before.us>0&&before.them>0);
 assert.equal(applyUnguarded(game),true);
 const after={us:unmarked('us'),them:unmarked('them')};
 assert.ok(after.us<before.us&&after.them<before.them);
 const unguarded=game.events.filter(e=>e.type==='pass'&&(e.markerId===UNGUARDED||e.opponentMarkerId===UNGUARDED));
 assert.equal(unguarded.length,before.us+before.them-after.us-after.them);
 assert.equal(statsFor(data.teams,[game]).some(row=>row.id===UNGUARDED),false);
 for(const row of matchupCoverage(game).values())assert.ok(row.offenseAssigned<=row.offensePoints&&row.defenseAssigned<=row.defensePoints);
});

test('unknown matchup: counts as assigned, lands in the Unknown row with its point numbers, and beats a recorded marker',()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'}];
 start(g);pickup(g,'us','p0');g.events.at(-1).opponentMarkerId='opp0';pass(g,{outcome:'goal',opponentMarkerId:'opp0'});
 g.events.push(event('point_start',{line:['p0'],opponentLine:['opp0'],starting:'O',direction:1,matchups:[['p0',UNKNOWN_MATCHUP]]}));pickup(g,'us','p0');pass(g,{outcome:'goal'});
 assert.deepEqual(pointMatchups(pointsOf(g)[1]),[['p0',UNKNOWN_MATCHUP]]);
 assert.deepEqual(matchupCoverage(g).get('p0').offenseMissing,[]);
 const unknown=matchupBreakdown(g,'p0','us',OSE).offense.find(row=>row.opponentId===null);
 assert.deepEqual(unknown.pointNumbers,[2]);
});

test('unguarded: a game converted under the first version only gains the receiver-defender propagation',()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'}];g.unguardedApplied=true;
 start(g);pickup(g,'us','p0');pass(g,{opponentMarkerId:UNGUARDED});pass(g,{throwerId:'p1',receiverId:'p2'});pass(g,{throwerId:'p2',receiverId:'p3',opponentMarkerId:'opp0'});
 assert.equal(applyUnguarded(g),true);
 const passes=g.events.filter(e=>e.type==='pass');
 assert.deepEqual(passes.map(e=>e.opponentMarkerId),[UNGUARDED,UNGUARDED,'opp0']);
 assert.deepEqual(passes.map(e=>e.opponentReceiverDefenderId),[UNGUARDED,UNGUARDED,undefined]);
 assert.equal(g.unguardedApplied,UNGUARDED_VERSION);
 const fresh=make();fresh.opponents=g.opponents;start(fresh);pickup(fresh,'us','p0');pass(fresh,{});fresh.unguardedApplied=UNGUARDED_VERSION;
 assert.equal(applyUnguarded(fresh),false);assert.equal(fresh.events.at(-1).opponentMarkerId,undefined);
});
test('a game against a library team belongs to both teams and counts once in the all-games list',()=>{const opponentTeam={id:'o',name:'Opp',players:Array.from({length:7},(_,i)=>({id:'q'+i,name:'Opp '+i,number:String(i)}))};const g={...make(),opponentTeamId:'o',opponent:'Opp',opponents:opponentTeam.players};g.events.push(event('point_start',{line:team.players.map(p=>p.id),opponentLine:opponentTeam.players.map(p=>p.id),starting:'D',direction:1}));pickup(g,'them','q0');pass(g,{side:'them',throwerId:'q0',receiverId:'q1',from:{x:80,y:20},to:{x:10,y:20},outcome:'goal'});
 const data={teams:[team,opponentTeam],games:[g]};
 assert.equal(gamesForTeam(data,'t').length,1);const [mirrored]=gamesForTeam(data,'o');assert.equal(mirrored.teamId,'o');assert.equal(mirrored.opponentTeamId,'t');assert.equal(mirrored.opponent,'Team');assert.deepEqual(gameState(mirrored).score,[1,0]);
 const opponentStats=Object.fromEntries(statsFor([opponentTeam],[mirrored]).map(p=>[p.id,p]));assert.equal(opponentStats.q1.goals,1);assert.equal(opponentStats.q0.assists,1);assert.equal(opponentStats.q0.points,1);
 assert.equal(gamesFromEverySide(data).length,2);assert.equal(gamesForTeam({teams:[team],games:[g]},'o').length,0);});

test('an unattributed goal leaves out only the scoring side: its offense and the other side’s EDGE allowed',()=>{
 // base: one recorded point. extra adds a point in which our throws and theirs are recorded, then someone scores without a recorded throw
 const build=scorer=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2',outcome:'goal'});
  if(scorer){start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2',outcome:'throwaway'});pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:null,markerId:'p3',receiverDefenderId:'p4',outcome:'throwaway'});g.events.push(event('unattributed_goal',{side:scorer,location:null}));}return g;};
 const base=build(null),theirs=build('them'),ours=build('us');
 assert.equal(pointsOf(theirs).at(-1).winner,'them');assert.equal(gameState(theirs).active,false);assert.equal(pointsOf(ours).at(-1).winner,'us');
 const rowsOf=g=>Object.fromEntries(advancedStatsFor(g,team).rows.map(r=>[r.id,r])),edgeOf=g=>matchupBreakdown(g,'p1','us',OSE).offense.reduce((total,row)=>total+row.edge,0),allowedOf=g=>matchupBreakdown(g,'p3','us',OSE).defense.reduce((total,row)=>total+row.edgeAllowed,0);
 // their unattributed goal: our recorded throws count; their throws in the point earn no EDGE allowed
 assert.deepEqual(throwsPerPossession([theirs]).total,{possessions:2,throws:4});assert.deepEqual(throwsPerPossession([theirs],'them'),throwsPerPossession([base],'them'));
 assert.ok(rowsOf(theirs).p1.totalEdge<rowsOf(base).p1.totalEdge,'the throwaway costs p1');assert.equal(rowsOf(theirs).p1.opportunities,2);assert.notEqual(edgeOf(theirs),edgeOf(base));
 assert.equal(rowsOf(theirs).p3.edgeAllowed,0);assert.equal(rowsOf(theirs).p3.guardedDefenseOpportunities,0);assert.equal(allowedOf(theirs),0);
 // our unattributed goal: our throws in the point are left out; their recorded throws count
 assert.deepEqual(throwsPerPossession([ours]),throwsPerPossession([base]));
 for(const id of ['p0','p1','p2']){assert.equal(rowsOf(ours)[id].totalEdge,rowsOf(base)[id].totalEdge);assert.equal(rowsOf(ours)[id].opportunities,rowsOf(base)[id].opportunities);}
 assert.equal(edgeOf(ours),edgeOf(base));assert.ok(rowsOf(ours).p3.edgeAllowed!==0);assert.equal(rowsOf(ours).p3.guardedDefenseOpportunities,1);assert.ok(allowedOf(ours)!==0);
 // counting stats never leave a point out
 assert.equal(stats(theirs).p1.passes,2);assert.equal(stats(ours).p1.passes,2);
 for(const g of [theirs,ours])validateData({...emptyData(),teams:[team],games:[g]});
});
test('a finished point with no goal gets an unattributed goal by its winner, before its point_end, once',()=>{
 const g=make();start(g,'O');pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',outcome:'throwaway'});g.events.push(event('point_end',{winner:'them'}));
 start(g,'D');g.events.push(event('point_end',{winner:'us'}));
 start(g,'O');pickup(g,'us','p0');pass(g,{outcome:'goal'});g.events.push(event('point_end',{winner:'us'}));
 start(g,'D');pickup(g,'us','p0');pass(g,{outcome:'throwaway'});
 const before=structuredClone(g.events),points=pointsOf(g);
 assert.equal(addMissingGoals(g),2);assert.equal(addMissingGoals(g),0);
 assert.deepEqual(g.events.filter(e=>e.type!=='unattributed_goal'),before,'no other event changes');
 const goals=g.events.filter(e=>e.type==='unattributed_goal');
 assert.deepEqual(goals.map(e=>[e.side,e.id,g.events[g.events.indexOf(e)+1].type]),[['them',points[0].id+':goal','point_end'],['us',points[1].id+':goal','point_end']]);
 assert.deepEqual(pointsOf(g).map(p=>p.winner),points.map(p=>p.winner));
 // mirrored, the goal changes side with everything else
 assert.equal(mirrorGame(g).events.find(e=>e.type==='unattributed_goal').side,'us');
 const merged=mergeData(emptyData(),{...emptyData(),teams:[team],games:[{...make(),events:structuredClone(before)}]}).data.games[0];
 assert.equal(merged.events.filter(e=>e.type==='unattributed_goal').length,2);
 validateData({...emptyData(),teams:[team],games:[g]});
});

test('a throw with an unguarded marker is never a break, and saved break flags on such throws are cleared',()=>{const point={direction:1},throwPass=(side,marker)=>({side,force:'forehand',from:{x:50,y:20},to:{x:60,y:5},[side==='us'?'opponentMarkerId':'markerId']:marker});
 assert.equal(isBreak(throwPass('us','o1'),point,FIELD),true);assert.equal(isBreak(throwPass('us',UNGUARDED),point,FIELD),false);assert.equal(isBreak(throwPass('them',UNGUARDED),{direction:-1},FIELD),false);
 const g=make();g.unguardedApplied=UNGUARDED_VERSION;start(g);pickup(g,'us','p0');pass(g,{force:'forehand',break:true,opponentMarkerId:UNGUARDED});pass(g,{throwerId:'p1',receiverId:'p2',force:'forehand',break:true,opponentMarkerId:'o1'});
 assert.equal(applyUnguarded(g),true);const passes=g.events.filter(e=>e.type==='pass');assert.equal(passes[0].break,false);assert.equal(passes[1].break,true);assert.equal(applyUnguarded(g),false);
 assert.equal(stats(g).p0.breaks,0);assert.equal(stats(g).p1.breaks,1);});
test('a point ended by an unattributed goal still counts toward opp scored %',()=>{
 const g=make();start(g,'D');g.events.push(event('unattributed_goal',{side:'them',location:null}));
 const row=advancedStatsFor(g,team).rows.find(r=>r.id==='p0');
 assert.equal(row.defenseOpportunities,1);assert.equal(row.opponentScoredRateFromD,1);
});
test('hold rate is 1 minus opponent goals over every O-start point the player was on',()=>{
 const g=make();start(g,'O');g.events.push(event('unattributed_goal',{side:'them',location:null}));
 const row=advancedStatsFor(g,team).rows.find(r=>r.id==='p0');
 assert.equal(row.defenseOpportunitiesFromO,1);assert.equal(row.holdRate,0);
 const idle=advancedStatsFor(make(),team).rows.find(r=>r.id==='p0');assert.equal(idle.holdRate,null);
});
test('JSON export round trip keeps team ratings and tournaments; merge fills them in without overwriting',()=>{const opponent={id:'opp-team',name:'Rivals',rating:1432.5,players:[],groups:[]},g={...make(),opponentTeamId:'opp-team',opponentRating:1432.5,tournament:'Sectionals'};start(g);const exported=JSON.parse(JSON.stringify({...emptyData(),teams:[{...team,rating:1500},opponent],games:[g]}));validateData(exported);const fresh=mergeData(emptyData(),exported).data;assert.equal(fresh.teams.find(t=>t.id==='opp-team').rating,1432.5);assert.equal(fresh.teams.find(t=>t.id===team.id).rating,1500);assert.equal(fresh.games[0].tournament,'Sectionals');assert.equal(fresh.games[0].opponentRating,1432.5);const bare=structuredClone(fresh);delete bare.teams[1].rating;delete bare.games[0].tournament;bare.games[0].opponentRating=null;const filled=mergeData(bare,exported).data;assert.equal(filled.teams[1].rating,1432.5);assert.equal(filled.games[0].tournament,'Sectionals');assert.equal(filled.games[0].opponentRating,1432.5);const kept=structuredClone(fresh);kept.teams[1].rating=1600;kept.games[0].tournament='Regionals';const merged=mergeData(kept,exported).data;assert.equal(merged.teams[1].rating,1600);assert.equal(merged.games[0].tournament,'Regionals');assert.throws(()=>validateData({...exported,teams:[{...opponent,rating:'high'},team]}),/invalid rating/);});
test('JSON export round trip keeps player number and gender; merge fills them in without overwriting',()=>{const roster={id:'roster-team',name:'Roster',players:[{id:'a',name:'Ann',number:'7',gender:'F'},{id:'b',name:'Bo',number:'12',gender:'M'}],groups:[]};const exported=JSON.parse(JSON.stringify({...emptyData(),teams:[roster],games:[]}));validateData(exported);const fresh=mergeData(emptyData(),exported).data.teams[0].players;assert.deepEqual(fresh.map(p=>[p.number,p.gender]),[['7','F'],['12','M']]);const current={...emptyData(),teams:[{...roster,players:[{id:'a',name:'Ann',number:'',gender:''},{id:'b',name:'Bo',number:'99',gender:'X'}]}]};const merged=mergeData(current,exported).data.teams[0].players;assert.deepEqual(merged.map(p=>[p.number,p.gender]),[['7','F'],['99','X']]);assert.throws(()=>validateData({...emptyData(),teams:[{...roster,players:[{id:'a',name:'Ann',gender:'Q'}]}],games:[]}));});
test('scoring by completed throws counts the goal throw, ignores stalls and unfinished possessions, and splits sides',()=>{const g=make();start(g);
 pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2',outcome:'drop'});
 pickup(g,'them',null);pass(g,{side:'them',outcome:'goal'});
 start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:'p2',outcome:'goal'});
 start(g);pickup(g,'us','p0');pass(g,{});pass(g,{throwerId:'p1',receiverId:null,outcome:'stall'});
 start(g);pickup(g,'us','p0');pass(g,{});
 assert.deepEqual(scoringByCompletions([g],'us'),[{completions:0,possessions:0,goals:0},{completions:1,possessions:2,goals:0},{completions:2,possessions:1,goals:1}]);
 assert.deepEqual(scoringByCompletions([g],'them'),[{completions:0,possessions:0,goals:0},{completions:1,possessions:1,goals:1}]);
 assert.deepEqual(scoringByCompletions([],'us'),[]);});
test('linearRegression recovers an exact line and goalRegression builds possession features',()=>{
 const fit=linearRegression([[0,1],[1,0],[2,5],[3,2],[4,9]],[2,3,10,9,18]);
 assert.ok(Math.abs(fit.coefficients[0]-1)<1e-9&&Math.abs(fit.coefficients[1]-2)<1e-9&&Math.abs(fit.coefficients[2]-1)<1e-9&&fit.rSquared>1-1e-9);
 assert.throws(()=>linearRegression([[1],[1],[1]],[0,1,0]));
 const g=make();start(g,'O',1);
 g.events.push(event('possession_start',{side:'us',location:{x:40,y:30}}),event('pass',{side:'us',outcome:'complete',from:{x:40,y:30},to:{x:60,y:20}}),event('pass',{side:'us',outcome:'goal',from:{x:60,y:20},to:{x:95,y:25}}));
 const [possession]=possessionsOf([g]);
 assert.equal(possession.distanceToEndZone,50);assert.equal(possession.distanceFromMidfield,10);assert.equal(possession.verticalYards,55);assert.equal(possession.lateralYards,15);assert.equal(possession.throws,2);
});
test('LEDGE adds lateral credit for thrower and receiver on completed throws',()=>{
 const g=make();start(g,'O',1);
 g.events.push(event('possession_start',{side:'us',location:{x:40,y:30}}),event('pass',{side:'us',outcome:'complete',throwerId:'p0',receiverId:'p1',from:{x:40,y:30},to:{x:50,y:10}}),event('pass',{side:'us',outcome:'throwaway',throwerId:'p1',from:{x:50,y:10},to:{x:50,y:30}}));
 const rows=new Map(advancedStatsFor(g,team).rows.map(r=>[r.id,r]));
 assert.ok(Math.abs(rows.get('p0').lateralEdge-.04)<1e-12&&Math.abs(rows.get('p1').lateralEdge-.04)<1e-12);
 assert.ok(Math.abs(rows.get('p0').ledge-(rows.get('p0').totalEdge+.04))<1e-12);
});

test('completion rates use intended targets for every outcome and exclude opponent throws',()=>{
 const mixed={...team,players:team.players.map((p,i)=>({...p,gender:i===1?'M':i===2?'F':''}))},g=make();start(g);
 for(const [receiverId,outcome] of [['p1','complete'],['p1','throwaway'],['p1','drop'],['p2','goal'],['p2','block'],[null,'complete']])pass(g,{receiverId,outcome});
 pass(g,{side:'them',receiverId:'p1',outcome:'complete'});
 g.events.push(event('turnover',{side:'us',playerId:'p0',reason:'stall'}));
 const rows=Object.fromEntries(statsFor([mixed],[g]).map(p=>[p.id,p]));
 assert.equal(rows.p0.passes,6);assert.equal(rows.p0.completionRate,3/6);
 assert.equal(rows.p0.maleTargetAttempts,3);assert.equal(rows.p0.maleTargetCompletionRate,1/3);
 assert.equal(rows.p0.femaleTargetAttempts,2);assert.equal(rows.p0.femaleTargetCompletionRate,1/2);
 assert.equal(rows.p3.completionRate,null);assert.equal(rows.p3.maleTargetCompletionRate,null);assert.equal(rows.p3.femaleTargetCompletionRate,null);
 const second={...g,id:'second',events:[]};start(second);pass(second,{receiverId:'p2',outcome:'complete'});
 const combined=statsFor([mixed],[g,second]).find(p=>p.id==='p0');
 assert.equal(combined.completionRate,4/7);assert.equal(combined.femaleTargetCompletionRate,2/3);
});

test('editing attack direction keeps coordinates fixed and recalculates gains for both sides in only that point',()=>{
 const g=make();start(g);const pointId=g.events[0].id;pickup(g,'us','p0');
 pass(g,{from:{x:25,y:20},to:{x:45,y:10},force:'forehand',break:true});
 pass(g,{side:'them',throwerId:'opp0',receiverId:'opp1',from:{x:65,y:10},to:{x:45,y:20},force:'forehand',break:true});
 g.events.push(event('point_end',{winner:'us'}));start(g,'D',-1);pickup(g,'them','opp0');pass(g,{side:'them',from:{x:30,y:20},to:{x:40,y:20},break:false});
 const before=structuredClone(g),beforeStats=stats(g),beforePoints=pointsOf(g);
 assert.equal(setPointDirection(g,pointId,-1),true);
 const point=pointsOf(g)[0],throws=point.events.filter(e=>e.type==='pass');
 for(let i=0;i<g.events.length;i++){const expected=structuredClone(before.events[i]);if(expected.id===pointId)expected.direction=-1;if(throws.some(e=>e.id===expected.id))expected.break=false;assert.deepEqual(g.events[i],expected);}
 for(const e of throws){const old=beforePoints[0].events.find(old=>old.id===e.id);assert.equal(passMetrics(e,point).gain,-passMetrics(old,beforePoints[0]).gain);assert.equal(passMetrics(e,point).distance,passMetrics(old,beforePoints[0]).distance);}
 const afterStats=stats(g);assert.equal(afterStats.p0.throwGain,-beforeStats.p0.throwGain);assert.equal(afterStats.p1.catchGain,-beforeStats.p1.catchGain);assert.equal(afterStats.p0.throwDistance,beforeStats.p0.throwDistance);
 assert.deepEqual(pointsOf(g)[1],beforePoints[1]);assert.deepEqual(gameState(g).score,gameState(before).score);
 assert.equal(setPointDirection(g,pointId,-1),false);assert.equal(setPointDirection(g,pointId,0),false);assert.equal(setPointDirection(g,'missing',1),false);
 assert.equal(setPointDirection(g,pointId,1),true);assert.deepEqual(g,before);
});

test('goal EDGE stops at the front goal line for both teams and attack directions',()=>{
 for(const field of [FIELD,{length:100,width:37,endzone:18}])for(const direction of [1,-1])for(const side of ['us','them']){
  const attack=direction*(side==='them'?-1:1),goalLine=attack===1?field.length-field.endzone:field.endzone,from={x:goalLine-attack*15,y:10},to={x:goalLine+attack*8,y:25},e={side,outcome:'goal',from,to},before=structuredClone(e),point={direction};
  const expected=15*EDGE_YARD_VALUE+EDGE_GOAL_VALUE,result=passEdge(e,point,OSE,field);
  assert.ok(Math.abs(result.throwValue-expected)<1e-12);assert.equal(result.receiveValue,result.throwValue);assert.deepEqual(e,before);assert.equal(passMetrics(e,point).gain,23);
  assert.ok(Math.abs(passEdge({...e,outcome:'complete'},point,OSE,field).throwValue-23*EDGE_YARD_VALUE)<1e-12);
 }
});
test('goal-line EDGE flows through secondary, total, LEDGE, defense, and matchup values',()=>{
 const g=make();g.field={length:100,width:37,endzone:18};g.opponents=[{id:'o0',name:'Marker'},{id:'o1',name:'Defender'}];start(g);pickup(g,'us','p0');
 pass(g,{throwerId:'p0',receiverId:'p1',from:{x:25,y:20},to:{x:40,y:20}});pass(g,{throwerId:'p1',receiverId:'p2',from:{x:40,y:20},to:{x:65,y:20}});pass(g,{throwerId:'p2',receiverId:'p3',from:{x:65,y:20},to:{x:95,y:30},outcome:'goal',opponentMarkerId:'o0',opponentReceiverDefenderId:'o1'});
 const before=structuredClone(g),atLine=structuredClone(g);atLine.events.at(-1).to.x=82;
 const edgeKeys=['throwingEdge','receivingEdge','secondaryThrowingEdge','totalEdge','totalEdgePerPoint','totalEdgePerTouch','lateralEdge','ledge','ledgePerPoint','throwEdgeAllowed','receiveEdgeAllowed','edgeAllowed','edgeAllowedPerPoint'];
 const values=(game,t)=>advancedStatsFor(game,t,OSE,.3,.1,true).rows.map(row=>[row.id,...edgeKeys.map(key=>row[key])]);
 assert.deepEqual(values(g,team),values(atLine,team));const opponents={id:'opponents',players:g.opponents};assert.deepEqual(values(mirrorGame(g),opponents),values(mirrorGame(atLine),opponents));
 const rows=Object.fromEntries(advancedStatsFor(g,team,OSE,.3,.1,true).rows.map(row=>[row.id,row])),goalValue=17*EDGE_YARD_VALUE+EDGE_GOAL_VALUE;
 assert.ok(Math.abs(rows.p2.throwingEdge-goalValue)<1e-12);assert.ok(Math.abs(rows.p3.receivingEdge-goalValue)<1e-12);assert.ok(Math.abs(rows.p1.secondaryThrowingEdge-goalValue*2*.3)<1e-12);assert.equal(rows.p3.lateralEdge,.02);assert.equal(rows.p2.throwGain,30);
 for(const [game,player,side,key] of [[g,'p2','us','edge'],[g,'p3','us','edge'],[g,'o0','them','edgeAllowed'],[g,'o1','them','edgeAllowed']]){const result=matchupBreakdown(game,player,side,OSE),row=(side==='us'?result.offense:result.defense).find(row=>Math.abs(row[key]-goalValue)<1e-12);assert.ok(row);}
 assert.deepEqual(g,before);
});
test('gain per throw and catch uses combined totals, signed forward gain, goals, and empty denominators',()=>{
 const first=make();start(first);pass(first,{from:{x:25,y:20},to:{x:28,y:24}});pass(first,{from:{x:25,y:20},to:{x:60,y:20},outcome:'throwaway'});
 const second=make();start(second);pass(second,{from:{x:80,y:20},to:{x:95,y:20},outcome:'goal'});pass(second,{from:{x:30,y:20},to:{x:50,y:20},outcome:'drop'});pass(second,{throwerId:'p2',receiverId:'p3',outcome:'block'});pass(second,{throwerId:'p4',receiverId:'p5',from:{x:30,y:20},to:{x:20,y:35}});
 const rows=Object.fromEntries(statsFor([team],[first,second]).map(row=>[row.id,row]));assert.equal(rows.p0.throwGainPerThrow,18/4);assert.equal(rows.p1.receiveGainPerCatch,18/2);assert.equal(rows.p4.throwGainPerThrow,-10);assert.equal(rows.p5.receiveGainPerCatch,-10);assert.equal(rows.p2.throwGainPerThrow,0);assert.equal(rows.p2.receiveGainPerCatch,null);assert.equal(rows.p6.throwGainPerThrow,null);assert.equal(rows.p6.receiveGainPerCatch,null);
});
test('a block turnover credits the defender and charges the holder a throwaway on either side',()=>{
 const g=make();g.opponents=[{id:'opp0',name:'Opp 0',number:'0'},{id:'opp1',name:'Opp 1',number:'1'}];
 g.events.push(event('point_start',{line:team.players.map(p=>p.id),opponentLine:['opp0','opp1'],starting:'D',direction:1}));
 pickup(g,'them','opp0');g.events.push(event('turnover',{side:'them',reason:'block',playerId:'opp0',blockerId:'p3',location:{x:25,y:20}}));
 const state=gameState(g);assert.equal(state.side,'us');assert.equal(state.needsPickup,true);assert.deepEqual(state.location,{x:25,y:20});
 pickup(g,'us','p1');g.events.push(event('turnover',{side:'us',reason:'block',playerId:'p1',blockerId:'opp1',location:{x:25,y:20}}));
 const ours=stats(g);assert.equal(ours.p3.blocks,1);assert.equal(ours.p1.throwaways,1);
 const theirs=Object.fromEntries(statsFor([{id:'opponents',players:g.opponents}],[mirrorGame(g)]).map(p=>[p.id,p]));assert.equal(theirs.opp1.blocks,1);assert.equal(theirs.opp0.throwaways,1);
});
test('substituting the disc holder passes the disc to the new player and keeps the marker',()=>{const g=make();start(g,'O');pickup(g,'us','p0');g.events.push(event('substitution',{side:'us',outId:'p0',inId:'p9'}));const s=gameState(g);assert.equal(s.holder,'p9');assert.equal(s.needsPickup,false);});
test('moving a catch carries the next throw, a stall and a turnover with it, and stops at the next location',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p1',receiverId:null,from:{x:28,y:24},to:{x:28,y:24},outcome:'stall'});g.events.push(event('turnover',{side:'us',reason:'stall',location:{x:28,y:24}}));pickup(g,'them',null,{x:28,y:24});const [catchPass,stall,turnover,pickupAfter]=g.events.slice(2);const changed=moveEventLocation(g,catchPass.id,{x:40,y:10});assert.deepEqual(changed.map(e=>e.id),[catchPass.id,stall.id,turnover.id]);assert.deepEqual(catchPass.to,{x:40,y:10});assert.deepEqual(stall.from,{x:40,y:10});assert.deepEqual(stall.to,{x:40,y:10});assert.deepEqual(turnover.location,{x:40,y:10});assert.deepEqual(pickupAfter.location,{x:28,y:24});assert.equal(stats(g).p0.throwGain,15);});
test('moving a possession start moves the first throw but not later ones',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p1',from:{x:28,y:24},to:{x:25,y:20}});const [possession,first,second]=g.events.slice(1);moveEventLocation(g,possession.id,{x:30,y:5});assert.deepEqual(possession.location,{x:30,y:5});assert.deepEqual(first.from,{x:30,y:5});assert.deepEqual(second.to,{x:25,y:20});});
test('only catches and possession starts can be moved',()=>{const g=make();start(g);pickup(g,'us','p0');pass(g,{outcome:'throwaway'});assert.throws(()=>moveEventLocation(g,g.events[2].id,{x:1,y:1}),/not a catch/);});
test('deleting a catch hands the next throw back to the original thrower from the original spot',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24},opponentMarkerId:'o1',opponentReceiverDefenderId:'o2'});pass(g,{throwerId:'p1',receiverId:'p2',from:{x:28,y:24},to:{x:40,y:24},opponentMarkerId:'o2'});pass(g,{throwerId:'p2',receiverId:'p3',from:{x:40,y:24},to:{x:50,y:24}});const [,deleted,next,later]=g.events.slice(1);const {changed}=deletePass(g,deleted.id);assert.deepEqual(changed.map(e=>e.id),[next.id]);assert.ok(!g.events.includes(deleted));assert.equal(next.throwerId,'p0');assert.equal(next.opponentMarkerId,'o1');assert.deepEqual(next.from,{x:25,y:20});assert.equal(later.throwerId,'p2');assert.deepEqual(later.from,{x:40,y:24});assert.equal(stats(g).p0.passes,1);assert.equal(stats(g).p0.throwGain,15);});
test('deleting a catch moves a stall and turnover on that spot back too',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p1',receiverId:null,from:{x:28,y:24},to:{x:28,y:24},outcome:'stall'});g.events.push(event('turnover',{side:'us',reason:'stall',location:{x:28,y:24}}));const [,deleted,stall,turnover]=g.events.slice(1);deletePass(g,deleted.id);assert.equal(stall.throwerId,'p0');assert.deepEqual(stall.from,{x:25,y:20});assert.deepEqual(stall.to,{x:25,y:20});assert.deepEqual(turnover.location,{x:25,y:20});});
test('deleting a throwaway or a catch whose receiver did not throw next changes nothing else',()=>{let g=make();start(g);pickup(g,'us','p0');pass(g,{outcome:'throwaway'});pickup(g,'them',null,{x:30,y:30});let {changed}=deletePass(g,g.events[2].id);assert.equal(changed.length,0);assert.equal(g.events.length,3);g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p5',from:{x:60,y:5},to:{x:70,y:5}});const next=g.events[3];({changed}=deletePass(g,g.events[2].id));assert.equal(changed.length,0);assert.equal(next.throwerId,'p5');});
test('adding a pass after a catch connects the new receiver back to the next thrower',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p1',receiverId:'p2',from:{x:28,y:24},to:{x:40,y:24}});const [,after,next]=g.events.slice(1);const {added,changed}=insertPassAfter(g,after.id,{x:35,y:10},'p4');assert.equal(changed.length,0);assert.deepEqual(g.events.slice(2,6).map(e=>e.id),[after.id,added[0].id,added[1].id,next.id]);assert.deepEqual([added[0].throwerId,added[0].receiverId,added[0].from,added[0].to],['p1','p4',{x:28,y:24},{x:35,y:10}]);assert.deepEqual([added[1].throwerId,added[1].receiverId,added[1].from,added[1].to],['p4','p1',{x:35,y:10},{x:28,y:24}]);assert.equal(stats(g).p4.catches,1);assert.equal(stats(g).p1.passes,2);});
test('adding a pass to the next thrower moves that throw instead of adding a second pass',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});pass(g,{throwerId:'p2',receiverId:'p3',from:{x:28,y:24},to:{x:40,y:24}});const [,after,next]=g.events.slice(1);const {added,changed}=insertPassAfter(g,after.id,{x:35,y:10},'p2');assert.equal(added.length,1);assert.deepEqual(changed.map(e=>e.id),[next.id]);assert.deepEqual(next.from,{x:35,y:10});});
test('adding a pass at the end of a possession adds only one pass, and only after a catch',()=>{const g=make();start(g);pickup(g,'us','p0',{x:25,y:20});pass(g,{from:{x:25,y:20},to:{x:28,y:24}});const {added}=insertPassAfter(g,g.events[2].id,{x:35,y:10},'p3');assert.equal(added.length,1);assert.equal(gameState(g).holder,'p3');pass(g,{throwerId:'p3',outcome:'throwaway'});assert.throws(()=>insertPassAfter(g,g.events.at(-1).id,{x:1,y:1},'p4'),/not a completed pass/);});
test('lineAtEvent applies only the substitutions before the event',async()=>{const {lineAtEvent}=await import('../web/core.js');const g=make();start(g);pickup(g,'us','p0');pass(g,{});g.events.push(event('substitution',{side:'us',outId:'p1',inId:'p9'}));pass(g,{throwerId:'p9',receiverId:'p2'});const point=pointsOf(g)[0],[pickupEvent,firstPass,,secondPass]=point.events;assert.ok(lineAtEvent(g,point,'us',firstPass.id).includes('p1'));assert.ok(!lineAtEvent(g,point,'us',firstPass.id).includes('p9'));assert.deepEqual(lineAtEvent(g,point,'us',secondPass.id),['p0','p9','p2','p3','p4','p5','p6']);assert.deepEqual(lineAtEvent(g,point,'us'),lineAtEvent(g,point,'us',secondPass.id));assert.deepEqual(lineAtEvent(g,point,'them',pickupEvent.id),[]);});
test('moving a goal outside the attacking end zone reopens the point',()=>{for(const [side,direction,goalX,lineX,fieldX] of [['us',1,100,90,89],['us',-1,10,20,21],['them',1,10,20,21],['them',-1,100,90,89]]){const g=make();start(g,'O',direction);pickup(g,side,'p0');pass(g,{side,receiverId:'p1',outcome:'goal',to:{x:goalX,y:20}});const goal=g.events.at(-1);moveEventLocation(g,goal.id,{x:lineX,y:20});assert.equal(goal.outcome,'goal');moveEventLocation(g,goal.id,{x:fieldX,y:20});assert.equal(goal.outcome,'complete');const state=gameState(g);assert.equal(state.active,true);assert.deepEqual(state.score,[0,0]);assert.equal(state.holder,'p1');assert.deepEqual(state.location,{x:fieldX,y:20});}});
test('per-game oSE counts both teams\' goals and turnovers, and applies only to games involving the per-game team',()=>{const g=make();
 start(g);pickup(g,'us','p0');pass(g,{outcome:'throwaway'});pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:null,from:{x:60,y:20},to:{x:10,y:20},outcome:'goal'});
 start(g);pickup(g,'us','p0');pass(g,{to:{x:95,y:20},outcome:'goal'});
 start(g);pickup(g,'us','p0');g.events.push(event('turnover',{side:'us',reason:'unattributed',location:{x:40,y:20}}));pickup(g,'them',null);pass(g,{side:'them',throwerId:null,receiverId:null,outcome:'drop'});pickup(g,'us','p2');pass(g,{throwerId:'p2',to:{x:95,y:20},outcome:'goal'});
 assert.equal(gameScoringEfficiency(g),3/6);assert.equal(gameScoringEfficiency(mirrorGame(g)),3/6);
 const perGameTeam={...team,name:PER_GAME_OSE_TEAM},other={id:'o',name:'Other',players:[]};
 assert.equal(gameOse(g,[perGameTeam,other]),.5);assert.equal(gameOse({...g,teamId:'o',opponentTeamId:'t'},[perGameTeam,other]),.5);assert.equal(gameOse(g,[team,other]),OSE);
 const thrown=advancedStatsFor(g,team,gameOse(g,[perGameTeam])).rows.find(r=>r.id==='p0');assert.ok(Math.abs(thrown.throwingEdge-(FIELD.length-FIELD.endzone-25)*EDGE_YARD_VALUE-EDGE_GOAL_VALUE+.5)<1e-12);});
test('the removed per-game oSE setting is stripped on startup and import',()=>{const g={...make(),settings:{ose:.47}};assert.equal(clearGameOseSetting(g),true);assert.equal('settings' in g,false);assert.equal(clearGameOseSetting(g),false);
 const kept={...make(),settings:{ose:.47,other:1}};clearGameOseSetting(kept);assert.deepEqual(kept.settings,{other:1});
 const merged=mergeData(emptyData(),{...emptyData(),teams:[team],games:[{...make(),settings:{ose:.47}}]}).data.games[0];assert.equal('settings' in merged,false);});
