# Changelog

## 2026-12-26 — Today opens at once

- **Saved copy first.** Today opens from the copy on the phone, shows its age,
  and updates in place. It also updates when the app comes back after five
  minutes or on a new day. Start waits up to four seconds for the new cards.
- **Safe copies only.** A page is saved only if it arrived whole and all its
  files are on the phone. A copy that fails to start is skipped on the next open.
- **Fixed:** signing out left the saved Today page on the phone.
- **Loading star.** The app icon folds and unfolds while something loads.
- **Start images** in the background colour for iPhones. iOS may only pick them
  up after the home screen icon is added again.

## 2026-12-23 — Keep the database awake

- Two daily crons call `/api/keep-warm`, which makes a few small reads so that
  Supabase doesn't pause the free project when the app goes unused.

## 2026-12-23 — Shadowing

- **Shadowing** (`/shadow`, linked from Today and from texts with audio). Repeat
  after a native speaker phrase by phrase, or speak along with the whole line.
  Three speeds, Syrian or Lebanese speakers only, text and meaning can be hidden.
- **No stamping needed.** Line starts are found on the phone from the pauses and
  the length of each line. Hand-made stamps are used where they exist. "Fix
  timing" moves a start and saves it.
- **Hear yourself.** With the microphone on, your turn is recorded and played
  back. Takes stay in memory and are never uploaded.
- **Counts as study.** One full line marks the day on Today and keeps the
  streak. Needs the migration `20261223150000_study_days.sql`.
- Recordings over 10 minutes (whole lessons) are left out.

## 2026-12-23 — New icon

- **App icon.** A calligraphic ع (Amiri Bold, SIL Open Font License) in a gold
  and cream Damascene star. iOS shows it after the home screen icon is added again.
- **Browser tab.** A simpler version, a cream letter on a green star, that stays
  readable at 16px.

## 2026-12-23 — Today learns from the whole corpus, and works offline

**Deploy order:** apply `20261223120000_review_words_and_phrases.sql` before
deploying this version. `/today` fails without its columns. The migration is
additive, so the previous version keeps working after it.

- **Words and phrases are cards too.** Reviews used to cover example sentences
  only. New cards are now mostly words, with a phrase and a sentence in every
  five. Words you use most in your own texts come first.
- **No cards without an answer.** Sentences without a translation are skipped
  and counted on the Today screen. They used to be first in the queue.
- **Meet, then ask.** A new item is shown with its meaning, forms and an example
  from the corpus, then asked a few cards later. Missed cards return after three
  others instead of at the end.
- **Harder as you improve.** Arabic to meaning, then ordering the words, then
  saying it from the meaning. Grade buttons show the next interval.
- **Sort what you still know** (`/today/sort`). One tap per item for everything
  never reviewed. Known items get a first check in 2 to 5 weeks.
- **Home screen app.** Manifest, icons, `/today` as the start page, full-screen
  sessions, tab bar icons, no zoom when a field gets focus.
- **Offline.** The last Today page opens without a connection. Answers are kept
  on the phone and sent once when it is back online.
- **Listen.** Recorded lines play only when they have a start time. Otherwise the
  phone's Arabic voice reads the card (standard Arabic, not Levantine).

## 2026-11-21 — Faster loading and tab switching

- **Server next to the database.** Vercel functions now run in `dub1`
  (Dublin) instead of the default `iad1` (US East), next to Supabase in
  `eu-west-1`. Warm queries take 30–60 ms; pages render in 40–70 ms.
- **Instant tab switches.** Every tab has a `loading.tsx` skeleton, so links
  prefetch the shell and a tap shows the new tab at once while data streams.
- **Tab cache.** Visited tabs are reused for 30 s (`staleTimes.dynamic`).
  Saves and edits still refresh them through `revalidatePath`.
- **Remaining cost.** The first request after the app has been idle is a
  cold start (~0.6 s); the rest is normal.

## 2026-11-21 — /today redesign

- **Daily card session.** /today opens straight into one Start button and a
  capped session: up to 15 due cards (learning first, then most overdue) and
  up to 5 new ones. Only "today: X left" is shown, never the backlog.
- **Backlog protection.** After a break, overdue cards are spread over the
  next days (15/day) at read time. Nothing in the database is rescheduled.
- **Cards.** Large RTL Arabic first; reveal shows translation, neighbouring
  dialogue lines and the source text; optional line audio. Grades on 1–4,
  reveal on Space/Enter, big tap targets pinned above the mobile nav.
  "Again" brings a card back at the end of the session.
- **End screen.** Summary, streak (one card counts as a day), "+5 more", and
  listen/read and fluency replay as optional extras.
- **Speed.** No client-side redirect, parallel queries, streamed cards,
  optimistic grading. Query chain 633 → 354 ms; warm first paint ~0.1 s.
- **Fix.** First open after a session refresh no longer shows "This page
  couldn't load" (retry on "JWT issued at future").
- **Database.** New `review_log` table (RLS, owner-only), index on
  `review_items (owner_id, enrolled_at)`; October perf indexes applied.
