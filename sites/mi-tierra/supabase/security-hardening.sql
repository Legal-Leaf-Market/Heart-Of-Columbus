-- Keep privileged implementations outside the exposed PostgREST schemas.
create schema if not exists mt_private;
revoke all on schema mt_private from public,anon;
grant usage on schema mt_private to authenticated;
alter function public.mt_is_staff() set schema mt_private;
alter function public.mt_update_status(uuid,text,text) set schema mt_private;
alter function public.mt_catering_status(uuid,text) set schema mt_private;
create function public.mt_is_staff() returns boolean language sql stable security invoker set search_path='' as $$
 select mt_private.mt_is_staff();
$$;
create function public.mt_update_status(p_id uuid,p_status text,p_staff_name text default '') returns jsonb language sql security invoker set search_path='' as $$
 select mt_private.mt_update_status(p_id,p_status,p_staff_name);
$$;
create function public.mt_catering_status(p_id uuid,p_status text) returns boolean language sql security invoker set search_path='' as $$
 select mt_private.mt_catering_status(p_id,p_status);
$$;
revoke all on function public.mt_is_staff(),public.mt_update_status(uuid,text,text),public.mt_catering_status(uuid,text) from public,anon;
grant execute on function public.mt_is_staff(),public.mt_update_status(uuid,text,text),public.mt_catering_status(uuid,text) to authenticated;
-- The private authorization table is read only by the checked helper, never directly by browser roles.
create policy mt_staff_no_direct_read on public.mi_tierra_staff for select to authenticated using(false);
