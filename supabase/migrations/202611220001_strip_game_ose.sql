begin;

-- the per-game oSE override (game.settings.ose) was removed from the app on 2026-11-22 and nothing reads it.
-- strip it from saved games; drop settings entirely when ose was its only key. Bumping each record's revision
-- and its library's revision makes polling clients and the trt-api worker cache fetch the new payload.
with changed as (
 update public.trt_entities
  set payload=case when (payload->'settings')-'ose'='{}'::jsonb then payload-'settings' else jsonb_set(payload,'{settings}',(payload->'settings')-'ose') end,
   revision=revision+1,updated_at=now()
  where kind='game' and jsonb_typeof(payload->'settings')='object' and payload->'settings' ? 'ose'
  returning library_id
)
update public.trt_libraries set revision=revision+1,updated_at=now() where id in (select library_id from changed);

commit;
