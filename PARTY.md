# Christmas Games on the TV

## Before guests arrive

1. Plug the laptop into power and HDMI. Set the TV to 1920 × 1080 at 60 Hz, select HDMI sound, and disable automatic sleep. Keep Chrome hardware acceleration on.
2. Connect the laptop and phones to the same trusted home network. Avoid guest Wi-Fi, client isolation and VPNs. Allow incoming TCP port 3000 on the home network. The game uses plain HTTP and anyone on the LAN with a portrait URL can see it.
3. From the game folder, use Node 22 and run `npm ci` once after checking out the game. For prepared characters, finish the steps in [the portrait guide](server/avatar/README.md) before starting the server. Check that `AVATAR_MOCK=1` is off for real generation. Live cartoon portraits require internet, a working key in the ignored `.env`, and available quota. With no quota, use presets, skip the selfie or play with the fallback crop.
4. Run `npm run party`. Wait for the build to finish. Keep this terminal open. It prints the TV and phone URLs, then the room code and direct join link once Chrome connects.
5. Open **http://localhost:3000/tv.html** in one Chrome tab on the laptop. Move it to the TV, press **F** for fullscreen and to enable sound. **M** toggles mute. Leave the TV tab visible while playing.

## Play

1. Have each guest scan the QR code or open the printed **Phones** URL and enter the four letters on the TV. Use a different name on each phone. Choose a preset, take a selfie or skip. Up to 12 phones can join.
2. The first connected phone is the VIP. Tap **Start the show** there or press **G** on the laptop. Anyone joining mid-round watches until the next round.
3. Hold phones sideways. The stick moves as seen on TV. **Pull down to run toward the camera** in a race. Tap Jump or Dive, and hold Grab to carry. Release to drop.
4. At the podium, wait for the awards. Press **G** for the lobby and start again. Stop the server with **Ctrl+C** after the party.

For keyboard play, press **Space** to join, use **WASD**, **Space**, **Left Shift** and **E**. A second player joins with **Enter** and uses **arrows**, **Enter**, **Right Shift** and **Right Ctrl**. Press **G** to start.

## Quick recovery

| Symptom | Action |
|---|---|
| Phone lost Wi-Fi or locked | Return to the same browser tab, or reload it. The server holds the spot for five minutes. A new browser or private tab won't have the saved token. |
| QR code opens an unreachable address | Check the Wi-Fi and the laptop's LAN IP. Restart with `PUBLIC_URL=http://192.168.1.42:3000/ npm run party`, substituting the laptop's actual address. Have everyone rescan. |
| Round stuck | Press **N** to advance one phase, or **End** to end play and score the round. **Esc** returns to the lobby and abandons the show. Chrome may use the first Esc to leave fullscreen. |
| TV disconnected | Wait for automatic reconnection first. Reloading the same tab reclaims its room and players but resets the show and scores to the lobby. Press **F** again. |
| TV tab closed | Use the terminal's room code in `http://localhost:3000/tv.html?room=ABCD`. Close any older TV tab. This also resets the show. |
| TV stutters | Between shows, open `http://localhost:3000/tv.html?quality=low` in the same tab. Add `&stats=1` to inspect frame rate. |
| Server stopped | Restart `npm run party`, reload the TV and have everyone join the new room. Rooms and scores live in memory. |

## Rehearsal

Run `npm run typecheck`, then `npx tsx tools/e2e.ts --n 12`. This starts isolated test servers on ports 3020 and 5200 with mock portraits, drives the show with two mobile browsers and ten scripted phones, and saves screenshots in `tools/out/e2e-12/`. Use `--n 1` for a single phone or `--n 0` for keyboard only. On the TV laptop, check a full round with a real phone too, including sound, haptics where supported and Wi-Fi reachability.
