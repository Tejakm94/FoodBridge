-- FoodBridge production foundation: authenticated orgs, donor listings,
-- receiver requests, atomic allocations, delivery events and row security.
create extension if not exists pgcrypto;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 160),
  organization_type text not null check (organization_type in ('donor','receiver','admin')),
  kind text not null check (kind in ('hotel','restaurant','convention_hall','caterer','corporate_cafeteria','individual','ngo','ashram','orphanage','old_age_home','community_kitchen','shelter','other')),
  city text not null,
  address text not null default '',
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  verification_status text not null default 'pending' check (verification_status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role text not null check (role in ('donor','receiver','admin')),
  full_name text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_org uuid;
  v_name text;
  v_kind text;
begin
  v_role := case when new.raw_user_meta_data->>'role' = 'receiver' then 'receiver' else 'donor' end;
  v_name := coalesce(nullif(trim(new.raw_user_meta_data->>'organization_name'), ''), 'New organization');
  v_kind := new.raw_user_meta_data->>'organization_kind';
  if v_role = 'donor' and v_kind not in ('hotel','restaurant','convention_hall','caterer','corporate_cafeteria','individual','other') then v_kind := 'other'; end if;
  if v_role = 'receiver' and v_kind not in ('ngo','ashram','orphanage','old_age_home','community_kitchen','shelter','other') then v_kind := 'other'; end if;
  insert into public.organizations(owner_id, name, organization_type, kind, city, address, latitude, longitude)
  values (
    new.id,
    v_name,
    v_role,
    coalesce(v_kind, 'other'),
    coalesce(nullif(trim(new.raw_user_meta_data->>'city'), ''), 'Bengaluru'),
    coalesce(new.raw_user_meta_data->>'address', ''),
    nullif(new.raw_user_meta_data->>'latitude','')::double precision,
    nullif(new.raw_user_meta_data->>'longitude','')::double precision
  ) returning id into v_org;
  insert into public.profiles(user_id, organization_id, role, full_name, phone)
  values (new.id, v_org, v_role, coalesce(new.raw_user_meta_data->>'full_name',''), coalesce(new.raw_user_meta_data->>'phone',''));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_foodbridge on auth.users;
create trigger on_auth_user_created_foodbridge after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.current_role()
returns text language sql stable security definer set search_path = ''
as $$ select role from public.profiles where user_id = auth.uid() $$;

create or replace function public.current_org_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select organization_id from public.profiles where user_id = auth.uid() $$;

create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  donor_org_id uuid not null references public.organizations(id) on delete restrict,
  receiver_org_id uuid references public.organizations(id) on delete restrict,
  food_name text not null check (length(trim(food_name)) between 2 and 160),
  description text not null default '',
  food_type text not null default 'vegetarian' check (food_type in ('vegetarian','non_vegetarian','fresh_produce','packaged','bakery','other')),
  quantity numeric(10,2) not null check (quantity > 0),
  quantity_unit text not null check (quantity_unit in ('meals','kg','servings','packets')),
  safe_until timestamptz not null,
  photo_path text,
  status text not null default 'available' check (status in ('available','assigned','collected','in_transit','delivered','cancelled','expired')),
  created_at timestamptz not null default now()
);

create table if not exists public.food_requests (
  id uuid primary key default gen_random_uuid(),
  receiver_org_id uuid not null references public.organizations(id) on delete restrict,
  food_preferences text not null default 'any',
  quantity numeric(10,2) not null check (quantity > 0),
  quantity_unit text not null check (quantity_unit in ('meals','kg','servings','packets')),
  received_quantity numeric(10,2) not null default 0 check (received_quantity >= 0),
  needed_by timestamptz not null,
  notes text not null default '',
  status text not null default 'open' check (status in ('open','reserved','fulfilled','cancelled','expired')),
  created_at timestamptz not null default now()
);

