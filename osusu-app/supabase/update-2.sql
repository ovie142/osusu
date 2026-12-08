-- Osusu update 2: payment receipts.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
-- Receipts are stored privately. Only members of the same circle can view them.
-- Files live at: <circle id>/<round>/<payer id>/<random name>

alter table public.payments add column if not exists receipt_path text;

-- Turns text into a uuid, or null if it isn't one (so odd file names can't cause errors).
create or replace function public.try_uuid(t text) returns uuid
language sql immutable as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end;
$$;
grant execute on function public.try_uuid(text) to authenticated;

-- Private storage bucket, 5 MB per file, images and PDFs only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Who can upload: a circle member, only into their own folder in that circle.
drop policy if exists receipts_upload on storage.objects;
create policy receipts_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = auth.uid()::text
    and public.is_member(public.try_uuid((storage.foldername(name))[1]))
  );

-- Who can view: members of that circle.
drop policy if exists receipts_read on storage.objects;
create policy receipts_read on storage.objects for select to authenticated
  using (
    bucket_id = 'receipts'
    and public.is_member(public.try_uuid((storage.foldername(name))[1]))
  );

-- Who can delete: the person who uploaded it.
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[3] = auth.uid()::text);

-- A receipt path must point into the payer's own folder for that circle and round.
drop policy if exists payments_report on public.payments;
create policy payments_report on public.payments for insert to authenticated
  with check (
    payer_id = auth.uid()
    and status = 'reported'
    and confirmed_by is null
    and public.is_member(circle_id)
    and round <= (select size from public.circles where id = circle_id)
    and (receipt_path is null
         or receipt_path like circle_id::text || '/' || round::text || '/' || auth.uid()::text || '/%')
  );

-- Attach or replace a receipt on your own payment after reporting it.
create or replace function public.attach_receipt(p_payment uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare p payments%rowtype;
begin
  select * into p from payments where id = p_payment;
  if not found or p.payer_id is distinct from auth.uid() then
    raise exception 'You can only add a receipt to your own payment';
  end if;
  if p_path is not null
     and p_path not like p.circle_id::text || '/' || p.round::text || '/' || auth.uid()::text || '/%' then
    raise exception 'Receipt is in the wrong place';
  end if;
  update payments set receipt_path = p_path where id = p_payment;
end $$;

revoke all on function public.attach_receipt(uuid, text) from public, anon;
grant execute on function public.attach_receipt(uuid, text) to authenticated;
