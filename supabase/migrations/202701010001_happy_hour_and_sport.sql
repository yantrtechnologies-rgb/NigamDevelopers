-- Prices per hour (India time): Rs 1,000 from 5 AM, Rs 800 happy hour 12 PM to 4 PM,
-- Rs 1,000 from 4 PM to 5 PM, Rs 1,500 from 5 PM to close. Each half hour is charged at the
-- rate for when it starts. The same numbers are in src/main.jsx (RATES) and index.html.
create or replace function booking_price_paise(p_start time,p_duration integer) returns integer language sql immutable set search_path=public as $$
select coalesce(sum(case
  when t<time '12:00' then 50000
  when t<time '16:00' then 40000
  when t<time '17:00' then 50000
  else 75000 end),0)::integer
from generate_series(0,p_duration/30-1) i, lateral (select p_start+make_interval(mins=>i*30) as t) x $$;

-- Cricket or football: the one turf hosts both, so the sport is only a note on the booking.
alter table bookings add column if not exists sport text not null default 'cricket' check(sport in('cricket','football'));

-- A customer sets the sport on their own unpaid booking (by its payment order); the owner on any booking.
create or replace function set_booking_sport(p_sport text,p_order text default null,p_booking uuid default null) returns void language plpgsql security definer set search_path=public as $$
begin
if auth.uid() is null then raise exception 'Sign in required'; end if;
if p_sport not in('cricket','football') then raise exception 'Choose cricket or football'; end if;
if is_admin() and p_booking is not null then
  update bookings set sport=p_sport where id=p_booking;
else
  update bookings set sport=p_sport where order_id=p_order and user_id=auth.uid() and status='held';
end if;
end $$;
revoke all on function set_booking_sport(text,text,uuid) from public,anon;
grant execute on function set_booking_sport(text,text,uuid) to authenticated;