create table if not exists public.allocations (
  id uuid primary key default gen_random_uuid(),
  donation_id uuid not null references public.donations(id) on delete restrict,
  request_id uuid not null references public.food_requests(id) on delete restrict,
  quantity numeric(10,2) not null check (quantity > 0),
  status text not null default 'assigned' check (status in ('assigned','collected','in_transit','delivered','cancelled')),
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_allocation_per_request
  on public.allocations(request_id) where status in ('assigned','collected','in_transit');

create table if not exists public.tracking_events (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.allocations(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  status text not null check (status in ('assigned','collected','in_transit','delivered','cancelled')),
  note text not null default '',
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  recorded_at timestamptz not null default now()
);

create index if not exists donations_available_idx on public.donations(status, safe_until) where status = 'available';
create index if not exists requests_open_idx on public.food_requests(status, needed_by) where status = 'open';
create index if not exists tracking_allocation_idx on public.tracking_events(allocation_id, recorded_at desc);

create or replace function public.allocate_donation(p_donation_id uuid, p_request_id uuid)
returns table(allocation_id uuid, allocated_quantity numeric, surplus_quantity numeric)
language plpgsql security definer set search_path = ''
as $$
declare
  d public.donations%rowtype;
  r public.food_requests%rowtype;
  v_reserved numeric(10,2);
  v_remaining numeric(10,2);
  v_surplus numeric(10,2);
  v_allocation uuid;
begin
  if auth.uid() is null or public.current_role() <> 'donor' then raise exception 'Donor account required'; end if;
  select * into d from public.donations where id = p_donation_id for update;
  if not found or d.donor_org_id <> public.current_org_id() or d.status <> 'available' then raise exception 'Donation is not available to this account'; end if;
  if not exists (select 1 from public.organizations o where o.id = d.donor_org_id and o.verification_status = 'approved') then raise exception 'Donor organization must be verified before matching'; end if;
  if d.safe_until <= now() then raise exception 'The safe collection deadline has passed'; end if;
  select * into r from public.food_requests where id = p_request_id for update;
  if not found or r.status not in ('open','reserved') then raise exception 'Request is no longer open'; end if;
  if r.needed_by <= now() then raise exception 'This receiver request has expired'; end if;
  if d.quantity_unit <> r.quantity_unit then raise exception 'Donation and request units must match'; end if;
  if r.food_preferences <> 'any' and r.food_preferences <> d.food_type then raise exception 'Food type does not match the receiver preference'; end if;
  if not exists (select 1 from public.organizations o where o.id = r.receiver_org_id and o.verification_status = 'approved') then raise exception 'Receiver must be verified before allocation'; end if;
  select coalesce(sum(a.quantity),0) into v_reserved from public.allocations a where a.request_id = r.id and a.status in ('assigned','collected','in_transit');
  v_remaining := r.quantity - r.received_quantity - v_reserved;
  if v_remaining <= 0 then raise exception 'This request has already been fulfilled or reserved'; end if;
  if d.quantity < v_remaining then raise exception 'Donation does not cover the remaining request'; end if;
  v_surplus := d.quantity - v_remaining;
  update public.donations set quantity = v_remaining, receiver_org_id = r.receiver_org_id, status = 'assigned' where id = d.id;
  if v_surplus > 0 then
    insert into public.donations(donor_org_id, food_name, description, food_type, quantity, quantity_unit, safe_until, photo_path, status)
    values (d.donor_org_id, d.food_name, d.description, d.food_type, v_surplus, d.quantity_unit, d.safe_until, d.photo_path, 'available');
  end if;
  insert into public.allocations(donation_id, request_id, quantity) values (d.id, r.id, v_remaining) returning id into v_allocation;
  update public.food_requests set status = 'reserved' where id = r.id;
  allocation_id := v_allocation; allocated_quantity := v_remaining; surplus_quantity := v_surplus;
  return next;
end;
$$;

create or replace function public.update_delivery_status(
  p_allocation_id uuid, p_status text, p_note text default '', p_latitude double precision default null, p_longitude double precision default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  a public.allocations%rowtype;
  v_donor uuid;
  v_receiver uuid;
  v_allowed boolean := false;
begin
  select * into a from public.allocations where id = p_allocation_id for update;
  if not found then raise exception 'Delivery not found'; end if;
  select d.donor_org_id, r.receiver_org_id into v_donor, v_receiver
    from public.donations d join public.food_requests r on r.id = a.request_id where d.id = a.donation_id;
  if p_status = 'collected' and a.status = 'assigned' and (public.current_role() = 'admin' or (public.current_role() = 'donor' and public.current_org_id() = v_donor)) then v_allowed := true; end if;
  if p_status = 'in_transit' and a.status = 'collected' and (public.current_role() = 'admin' or (public.current_role() = 'donor' and public.current_org_id() = v_donor)) then v_allowed := true; end if;
  if p_status = 'delivered' and a.status = 'in_transit' and public.current_role() = 'receiver' and public.current_org_id() = v_receiver then v_allowed := true; end if;
  if not v_allowed then raise exception 'Status transition is not allowed for this account'; end if;
  update public.allocations set status = p_status where id = a.id;
  update public.donations set status = p_status where id = a.donation_id;
  insert into public.tracking_events(allocation_id, actor_id, status, note, latitude, longitude)
  values (a.id, auth.uid(), p_status, coalesce(p_note,''), p_latitude, p_longitude);
  if p_status = 'delivered' then
    update public.food_requests set received_quantity = received_quantity + a.quantity,
      status = case when received_quantity + a.quantity >= quantity then 'fulfilled' else 'open' end
      where id = a.request_id;
  end if;
end;
$$;

create or replace function public.admin_verify_organization(p_organization_id uuid, p_approved boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_role() <> 'admin' then raise exception 'Admin access required'; end if;
  update public.organizations set verification_status = case when p_approved then 'approved' else 'rejected' end where id = p_organization_id;
  if not found then raise exception 'Organization not found'; end if;
end;
$$;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.donations enable row level security;
alter table public.food_requests enable row level security;
alter table public.allocations enable row level security;
alter table public.tracking_events enable row level security;

drop policy if exists organizations_read on public.organizations;
create policy organizations_read on public.organizations for select to authenticated
  using (verification_status = 'approved' or owner_id = auth.uid() or public.current_role() = 'admin');
drop policy if exists organizations_insert on public.organizations;
create policy organizations_insert on public.organizations for insert to authenticated
  with check (owner_id = auth.uid() and verification_status = 'pending');
drop policy if exists organizations_update_admin on public.organizations;
create policy organizations_update_admin on public.organizations for update to authenticated
  using (public.current_role() = 'admin') with check (public.current_role() = 'admin');

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.current_role() = 'admin');

drop policy if exists donations_read on public.donations;
create policy donations_read on public.donations for select to authenticated using (
  donor_org_id = public.current_org_id() or public.current_role() = 'admin' or
  (public.current_role() = 'receiver' and status = 'available' and safe_until > now()) or
  (public.current_role() = 'receiver' and receiver_org_id = public.current_org_id())
);
drop policy if exists donations_insert on public.donations;
create policy donations_insert on public.donations for insert to authenticated with check (
  donor_org_id = public.current_org_id() and public.current_role() = 'donor' and status = 'available' and
  exists (select 1 from public.organizations o where o.id = donor_org_id and o.verification_status = 'approved') and safe_until > now()
);

drop policy if exists requests_read on public.food_requests;
create policy requests_read on public.food_requests for select to authenticated using (
  receiver_org_id = public.current_org_id() or public.current_role() = 'admin' or
  (public.current_role() = 'donor' and status in ('open','reserved','fulfilled') and (status = 'fulfilled' or needed_by > now()) and exists (select 1 from public.organizations o where o.id = receiver_org_id and o.verification_status = 'approved'))
);
drop policy if exists requests_insert on public.food_requests;
create policy requests_insert on public.food_requests for insert to authenticated with check (
  receiver_org_id = public.current_org_id() and public.current_role() = 'receiver' and needed_by > now()
);

drop policy if exists allocations_read on public.allocations;
create policy allocations_read on public.allocations for select to authenticated using (
  public.current_role() = 'admin' or
  exists (select 1 from public.donations d where d.id = donation_id and d.donor_org_id = public.current_org_id()) or
  exists (select 1 from public.food_requests r where r.id = request_id and r.receiver_org_id = public.current_org_id())
);
drop policy if exists tracking_read on public.tracking_events;
create policy tracking_read on public.tracking_events for select to authenticated using (
  public.current_role() = 'admin' or exists (
    select 1 from public.allocations a
    join public.donations d on d.id = a.donation_id
    join public.food_requests r on r.id = a.request_id
    where a.id = allocation_id and (d.donor_org_id = public.current_org_id() or r.receiver_org_id = public.current_org_id())
  )
);

revoke all on public.organizations, public.profiles, public.donations, public.food_requests, public.allocations, public.tracking_events from anon;
revoke all on public.organizations, public.profiles, public.donations, public.food_requests, public.allocations, public.tracking_events from public;
grant select on public.organizations, public.profiles, public.donations, public.food_requests, public.allocations, public.tracking_events to authenticated;
grant insert on public.donations, public.food_requests to authenticated;
revoke all on function public.allocate_donation(uuid,uuid) from public, anon;
revoke all on function public.update_delivery_status(uuid,text,text,double precision,double precision) from public, anon;
revoke all on function public.admin_verify_organization(uuid,boolean) from public, anon;
grant execute on function public.allocate_donation(uuid,uuid) to authenticated;
grant execute on function public.update_delivery_status(uuid,text,text,double precision,double precision) to authenticated;
grant execute on function public.admin_verify_organization(uuid,boolean) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('food-photos','food-photos',false,4194304,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 4194304, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists food_photos_read on storage.objects;
create policy food_photos_read on storage.objects for select to authenticated using (bucket_id = 'food-photos');
drop policy if exists food_photos_insert on storage.objects;
create policy food_photos_insert on storage.objects for insert to authenticated with check (bucket_id = 'food-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Broadcast allowed row changes so donor, receiver and admin workspaces refresh promptly.
do $$
begin
  alter publication supabase_realtime add table public.organizations;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.donations;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.food_requests;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.allocations;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.tracking_events;
exception when duplicate_object then null;
end $$;

-- Bootstrap the first administrator manually after registering an account:
-- update public.profiles set role = 'admin' where user_id = 'YOUR_AUTH_USER_UUID';
