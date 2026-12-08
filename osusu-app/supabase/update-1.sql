-- Osusu update 1: edit/delete circles, notes on late payments,
-- "I received the pot", and replacing a member.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.

alter table public.circle_members
  add column if not exists previous_user_ids uuid[] not null default '{}';

-- A short note on a member's payment for one round, e.g. "paying Friday".
create table if not exists public.round_notes (
  circle_id uuid not null references public.circles(id) on delete cascade,
  round int not null check (round >= 1),
  member_id uuid not null references auth.users(id) on delete cascade,
  note text not null check (char_length(note) between 1 and 200),
  author_id uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (circle_id, round, member_id)
);

-- The receiver of a round confirms they got the pot.
create table if not exists public.payouts (
  circle_id uuid not null references public.circles(id) on delete cascade,
  round int not null check (round >= 1),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  received_at timestamptz not null default now(),
  primary key (circle_id, round)
);

-- One-time links that let a new person take over a member's place.
create table if not exists public.replacement_invites (
  code text primary key default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  circle_id uuid not null references public.circles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (circle_id, user_id)
);

alter table public.round_notes enable row level security;
alter table public.payouts enable row level security;
alter table public.replacement_invites enable row level security; -- no policies: reachable only through the functions below

drop policy if exists notes_read on public.round_notes;
create policy notes_read on public.round_notes for select to authenticated using (public.is_member(circle_id));
drop policy if exists payouts_read on public.payouts;
create policy payouts_read on public.payouts for select to authenticated using (public.is_member(circle_id));

grant select on public.round_notes, public.payouts to authenticated;

-- ---------------------------------------------------------------- organizer: edit and delete

create or replace function public.update_circle(
  p_circle uuid, p_name text, p_amount numeric, p_frequency text, p_size int, p_start_date date
) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  if (select started from circles where id = p_circle) then raise exception 'A circle can''t be edited after it starts'; end if;
  select count(*) into n from circle_members where circle_id = p_circle;
  if p_size < n then raise exception '% members have already joined, so the size can''t be less than %', n, n; end if;
  update circles set name = trim(p_name), amount = p_amount, frequency = p_frequency,
    size = p_size, start_date = p_start_date
  where id = p_circle;
end $$;

