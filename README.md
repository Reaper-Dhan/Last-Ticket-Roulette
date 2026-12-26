# Hollow Six

A night train, a blizzard, a 12-gauge loaded with six to twelve shells and the Conductor. An original browser game built with
three.js, with a solo story, two-player co-op, two-player duel and Last Ticket (two to eight seats, last one
standing).

**Play it: <https://games.r34p3r-dhan.in/hollow-six/>**

![Three travellers and the Conductor around a lamplit table on a night train](docs/table.webp)

The game shows gun violence and blood. Blood, flashes and motion can be turned off in Settings.

Needs Node 22 or newer. Run `npm install` once.

## Run

| command | what it does |
|---|---|
| `npm run build` | builds the game into `dist/` |
| `npm start` | serves `dist/` and the multiplayer server on port 8790 |
| `npm run dev` | development: Vite with live reload, plus the game server (proxied at `/ws`) |
| `npm test` | runs the tests |

Settings for `npm start`: `PORT` (default 8790), `HOST` (default `0.0.0.0`), `ALLOWED_ORIGINS` (below).
If you change `PORT` while developing, `npm run dev` passes the same one to the Vite proxy.

## Solo

`npm run build && npm start`, then open <http://localhost:8790> and choose solo.

## Two players, one computer

Open <http://localhost:8790> in **two tabs or windows**. In the first, open a co-op or duel room and
note the 4-letter code. In the second, join with that code, or pick the room from the list if it is public. Open the second tab fresh: a *duplicated*
tab copies your seat and takes it over from the first.

## Last Ticket: two to eight players

Choose Last Ticket, then "Play with people", and open a room; up to eight players join. The game starts
when all eight seats are taken, or earlier when the host starts it (at least two players). There are no AI
passengers unless the host adds them in the waiting room. With AI aboard, an AI passenger takes over for
anyone who leaves; without, whoever leaves is out. Tables of five or more start with three lives each
instead of four; in a private room the host can choose one to eight lives each. When a game ends, it restarts once every connected player asks for a rematch.
On one computer use one tab per player.

"Play alone" seats you with one to seven AI passengers.

The table grows with the company: a square for up to four, a hexagon for five or six, an octagon for seven
or eight, with a side for everyone.

## Themes

Five looks for the train: Blizzard, Red Desert, Neon City, Ghost Marsh and Deep Sea. Each has its own view,
lights, colours and sounds. Every game gets one at random; to keep one, pick it under "Themes" on the title screen or in the menu during a game. A theme
is yours alone: the others in a room keep theirs, and the rules never change. To add one, add its entry to
`src/themes.js`, its view to `src/scene/windows.js` and its menu colours to `src/ui/style.css`.

## Public and private rooms

A public room is listed in the lobby of its mode, and anyone can join it. A private room is never listed;
people need its code. The host can switch between the two until the game starts. Full rooms and running
games are not listed.

## Two players, same Wi-Fi

1. One computer runs `npm run build && npm start`. It prints lines like
   `Same network: http://192.168.1.20:8790`.
2. Both players open that address. One hosts, the other joins with the code.

If the second device cannot load the page:

- **Firewall:** allow incoming TCP 8790 on the computer running the server, for example
  `sudo ufw allow from 192.168.1.0/24 to any port 8790 proto tcp` (use your own network's range).
- Some guest and public Wi-Fi networks block devices from reaching each other.

The server listens on every network interface, so anyone on that network can open the game. To keep it
to your own machine, run `HOST=127.0.0.1 npm start`. Traffic is plain HTTP.

## Playing over the internet

Host the Node server anywhere that can keep a process running, or run it on Cloudflare (below). Use HTTPS.
If the browser's address differs from the `Host` header that reaches the server (some proxies and
tunnels rewrite it), the connection is refused; list the public address to allow it:

    ALLOWED_ORIGINS=https://your.address npm start

### Cloudflare

`npm run deploy` builds the game and publishes it as a Worker, with one Durable Object running the same
rooms as the Node server. Before the first deploy, run `npx wrangler login` and change `routes` in
`wrangler.jsonc` to your own domain, or remove it to use the `workers.dev` address only. The game is
served under `/hollow-six/`. Deploying ends any online games in progress.

## Dropped connections

A player who loses the connection or reloads the tab has 60 seconds to return to the same seat; this
happens by itself. In co-op and duel, leaving on purpose (or not returning) ends the game for both.
In Last Ticket, if it is the missing player's turn, an AI plays that turn after 12 seconds; the seat is
still theirs to reclaim for the full 60. After that (or on leaving) an AI passenger takes it for good and play goes on; the room closes when no
player is left. In the lobby, the host role passes to another player.

## Code

| folder | what is in it |
|---|---|
| `src/engine.js`, `src/ai.js` | the rules, pure and seedable, and the computer players |
| `src/scene/` | the train, the people, the gun and everything that moves |
| `src/audio/` | music, ambience and effects, synthesised in the browser; the shotgun is a recording |
| `src/ui/` | menus, story and the table's buttons |
| `server/` | online rooms, for Node and for Cloudflare |
| `tools/` | scripts that made the figures and mastered the shotgun |

## Credits

- Shotgun: Winchester Model 12 from [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library)
  by Ben Jaszczak and others, CC0.
- Figures: made with [MakeHuman and MPFB](http://www.makehumancommunity.org/) from CC0 assets; authors are listed in
  `public/models/CREDITS.txt`.
- [three.js](https://threejs.org/), and the Inter and Roboto Condensed typefaces.
