create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid unique references users(id) on delete cascade,
  organization_type text not null check (organization_type in ('donor','receiver','admin')),
  name text not null,
  kind text not null,
  city text not null,
  address text not null,
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  verification_status text not null default 'pending' check (verification_status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists profiles (
  user_id uuid primary key references users(id) on delete cascade,
  organization_id uuid unique references organizations(id) on delete set null,
  role text not null check (role in ('donor','receiver','admin')),
  full_name text not null,
  phone text not null,
  created_at timestamptz not null default now()
);

create table if not exists donations (
  id uuid primary key default gen_random_uuid(),
  donor_org_id uuid not null references organizations(id),
  food_name text not null,
  description text not null default '',
  food_type text not null check (food_type in ('vegetarian','non_vegetarian','fresh_produce','packaged','bakery','other')),
  quantity numeric(12,2) not null check (quantity >= 0),
  quantity_unit text not null check (quantity_unit in ('meals','kg','servings','packets')),
  safe_until timestamptz not null,
  photo_url text,
  status text not null default 'available' check (status in ('available','assigned','collected','in_transit','delivered','cancelled','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists food_requests (
  id uuid primary key default gen_random_uuid(),
  receiver_org_id uuid not null references organizations(id),
  food_preferences text not null default 'any' check (food_preferences in ('any','vegetarian','non_vegetarian','fresh_produce','packaged','bakery','other')),
  quantity numeric(12,2) not null check (quantity > 0),
  received_quantity numeric(12,2) not null default 0 check (received_quantity >= 0),
  quantity_unit text not null check (quantity_unit in ('meals','kg','servings','packets')),
  needed_by timestamptz not null,
  notes text not null default '',
  status text not null default 'open' check (status in ('open','reserved','fulfilled','cancelled','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists allocations (
  id uuid primary key default gen_random_uuid(),
  donation_id uuid not null references donations(id),
  request_id uuid not null references food_requests(id),
  quantity numeric(12,2) not null check (quantity > 0),
  status text not null default 'assigned' check (status in ('assigned','collected','in_transit','delivered','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists tracking_events (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references allocations(id) on delete cascade,
  status text not null check (status in ('assigned','collected','in_transit','delivered')),
  note text not null default '',
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  recorded_at timestamptz not null default now()
);

create index if not exists organizations_status_idx on organizations(verification_status, organization_type);
create index if not exists donations_match_idx on donations(status, quantity_unit, safe_until);
create index if not exists requests_match_idx on food_requests(status, quantity_unit, needed_by);
create index if not exists allocations_donation_idx on allocations(donation_id, status);
create index if not exists allocations_request_idx on allocations(request_id, status);
create index if not exists tracking_allocation_idx on tracking_events(allocation_id, recorded_at);
