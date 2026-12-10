-- Osusu update 6: each circle has its own currency.
-- Run this once in Supabase -> SQL Editor, after update-5.sql. It is safe to run again.
-- Existing circles become USD. Osusu never converts money: one circle, one currency.

alter table public.circles add column if not exists currency text not null default 'USD';
alter table public.circles drop constraint if exists circles_currency_check;
alter table public.circles add constraint circles_currency_check
  check (currency in ('USD','NGN','GHS','GBP','EUR','CAD','KES','XAF','XOF','ZAR'));

-- The organizer sets the currency; like the other details it is locked once the circle starts.
create or replace function public.set_circle_currency(p_circle uuid, p_currency text) returns void
language plpgsql security definer set search_path = public as $$
declare c circles%rowtype;
begin
  if is_blocked() then raise exception 'Your account is suspended. Contact osusu.help@gmail.com'; end if;
  select * into c from circles where id = p_circle;
  if not found or c.organizer_id is distinct from auth.uid() then raise exception 'Only the organizer can change this circle'; end if;
  if c.started then raise exception 'The currency is locked once the circle has started'; end if;
  update circles set currency = upper(trim(p_currency)) where id = p_circle;
end $$;

-- Invite page shows the circle's currency.
drop function if exists public.circle_preview(text);
create function public.circle_preview(p_code text)
returns table (id uuid, name text, amount numeric, frequency text, size int,
               start_date date, members int, organizer_name text, started boolean,
               replacing_name text, currency text)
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
         (select coalesce(rp.full_name, 'a member') from profiles rp where rp.id = t.replaced),
         c.currency
  from target t
  join circles c on c.id = t.cid
  left join profiles p on p.id = c.organizer_id
  where auth.uid() is not null
  limit 1;
$$;

-- Admin circle list shows each circle's currency.
drop function if exists public.admin_circles(text);
create function public.admin_circles(p_search text default '')
returns table (id uuid, name text, organizer_name text, amount numeric, frequency text, size int,
               members int, started boolean, start_date date, created_at timestamptz,
               confirmed int, pending int, currency text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
    select c.id, c.name, coalesce(p.full_name, ''), c.amount, c.frequency, c.size,
           (select count(*)::int from circle_members m where m.circle_id = c.id),
           c.started, c.start_date, c.created_at,
           (select count(*)::int from payments x where x.circle_id = c.id and x.status = 'confirmed'),
           (select count(*)::int from payments x where x.circle_id = c.id and x.status = 'reported'),
           c.currency
    from circles c
    left join profiles p on p.id = c.organizer_id
    where coalesce(p_search, '') = ''
       or c.name ilike '%' || p_search || '%'
       or p.full_name ilike '%' || p_search || '%'
    order by c.created_at desc
    limit 300;
end $$;

-- Admin overview: confirmed money per currency (naira and dollars are never added together).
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
    'blocked', (select count(*) from blocked_users),
    'money_by_currency', (select coalesce(json_object_agg(t.currency, t.total), '{}'::json) from (
      select c.currency, sum(c.amount) as total from payments p join circles c on c.id = p.circle_id
      where p.status = 'confirmed' group by c.currency) t)
  );
end $$;

-- Reminder emails use the circle's currency.
create or replace function public.server_reminder_data(p_circle uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'circles', coalesce((
      select json_agg(json_build_object(
        'id', c.id, 'name', c.name, 'amount', c.amount, 'frequency', c.frequency, 'size', c.size,
        'start_date', c.start_date, 'organizer_id', c.organizer_id, 'started', c.started, 'currency', c.currency))
      from circles c where c.started and (p_circle is null or c.id = p_circle)), '[]'::json),
    'members', coalesce((
      select json_agg(json_build_object(
        'circle_id', m.circle_id, 'user_id', m.user_id, 'position', m.position,
        'previous_user_ids', coalesce(m.previous_user_ids, '{}'::uuid[]),
        'name', coalesce(p.full_name, 'Member'), 'pay_handle', coalesce(p.pay_handle, ''),
        'email', u.email, 'email_reminders', coalesce(p.email_reminders, true),
        'blocked', exists (select 1 from blocked_users b where b.user_id = m.user_id)))
      from circle_members m
      join circles c on c.id = m.circle_id and c.started
      left join profiles p on p.id = m.user_id
      left join auth.users u on u.id = m.user_id
      where p_circle is null or m.circle_id = p_circle), '[]'::json),
    'payments', coalesce((
      select json_agg(json_build_object(
        'id', x.id, 'circle_id', x.circle_id, 'round', x.round, 'payer_id', x.payer_id,
        'status', x.status, 'reported_at', x.reported_at, 'method', x.method))
      from payments x join circles c on c.id = x.circle_id and c.started
      where p_circle is null or x.circle_id = p_circle), '[]'::json),
    'payouts', coalesce((
      select json_agg(json_build_object('circle_id', o.circle_id, 'round', o.round))
      from payouts o where p_circle is null or o.circle_id = p_circle), '[]'::json)
  );
$$;

revoke all on function public.set_circle_currency(uuid, text) from public, anon;
revoke all on function public.circle_preview(text) from public, anon;
revoke all on function public.admin_circles(text) from public, anon;
revoke all on function public.server_reminder_data(uuid) from public, anon, authenticated;
grant execute on function public.set_circle_currency(uuid, text) to authenticated;
grant execute on function public.circle_preview(text) to authenticated;
grant execute on function public.admin_circles(text) to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.server_reminder_data(uuid) to service_role;
