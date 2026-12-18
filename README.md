# ⛳ Bogeys & Brews

A 3D multiplayer golf game for the browser. Create a private lobby, send the room code to friends, and play turn by turn with 2–8 players on five themed golf courses and a mini golf park.

- **Courses:** Coral Cove (tropical island), Alpine Peaks (mountain), Mirage Mesa (desert canyon), Meadowbrook (countryside), Moonlight Links (night) and Crazy Putt Park (mini golf). The golf courses have 6 holes each, mini golf has 9.
- **Modes:** three. **Fun Golf** on the real courses: the beer button, walking and golf carts, the cart girl, and the race home. **Driving**: no golf, everyone starts drunk and races home at night. **Mini Golf** at Crazy Putt Park. All can be played solo or in a private lobby with friends.
- **Gameplay:** real ball physics with drag, lift, spin, bounce, roll and slopes. Driver, iron, wedge and putter. Hazards: sand, water, trees, rough and out of bounds, with stroke-and-distance penalties (after a penalty you re-hit straight away from the same spot). Live leaderboard, scorecard and hole-out celebrations.
- **Customization:** 7 characters, hats, outfit patterns and colors, clubs, balls and victory animations. Items unlock as you level up from match XP.
- **Audio:** every sound effect, the ambience and the music are generated live in the browser, so the game needs no asset downloads.

## Requirements

