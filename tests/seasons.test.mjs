import test from 'node:test';
import assert from 'node:assert/strict';
import {addSeason,seasonOfGame,gamesInSeason,latestSeason,seasonPlayers,gamesForTeam,opponentPerspective} from '../web/core.js';

const player=id=>({id,name:id,number:''});
const makeTeam=()=>({id:'t',name:'T',players:[player('a'),player('b'),player('c')],groups:[]});
const game=(id,date,extra={})=>({id,teamId:'t',date,opponent:'X',events:[],...extra});

test('first extra season wraps existing games and copies the roster',()=>{
  const team=makeTeam(),games=[game('g1','2025-05-01T12:00:00'),game('g2','2025-06-01T12:00:00')];
  const season=addSeason(team,games,2026);
  assert.deepEqual(team.seasons.map(s=>s.year),[2025,2026]);
  assert.deepEqual(season.playerIds,['a','b','c']);
  assert.equal(gamesInSeason(team,games,team.seasons[0].id).length,2);
  assert.equal(gamesInSeason(team,games,season.id).length,0);
});

test('roster is copied from the season holding the latest game, not the last created',()=>{
  const team=makeTeam(),games=[game('g1','2025-05-01T12:00:00')];
  addSeason(team,games,2026);
  team.seasons[0].playerIds=['a'];
  team.seasons[1].playerIds=['b','c'];
  games.push(game('g2','2026-05-01T12:00:00',{seasonId:team.seasons[0].id}));
  assert.equal(latestSeason(team,games).id,team.seasons[0].id);
  assert.deepEqual(addSeason(team,games,2027).playerIds,['a']);
});

test('games without a season fall in the first; unlisted players show in the latest',()=>{
  const team=makeTeam(),games=[game('g1','2025-05-01T12:00:00')];
  addSeason(team,games,2026);
  assert.equal(seasonOfGame(team,games[0]).id,team.seasons[0].id);
  team.players.push(player('d'));
  assert.ok(!seasonPlayers(team,team.seasons[0].id,games).some(p=>p.id==='d'));
  assert.ok(seasonPlayers(team,team.seasons[1].id,games).some(p=>p.id==='d'));
});

test('a game seen from the opponent side uses opponentSeasonId',()=>{
  const home=makeTeam(),away={id:'u',name:'U',players:[player('z')],groups:[]};
  const g=game('g1','2025-05-01T12:00:00',{opponentTeamId:'u',seasonId:'home-season',opponentSeasonId:'away-season'});
  const data={teams:[home,away],games:[g]};
  assert.equal(gamesForTeam(data,'u')[0].seasonId,'away-season');
  assert.equal(opponentPerspective(g,data.teams).seasonId,'away-season');
});

import {mergeTeamInto} from '../web/core.js';
test('merging a team makes it a season of the target and moves its games',()=>{
  const target=makeTeam(),source={id:'s',name:'S',players:[player('x'),player('y')],groups:[{id:'grp',name:'G',playerIds:['x']}]},other={id:'o',name:'O',players:[player('o1')],groups:[]};
  const games=[game('t1','2026-05-01T12:00:00'),game('s1','2025-05-01T12:00:00',{teamId:'s',opponentTeamId:'o'}),game('o1','2025-06-01T12:00:00',{teamId:'o',opponentTeamId:'s',opponent:'S'})];
  const data={teams:[target,source,other],games};
  const [season]=mergeTeamInto(data,'s','t',2025);
  assert.deepEqual(data.teams.map(t=>t.id),['t','o']);
  assert.deepEqual(target.seasons.map(s=>s.year),[2026,2025]);
  assert.deepEqual(season.playerIds,['x','y']);
  assert.deepEqual(target.players.map(p=>p.id),['a','b','c','x','y']);
  assert.equal(target.groups.length,1);
  assert.equal(games[1].teamId,'t');assert.equal(games[1].seasonId,season.id);
  assert.equal(games[2].opponentTeamId,'t');assert.equal(games[2].opponentSeasonId,season.id);assert.equal(games[2].opponent,'T');
  assert.equal(seasonOfGame(target,games[0]).year,2026);
  assert.deepEqual(gamesInSeason(target,gamesForTeam(data,'t'),season.id).map(g=>g.id).sort(),['o1','s1']);
});

test('a merge keeps the source seasons and refuses a year the target already has',()=>{
  const target=makeTeam(),source={id:'s',name:'S',players:[player('x')],groups:[]},games=[game('t1','2026-05-01T12:00:00'),game('s1','2026-05-01T12:00:00',{teamId:'s'})];
  assert.throws(()=>mergeTeamInto({teams:[target,source],games},'s','t',2026),/already has a 2026 season/);
  assert.equal(target.seasons,undefined);assert.equal(games[1].teamId,'s');
  const source2={id:'s2',name:'S2',players:[player('x'),player('y')],groups:[]},games2=[game('a','2023-05-01T12:00:00',{teamId:'s2'})];
  addSeason(source2,games2,2024);
  const data={teams:[makeTeam(),source2],games:games2};
  mergeTeamInto(data,'s2','t',null);
  assert.deepEqual(data.teams[0].seasons.map(s=>s.year),[2022,2023,2024]);
  assert.equal(seasonOfGame(data.teams[0],games2[0]).year,2023);
});

test('a player who played in a season is on it, even when only another season lists them (merged players)',()=>{
  const team=makeTeam(),games=[game('g1','2025-05-01T12:00:00')];
  addSeason(team,games,2026);
  const [old,current]=team.seasons;old.playerIds=['a','c'];current.playerIds=['b'];
  games.push(game('g2','2026-05-01T12:00:00',{seasonId:current.id,events:[{id:'p',type:'point_start',line:['a','b'],starting:'O',direction:1}]}));
  assert.deepEqual(seasonPlayers(team,current.id,games).map(p=>p.id),['a','b']);
  assert.deepEqual(seasonPlayers(team,old.id,games).map(p=>p.id),['a','c']);
  const rival={id:'r',name:'R',players:[player('r1')],groups:[]};
  games.push(game('g3','2026-06-01T12:00:00',{teamId:'r',opponentTeamId:'t',opponentSeasonId:old.id,events:[{id:'q',type:'point_start',line:['r1'],opponentLine:['b'],starting:'O',direction:1}]}));
  assert.deepEqual(seasonPlayers(team,old.id,games).map(p=>p.id),['a','b','c'],'a game recorded by the opponent counts too');
});
