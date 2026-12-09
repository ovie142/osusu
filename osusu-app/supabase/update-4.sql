-- Osusu update 4: owner admin dashboard and blocking accounts.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
-- Then make yourself an admin (see the last lines of this file).

-- ---------------------------------------------------------------- tables
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
create table if not exists public.blocked_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text check (char_length(reason) <= 200),
  blocked_by uuid references auth.users(id),
  blocked_at timestamptz not null default now()
);
-- No policies: nobody reads these tables directly, only through the functions below.
alter table public.admins enable row level security;
alter table public.blocked_users enable row level security;

-- ---------------------------------------------------------------- helpers
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create or replace function public.is_blocked() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocked_users where user_id = auth.uid());
$$;

-- Due date of a round, matching the app's own calculation.
create or replace function public.round_due(p_start date, p_freq text, p_round int) returns date
language sql immutable as $$
  select case p_freq
    when 'weekly' then p_start + 7 * (p_round - 1)
    when 'biweekly' then p_start + 14 * (p_round - 1)
    else (p_start + make_interval(months => p_round - 1))::date
  end;
$$;

-- What the app needs to know about the signed-in person.
create or replace function public.my_account_status() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'admin', exists (select 1 from admins where user_id = auth.uid()),
    'blocked', exists (select 1 from blocked_users where user_id = auth.uid()),
    'reason', (select reason from blocked_users where user_id = auth.uid())
  );
$$;

-- ---------------------------------------------------------------- blocked people can't start, join or report

create or replace function public.create_circle(
  p_name text, p_amount numeric, p_frequency text, p_size int, p_start_date date
) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if is_blocked() then raise exception 'Your account is suspended. Contact osusu.help@gmail.com'; end if;
  insert into circles (name, amount, frequency, size, start_date, organizer_id)
  values (trim(p_name), p_amount, p_frequency, p_size, p_start_date, auth.uid())
  returning id into cid;
  insert into circle_members (circle_id, user_id, position) values (cid, auth.uid(), 1);
  return cid;
end $$;

create or replace function public.join_circle(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c circles%rowtype; n int; r replacement_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if is_blocked() then raise exception 'Your account is suspended. Contact osusu.help@gmail.com'; end if;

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

drop policy if exists payments_report on public.payments;
create policy payments_report on public.payments for insert to authenticated
  with check (
    payer_id = auth.uid()
    and status = 'reported'
    and confirmed_by is null
    and not public.is_blocked()
    and public.is_member(circle_id)
    and round <= (select size from public.circles where id = circle_id)
    and (receipt_path is null
         or receipt_path like circle_id::text || '/' || round::text || '/' || auth.uid()::text || '/%')
  );

drop policy if exists receipts_upload on storage.objects;
create policy receipts_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and not public.is_blocked()
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = auth.uid()::text
    and public.is_member(public.try_uuid((storage.foldername(name))[1]))
  );

-- ---------------------------------------------------------------- admin views (admins only)

create or replace function public.admin_overview() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'users', (select count(*) from auth.users),
    'users_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'circles', (select count(*) from circles),
    'circles_running', (select count(*) from circles where started),
    'circles_waiting', (select count(*) from circles where not started),
    'payments', (select count(*) from payments),
    'payments_7d', (select count(*) from payments where reported_at > now() - interval '7 days'),
    'payments_pending', (select count(*) from payments where status = 'reported'),
    'money_confirmed', (select coalesce(sum(c.amount), 0) from payments p join circles c on c.id = p.circle_id where p.status = 'confirmed'),
    'receipts', (select count(*) from payments where receipt_path is not null),
    'pots_received', (select count(*) from payouts),
    'blocked', (select count(*) from blocked_users)
  );
end $$;

