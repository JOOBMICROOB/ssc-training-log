-- 0036_socials.sql
-- ---------------------------------------------------------------------------
-- Socials: an athlete shares a logged set with a video; everyone who trains with a
-- strength coach sees it and can answer with one emoji. A strength coach can post too:
-- a message, a set (sets, reps, kilos) and/or a video.
--
-- Who: athletes with Training whose own coach is a strength coach (role coach, with
-- Training), and those coaches. Coaches may remove anything. Nobody else, also not with the
-- address of a video: the videos are in a closed bucket.
--
-- SAFE + ADDITIVE: three new tables, one new bucket, new functions and policies with
-- names of their own. No existing table, column, policy or row changes. Safe to run
-- twice. Run after 0035. Until it has run the app shows nothing of Socials.
-- ---------------------------------------------------------------------------

begin;

create table if not exists social_posts (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  at       timestamptz not null default now(),
  day      date not null,                                   -- the day of the session
  exercise text not null check (length(exercise) between 1 and 80),
  kg       numeric check (kg between 0 and 1000),
  reps     int check (reps between 1 and 500),
  secs     int check (secs between 1 and 36000),            -- a set on time
  rpe      numeric check (rpe between 0 and 10),
  pr       text check (pr in ('top', 'reps')),              -- heaviest ever, or heaviest for this many reps
  video    text not null unique, poster text not null,      -- the files in the bucket, <user id>/<name>
  w        int not null check (w between 1 and 4000), h int not null check (h between 1 and 4000)
);
create index if not exists social_posts_at on social_posts (at desc);
create index if not exists social_posts_by on social_posts (user_id, at desc);

create table if not exists social_reactions (
  post_id uuid not null references social_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji   text not null,                                    -- any emoji, never words: see the check below
  at      timestamptz not null default now(),
  primary key (post_id, user_id)                            -- one per person, another one replaces it
);

-- A message goes along; what a coach posts can be without a set or without a video.
alter table social_posts add column if not exists note text;
alter table social_posts add column if not exists sets int;
alter table social_posts alter column exercise drop not null, alter column video drop not null, alter column poster drop not null, alter column w drop not null, alter column h drop not null;
alter table social_posts drop constraint if exists social_posts_whole;
alter table social_posts add constraint social_posts_whole check (
  (note is null or length(note) between 1 and 500) and (sets is null or sets between 1 and 50)
  and num_nonnulls(video, poster, w, h) in (0, 4) and num_nonnulls(note, exercise, video) > 0
  and (exercise is not null or num_nonnulls(kg, reps, secs, rpe, pr, sets) = 0));

-- Until when somebody has seen it: the number in the menu, the same on every device.
create table if not exists social_seen (
  user_id uuid primary key references auth.users(id) on delete cascade,
  at      timestamptz not null default now()
);

alter table social_reactions drop constraint if exists social_reactions_emoji_check;
alter table social_reactions add constraint social_reactions_emoji_check
  check (emoji ~ '^[\u200D\u203C-\u2BFF\u3030\u303D\u3297\u3299\uFE0F\U0001F000-\U0001FBFF\U000E0020-\U000E007F]{1,14}$');

alter table social_posts enable row level security;
alter table social_reactions enable row level security;
alter table social_seen enable row level security;
revoke all on social_posts, social_reactions, social_seen from anon, authenticated; -- only through the functions below

-- Takes part: an athlete of a strength coach.
create or replace function social_on() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles a join app_profiles c on c.user_id = a.coach_user_id
    where a.user_id = auth.uid() and a.role = 'athlete' and a.training and c.role = 'coach' and c.training);
$$;
create or replace function social_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_profiles where user_id = auth.uid() and role = 'coach' and training);
$$;

-- How long a post stays. Older ones are not shown any more, and their videos are taken away by the app
-- (social_old, then social_tidy): files of the bucket can't be deleted from here.
create or replace function social_kept() returns interval language sql immutable as $$ select interval '20 days' $$;

-- The newest first, a page at a time; `before` = the moment of the last one that is on the screen.
create or replace function social_feed(before timestamptz default null, n int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (social_on() or social_coach()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]'::jsonb) from (
    select p.id, p.at, p.day, p.exercise, p.kg, p.reps, p.secs, p.rpe, p.pr, p.sets, p.note, p.video, p.poster, p.w, p.h,
      coalesce(a.name, '') as name, coalesce(a.role = 'coach', false) as coach, p.user_id = auth.uid() as mine,
      (select coalesce(jsonb_agg(jsonb_build_object('e', r.emoji, 'name', split_part(coalesce(b.name, ''), ' ', 1), 'me', r.user_id = auth.uid()) order by r.at), '[]'::jsonb)
         from social_reactions r left join app_profiles b on b.user_id = r.user_id where r.post_id = p.id) as reactions
    from social_posts p left join app_profiles a on a.user_id = p.user_id
    where p.at > now() - social_kept() and (before is null or p.at < before)
    order by p.at desc limit least(greatest(n, 1), 30)) x);
end $$;