-- Allowed before the circle starts, or once started if nobody has paid anything yet.
create or replace function public.delete_circle(p_circle uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  if exists (select 1 from payments where circle_id = p_circle) then
    raise exception 'This circle has payment records, so it can''t be deleted';
  end if;
  delete from circles where id = p_circle;
end $$;

-- ---------------------------------------------------------------- notes, payouts

-- The organizer can note on anyone; members can note on themselves. Empty note removes it.
create or replace function public.set_note(p_circle uuid, p_round int, p_member uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_organizer(p_circle) or (p_member = auth.uid() and is_member(p_circle))) then
    raise exception 'Only the organizer or the member can add this note';
  end if;
  if not exists (select 1 from circle_members where circle_id = p_circle and user_id = p_member) then
    raise exception 'Not a member of this circle';
  end if;
  if p_round < 1 or p_round > (select size from circles where id = p_circle) then raise exception 'No such round'; end if;
  if coalesce(trim(p_note), '') = '' then
    delete from round_notes where circle_id = p_circle and round = p_round and member_id = p_member;
  else
    insert into round_notes (circle_id, round, member_id, note, author_id)
    values (p_circle, p_round, p_member, left(trim(p_note), 200), auth.uid())
    on conflict (circle_id, round, member_id)
    do update set note = excluded.note, author_id = excluded.author_id, updated_at = now();
  end if;
end $$;

create or replace function public.confirm_received(p_circle uuid, p_round int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (select started from circles where id = p_circle) then raise exception 'The circle has not started'; end if;
  if round_recipient(p_circle, p_round) is distinct from auth.uid() then
    raise exception 'Only this round''s receiver can confirm receiving the pot';
  end if;
  insert into payouts (circle_id, round, recipient_id) values (p_circle, p_round, auth.uid())
  on conflict (circle_id, round) do nothing;
end $$;

-- ---------------------------------------------------------------- replacing a member

create or replace function public.create_replacement(p_circle uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pos int; c text;
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  if p_user = (select organizer_id from circles where id = p_circle) then
    raise exception 'The organizer can''t be replaced';
  end if;
  select position into pos from circle_members where circle_id = p_circle and user_id = p_user;
  if pos is null then raise exception 'Not a member of this circle'; end if;
  if exists (select 1 from payouts where circle_id = p_circle and round = pos) then
    raise exception 'This member already received the pot, so they can''t be replaced';
  end if;
  insert into replacement_invites (circle_id, user_id) values (p_circle, p_user)
  on conflict (circle_id, user_id) do update set created_at = now()
  returning code into c;
  return c;
end $$;

create or replace function public.cancel_replacement(p_circle uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  delete from replacement_invites where circle_id = p_circle and user_id = p_user;
end $$;

-- The organizer sees which members have an open replacement link.
create or replace function public.open_replacements(p_circle uuid)
returns table (user_id uuid, code text)
language sql stable security definer set search_path = public as $$
  select r.user_id, r.code from replacement_invites r
  where r.circle_id = p_circle and is_organizer(p_circle);
$$;

-- ---------------------------------------------------------------- invite links (both kinds)

drop function if exists public.circle_preview(text);
create function public.circle_preview(p_code text)
returns table (id uuid, name text, amount numeric, frequency text, size int,
               start_date date, members int, organizer_name text, started boolean,
               replacing_name text)
language sql stable security definer set search_path = public as $$
  with target as (
    select c.id as cid, null::uuid as replaced
    from circles c where c.invite_code = upper(trim(p_code))
    union all
    select r.circle_id, r.user_id from replacement_invites r where r.code = upper(trim(p_code))
  )
  select c.id, c.name, c.amount, c.frequency, c.size, c.start_date,
         (select count(*)::int from circle_members m where m.circle_id = c.id),
         coalesce(p.full_name, ''), c.started,
         (select coalesce(rp.full_name, 'a member') from profiles rp where rp.id = t.replaced)
  from target t
  join circles c on c.id = t.cid
  left join profiles p on p.id = c.organizer_id
  where auth.uid() is not null
  limit 1;
$$;

create or replace function public.join_circle(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c circles%rowtype; n int; r replacement_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;

  select * into r from replacement_invites where code = upper(trim(p_code));
  if found then
    if exists (select 1 from circle_members where circle_id = r.circle_id and user_id = auth.uid()) then
      raise exception 'You are already in this circle';
    end if;
    update circle_members
      set previous_user_ids = previous_user_ids || user_id, user_id = auth.uid()
      where circle_id = r.circle_id and user_id = r.user_id;
    delete from replacement_invites where code = r.code;
    return r.circle_id;
  end if;

  select * into c from circles where invite_code = upper(trim(p_code)) for update;
  if not found then raise exception 'Invite code not found'; end if;
  if exists (select 1 from circle_members where circle_id = c.id and user_id = auth.uid()) then
    return c.id;
  end if;
  if c.started then raise exception 'This circle has already started'; end if;
  select count(*) into n from circle_members where circle_id = c.id;
  if n >= c.size then raise exception 'This circle is full'; end if;
  insert into circle_members (circle_id, user_id, position)
  values (c.id, auth.uid(), (select coalesce(max(position), 0) + 1 from circle_members where circle_id = c.id));
  return c.id;
end $$;

-- Payments made by someone who was later replaced still count for their place.
create or replace function public.record_payment(p_circle uuid, p_round int, p_payer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_organizer(p_circle) or round_recipient(p_circle, p_round) = auth.uid()) then
    raise exception 'Only the organizer or this round''s receiver can do this';
  end if;
  if not exists (select 1 from circle_members where circle_id = p_circle and user_id = p_payer) then
    raise exception 'Not a member of this circle';
  end if;
  if p_round < 1 or p_round > (select size from circles where id = p_circle) then
    raise exception 'No such round';
  end if;
  insert into payments (circle_id, round, payer_id, method, status, confirmed_at, confirmed_by)
  values (p_circle, p_round, p_payer, 'Marked by receiver', 'confirmed', now(), auth.uid())
  on conflict (circle_id, round, payer_id)
  do update set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid();
end $$;

revoke all on function public.update_circle(uuid, text, numeric, text, int, date) from public, anon;
revoke all on function public.delete_circle(uuid) from public, anon;
revoke all on function public.set_note(uuid, int, uuid, text) from public, anon;
revoke all on function public.confirm_received(uuid, int) from public, anon;
revoke all on function public.create_replacement(uuid, uuid) from public, anon;
revoke all on function public.cancel_replacement(uuid, uuid) from public, anon;
revoke all on function public.open_replacements(uuid) from public, anon;
revoke all on function public.circle_preview(text) from public, anon;
revoke all on function public.join_circle(text) from public, anon;
grant execute on function public.update_circle(uuid, text, numeric, text, int, date) to authenticated;
grant execute on function public.delete_circle(uuid) to authenticated;
grant execute on function public.set_note(uuid, int, uuid, text) to authenticated;
grant execute on function public.confirm_received(uuid, int) to authenticated;
grant execute on function public.create_replacement(uuid, uuid) to authenticated;
grant execute on function public.cancel_replacement(uuid, uuid) to authenticated;
grant execute on function public.open_replacements(uuid) to authenticated;
grant execute on function public.circle_preview(text) to authenticated;
grant execute on function public.join_circle(text) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.payouts; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.round_notes; exception when duplicate_object then null; end;
  end if;
end $$;
