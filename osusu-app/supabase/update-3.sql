-- Osusu update 3: the receiver can confirm receiving the pot only after
-- everyone else's payment for that round is confirmed.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.

create or replace function public.confirm_received(p_circle uuid, p_round int) returns void
language plpgsql security definer set search_path = public as $$
declare missing int;
begin
  if not (select started from circles where id = p_circle) then raise exception 'The circle has not started'; end if;
  if round_recipient(p_circle, p_round) is distinct from auth.uid() then
    raise exception 'Only this round''s receiver can confirm receiving the pot';
  end if;
  -- every other member (or the person they replaced) needs a confirmed payment for this round
  select count(*) into missing
  from circle_members m
  where m.circle_id = p_circle and m.position <> p_round
    and not exists (
      select 1 from payments p
      where p.circle_id = p_circle and p.round = p_round and p.status = 'confirmed'
        and p.payer_id = any (m.previous_user_ids || m.user_id)
    );
  if missing > 0 then
    raise exception 'Confirm everyone''s payment first (% still to confirm)', missing;
  end if;
  insert into payouts (circle_id, round, recipient_id) values (p_circle, p_round, auth.uid())
  on conflict (circle_id, round) do nothing;
end $$;

revoke all on function public.confirm_received(uuid, int) from public, anon;
grant execute on function public.confirm_received(uuid, int) to authenticated;
