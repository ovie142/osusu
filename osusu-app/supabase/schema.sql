-- Osusu database schema for Supabase.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Members pay each other directly (Zelle, Cash App, etc.). This app only
-- tracks who paid, who owes, and whose turn it is. It never holds money.


-- ---------------------------------------------------------------- tables

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 80),
  pay_handle text check (char_length(pay_handle) <= 120), -- e.g. "Zelle: 325-555-0100"
  created_at timestamptz not null default now()
);

create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  amount numeric(10,2) not null check (amount > 0 and amount <= 100000),
  frequency text not null check (frequency in ('weekly','biweekly','monthly')),
  size int not null check (size between 2 and 50),
  start_date date not null,
  organizer_id uuid not null references auth.users(id),
  invite_code text not null unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  started boolean not null default false, -- payout order is locked once started
  created_at timestamptz not null default now()
);

create table if not exists public.circle_members (
  circle_id uuid not null references public.circles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  position int not null check (position >= 1), -- payout order: position N is paid in round N
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id),
  constraint circle_members_position_unique unique (circle_id, position) deferrable initially deferred
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  round int not null check (round >= 1),
  payer_id uuid not null references auth.users(id) on delete cascade,
  method text check (char_length(method) <= 40),
  note text check (char_length(note) <= 200),
  status text not null default 'reported' check (status in ('reported','confirmed')),
  reported_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users(id),
  unique (circle_id, round, payer_id)
);

create index if not exists payments_circle_idx on public.payments(circle_id, round);
create index if not exists members_user_idx on public.circle_members(user_id);

-- ---------------------------------------------------------------- helpers
-- security definer so policies can check membership without recursion.

create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = c and user_id = auth.uid());
$$;

create or replace function public.is_organizer(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circles where id = c and organizer_id = auth.uid());
$$;

