-- User-scoped coaching state. A revision check reserves each change before
-- adjusting the workout so a second device cannot offer the same week twice.
create table public.training_experiments (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision integer not null default 1 check (revision>0),
 active jsonb check(active is null or jsonb_typeof(active)='object'),
 history jsonb not null default '[]'::jsonb check(jsonb_typeof(history)='array')
);
alter table public.training_experiments enable row level security;
create policy own_training_experiments on public.training_experiments
 for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
revoke all on public.training_experiments from public, anon;
grant select,insert,update,delete on public.training_experiments to authenticated;

create table public.food_day_reviews (
 user_id uuid not null references auth.users(id) on delete cascade,
 day date not null,
 status text not null check(status in ('partial','complete')),
 primary key(user_id,day)
);
alter table public.food_day_reviews enable row level security;
create policy own_food_day_reviews on public.food_day_reviews
 for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
revoke all on public.food_day_reviews from public, anon;
grant select,insert,update,delete on public.food_day_reviews to authenticated;