create or replace function social_share(post jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare made uuid; mine text := auth.uid()::text || '/'; coach boolean := social_coach(); said text := nullif(btrim(post ->> 'note'), ''); what text := nullif(btrim(post ->> 'exercise'), '');
begin
  if not (social_on() or coach) then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from social_posts p where p.user_id = auth.uid() and p.at > now() - interval '1 day') >= 20 then raise exception 'too many today'; end if;
  -- An athlete shares a set with a video, nothing else.
  if not coach and (what is null or post ->> 'video' is null or post ->> 'sets' is not null) then raise exception 'no video'; end if;
  -- Only files of their own that are really there.
  if num_nonnulls(post ->> 'video', post ->> 'poster') > 0 and (not starts_with(coalesce(post ->> 'video', ''), mine) or not starts_with(coalesce(post ->> 'poster', ''), mine)
    or (select count(*) from storage.objects o where o.bucket_id = 'socials' and o.name in (post ->> 'video', post ->> 'poster')) <> 2) then raise exception 'no video'; end if;
  insert into social_posts (user_id, day, exercise, kg, reps, secs, rpe, pr, sets, note, video, poster, w, h)
  values (auth.uid(), (post ->> 'day')::date, what, (post ->> 'kg')::numeric, (post ->> 'reps')::int, (post ->> 'secs')::int,
    (post ->> 'rpe')::numeric, case when not coach then post ->> 'pr' end, (post ->> 'sets')::int, said, post ->> 'video', post ->> 'poster', (post ->> 'w')::int, (post ->> 'h')::int)
  returning id into made;
  return made;
end $$;

-- What is new since the page was open last: posts of others, and answers on your own. The first time: the last week.
create or replace function social_news() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := coalesce((select s.at from social_seen s where s.user_id = auth.uid()), now() - interval '7 days');
begin
  if not (social_on() or social_coach()) then return null; end if;
  return jsonb_build_object(
    'posts', (select count(*) from (select 1 from social_posts p where p.at > since and p.user_id <> auth.uid() limit 100) x),
    'answers', (select count(*) from (select 1 from social_reactions r join social_posts p on p.id = r.post_id where p.user_id = auth.uid() and r.user_id <> auth.uid() and r.at > since limit 100) x));
end $$;
create or replace function social_saw() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (social_on() or social_coach()) then return; end if;
  insert into social_seen (user_id, at) values (auth.uid(), now()) on conflict (user_id) do update set at = excluded.at;
end $$;

-- emoji null = take it back
create or replace function social_react(post uuid, emoji text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (social_on() or social_coach()) then raise exception 'not allowed' using errcode = '42501'; end if;
  if social_react.emoji is null then
    delete from social_reactions r where r.post_id = post and r.user_id = auth.uid();
  else
    insert into social_reactions (post_id, user_id, emoji) values (post, auth.uid(), social_react.emoji)
    on conflict (post_id, user_id) do update set emoji = excluded.emoji, at = now();
  end if;
end $$;

-- The files nobody sees any more: of posts that are too old, and what was sent without a post ever coming of it. A strength
-- coach gets everyone's, an athlete their own.
create or replace function social_old() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.name), '{}') from (select o.name from storage.objects o
    where o.bucket_id = 'socials' and o.created_at < now() - interval '1 day' and (social_coach() or starts_with(o.name, auth.uid()::text || '/'))
      and not exists (select 1 from social_posts p where o.name in (p.video, p.poster) and p.at > now() - social_kept())
    order by o.created_at limit 200) x;
$$;
-- And then the posts themselves, once their video is really gone.
create or replace function social_tidy() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from social_posts p where p.at <= now() - social_kept() and (social_coach() or p.user_id = auth.uid())
    and not exists (select 1 from storage.objects o where o.bucket_id = 'socials' and o.name in (p.video, p.poster));
  get diagnostics n = row_count; return n;
end $$;

-- Your own, or any as a strength coach. The files go first, from the app.
create or replace function social_remove(post uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from social_posts p where p.id = post and (p.user_id = auth.uid() or social_coach());
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;

revoke all on function social_on(), social_coach(), social_feed(timestamptz, int), social_share(jsonb), social_react(uuid, text), social_remove(uuid), social_news(), social_saw(), social_kept(), social_old(), social_tidy() from public, anon;
grant execute on function social_on(), social_coach(), social_feed(timestamptz, int), social_share(jsonb), social_react(uuid, text), social_remove(uuid), social_news(), social_saw(), social_kept(), social_old(), social_tidy() to authenticated;

-- The videos: closed, 60 MB at most, only video and the still picture.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('socials', 'socials', false, 62914560, array['video/mp4', 'video/webm', 'image/jpeg'])
on conflict (id) do nothing;

drop policy if exists socials_look on storage.objects;
create policy socials_look on storage.objects for select to authenticated
  using (bucket_id = 'socials' and (public.social_on() or public.social_coach()));
drop policy if exists socials_add on storage.objects;
create policy socials_add on storage.objects for insert to authenticated
  with check (bucket_id = 'socials' and (public.social_on() or public.social_coach()) and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists socials_remove on storage.objects;
create policy socials_remove on storage.objects for delete to authenticated
  using (bucket_id = 'socials' and ((storage.foldername(name))[1] = auth.uid()::text or public.social_coach()));

commit;
