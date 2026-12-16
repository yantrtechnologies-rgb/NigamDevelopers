-- Special requests: customers ask for longer games or other times in their own words,
-- and the owner reads them in the dashboard. Only adds things; nothing existing changes.

create table if not exists booking_requests(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null,
  mobile text not null,
  preferred_date date,
  message text not null check(char_length(message) between 5 and 1000),
  status text not null default 'new' check(status in('new','done')),
  created_at timestamptz not null default now()
);
create index if not exists booking_requests_status on booking_requests(status,created_at desc);
alter table booking_requests enable row level security;
-- No table policies: every read and write goes through the functions below.
revoke all on booking_requests from anon,authenticated;

create or replace function submit_booking_request(p_name text,p_mobile text,p_date date,p_message text) returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid();
begin
if uid is null then raise exception 'Sign in required'; end if;
if coalesce(trim(p_name),'')='' or coalesce(p_mobile,'')!~'^[6-9][0-9]{9}$' then raise exception 'Valid name and mobile required'; end if;
if char_length(trim(coalesce(p_message,''))) not between 5 and 1000 then raise exception 'Please describe your request in 5 to 1000 characters'; end if;
if p_date<(now() at time zone 'Asia/Kolkata')::date then raise exception 'Select a future date'; end if;
perform pg_advisory_xact_lock(hashtext('booking_request:'||uid::text));
if (select count(*) from booking_requests where user_id=uid and created_at>now()-interval '24 hours')>=5 then raise exception 'You have sent 5 requests today. Please try again tomorrow.'; end if;
insert into booking_requests(user_id,customer_name,mobile,preferred_date,message) values(uid,left(trim(p_name),100),p_mobile,p_date,trim(p_message));
end $$;

create or replace function admin_booking_requests() returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
if not is_admin() then raise exception 'Administrator access required'; end if;
return coalesce((select jsonb_agg(to_jsonb(r)) from (
  select q.id,q.customer_name,q.mobile,u.email,q.preferred_date,q.message,q.status,q.created_at
  from booking_requests q join auth.users u on u.id=q.user_id
  order by (q.status='new') desc,q.created_at desc limit 100) r),'[]'::jsonb);
end $$;

create or replace function admin_set_request_status(p_request uuid,p_status text) returns void language plpgsql security definer set search_path=public as $$
begin
if not is_admin() then raise exception 'Administrator access required'; end if;
update booking_requests set status=p_status where id=p_request;
end $$;

revoke all on function submit_booking_request(text,text,date,text) from public,anon;
revoke all on function admin_booking_requests() from public,anon;
revoke all on function admin_set_request_status(uuid,text) from public,anon;
grant execute on function submit_booking_request(text,text,date,text) to authenticated;
grant execute on function admin_booking_requests() to authenticated;
grant execute on function admin_set_request_status(uuid,text) to authenticated;
