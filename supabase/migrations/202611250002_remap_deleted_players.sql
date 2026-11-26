begin;

-- on 2026-11-25 fifteen Mischief players were merged into other entries for the same person (Chris #48 into Chris Lung, Chris Bernard into Lupa, and so on).
-- The app's merge then rewrote only lines and a few pass fields, leaving the removed ids in matchups, substitutions,
-- pullers and defender history, where they show as "Unknown player" rows. This applies the same rewrite as
-- mergePlayerInGame (web/core.js): where the kept player already holds a point's line slot or matchup, the removed
-- player's copy is dropped; every other reference is renamed. Team seasons and groups get the kept id once.
-- Not applied automatically. Bumping each record's revision and its library's revision makes polling clients and the
-- trt-api worker cache fetch the new payload.

create function pg_temp.without_element(list jsonb, element text) returns jsonb language sql immutable as $$
 select coalesce(jsonb_agg(value order by position),'[]'::jsonb) from jsonb_array_elements(list) with ordinality as listed(value,position) where value<>to_jsonb(element)
$$;

-- the first (or with keep_last the last) copy of each element, in the original order
create function pg_temp.distinct_elements(list jsonb, keep_last boolean) returns jsonb language sql immutable as $$
 select coalesce(jsonb_agg(value order by position),'[]'::jsonb) from (
  select value,position,row_number() over (partition by value order by case when keep_last then -position else position end) as copy
  from jsonb_array_elements(list) with ordinality as listed(value,position)
 ) ranked where copy=1
$$;

create function pg_temp.merge_player_in_game(game jsonb, old_id text, new_id text) returns jsonb language plpgsql immutable as $$
declare
 events jsonb:='[]'::jsonb; event jsonb; key text; result jsonb;
begin
 if position(old_id in game::text)=0 then return game; end if;
 for event in select value from jsonb_array_elements(game->'events') loop
  foreach key in array array['line','opponentLine'] loop
   if jsonb_typeof(event->key)='array' and event->key ? old_id and event->key ? new_id then event:=jsonb_set(event,array[key],pg_temp.without_element(event->key,old_id)); end if;
  end loop;
  if jsonb_typeof(event->'matchups')='array' and exists(select 1 from jsonb_array_elements(event->'matchups') as pair where pair ? new_id) then
   event:=jsonb_set(event,'{matchups}',(select coalesce(jsonb_agg(pair order by position),'[]'::jsonb) from jsonb_array_elements(event->'matchups') with ordinality as listed(pair,position) where not pair ? old_id));
  end if;
  events:=events||jsonb_build_array(event);
 end loop;
 result:=jsonb_set(game,'{events}',events);
 if jsonb_typeof(result->'opponents')='array' then
  result:=jsonb_set(result,'{opponents}',(select coalesce(jsonb_agg(player order by position),'[]'::jsonb) from jsonb_array_elements(result->'opponents') with ordinality as listed(player,position) where player->>'id' is distinct from old_id));
 end if;
 -- ids are uuids, so the quoted string occurs only where the id is stored
 result:=replace(result::text,to_jsonb(old_id)::text,to_jsonb(new_id)::text)::jsonb;
 if jsonb_typeof(result->'defenderMatchupHistory')='array' then result:=jsonb_set(result,'{defenderMatchupHistory}',pg_temp.distinct_elements(result->'defenderMatchupHistory',true)); end if;
 if jsonb_typeof(result->'defenderPairings')='array' then result:=jsonb_set(result,'{defenderPairings}',pg_temp.distinct_elements(result->'defenderPairings',false)); end if;
 return result;
end $$;

-- a team that still lists the removed player is left alone
create function pg_temp.merge_player_in_team(team jsonb, old_id text, new_id text) returns jsonb language plpgsql immutable as $$
declare result jsonb; key text;
begin
 if position(old_id in team::text)=0 or exists(select 1 from jsonb_array_elements(team->'players') as player where player->>'id'=old_id) then return team; end if;
 result:=replace(team::text,to_jsonb(old_id)::text,to_jsonb(new_id)::text)::jsonb;
 foreach key in array array['seasons','groups'] loop
  if jsonb_typeof(result->key)='array' then
   result:=jsonb_set(result,array[key],(select coalesce(jsonb_agg(case when jsonb_typeof(item->'playerIds')='array' then jsonb_set(item,'{playerIds}',pg_temp.distinct_elements(item->'playerIds',false)) else item end order by position),'[]'::jsonb) from jsonb_array_elements(result->key) with ordinality as listed(item,position)));
  end if;
 end loop;
 return result;
end $$;

do $$
declare
 merged text[][]:=array[
  ['785BF48C-2346-40CC-B3EA-25F3FD3283D9','17DF98E2-023C-41DF-9A57-3865D094E976'], -- Beth #22 -> Beth Daviess
  ['5D2F39F7-79E1-4C60-805A-94BE7E9CB289','DD59CF42-B5E7-4DD3-9236-B9A716548615'], -- Jackie #58 -> Jaclyn Wataoka
  ['0F1F0005-172C-4FE7-A0CD-B2389F78057E','E40272ED-4938-45A5-823F-92FC742CDFBD'], -- Jess #18 -> Jess Brownschidle
  ['BDE13A7E-66A4-4903-84C8-FE7DD7607259','49A5A66E-BE66-403B-8E7D-C0D045EB83B1'], -- Bridge #39 -> Bridge Wipfler
  ['F6CF5604-7157-4E4C-BC1E-C46D77BEEEBE','12A9E2D5-4FBC-47B4-AA6E-8BD7F3FC9CED'], -- Chris #48 -> Chris Lung
  ['D9077F61-0DE8-4823-ABF4-A598BCAF66C2','B1121B4C-E10F-444B-BE0A-9C80D9AF56C7'], -- Cody #11 -> Cody Kirkland
  ['E355E260-DA3C-4B8E-9048-48FF03176CE8','E6981D4D-BB58-45A6-AD7B-EBAE9BCC05B9'], -- Will #17 -> Will Chang
  ['FE85D94C-232A-423C-896F-7E95268B0B63','4123F34D-7B18-4773-B40F-B1933FF4CE94'], -- Milan #15 -> Milan Moslehi
  ['A127A841-734E-41DA-AD89-2DDEE4DB1B85','7B4C5C66-5E63-4CB2-928C-9BFA8CCDC273'], -- Mitch #21 -> Mitchell Sayasene
  ['76E49D4D-D42D-4022-9A3B-9DC6CAD48976','522E051A-2CDA-490A-B753-EB53065F5DF4'], -- Kyle #16 -> Kyle Johnson
  -- Mischief 2025 players removed after that team was merged into Mischief; the same people by number (Wes, 2026-11-25)
  ['88CA131A-2615-47B5-99DB-9EF7FB2C0CA4','B2680997-EA09-47E5-BE74-0DB5BEEFD243'], -- Chris Bernard #12 -> Lupa
  ['1A9AECB0-254D-4194-A343-64C3CE0248FC','E605D224-F35E-4CEB-8E50-AE44BD624E45'], -- Conor Bauman #44 -> Conor
  ['71B5C252-63A6-4FB5-BAF3-65B12E1DD2E5','09466F9B-52B8-42B7-A3E4-2AD638B02B52'], -- Andrea Brown #7 -> Dre
  ['B8866823-DF58-403E-9F9F-A5D570691004','5B54FCAE-AD66-41BA-9284-F95C0C25C2CA'], -- Ellen Yuska #5 -> Phellon
  ['4FF71EB2-E87B-401C-AFF2-C724EF6F99B4','0ACCA6B8-D68C-4422-99ED-72A90CDB989F']  -- Kelly Liu #30 -> Kelly
 ];
 pair text[]; entity record; merged_payload jsonb;
begin
 for entity in select library_id,kind,id,payload from public.trt_entities where kind in ('game','team') and not deleted loop
  merged_payload:=entity.payload;
  foreach pair slice 1 in array merged loop
   merged_payload:=case when entity.kind='game' then pg_temp.merge_player_in_game(merged_payload,pair[1],pair[2]) else pg_temp.merge_player_in_team(merged_payload,pair[1],pair[2]) end;
  end loop;
  if merged_payload<>entity.payload then
   update public.trt_entities set payload=merged_payload,revision=revision+1,updated_at=now() where library_id=entity.library_id and kind=entity.kind and id=entity.id;
   update public.trt_libraries set revision=revision+1,updated_at=now() where id=entity.library_id;
  end if;
 end loop;
end $$;

commit;