create or replace function public.shares_circle(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from circle_members a join circle_members b on a.circle_id = b.circle_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

create or replace function public.round_recipient(c uuid, r int) returns uuid
language sql stable security definer set search_path = public as $$
  select user_id from circle_members where circle_id = c and position = r;
$$;

-- New sign-ups get a profile row with the name they typed.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', ''), 80))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- row level security

alter table public.profiles enable row level security;
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.payments enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_circle(id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists circles_read on public.circles;
create policy circles_read on public.circles for select to authenticated
  using (public.is_member(id));
-- circles are created through create_circle(); organizers edit through RPCs.

drop policy if exists members_read on public.circle_members;
create policy members_read on public.circle_members for select to authenticated
  using (public.is_member(circle_id));
drop policy if exists members_remove on public.circle_members;
create policy members_remove on public.circle_members for delete to authenticated
  using (
    public.is_organizer(circle_id)
    and user_id <> auth.uid()
    and not (select started from public.circles where id = circle_id)
  );

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated
  using (public.is_member(circle_id));
drop policy if exists payments_report on public.payments;
create policy payments_report on public.payments for insert to authenticated
  with check (
    payer_id = auth.uid()
    and status = 'reported'
    and confirmed_by is null
    and public.is_member(circle_id)
    and round <= (select size from public.circles where id = circle_id)
  );
drop policy if exists payments_withdraw on public.payments;
create policy payments_withdraw on public.payments for delete to authenticated
  using (payer_id = auth.uid() and status = 'reported');

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.circles to authenticated;
grant select, delete on public.circle_members to authenticated;
grant select, insert, delete on public.payments to authenticated;

-- ---------------------------------------------------------------- actions (RPCs)

create or replace function public.create_circle(
  p_name text, p_amount numeric, p_frequency text, p_size int, p_start_date date
) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  insert into circles (name, amount, frequency, size, start_date, organizer_id)
  values (trim(p_name), p_amount, p_frequency, p_size, p_start_date, auth.uid())
  returning id into cid;
  insert into circle_members (circle_id, user_id, position) values (cid, auth.uid(), 1);
  return cid;
end $$;

-- What someone sees on an invite link before joining.
create or replace function public.circle_preview(p_code text)
returns table (id uuid, name text, amount numeric, frequency text, size int,
               start_date date, members int, organizer_name text, started boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.amount, c.frequency, c.size, c.start_date,
         (select count(*)::int from circle_members m where m.circle_id = c.id),
         coalesce(p.full_name, ''), c.started
  from circles c left join profiles p on p.id = c.organizer_id
  where c.invite_code = upper(trim(p_code)) and auth.uid() is not null;
$$;

create or replace function public.join_circle(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c circles%rowtype; n int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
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

-- Organizer: random draw of the payout order (before the circle starts).
create or replace function public.shuffle_order(p_circle uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  if (select started from circles where id = p_circle) then raise exception 'Order is locked'; end if;
  update circle_members m set position = s.rn
  from (select user_id, row_number() over (order by random()) as rn
        from circle_members where circle_id = p_circle) s
  where m.circle_id = p_circle and m.user_id = s.user_id;
end $$;

-- Organizer: move a member one place earlier (-1) or later (+1).
create or replace function public.move_member(p_circle uuid, p_user uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare cur int; other uuid;
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  if (select started from circles where id = p_circle) then raise exception 'Order is locked'; end if;
  select position into cur from circle_members where circle_id = p_circle and user_id = p_user;
  if cur is null or p_dir not in (-1, 1) then return; end if;
  select user_id into other from circle_members where circle_id = p_circle and position = cur + p_dir;
  if other is null then return; end if;
  update circle_members set position = cur + p_dir where circle_id = p_circle and user_id = p_user;
  update circle_members set position = cur where circle_id = p_circle and user_id = other;
end $$;

-- Organizer: lock the order and start. The circle must be full.
create or replace function public.start_circle(p_circle uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles%rowtype; n int;
begin
  if not is_organizer(p_circle) then raise exception 'Only the organizer can do this'; end if;
  select * into c from circles where id = p_circle;
  select count(*) into n from circle_members where circle_id = p_circle;
  if n <> c.size then raise exception 'Wait until all % members have joined (% so far)', c.size, n; end if;
  update circles set started = true where id = p_circle;
end $$;

-- The round's recipient (who received the money) or the organizer confirms a payment.
create or replace function public.confirm_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p payments%rowtype;
begin
  select * into p from payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  if not (is_organizer(p.circle_id) or round_recipient(p.circle_id, p.round) = auth.uid()) then
    raise exception 'Only the organizer or this round''s receiver can confirm';
  end if;
  update payments set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid()
  where id = p_payment;
end $$;

-- The recipient or organizer marks someone as paid directly (e.g. paid in cash).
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

revoke all on function public.create_circle(text, numeric, text, int, date) from public, anon;
revoke all on function public.circle_preview(text) from public, anon;
revoke all on function public.join_circle(text) from public, anon;
revoke all on function public.shuffle_order(uuid) from public, anon;
revoke all on function public.move_member(uuid, uuid, int) from public, anon;
revoke all on function public.start_circle(uuid) from public, anon;
revoke all on function public.confirm_payment(uuid) from public, anon;
revoke all on function public.record_payment(uuid, int, uuid) from public, anon;
-- Helpers used inside the security rules must be callable by signed-in users
-- (newer Supabase projects no longer grant this by default).
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_organizer(uuid) to authenticated;
grant execute on function public.shares_circle(uuid) to authenticated;
grant execute on function public.round_recipient(uuid, int) to authenticated;
grant execute on function public.create_circle(text, numeric, text, int, date) to authenticated;
grant execute on function public.circle_preview(text) to authenticated;
grant execute on function public.join_circle(text) to authenticated;
grant execute on function public.shuffle_order(uuid) to authenticated;
grant execute on function public.move_member(uuid, uuid, int) to authenticated;
grant execute on function public.start_circle(uuid) to authenticated;
grant execute on function public.confirm_payment(uuid) to authenticated;
grant execute on function public.record_payment(uuid, int, uuid) to authenticated;

-- Live updates: the dashboard refreshes when someone pays.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.payments, public.circle_members;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
