import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {mergePlayerInGame,statsFor,FIELD} from '../web/core.js';

// the ids of one pair the 202611250002 migration merges: Chris #48 into Chris Lung
const OLD='F6CF5604-7157-4E4C-BC1E-C46D77BEEEBE',KEPT='12A9E2D5-4FBC-47B4-AA6E-8BD7F3FC9CED';
// the shape the app's old merge left behind: lines renamed, the removed id still in matchups, a substitution, a pull and history
const leftover=()=>({id:'g',teamId:'t',opponent:'Them',field:FIELD,opponents:[{id:'opp',name:'Opp'},{id:'opp2',name:'Opp 2'}],events:[
 {id:'p1',type:'point_start',starting:'O',line:[KEPT,'ann'],opponentLine:['opp','opp2'],matchups:[[KEPT,'opp'],['ann','opp2'],[OLD,null]]},
 {id:'pass',type:'pass',side:'us',throwerId:OLD,receiverId:'ann',outcome:'goal',from:{x:20,y:20},to:{x:105,y:20}},{type:'point_end',winner:'us'},
 {id:'p2',type:'point_start',starting:'D',line:['ann',OLD,KEPT],opponentLine:['opp'],matchups:[[OLD,'opp2']]},
 {id:'pull',type:'possession_start',side:'them',playerId:'opp',pullerId:OLD,location:{x:20,y:20}},
 {id:'sub',type:'substitution',side:'us',outId:'ann',inId:OLD},{type:'point_end',winner:'them'}],
 defenderMatchupHistory:[[KEPT,'opp'],[OLD,'opp2'],[OLD,'opp'],['ann','opp2']],defenderPairings:[[OLD,'opp'],[KEPT,'opp']],
 revisions:[{action:'edit_point_matchups',event:{matchups:[[OLD,'opp']]}}]});

test('merging a player rewrites every reference and keeps one copy where both were present',()=>{const game=leftover();mergePlayerInGame(game,OLD,KEPT);
 assert.ok(!JSON.stringify(game).includes(OLD));
 assert.deepEqual(game.events[0].matchups,[[KEPT,'opp'],['ann','opp2']]);
 assert.deepEqual(game.events[3].line,['ann',KEPT]);assert.deepEqual(game.events[3].matchups,[[KEPT,'opp2']]);
 assert.equal(game.events[1].throwerId,KEPT);assert.equal(game.events[4].pullerId,KEPT);assert.equal(game.events[5].inId,KEPT);
 assert.deepEqual(game.defenderMatchupHistory,[[KEPT,'opp2'],[KEPT,'opp'],['ann','opp2']]);assert.deepEqual(game.defenderPairings,[[KEPT,'opp']]);
 const team={id:'t',name:'Us',players:[{id:KEPT,name:'Chris Lung'},{id:'ann',name:'Ann'}]};
 assert.deepEqual(statsFor([team],[game]).map(row=>row.name).sort(),['Ann','Chris Lung']);});

test('migration 202611250002 gives the same games and teams as mergePlayerInGame',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);');
  const folder=new URL('../supabase/migrations/',import.meta.url),names=(await readdir(folder)).filter(name=>name.endsWith('.sql')).sort(),merge='202611250002_remap_deleted_players.sql';
  for(const name of names.filter(name=>name<merge))await pg.exec(await readFile(new URL(name,folder),'utf8'));
  const libraryId=(await pg.query('select id from trt_libraries')).rows[0].id,insert=(kind,id,payload)=>pg.query('insert into trt_entities(library_id,kind,id,payload) values($1,$2,$3,$4::jsonb)',[libraryId,kind,id,JSON.stringify(payload)]);
  await insert('game','g',leftover());await insert('game','clean',{id:'clean',events:[{id:'p',type:'point_start',line:['ann']}]});
  await insert('team','t',{id:'t',players:[{id:KEPT,name:'Chris Lung'}],seasons:[{id:'s',year:2026,playerIds:[OLD,KEPT,'ann']}],groups:[{id:'gr',playerIds:[OLD]}]});
  await insert('team','still-listed',{id:'still-listed',players:[{id:OLD,name:'Chris'}],seasons:[{id:'s',year:2026,playerIds:[OLD]}]});
  const before=Number((await pg.query('select revision from trt_libraries')).rows[0].revision);
  await pg.exec(await readFile(new URL(merge,folder),'utf8'));
  const rows=Object.fromEntries((await pg.query('select id,payload,revision from trt_entities')).rows.map(row=>[row.id,row]));
  const expected=leftover();mergePlayerInGame(expected,OLD,KEPT);
  assert.deepEqual(rows.g.payload,expected);assert.equal(Number(rows.g.revision),2);
  assert.equal(Number(rows.clean.revision),1);
  assert.deepEqual(rows.t.payload.seasons[0].playerIds,[KEPT,'ann']);assert.deepEqual(rows.t.payload.groups[0].playerIds,[KEPT]);assert.equal(Number(rows.t.revision),2);
  assert.equal(Number(rows['still-listed'].revision),1);
  assert.equal(Number((await pg.query('select revision from trt_libraries')).rows[0].revision),before+2);
 }finally{await pg.close();}
});
