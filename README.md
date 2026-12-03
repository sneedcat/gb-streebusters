# Streetbusters

![Streetbusters logo: a municipal hose nozzle blasting across a wet street](streetbusters-logo.svg)

🚧 🦺 🚿 **PUBLIC WORKS DISPATCH** 💦 🏘️ 🧹　( •̀ᴗ•́ )و

🦺 You are a municipal street cleaner with a water hose 🚿, a tiny budget 🪙, and ten shifts until the neighborhood is rezoned 🗓️. Keep at least one property standing 🏠 to reach the final eviction 📋. Run score measures how much you saved, not whether you got to stay. 🥲 (╥﹏╥)

## Run locally

🧰 Requires Bun and a desktop browser with WebGL 2, keyboard ⌨️, and mouse 🖱️. (ง •̀ᴗ•́)ง

```sh
bun install
bun run dev
```

🌐 Open the URL Vite prints (usually `http://127.0.0.1:5173`). Pick **Start dispatch** 📋 for a roughly 20-minute run, or **Short shift** ⏱️ for the same ten-wave campaign with compressed timers and lighter spawn budgets. Append `?short=1` to launch a short shift directly. Scores are saved locally 💾 and kept separate by mode.

🗺️ The campaign moves from Croatia 🇭🇷 to Central Europe 🚧 to Canada 🇨🇦. Either length unlocks **Bonglandia** 🔓 once you survive wave ten and reach the eviction. Help at least five of the six residents 🤝 in that same run to earn a **Neighbors’ Commendation** 🏅. The unlock and your best commendation stay in this browser. (ﾉ◕ヮ◕)ﾉ\*:･ﾟ✧

```sh
bun run build         # type-check and emit dist/
bun run preview       # serve the production build locally
bun test              # deterministic game simulation tests
bun run format:check  # check formatting
```

## Agent checks

🧪 Run `bun run qa` after `bun install --frozen-lockfile`. It runs the deterministic unit tests ✅, checks formatting 📐, and builds the game 📦. It does not need a browser.

🔬 Run `bun run qa:browser` for those checks plus headless Chromium. It tests the production build with real keyboard and mouse input, including placement 🪴, movement 👟, the terminal 💬, spraying 💦, refilling 🚰, pausing ⏸️, and a Bonglandia ticket 🎫. A separate dev-server check advances the normal simulation at fixed steps ⏩ to test both campaign endings, clean restarts, and a reward and unlock that survive reload 🔄. No screenshot assertions or real-time campaign playthrough are needed. (⌐■_■)

🌐 The browser check uses an installed Chromium/Chrome. If none is available, run `bunx playwright-core install chromium` once, or point `CHROMIUM_PATH` at a compatible executable.

## Controls

- 👟 **WASD / arrows:** Move. 🎯 **Mouse:** Aim. ᕕ( ᐛ )ᕗ
- 🚿 **Hold LMB:** Spray, clean, and soak machines. 💥 **RMB:** High-pressure burst (19 L). ( •̀\_•́)ง💦
- 🌀 **Space:** Radial pulse (8 L, 5-second cooldown). ヽ(•̀ω•́ )ゝ
- 🚰 **Hold E at an active blue tap:** Refill. A weak trickle is still available when empty. 💧 (；´д｀)
- 🤝 **Press E near an interactable:** Ask the Clanker 🤖, collect a pickup 📦, pay for a repair during prep 🔧, or help a neighbor 🏡. For a neighbor request, follow the prompt to the tap or terminal, then report back.
- 🪴 **1–4, then click a tile during prep:** Place a planter, barricade 🚧, sprinkler ⛲, or field tap 🚰. During the upgrade report, **1–3** choose an upgrade ⬆️.
- ⏩ **Enter:** Skip prep or advance from the wave report. ⏸️ **Esc:** Pause or close the Clanker terminal. (￣o￣) zzZ

⛲ A sprinkler near the square buys time to refill. 🚚 District moves leave local buildings and deployables behind but carry your equipment 🧰, civic points 🏅, and structural pressure forward. ⚙️ Settings let you adjust volume 🔊 and aim sensitivity 🎯, reduce shake and flashes, and turn dialogue subtitles off without hiding policy warnings ⚠️.

## Bonglandia

🤖 Select **Bonglandia** from dispatch after unlocking it 🔓, or append `?bonglandia=1` to try it without unlocking the menu entry. It's a separate challenge: clock in as a defective council robot 🦾, then clear four drain tickets 🎫 before the 42-second shift expires ⏳. (⊙_◎)

🕹️ Move with **WASD / arrows**, stop beside a numbered drain 🔢, and **hold E** until the ticket clears ✅. Dodge the sprinklers ⛲ and the rival machine 🤖 when they telegraph an attack. 💦 ヽ(°〇°)ﾉ **Esc** opens the pause menu, where you can retry the shift 🔁 or return to dispatch 📋.

🎨 The game uses procedural art and synthesized audio 🔉. An original music loop 🎶 plays during shifts; the volume slider controls both music and effects. ♪(┌・。・)┌
