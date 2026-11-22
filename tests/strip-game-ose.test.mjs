import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('migration 202611220001 strips game settings.ose and bumps revisions',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);');
  const folder=new URL('../supabase/migrations/',import.meta.url),names=(await readdir(folder)).filter(name=>name.endsWith('.sql')).sort(),strip='202611220001_strip_game_ose.sql';
  for(const name of names.filter(name=>name<strip))await pg.exec(await readFile(new URL(name,folder),'utf8'));
  const libraryId=(await pg.query('select id from trt_libraries')).rows[0].id;
  const insert=(id,payload,kind='game')=>pg.query('insert into trt_entities(library_id,kind,id,payload) values($1,$2,$3,$4::jsonb)',[libraryId,kind,id,JSON.stringify({id,...payload})]);
  await insert('only',{settings:{ose:.47}});await insert('mixed',{settings:{ose:.5,other:1}});await insert('none',{settings:{other:2}});await insert('bare',{});await insert('t',{settings:{ose:1}},'team');
  const before=(await pg.query('select revision from trt_libraries')).rows[0].revision;
  await pg.exec(await readFile(new URL(strip,folder),'utf8'));
  const rows=Object.fromEntries((await pg.query('select id,payload,revision from trt_entities')).rows.map(row=>[row.id,row]));
  assert.deepEqual(rows.only.payload,{id:'only'});assert.equal(rows.only.revision,2);
  assert.deepEqual(rows.mixed.payload,{id:'mixed',settings:{other:1}});assert.equal(rows.mixed.revision,2);
  assert.deepEqual(rows.none.payload,{id:'none',settings:{other:2}});assert.equal(rows.none.revision,1);
  assert.deepEqual(rows.bare.payload,{id:'bare'});assert.equal(rows.bare.revision,1);
  assert.deepEqual(rows.t.payload,{id:'t',settings:{ose:1}});
  assert.equal(Number((await pg.query('select revision from trt_libraries')).rows[0].revision),Number(before)+1);
 }finally{await pg.close();}
});
