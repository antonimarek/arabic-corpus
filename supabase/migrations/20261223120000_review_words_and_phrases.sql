-- Review words and phrases, not only example sentences.
-- Additive: existing rows stay valid, and app versions that only know
-- example_id keep working against this schema.

alter table public.review_items
  alter column example_id drop not null,
  add column if not exists vocabulary_id uuid
    references public.vocabulary (id) on delete cascade,
  add column if not exists structure_id uuid
    references public.structures (id) on delete cascade;

alter table public.review_items
  drop constraint if exists review_items_one_target_check;
alter table public.review_items
  add constraint review_items_one_target_check
  check (num_nonnulls(example_id, vocabulary_id, structure_id) = 1);

-- One card per item. Nulls are distinct, so the other kinds do not collide.
create unique index if not exists review_items_owner_vocabulary_key
  on public.review_items (owner_id, vocabulary_id);
create unique index if not exists review_items_owner_structure_key
  on public.review_items (owner_id, structure_id);
create index if not exists review_items_vocabulary_id_idx
  on public.review_items (vocabulary_id);
create index if not exists review_items_structure_id_idx
  on public.review_items (structure_id);

-- 'sort' = the "do I still know this?" pass. It counts as study for the week
-- strip, but uses up neither the daily review cap nor the new-card slots.
alter table public.review_log
  add column if not exists source text not null default 'session';
alter table public.review_log
  drop constraint if exists review_log_source_check;
alter table public.review_log
  add constraint review_log_source_check check (source in ('session', 'sort'));
