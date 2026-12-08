alter table public.hackathons
  add column if not exists "registrationFeePaise" integer not null default 0
  check ("registrationFeePaise" >= 0);

create table if not exists public.registration_payment_orders (
  id text primary key default gen_random_uuid()::text,
  "userId" text not null references public.users(id) on delete restrict,
  "hackathonId" text not null references public.hackathons(id) on delete restrict,
  "orderId" text not null unique,
  "paymentId" text unique,
  "amountPaise" integer not null check ("amountPaise" >= 100),
  currency text not null default 'INR' check (currency = 'INR'),
  status text not null default 'CREATED' check (status in ('CREATED', 'PAID', 'FAILED', 'REFUND_REQUIRED', 'REFUNDING', 'REFUNDED')),
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create index if not exists registration_payment_orders_user_hackathon_idx
  on public.registration_payment_orders ("userId", "hackathonId", "createdAt" desc);

create table if not exists public.razorpay_webhook_events (
  "eventId" text primary key,
  "createdAt" timestamptz not null default now()
);

alter table public.registration_payment_orders enable row level security;
alter table public.razorpay_webhook_events enable row level security;
revoke all privileges on public.registration_payment_orders from public, anon, authenticated;
revoke all privileges on public.razorpay_webhook_events from public, anon, authenticated;
grant all privileges on public.registration_payment_orders to service_role;
grant all privileges on public.razorpay_webhook_events to service_role;

create or replace function public.register_for_hackathon(p_user_id text, p_hackathon_id text)
returns public.registrations
language plpgsql
security invoker
set search_path = public
as $$
declare
  event_row public.hackathons%rowtype;
  registration_row public.registrations%rowtype;
begin
  select * into event_row from public.hackathons where id = p_hackathon_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if event_row.status = 'ENDED' then raise exception 'ENDED'; end if;
  if event_row."registrationFeePaise" > 0 then raise exception 'PAYMENT_REQUIRED'; end if;
  if exists (select 1 from public.registrations where "userId" = p_user_id and "hackathonId" = p_hackathon_id) then
    raise exception 'ALREADY_REGISTERED';
  end if;
  if (select count(*) from public.registrations where "hackathonId" = p_hackathon_id) >= event_row."maxRealParticipants" then
    raise exception 'FULL';
  end if;
  insert into public.registrations ("userId", "hackathonId") values (p_user_id, p_hackathon_id) returning * into registration_row;
  return registration_row;
end;
$$;

create or replace function public.complete_hackathon_payment(
  p_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_currency text
)
returns public.registrations
language plpgsql
security invoker
set search_path = public
as $$
declare
  payment_row public.registration_payment_orders%rowtype;
  event_row public.hackathons%rowtype;
  registration_row public.registrations%rowtype;
begin
  select * into payment_row from public.registration_payment_orders where "orderId" = p_order_id for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if payment_row."amountPaise" <> p_amount_paise or payment_row.currency <> p_currency then
    raise exception 'PAYMENT_AMOUNT_MISMATCH';
  end if;
  if payment_row.status = 'PAID' then
    if payment_row."paymentId" <> p_payment_id then raise exception 'PAYMENT_MISMATCH'; end if;
    select * into registration_row from public.registrations
      where "userId" = payment_row."userId" and "hackathonId" = payment_row."hackathonId";
    if not found then raise exception 'REGISTRATION_NOT_FOUND'; end if;
    return registration_row;
  end if;
  if payment_row.status <> 'CREATED' then raise exception 'PAYMENT_NOT_OPEN'; end if;

  select * into event_row from public.hackathons where id = payment_row."hackathonId" for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if event_row."registrationFeePaise" <> payment_row."amountPaise" then raise exception 'FEE_CHANGED'; end if;
  if exists (select 1 from public.registrations where "userId" = payment_row."userId" and "hackathonId" = payment_row."hackathonId") then
    raise exception 'ALREADY_REGISTERED';
  end if;
  if (select count(*) from public.registrations where "hackathonId" = payment_row."hackathonId") >= event_row."maxRealParticipants" then
    update public.registration_payment_orders set status = 'REFUND_REQUIRED', "updatedAt" = now() where id = payment_row.id;
    raise exception 'FULL_REFUND_REQUIRED';
  end if;

  insert into public.registrations ("userId", "hackathonId") values (payment_row."userId", payment_row."hackathonId") returning * into registration_row;
  update public.registration_payment_orders set status = 'PAID', "paymentId" = p_payment_id, "updatedAt" = now() where id = payment_row.id;
  return registration_row;
end;
$$;

revoke execute on function public.complete_hackathon_payment(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.complete_hackathon_payment(text, text, integer, text) to service_role;
