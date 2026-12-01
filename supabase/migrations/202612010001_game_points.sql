-- Turf Points: earned in the Super Over game, spent as a booking discount.
-- Rules (design/gdd/super-over.md): win 10, completed loss 2, 1 point = Rs 1,
-- at most 10% off a booking, 5 scoring matches per player per day (India time).

create table if not exists game_point_awards(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  result text not null check(result in('win','loss')),
  points integer not null check(points>0),
  play_day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  created_at timestamptz not null default now()
);
create index if not exists game_point_awards_user_day on game_point_awards(user_id,play_day);
alter table game_point_awards enable row level security;
drop policy if exists own_game_point_awards on game_point_awards;
create policy own_game_point_awards on game_point_awards for select to authenticated using(user_id=auth.uid());

alter table bookings add column if not exists points_redeemed integer not null default 0 check(points_redeemed>=0);

-- Points on a booking count as spent while it is confirmed or still held;
-- an expired, released or cancelled booking gives them back.
create or replace function game_points_balance(p_user uuid) returns integer language sql stable security definer set search_path=public as $$
select greatest(0,
  coalesce((select sum(points) from game_point_awards where user_id=p_user),0)
  -coalesce((select sum(points_redeemed) from bookings where user_id=p_user and (status='confirmed' or (status='held' and expires_at>now()))),0))::integer $$;
revoke all on function game_points_balance(uuid) from public,anon,authenticated;
grant execute on function game_points_balance(uuid) to service_role;

create or replace function my_game_points() returns jsonb language plpgsql stable security definer set search_path=public as $$
declare uid uuid:=auth.uid();
begin
if uid is null then raise exception 'Sign in required'; end if;
return jsonb_build_object(
  'balance',game_points_balance(uid),
  'scored_today',(select count(*) from game_point_awards where user_id=uid and play_day=(now() at time zone 'Asia/Kolkata')::date),
  'daily_limit',5,'win_points',10,'loss_points',2,'max_percent',10);
end $$;
revoke all on function my_game_points() from public,anon;
grant execute on function my_game_points() to authenticated;

-- Called by the game when a match ends. The result is reported by the browser,
-- so the daily limit and the minimum gap bound what a faked result can earn.
create or replace function award_game_points(p_result text) returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Kolkata')::date; scored integer; awarded integer:=0; reason text:=null;
begin
if uid is null then raise exception 'Sign in required'; end if;
if p_result not in('win','loss') then raise exception 'Invalid result'; end if;
perform pg_advisory_xact_lock(hashtext('game_points:'||uid::text));
select count(*) into scored from game_point_awards where user_id=uid and play_day=today;
if scored>=5 then reason:='daily_limit';
elsif exists(select 1 from game_point_awards where user_id=uid and created_at>now()-interval '60 seconds') then reason:='too_soon';
else
  awarded:=case when p_result='win' then 10 else 2 end;
  insert into game_point_awards(user_id,result,points,play_day) values(uid,p_result,awarded,today);
  scored:=scored+1;
end if;
return jsonb_build_object('awarded',awarded,'reason',reason,'balance',game_points_balance(uid),'scored_today',scored,'daily_limit',5);
end $$;
revoke all on function award_game_points(text) from public,anon;
grant execute on function award_game_points(text) to authenticated;

-- reserve_booking gains p_points. It defaults to 0, so callers that do not send it keep working.
drop function if exists reserve_booking(uuid,date,time,integer,text,text,text);
create or replace function reserve_booking(p_user uuid,p_date date,p_start time,p_duration integer,p_name text,p_mobile text,p_coupon text default '',p_points integer default 0) returns bookings language plpgsql security definer set search_path=public as $$
declare f turf_facilities; h turf_operating_hours; result bookings; rng tstzrange; amount integer; discount integer; redeem integer:=0;
begin
select * into f from turf_facilities where active order by id limit 1 for update;
if not found then raise exception 'No active facility'; end if;
select * into h from turf_operating_hours where facility_id=f.id and weekday=extract(dow from p_date);
if h.id is null or p_duration not in(60,90,120) or extract(minute from p_start)::integer%30<>0 or extract(second from p_start)<>0 or p_start<h.opens or p_date+p_start+make_interval(mins=>p_duration)>p_date+h.closes then raise exception 'Outside operating hours'; end if;
rng:=tstzrange((p_date+p_start) at time zone 'Asia/Kolkata',(p_date+p_start+make_interval(mins=>p_duration)) at time zone 'Asia/Kolkata','[)');
if lower(rng)<=now() then raise exception 'Select a future time'; end if;
update bookings set status='expired' where status='held' and expires_at<=now();
if exists(select 1 from booking_slots where facility_id=f.id and period && rng) then raise exception 'Slot blocked'; end if;
amount:=(p_duration/60)*120000+case when p_duration%60=30 then 70000 else 0 end;
if p_coupon<>'' then select percent into discount from promotional_coupons where code=p_coupon and active and (expires_at is null or expires_at>now()); if discount is null then raise exception 'Invalid coupon'; end if; amount:=amount*(100-discount)/100; end if;
-- Turf Points: 1 point = Rs 1 (100 paise), at most 10% of the price. The facility row lock above serializes this per player.
if coalesce(p_points,0)>0 then
  redeem:=greatest(0,least(p_points,game_points_balance(p_user),amount/1000));
  amount:=amount-redeem*100;
end if;
insert into bookings(user_id,facility_id,booking_date,start_time,duration_minutes,period,status,expires_at,amount_paise,customer_name,mobile,points_redeemed) values(p_user,f.id,p_date,p_start,p_duration,rng,'held',now()+interval '10 minutes',amount,p_name,p_mobile,redeem) returning * into result; return result;
end $$;
revoke all on function reserve_booking(uuid,date,time,integer,text,text,text,integer) from public,anon,authenticated;
grant execute on function reserve_booking(uuid,date,time,integer,text,text,text,integer) to service_role;
