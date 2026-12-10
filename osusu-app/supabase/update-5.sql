-- Osusu update 5: email reminders, payment alerts and health numbers.
-- Run this once in Supabase -> SQL Editor, after update-4.sql. It is safe to run again.

-- Each member can turn reminder emails off (Profile page or the unsubscribe link).
alter table public.profiles add column if not exists email_reminders boolean not null default true;

-- One row per email sent. The unique key stops the same reminder going out twice.
create table if not exists public.notifications_log (
  id bigserial primary key,
  kind text not null,
  circle_id uuid references public.circles(id) on delete cascade,
  round int,
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  sent_at timestamptz not null default now(),
  unique (kind, circle_id, round, user_id)
);
alter table public.notifications_log enable row level security; -- no policies: only the server functions below reach it

-- ---------- Server-only functions (called by the Vercel functions with the secret key) ----------

-- Everything the reminder job needs: started circles, members with email, payments, payouts.
create or replace function public.server_reminder_data(p_circle uuid default null) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'circles', coalesce((
      select json_agg(json_build_object(
        'id', c.id, 'name', c.name, 'amount', c.amount, 'frequency', c.frequency, 'size', c.size,
        'start_date', c.start_date, 'organizer_id', c.organizer_id, 'started', c.started))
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

-- Claims an email before it is sent. Returns false if it was already sent.
create or replace function public.server_claim_email(p_kind text, p_circle uuid, p_round int, p_user uuid, p_email text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into notifications_log (kind, circle_id, round, user_id, email)
  values (p_kind, p_circle, p_round, p_user, p_email)
  on conflict (kind, circle_id, round, user_id) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Gives a claim back when the email could not be sent, so the next run tries again.
create or replace function public.server_release_email(p_kind text, p_circle uuid, p_round int, p_user uuid)
returns void
language sql security definer set search_path = public as $$
  delete from notifications_log
  where kind = p_kind and circle_id is not distinct from p_circle
    and round is not distinct from p_round and user_id is not distinct from p_user;
$$;

-- The unsubscribe link turns reminders off.
create or replace function public.server_set_reminders(p_user uuid, p_on boolean) returns void
language sql security definer set search_path = public as $$
  update profiles set email_reminders = p_on where id = p_user;
$$;

-- Lets the server check whether a signed-in user is an admin.
create or replace function public.server_is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = p_user);
$$;

revoke all on function public.server_reminder_data(uuid) from public, anon, authenticated;
revoke all on function public.server_claim_email(text, uuid, int, uuid, text) from public, anon, authenticated;
revoke all on function public.server_release_email(text, uuid, int, uuid) from public, anon, authenticated;
revoke all on function public.server_set_reminders(uuid, boolean) from public, anon, authenticated;
revoke all on function public.server_is_admin(uuid) from public, anon, authenticated;
grant execute on function public.server_reminder_data(uuid) to service_role;
grant execute on function public.server_claim_email(text, uuid, int, uuid, text) to service_role;
grant execute on function public.server_release_email(text, uuid, int, uuid) to service_role;
grant execute on function public.server_set_reminders(uuid, boolean) to service_role;
grant execute on function public.server_is_admin(uuid) to service_role;

-- ---------- Admin: health numbers ----------

create or replace function public.admin_health() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_users int; v_active int; v_paid int; v_ontime int; v_done int; v_full int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select count(*) into v_users from auth.users;
  select count(distinct user_id) into v_active from circle_members;
  select count(*), count(*) filter (where x.reported_at::date <= round_due(c.start_date, c.frequency, x.round))
    into v_paid, v_ontime
    from payments x join circles c on c.id = x.circle_id;
  -- finished circles: started, and the last round's due date has passed
  select count(*), count(*) filter (where (select count(*) from payouts o where o.circle_id = c.id) >= c.size)
    into v_done, v_full
    from circles c where c.started and round_due(c.start_date, c.frequency, c.size) < current_date;
  return json_build_object(
    'users', v_users, 'in_circle', v_active,
    'payments', v_paid, 'on_time', v_ontime,
    'finished', v_done, 'fully_paid_out', v_full,
    'emails', (select count(*) from notifications_log),
    'emails_7d', (select count(*) from notifications_log where sent_at > now() - interval '7 days')
  );
end $$;

revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;

-- Profiles: members may update their own reminder setting (column grant already covers update on profiles).
grant select, update on public.profiles to authenticated;
