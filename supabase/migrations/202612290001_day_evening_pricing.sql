-- Pricing by time of day: Rs 1,200 an hour before 5 PM, Rs 1,500 an hour from 5 PM (India time).
-- Each half hour is charged at the rate for when it starts, so a game that crosses 5 PM pays both.
-- The same numbers are in src/main.jsx (priceFor) and index.html; change all three together.

create or replace function booking_price_paise(p_start time,p_duration integer) returns integer language sql immutable set search_path=public as $$
select coalesce(sum(case when p_start+make_interval(mins=>i*30)<time '17:00' then 60000 else 75000 end),0)::integer
from generate_series(0,p_duration/30-1) i $$;
revoke all on function booking_price_paise(time,integer) from public,anon,authenticated;
grant execute on function booking_price_paise(time,integer) to service_role;

-- Online bookings (reserve_booking) and owner-created ones (admin_create_booking) both worked the price
-- out with the same line. Swap that line in each, leaving the rest of the live function as it is.
do $$
declare fn text; def text;
  old_line constant text:='amount:=(p_duration/60)*120000+case when p_duration%60=30 then 70000 else 0 end;';
  new_line constant text:='amount:=booking_price_paise(p_start,p_duration);';
begin
foreach fn in array array['reserve_booking','admin_create_booking'] loop
  select pg_get_functiondef(p.oid) into strict def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=fn;
  if position(new_line in def)>0 then continue; end if; -- already updated
  if position(old_line in def)=0 then raise exception 'Price line not found in %',fn; end if;
  execute replace(def,old_line,new_line);
end loop;
end $$;
