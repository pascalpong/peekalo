-- RD-01: public discovery remains the existing opaque projection. These private
-- reads expose only the requesting account's rights; they never claim a link,
-- create a budget/lease or change upload admission. No cosmetic original blur.
create function public.peekalo_profile_access(p_viewer uuid,p_username text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare owner uuid; items jsonb;
begin
 perform pg_advisory_xact_lock_shared(730293001);
 if p_viewer is null or not peekalo_account_available(p_viewer) then raise exception 'unavailable'; end if;
 select id into owner from peekalo_profiles where username=p_username and review_state='approved';
 if not found or not peekalo_account_available(owner) or peekalo_accounts_blocked(owner,p_viewer) then raise exception 'unavailable'; end if;
 select coalesce(jsonb_agg(item order by slot),'[]'::jsonb) into items from (
  select row_number() over(order by p.created_at desc,p.id desc) as slot,
   jsonb_build_object('slot',(row_number() over(order by p.created_at desc,p.id desc))::text,'kind',p.kind,'createdAt',p.created_at,
    'state',case when g.recipient_id is null then 'locked' when g.revoked then 'revoked' when g.request_state='pending' then 'pending'
     when coalesce(b.spent_ms,0)>=10000 then 'exhausted' else 'available' end)
   || case when g.recipient_id is not null and not g.revoked then jsonb_build_object('postId',p.id) else '{}'::jsonb end
   || case when g.request_state='accepted' and not g.revoked then jsonb_build_object('remainingMs',greatest(0,10000-coalesce(b.spent_ms,0))) else '{}'::jsonb end as item
  from peekalo_posts p
  left join peekalo_grants g on g.post_id=p.id and g.recipient_id=p_viewer
  left join peekalo_budgets b on b.post_id=p.id and b.identity='a:' || p_viewer::text
  where p.owner_id=owner and p.status='ready'
  order by p.created_at desc,p.id desc limit 100
 ) cards;
 return jsonb_build_object('username',p_username,'ownerAccountId',owner,'momentCount',jsonb_array_length(items),'items',items);
end $$;

-- P-08: these are relationships, not views or followers. Exhaustion does not
-- remove an accepted relationship; the individual card reports remaining time.
-- Pending/blocked/revoked/deleted/unpublished accounts and moments don't count.
create function public.peekalo_profile_counts(p_actor uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock_shared(730293001);
 if p_actor is null or not peekalo_social_active(p_actor) then raise exception 'unavailable'; end if;
 return jsonb_build_object(
  'audienceCount',(select count(distinct g.recipient_id)::integer from peekalo_grants g join peekalo_posts p on p.id=g.post_id
   where p.owner_id=p_actor and p.status='ready' and g.request_state='accepted' and not g.revoked
    and peekalo_account_available(p_actor) and peekalo_account_available(g.recipient_id) and not peekalo_accounts_blocked(p_actor,g.recipient_id)),
  'sharedByCount',(select count(distinct p.owner_id)::integer from peekalo_grants g join peekalo_posts p on p.id=g.post_id
   where g.recipient_id=p_actor and p.status='ready' and g.request_state='accepted' and not g.revoked
    and peekalo_account_available(p_actor) and peekalo_account_available(p.owner_id) and not peekalo_accounts_blocked(p_actor,p.owner_id)));
end $$;

revoke all on function public.peekalo_profile_access(uuid,text),public.peekalo_profile_counts(uuid) from public,anon,authenticated;
grant execute on function public.peekalo_profile_access(uuid,text),public.peekalo_profile_counts(uuid) to service_role;

-- Owner inspection is explicitly separate from recipient reveals. Short-lived
-- delivery credentials never touch recipient budgets, grants or share links.
create table public.peekalo_owner_preview_leases (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 post_id uuid not null references public.peekalo_posts(id) on delete cascade,
 session_id uuid not null, request_id uuid not null,
 expires_at timestamptz not null,
 unique(owner_id,request_id)
);
create index peekalo_owner_preview_active on public.peekalo_owner_preview_leases(owner_id,expires_at);
create index peekalo_owner_preview_session on public.peekalo_owner_preview_leases(owner_id,post_id,session_id,expires_at desc);
alter table public.peekalo_owner_preview_leases enable row level security;
revoke all on public.peekalo_owner_preview_leases from public,anon,authenticated,service_role;

create function public.peekalo_owner_preview_status(p_owner uuid,p_post uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare media_kind text;
begin
 perform pg_advisory_xact_lock_shared(730293001);
 if p_owner is null or not peekalo_account_available(p_owner) then raise exception 'unavailable'; end if;
 select kind into media_kind from peekalo_posts where id=p_post and owner_id=p_owner and status='ready' for share;
 if not found then raise exception 'unavailable'; end if;
 return jsonb_build_object('kind',media_kind,'state','available','remainingMs',10000);
end $$;

create function public.peekalo_owner_preview_lease(p_owner uuid,p_post uuid,p_session uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare item peekalo_owner_preview_leases;
begin
 perform peekalo_owner_preview_status(p_owner,p_post);
 if p_session is null or p_request is null then raise exception 'conflict'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,730319001));
 select * into item from peekalo_owner_preview_leases where owner_id=p_owner and request_id=p_request;
 if found then
  if item.post_id<>p_post or item.session_id<>p_session then raise exception 'conflict'; end if;
 else
  -- Keep request tombstones for the post lifetime: an expired retry never
  -- creates a fresh credential. API media-lane limits and this active cap bound
  -- credential issuance, independently of recipient budgets and active slots.
  if (select count(*) from peekalo_owner_preview_leases where owner_id=p_owner and expires_at>clock_timestamp())>=8 then raise exception 'rate_limited'; end if;
  insert into peekalo_owner_preview_leases(owner_id,post_id,session_id,request_id,expires_at)
   values(p_owner,p_post,p_session,p_request,clock_timestamp()+interval '2 seconds') returning * into item;
 end if;
 return jsonb_build_object('leaseId',item.id,'grantedMs',2000,'remainingMs',10000,'expiresAt',item.expires_at);
end $$;

create function public.peekalo_owner_preview_media(p_owner uuid,p_lease uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare item peekalo_owner_preview_leases; post peekalo_posts; deadline timestamptz;
begin
 perform pg_advisory_xact_lock_shared(730293001);
 if p_owner is null or not peekalo_account_available(p_owner) then raise exception 'unavailable'; end if;
 select * into item from peekalo_owner_preview_leases where id=p_lease and owner_id=p_owner;
 if not found then raise exception 'unavailable'; end if;
 select * into post from peekalo_posts where id=item.post_id and owner_id=p_owner and status='ready' for share;
 if not found then raise exception 'unavailable'; end if;
 -- Native video keeps the first source URL while renewing. Its credential is
 -- live only inside its own owner/post/hold session's current short window.
 -- Clients rotate sessions between holds; another session cannot revive it.
 select max(expires_at) into deadline from peekalo_owner_preview_leases
  where owner_id=p_owner and post_id=item.post_id and session_id=item.session_id;
 if deadline<=clock_timestamp() then raise exception 'expired'; end if;
 return jsonb_build_object('path',post.storage_path,'kind',post.kind,'expiresAt',deadline);
end $$;

revoke all on function public.peekalo_owner_preview_status(uuid,uuid),public.peekalo_owner_preview_lease(uuid,uuid,uuid,uuid),public.peekalo_owner_preview_media(uuid,uuid) from public,anon,authenticated;
grant execute on function public.peekalo_owner_preview_status(uuid,uuid),public.peekalo_owner_preview_lease(uuid,uuid,uuid,uuid),public.peekalo_owner_preview_media(uuid,uuid) to service_role;
