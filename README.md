# Christmas Games 🎄

An original 3D Christmas party game for the family, set on Norway's south coast
(Homborsund, Grimstad and Lillesand). A laptop shows the game on the TV in a web browser, and
everyone plays with their own phone as the controller. No app to install.

- 3–12 players. When the player count is odd, a bot joins.
- Each player joins with a selfie that becomes a cartoon face, or picks a preset.
- Seven rounds: Snowball Slope, Troll Bowling, Thin Ice, Present Panic, Julebukk Stampede,
  Lighthouse Signal and the final, Blindleia. Points add up across all rounds, then a podium
  with close-ups of every player.

## Run it

You need [Node.js 22](https://nodejs.org/), Chrome on the laptop, and the phones on the
**same Wi-Fi** as the laptop (no guest network or VPN).

```bash
git clone https://github.com/BigBoiBerry/christmas-games.git
cd christmas-games
npm ci
npm run party
```

1. Open **http://localhost:3000/tv.html** on the laptop, put it on the TV, and press **F**
   for fullscreen and sound.
2. On each phone, scan the QR code on the TV, or open the **Phones** URL printed in the terminal.
3. Hold the phone sideways. The first phone to join can start the show, or press **G** on the
   laptop.

Cartoon selfies are optional. They need a Google Gemini API key: copy `.env.example` to `.env`
and fill in `GEMINI_API_KEY`. Without a key, players can still choose a preset face, skip the
selfie, or use the cropped photo.

**Try it alone:** open `http://localhost:3000/tv.html?bots=5` to play with bots. Use the
keyboard to join: **Space**, then **WASD**, **Space** and **Shift**.

Party-night checklist and troubleshooting: [PARTY.md](PARTY.md).
Code layout and contracts for developers: [ARCHITECTURE.md](ARCHITECTURE.md).

`npm run party` uses Unix-style environment variables, so on Windows run it from WSL or Git Bash.

## Development

```bash
npm run dev        # dev server with hot reload (TV at http://localhost:5173/tv.html)
npm run typecheck
npx tsx --test tools/*.test.ts host/src/rounds/*/*.test.ts
npx tsx tools/e2e.ts --n 5   # full show with 5 simulated phones
```

## Credits

All game code, rounds and characters are original. Music: public-domain carols and classical
pieces, rendered with the CC0 [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE) samples.
Some props come from the CC0 [Kenney](https://kenney.nl) Holiday Kit. Built with Three.js,
Rapier and the help of AI coding agents.
