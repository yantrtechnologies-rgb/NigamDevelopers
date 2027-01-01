-- Check-in: a signed-in customer scans the QR code at the turf and their game timer starts.
-- Only adds a column and a function; nothing existing changes.
alter table bookings add column if not exists checked_in_at timestamptz;

-- Finds the caller's confirmed booking that is on now, or starts within 15 minutes, and marks it checked in.
create or replace function check_in_booking() returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); b bookings; upcoming bookings;
begin
if uid is null then raise exception 'Sign in required'; end if;
select * into b from bookings where user_id=uid and status='confirmed' and lower(period)<=now()+interval '15 minutes' and upper(period)>now() order by lower(period) limit 1;
if not found then
  select * into upcoming from bookings where user_id=uid and status='confirmed' and lower(period)>now() order by lower(period) limit 1;
  if found then raise exception 'Your next game starts at % on %. You can check in from 15 minutes before.',to_char(lower(upcoming.period) at time zone 'Asia/Kolkata','FMHH12:MI AM'),to_char(lower(upcoming.period) at time zone 'Asia/Kolkata','FMDD Mon'); end if;
  raise exception 'You have no booking for this time. Book a slot first.';
end if;
update bookings set checked_in_at=coalesce(checked_in_at,now()) where id=b.id returning * into b;
return jsonb_build_object('id',b.id,'reference',b.reference,'sport',b.sport,'starts_at',lower(b.period),'ends_at',upper(b.period),'checked_in_at',b.checked_in_at);
end $$;
revoke all on function check_in_booking() from public,anon;
grant execute on function check_in_booking() to authenticated;
