# ✦ Draw Together

A beautiful shared canvas where everyone draws together in real time. See live
strokes, other people's cursors, and how many people are drawing right now.

Built with **Next.js** + **Supabase Realtime** (broadcast + presence), designed
to deploy on **Vercel**.

## How it works

- **Live strokes** — brush strokes are streamed to everyone in the room over a
  Supabase Realtime broadcast channel (WebSockets).
- **Active people count** — Supabase presence tracks who's connected; the
  header shows a live count and avatars.
- **Live cursors** — everyone's cursor floats over the canvas with their name.
- **Persistence** — finished strokes are saved to a `strokes` table, so people
  who join later see the full drawing. The trash button clears it for everyone.

Vercel's serverless functions can't hold WebSocket connections open, which is
why the realtime layer goes through Supabase (free tier is plenty).

## Setup

### 1. Supabase

Create (or reuse) a project at [supabase.com](https://supabase.com), then run
this in the SQL editor:

```sql
create table if not exists public.strokes (
  id bigint generated always as identity primary key,
  room text not null default 'lobby',
  data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists strokes_room_id_idx on public.strokes (room, id);

alter table public.strokes enable row level security;

create policy "anyone can read strokes" on public.strokes
  for select using (true);

create policy "anyone can add strokes" on public.strokes
  for insert with check (true);

create policy "anyone can clear strokes" on public.strokes
  for delete using (true);
```

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill in the values from
**Project Settings → API** in your Supabase dashboard:

```
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

### 3. Run locally

```bash
npm install
npm run dev
```

Open two browser windows side by side to see the realtime magic.

### 4. Deploy to Vercel

1. Push this repo to GitHub and import it at [vercel.com/new](https://vercel.com/new)
   (framework preset: Next.js — auto-detected, no config needed).
2. In the Vercel project settings, add the same two environment variables:
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Deploy. That's it — no servers, no extra config.

## Notes

- The canvas is intentionally open: anyone can draw and anyone can clear. For a
  private board, add Supabase Auth and tighten the RLS policies.
- Free-tier Supabase pauses projects after a week of inactivity; just restore
  it from the dashboard if realtime stops connecting.
