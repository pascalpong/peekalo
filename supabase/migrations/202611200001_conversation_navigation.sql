-- RD-03: routed threads reauthorize membership independently of list pagination.
create function public.peekalo_social_get_conversation(p_actor uuid,p_conversation uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock_shared(730293001);
 perform peekalo_social_conversation(p_actor,p_conversation);
 return peekalo_social_conversation_json(p_actor,p_conversation);
end $$;

-- A camera opened from a known peer must not grant a different account after
-- a username rename/reuse. Hold the resolved profile through the existing grant
-- boundary; all moderation, block, owner and acceptance rules still apply.
create function public.peekalo_grant_account(p_owner uuid,p_post uuid,p_recipient uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare name text;
begin
 perform pg_advisory_xact_lock_shared(730293001);
 if p_recipient is null or p_recipient=p_owner then raise exception 'recipient'; end if;
 select username into name from peekalo_profiles where id=p_recipient and review_state='approved' for share;
 if not found then raise exception 'recipient'; end if;
 return peekalo_grant_target(p_owner,p_post,name);
end $$;

revoke all on function public.peekalo_social_get_conversation(uuid,uuid),public.peekalo_grant_account(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.peekalo_social_get_conversation(uuid,uuid),public.peekalo_grant_account(uuid,uuid,uuid) to service_role;
