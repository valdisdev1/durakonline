# Durak Online

Multiplayer Durak in the browser: public and password-protected rooms, 2–6 players,
throw-in and transfer variants, an admin panel, and a stored history of every hand.

Built with Next.js 16 (App Router) and Postgres, and made to deploy on Vercel.

## Features

- **Lobby.** Lists open rooms with player counts, rules and status. You can search by room or player name.
- **Rooms.** You can make a room private with a password. The room creator is the host, who sets:
  - Max players: 2–6 (default 4). A 24-card deck allows at most 4.
  - Variant: *Podkidnoy* (throw-in) or *Perevodnoy* (transfer).
  - Deck: 24, 36 or 52 cards.
  - Who can throw in: everyone, or neighbours only.
  - First bout limit: 5 or 6 cards.
  - Card back colour: red, blue, green, purple, black or gold.
- **Colour themes.** Five themes, picked with the palette button in the top right and remembered on each device.
- **Gameplay.**
  - Lowest trump attacks first.
  - The defender can beat, take or transfer.
  - Other players can throw in cards up to the limits.
  - A bout ends when every attacker has pressed Done. Players are never skipped for lacking a matching card, since that would
    reveal their hand. Only an empty hand or a reached card limit, which everyone can see, skips the button.
  - Hands refill in the correct order.
  - The last player holding cards is the durak, or the game is a draw.
- **Players.**
  - No accounts: each browser keeps an anonymous token, so a page refresh rejoins the room.
  - Online/offline indicators.
  - The host can remove players who have gone offline.
  - The host can start a rematch.
- **Admin panel** (`/admin`, password protected):
  - All rooms, including private ones. You can cancel a game, kick players or delete a room.
  - Live view of a running game showing **every player's hand**, the deck order and the table.
  - **Game history** with filters. For each game: the initial deal, every move, and a snapshot of
    all hands after each move. You can step through it with the arrow keys or download it as JSON.

## Deploy to Vercel

1. Push this folder to a GitHub repository and import it in Vercel. The framework preset is detected as Next.js.
2. In the Vercel project, go to **Storage → Create Database → Neon (Postgres)** and connect it to the project.
   This sets `DATABASE_URL` for you. Any other Postgres provider works too: set `DATABASE_URL` yourself,
   preferably to the *pooled* connection string.
3. Add these environment variables:
   - `ADMIN_PASSWORD`: the password for `/admin`.
   - `ADMIN_SECRET`: a long random string used to sign the admin cookie.
4. Deploy. The tables (`rooms`, `games`, `game_events`) are created automatically on the first request.

## Run locally

```bash
cp .env.example .env.local   # then fill in DATABASE_URL and ADMIN_PASSWORD
npm install
npm run dev                  # http://localhost:3000
```

Tests:

```bash
npm run test:engine   # self-play of ~2,000 random games across all rule combinations
npm run typecheck
```

## How it works

- **Realtime on serverless.** Vercel functions can't keep WebSockets open, so the room page uses long polling.
  Each request names the version of the room it has already seen. The server holds it open for up to 15 s and
  replies within about 200 ms of any change. Your own moves are drawn immediately, before the server answers.
  Hidden tabs fall back to a plain fetch every 8 s. All state lives in Postgres.
  Each move runs in a transaction that takes a `SELECT … FOR UPDATE` lock on the room row,
  so moves sent at the same moment can't corrupt the game.
- **Hidden information.** The server filters the state for each player. You only receive your own hand,
  the card counts of other players, and the moves that are legal for you. Draw events never reveal cards to players.
- **Hand history.** Every move is written to `game_events` together with a snapshot of all hands and the table.
  The `games` table stores the settings, the players, the initial deal, the stock order, the result and the reason a game ended
  (`finished`, `cancelled` by an admin, or `abandoned` when someone left).
  This history stays after the room is deleted.
- **Cleanup.** A room with no activity for 6 hours is deleted lazily. Any unfinished game in it is marked abandoned.

### Project layout

```
lib/durak.ts        game engine (pure, no I/O)
lib/rooms.ts        room/game service: joins, moves, persistence, admin queries
lib/db.ts           Postgres pool + auto schema
lib/auth.ts         room passwords (scrypt), player tokens, signed admin cookie
app/api/...         route handlers
app/page.tsx        lobby
app/room/[id]       game table
app/admin/...       admin dashboard, live room view, game history replay
```

### Notes and limits

- There is no turn timer. If a player stops responding, the host can remove them once they've been offline for 30 s
  (this ends the game), or an admin can cancel the game.
- Long polling uses one function call per player per change (or every 15 s when nothing happens). While it waits,
  the function runs a tiny `SELECT version` query every 200 ms. With Vercel's Fluid compute, waiting time is cheap.
  For heavy traffic, replace it with a push service (Pusher, Ably or Supabase Realtime) that sends a
  "room changed" message, and keep everything else as it is.
- When someone leaves or is kicked mid-game, the game ends with no loser.
