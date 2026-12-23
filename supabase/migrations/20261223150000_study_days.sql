-- Days with practice that grades no card, such as shadowing. Counts toward the
-- week strip and the streak, not toward the daily review cap or new cards.
-- Additive: nothing existing is modified.

create table if not exists public.study_days (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  primary key (owner_id, day)
);

alter table public.study_days enable row level security;

grant select, insert on public.study_days to authenticated;

drop policy if exists "study_days_owner_select" on public.study_days;
create policy "study_days_owner_select"
  on public.study_days for select
  using (owner_id = auth.uid());

drop policy if exists "study_days_owner_insert" on public.study_days;
create policy "study_days_owner_insert"
  on public.study_days for insert
  with check (owner_id = auth.uid());
