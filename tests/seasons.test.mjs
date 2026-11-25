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
