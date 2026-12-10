-- Service-only, read-only schema compatibility check for the current gateway.
-- Never call account/media RPCs or create fixtures to establish readiness.
create function public.peekalo_deployment_readiness()
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 with required(signature) as (values
  ('public.peekalo_operations_status()'),
  ('public.peekalo_abuse_status()'),
  ('public.peekalo_social_operations()'),
  ('public.peekalo_profile_access(uuid,text)'),
  ('public.peekalo_profile_counts(uuid)'),
  ('public.peekalo_owner_preview_status(uuid,uuid)'),
  ('public.peekalo_owner_preview_lease(uuid,uuid,uuid,uuid)'),
  ('public.peekalo_owner_preview_media(uuid,uuid)'),
  ('public.peekalo_social_get_conversation(uuid,uuid)'),
  ('public.peekalo_grant_account(uuid,uuid,uuid)')
 )
 select jsonb_build_object('version','202612100001','ready',
  to_regclass('public.peekalo_owner_preview_leases') is not null
  and not exists (
   select 1 from required r left join pg_proc p on p.oid=to_regprocedure(r.signature)
   where p.oid is null or p.prokind<>'f' or p.prorettype<>'jsonb'::regtype
    or not has_function_privilege('service_role',p.oid,'EXECUTE')
    or has_function_privilege('anon',p.oid,'EXECUTE')
    or has_function_privilege('authenticated',p.oid,'EXECUTE')
  ));
$$;

revoke all on function public.peekalo_deployment_readiness() from public,anon,authenticated;
grant execute on function public.peekalo_deployment_readiness() to service_role;