- **Node.js 18 or newer** (https://nodejs.org)
- A desktop browser with WebGL 2: Chrome, Edge, Firefox or Safari
- Keyboard and mouse

## Run it

```bash
npm install
```

```bash
npm start
```

Then open **http://localhost:3000**. The server prints its addresses at startup:

```
  ⛳  Bogeys & Brews server running
     Local:    http://localhost:3000
     Network:  http://192.168.1.23:3000   (share with friends on your network)
```

To use a different port, set the `PORT` variable, for example `PORT=8080 npm start`.

## Playing with friends

One person runs the server. Everyone else just opens a URL in their browser; nobody else needs to install anything.

**🤖 Bots:** short on friends? The host can click the **🤖 Add bot** slot in the lobby to add computer golfers (✕ removes one), and **Play Solo** lets you pick 0–3 bots to play against. Bots line up and hit their own shots (better or worse depending on the bot, and sloppier the more beers they've had), walk to their ball, crack beers, play the drinking games and answer dares. They skip the drive home, and beating them doesn't count for the season board.

### Same Wi-Fi / LAN
Friends open the **Network** URL the server printed, for example `http://192.168.1.23:3000`. If they can't connect, allow Node through your firewall.

### Over the internet
Choose one of these options:

1. **Tunnel (easiest, no router setup).** Using Cloudflare's free quick tunnel:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   It prints a `https://….trycloudflare.com` URL; send that to your friends. `ngrok http 3000` also works. WebSockets go through both.
2. **Port forwarding.** Forward TCP port 3000 on your router to your computer, and have friends open `http://YOUR_PUBLIC_IP:3000`.
3. **Host it on Render (free, best for Chromebooks).** Nobody installs anything; everyone just opens the site's link.
   1. Create a free GitHub account and a new repository. Use **uploading an existing file** to drag in the *contents* of this folder (`package.json` must sit at the top level), then commit.
   2. Sign up at render.com with GitHub. Choose **New → Blueprint**, pick the repository, and click **Apply**. The included `render.yaml` configures everything. If you'd rather set it up by hand, use **New → Web Service** with build command `npm install`, start command `npm start` and the Free plan.
   3. When the service shows **Live**, share its `https://….onrender.com` link. Free services sleep after about 15 idle minutes, so the first visit after that takes 30–60 seconds to wake.
4. **Other hosts.** Any Node host works (Render, Railway, Fly.io, a VPS). The start command is `npm start`, and the server listens on `$PORT`. A `Dockerfile` is included:
   ```bash
   docker build -t fairway-friends .
   ```
   ```bash
   docker run -p 3000:3000 fairway-friends
   ```

### In the game
1. **Play → Play With Friends → Create Lobby.** You get a 5-character room code. Use **Copy code** or **Copy invite link**.
2. Friends choose **Join Lobby** and type the code, or simply open the invite link.
3. The host picks Fun Golf, Driving or Mini Golf, the course, number of holes and shot clock. Everyone sees the changes live. The host presses **Start Match**.
4. Everyone tees off in order while the others watch. Nobody can wander off until the last tee shot is down. After that, on golf holes, nobody gets teleported: you **walk to your ball or jump in your own golf cart** (everyone gets one in their colour, and only you can get in yours). Drive up, then get out with **F** and walk to the ball: you can't hit from the cart. Whoever gets to their ball first hits first. If someone never walks over, they're moved to their ball after 90 seconds. In mini golf, the player farthest from the hole plays next. Everyone sees every golfer, cart, shot and score in real time.
5. After the last hole, everyone **races home** in the carts at night through the neighbourhood. Your place in the round sets your head start: the winner leaves first and each place after waits 1.5 s longer. Dodge the traffic, parked cars, houses and trees: hit one at speed and your cart blows up. The cops ride your tail the whole way, so slow down (nearly stop) and you're busted. Drive over the glowing blue arrows on the road for a quick speed boost. Your house is on the left at the end of the road: pull into the driveway and roll into the garage, and the door comes down behind you. Drive more than 100 ft past it and you're busted for missing your house. You'll see double now and then on the way. Whoever gets home first calls the cops on everyone still on the road, and they all get arrested. You only get cash if you make it home (or, in golf, if you finish without blacking out). The steering wanders the more you've had to drink.

**Beer button (any golf mode):** press **B** to shotgun a beer (own a **Beer Bong** from the Pro Shop? press **H** to chug 4 at once, up to 5 times per hole, and they hit harder than 4 single beers). Got **Magic Mushrooms** 🍄 from the Pro Shop? Press **M** to trip for the rest of the hole: you hit 15% further and your drunk sway is halved, but the screen goes purple with rolling rainbow bands, the world wobbles, and hallucinations (frogs, unicorns, eyeballs, jellyfish...) float across your screen (golf only, never on the drive home). Each one makes you drowsier: the golfer sways, the screen goes hazy, and your aim, power meter and steering wobble. You no longer throw up automatically: when it's your turn at your ball, press **X** to gag: 5 beers come off your leaderboard count (and your Beer Mulligan progress) and your next shot has zero sway; you can gag as often as you like, but you're just as drunk after the shot. **Fireball Shots** 🔥 (Pro Shop): press **L** and one shot counts as 10 beers. **Guardian Angel** 😇 (Pro Shop): if the blackout coin lands on the skull, the angel flips it and you black out hungover instead of dying; it's used up, so buy another for next time. You carry 10 beers; when you run out, find the pink **cart girl** driving around the course and press **F** to rizz her up for more (pick a line, but some lines work better than others). Careful: 1 in 10 times she's had enough, gets out and **slaps** you, and won't serve you again for the rest of that hole (your friends can still rizz her, and she only slaps one person a round). **Why drink?** *Liquid Courage*: the drunker you are, the further you hit (+12% distance over the first few beers, then +0.4% more for every beer after that, with no cap; the meter and club distances include it). *Beer Mulligans*: every 10 beers you slam takes a stroke off your total, all game long (no limit). *Gimme stick* 🦯: 25 beers in, any ball that stops within 10 ft of the cup is tapped in for you (+1 stroke). At 40 beers the stick reaches 20 ft. Every beer you slam goes on the **beer chart** (🍺 column on the leaderboard and the Tab scorecard). The drunker you get, the worse it looks: beers 1–10 a slight wobble; 10–20 more wobble, a little tunnel vision and a beer-yellow tint; 20–30 all of it stronger; from 30 double vision (**beer goggles**) and a blurry screen too; and it keeps getting worse with every beer (more sway, darker tunnel, muffled sound) until by your limit you can barely see. (Lightweights and heavyweights hit each step sooner or later.) Past your limit (40 beers for a Lightweight, 50 Middleweight, 60 Heavyweight) a coin spins on your screen, 💀 or 🤕: either you black out (+2 strokes, and you wake up **hungover** for 2 holes: shaky hands, a weaker swing, slow legs and a too-bright throbbing screen; drink a **Pedialyte** from the Pro Shop, press **P**, to cure it) (and once a round there's a 1 in 10 chance you randomly throw up out of nowhere and get the same hangover) or you die and sit out the rest of the round (spectating in multiplayer; in solo the round ends). Stuck? **Menu → 🆘 Unstuck** (or **U**) puts you back by your ball or on the road.

**Drinking games (lobby option, 2+ players):** turn on *Drinking games → Between holes* in the lobby. After everyone has putted out, a party table is set up on the green (red cups, speakers, party lights, a disco ball) for a **Chug Race**: mash **Space** (65 taps) to finish your beer first. The winner gets 5 extra beers in their cooler for the next hole (no cash); everyone else drinks a beer (on the house).

**Best moments:** slaps, blackouts, aces, tipped carts, orbital strikes and crashes on the way home are recorded as short clips, and the best ones play back as a highlight reel on the results screen.

**Season leaderboard:** each calendar month is a season. Games against friends count: wins, games played, beers, blackouts, slaps, aces and crashes. See it in **🏆 Achievements → 📅 Season** (or **📅 Season** on the results screen): it lists you and everyone you've played with this month.

**💰 Bets (multiplayer):** from the start of each hole until the first tee shot, press **K** (or the **💰 Bet** button) and put $50 / $100 / $250 / $500 of your Pro Shop money on **yourself** to win the hole (you can only bet on yourself). You can change your bet until the first tee shot. Lowest score on the hole wins (ties all count; a player who doesn't hole out can't win). All the stakes go into one pot, which is split between the winners who bet, in proportion to what they bet. If no winner bet, everyone gets their money back.

**😈 Dares (multiplayer beer golf):** press **J** (or the **😈 Dare** button) to dare a friend: gag it up ($300), no beer next hole ($500), black out right now ($1000, +2 strokes and a hangover), hit their next shot with their eyes closed ($750, the screen goes black for the whole swing) or with the putter ($600). They get a popup: accept, and when they've done it you pay them that amount; chicken out (or let 15 seconds run out) and they take +1 stroke on the hole. You can send one dare per hole, each player can only have one open dare at a time, and you need the money to back it.

**Fun Golf:** there's no automatic beer between holes; you only get drunk from the beers you slam with B.

**📤 Moving your progress (save codes):** your level, XP, money, Pro Shop items, achievements and season book are kept in your browser, and a browser keeps a separate box for every web address. So if the game moves to a new link, or you play on another computer, you'd start fresh. To take your progress with you: on the old link go to **Settings → Copy my save code** and keep the code somewhere (a note, a message to yourself); on the new link press **Played before on another link? Load my save code** on the welcome screen (or **Settings → Load a save code**) and paste it. The code is just a copy of your save, so keep it private: anyone with it gets your progress.

## Controls

| Action | Input |
|---|---|
| Swing | Hold **Space** or **left mouse** to set power, release to hit. The marks on the power bar show how far each power goes. |
| Aim | **A / D** or **← / →**, or drag with the right mouse button (hold **Shift** for fine aim) |
| Change club | **Q / E**, or **1–4** |
| Spin (backspin / topspin) | **W / S** |
| Overview camera | **V** |
| Read the green (slope arrows) | **G**, or the Read Green button when putting |
| Zoom | Mouse wheel |
| Scorecard | **Tab** |
| Chat | **Enter** |
| Emotes | **5–9** |
| Walk (between shots) | **W / S** move, **A / D** turn, **Shift** run |
| Golf cart | **F** near your own cart to drive it, **F** again to hop out (you have to get out to hit). **W / S** gas and brake, **A / D** steer. Ram another cart at speed to tip it over, or run your buddies down |
| Shotgun a beer | **B**, or the beer button |
| Bet on the hole (before the first tee shot) | **K**, or the 💰 Bet button |
| Dare a friend (beer golf) | **J**, or the 😈 Dare button |
| Gag it up (at your ball, your turn): steady next shot | **X**, or tap the 🤢 chip |
| Rizz the cart girl | **F** when you're next to her cart |
| Skip the walk (solo) | **T** |
| Race home | **W** gas, **S** brake, **A / D** steer |
| Pause / menu | **Esc** |

The screen stays clean while you walk around: just your ball's marker (a beam with ⛳ YOUR BALL), the distance to it and the beer button. The map, aim arrow, clubs and power meter appear when you step up to your ball.

Tips: the power meter is marked in meters for the selected club, and the yellow ⚑ line is the power that carries to the pin. Each club button shows that club's full carry from your current spot. The dotted guide shows the flight of a perfectly struck shot. There's no wind. Check the **lie** chip before you swing, because rough and sand reduce power. The distance chip shows the height difference to the pin.

## How it works

```
server/index.js     HTTP static server + WebSocket hub (rooms, reconnects, quick match)
shared/             Code used by both the server and the browser
  room.js           Authoritative match logic: lobby, turns (first to their ball), shot clock, strokes, penalties, standings, the race home
  physics.js        Deterministic ball simulation (240 Hz) for every club and surface
  field.js          Analytic hole terrain: heights, surfaces, ponds, trees, mini golf walls and obstacles
  courses.js        Course and hole definitions
  bots.js           Bots: computer golfers that pick and hit shots, walk to their ball, drink, play the party games
public/js/          Browser client (three.js)
  game.js           In-match controller: input, camera, shot playback, HUD
  roam.js           Walking between shots, golf carts, the beer cart girl
  beer.js           Beer button: shotgun, throw up, blackout, rizz
  icons.js          The game's icon set (Lucide / Tabler line icons) and the emoji -> icon swap that keeps the whole UI consistent
  itemart.js        Flat illustrations for golfer portraits, hats, shirt patterns, clubs and Pro Shop products
  bets.js           Bets on the hole: the K panel, the bets list, paying out your win / loss once
  dares.js          Dares: the J panel, the accept / chicken-out popup, eyes-closed / putter shots, paying out
  race.js           The night race home after the round
  carmesh.js        The cars on the drive home: lofted sedan / hatch / SUV bodies, wheels, lamps, the police livery
  housemesh.js      The houses on the drive home (siding / brick, roofs, windows, garages, driveways) and your own house with the roll-up garage door
  arrest.js         The "you're under arrest" booking-photo screen
  boom.js           Crashes on the drive home: the cart (or a car, tree, pole, house) blows apart into tumbling pieces and burns: fireball, shock ring, flash, smoke, scorch marks
  world.js          Builds the 3D world (terrain, water shader, instanced trees, sky, night lights)
  character.js      Procedural, customizable golfers with swing and celebration animations
  audio.js          WebAudio synth for all sound effects, ambience and music
  net.js            WebSocket client with clock sync and auto-reconnect; LocalClient for offline modes
  ui.js / main.js   Menus, lobby, customization, settings, results
tools/              Automated tests (see below)
```

- **Networking:** all match state lives in the server's `Room`. When it's your turn, your browser runs the shared physics, streams the ball path to everyone (30 frames per second) and reports the final resting position. The server then applies strokes, penalties, turn order, the shot clock and the scoring.
- **Disconnects:** if a player's connection drops mid-match, the game reconnects them automatically with their session token. A player who is away is skipped and has 2 minutes to return before being removed.
- **Offline modes:** solo Fun Golf, Driving and Mini Golf run the same `Room` code in the browser, so they don't need the server's WebSocket.
- **Saved data:** your profile, XP, unlocks and settings are stored in your browser's localStorage.

## Tests

```bash
npm test
```

This runs two bot clients through a full online match on the server, checking every shot, turn change, score and the match end. The server must already be running. You can pick the course and length, for example `node tools/sim-test.js tropical full`.

The browser tests (`tools/*.cjs`) drive real Chromium windows with Playwright. They cover a two-browser lobby, chat, a full match and the results screen, plus practice rounds and screenshots of every course.

## Known limitations

- Balls pass through each other; there are no ball-to-ball collisions.
- The player taking the shot computes it in their own browser, and the server trusts the result. That's fine among friends, but it isn't hardened against cheating.
- Profiles are stored per browser, not in user accounts.

## Desktop / Steam build

The `desktop/` folder wraps the game as a stand-alone PC app (Electron) for Steam. Solo games run on the player's PC; online games use the shared server.

- Try it locally: `cd desktop && npm install && npm start` (add `-- --windowed` for a window instead of full screen; F11 or Alt+Enter toggles full screen).
- Windows build: on GitHub, open Actions → **Desktop build** → **Run workflow**, then download `BogeysAndBrews-Windows.zip` from the **Releases** page (`desktop-latest`). That folder is what gets uploaded to Steam (launch file: `BogeysAndBrews.exe`).
- Online server address: `GAME_SERVER` in `desktop/main.cjs`.