create or replace function public.admin_users(p_search text default '')
returns table (id uuid, email text, full_name text, created_at timestamptz, last_sign_in_at timestamptz,
               circles int, payments int, blocked boolean, block_reason text, is_admin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
    select u.id, u.email::text, coalesce(p.full_name, ''), u.created_at, u.last_sign_in_at,
           (select count(*)::int from circle_members m where m.user_id = u.id),
           (select count(*)::int from payments x where x.payer_id = u.id),
           b.user_id is not null, b.reason,
           exists (select 1 from admins a where a.user_id = u.id)
    from auth.users u
    left join profiles p on p.id = u.id
    left join blocked_users b on b.user_id = u.id
    where coalesce(p_search, '') = ''
       or u.email ilike '%' || p_search || '%'
       or p.full_name ilike '%' || p_search || '%'
    order by u.created_at desc
    limit 300;
end $$;

create or replace function public.admin_circles(p_search text default '')
returns table (id uuid, name text, organizer_name text, amount numeric, frequency text, size int,
               members int, started boolean, start_date date, created_at timestamptz,
               confirmed int, pending int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
    select c.id, c.name, coalesce(p.full_name, ''), c.amount, c.frequency, c.size,
           (select count(*)::int from circle_members m where m.circle_id = c.id),
           c.started, c.start_date, c.created_at,
           (select count(*)::int from payments x where x.circle_id = c.id and x.status = 'confirmed'),
           (select count(*)::int from payments x where x.circle_id = c.id and x.status = 'reported')
    from circles c
    left join profiles p on p.id = c.organizer_id
    where coalesce(p_search, '') = ''
       or c.name ilike '%' || p_search || '%'
       or p.full_name ilike '%' || p_search || '%'
    order by c.created_at desc
    limit 300;
end $$;

-- Everything about one circle, for the admin's detail view.
create or replace function public.admin_circle(p_circle uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'circle', (select row_to_json(c) from circles c where c.id = p_circle),
    'members', (select coalesce(json_agg(json_build_object(
        'user_id', m.user_id, 'position', m.position, 'previous_user_ids', m.previous_user_ids,
        'name', coalesce(p.full_name, 'Member'), 'pay_handle', p.pay_handle, 'email', u.email,
        'blocked', exists (select 1 from blocked_users b where b.user_id = m.user_id)
      ) order by m.position), '[]'::json)
      from circle_members m left join profiles p on p.id = m.user_id left join auth.users u on u.id = m.user_id
      where m.circle_id = p_circle),
    'payments', (select coalesce(json_agg(x), '[]'::json) from payments x where x.circle_id = p_circle),
    'payouts', (select coalesce(json_agg(o), '[]'::json) from payouts o where o.circle_id = p_circle)
  );
end $$;

-- Payments past their due date that aren't confirmed yet.
create or replace function public.admin_late()
returns table (circle_id uuid, circle_name text, round int, due_date date, days_late int,
               member_id uuid, member_name text, member_email text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
    select c.id, c.name, r.n, d.due, (current_date - d.due)::int,
           m.user_id, coalesce(p.full_name, 'Member'), u.email::text,
           coalesce(pay.status, 'not paid')
    from circles c
    cross join lateral generate_series(1, c.size) as r(n)
    cross join lateral (select public.round_due(c.start_date, c.frequency, r.n) as due) d
    join circle_members m on m.circle_id = c.id and m.position <> r.n
    left join profiles p on p.id = m.user_id
    left join auth.users u on u.id = m.user_id
    left join lateral (
      select x.status from payments x
      where x.circle_id = c.id and x.round = r.n and x.payer_id = any (m.previous_user_ids || m.user_id)
      order by (x.status = 'confirmed') desc limit 1
    ) pay on true
    where c.started and d.due < current_date
      and (pay.status is null or pay.status <> 'confirmed')
    order by d.due asc, c.name
    limit 300;
end $$;

create or replace function public.admin_set_block(p_user uuid, p_blocked boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if p_user = auth.uid() then raise exception 'You can''t block yourself'; end if;
  if p_blocked then
    insert into blocked_users (user_id, reason, blocked_by)
    values (p_user, left(nullif(trim(p_reason), ''), 200), auth.uid())
    on conflict (user_id) do update set reason = excluded.reason, blocked_by = excluded.blocked_by, blocked_at = now();
  else
    delete from blocked_users where user_id = p_user;
  end if;
end $$;

-- ---------------------------------------------------------------- permissions
revoke all on function public.my_account_status() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_users(text) from public, anon;
revoke all on function public.admin_circles(text) from public, anon;
revoke all on function public.admin_circle(uuid) from public, anon;
revoke all on function public.admin_late() from public, anon;
revoke all on function public.admin_set_block(uuid, boolean, text) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_blocked() to authenticated;
grant execute on function public.round_due(date, text, int) to authenticated;
grant execute on function public.my_account_status() to authenticated;
grant execute on function public.create_circle(text, numeric, text, int, date) to authenticated;
grant execute on function public.join_circle(text) to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_users(text) to authenticated;
grant execute on function public.admin_circles(text) to authenticated;
grant execute on function public.admin_circle(uuid) to authenticated;
grant execute on function public.admin_late() to authenticated;
grant execute on function public.admin_set_block(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------- make yourself an admin
-- Put the email you sign in to Osusu with between the quotes, then run this line.
-- insert into public.admins (user_id) select id from auth.users where email = 'YOUR-OSUSU-LOGIN-EMAIL' on conflict do nothing;
