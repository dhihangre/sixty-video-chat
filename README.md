# Sixty

Random one-to-one video chat. Nobody can skip during the first 60 seconds, but anyone can report and leave at any time.

## Put it online

1. Create a GitHub repository and upload every file in this folder.
2. On render.com choose New > Blueprint and select the repository.
3. Open the https address Render gives you on two devices.

Any host that runs Node 18 or later works (`npm start`). Run **one instance only**: the waiting list lives in memory. Cameras only work over https (or on localhost).

## Run it on a computer

    node server.js

Open http://localhost:3000 in two windows. There is nothing to install.

## Settings (environment variables)

| Name | Default | What it does |
|---|---|---|
| `LOCK_SECONDS` | 60 | Minimum chat length. The page's wording says 60; edit `index.html` if you change this. |
| `ICE_SERVERS` | Google STUN | JSON list of STUN/TURN servers |
| `FORCE_RELAY` | off | `1` sends all video through TURN, hiding users' IP addresses from each other |
| `SECRET` | random | Signs friendships and feedback. `render.yaml` creates one for you. If it changes, everyone's friends and feedback stop working. |
| `TOTAL_START` | 0 | Starting number for "people have used Sixty", if you ever need to restore the real count |
| `BAN_REPORTS` | 3 | Different reporters within 24 hours that trigger a 24-hour ban |
| `TRUST_PROXY` | 0 | Number of proxies in front of the app. When set correctly, bans also cover IP addresses. A wrong value could ban the wrong people. |

TURN example (use your provider's values):

    ICE_SERVERS=[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.example.com:3478","username":"USER","credential":"PASS"}]

These credentials are sent to every visitor's browser, so set a usage limit with your provider.

## Before you open it to the public

- **Add a TURN server.** Without one, some people (often on mobile data) won't connect.
- **Add moderation.** Reports go to the server log and trigger automatic bans, but nobody reviews video. The age check is only a checkbox. Get automatic nudity detection, age checks, a contact address for urgent reports, and legal advice for the countries you serve.
- **Add terms and a privacy policy.**
- Bans and reports are held in memory and reset when the server restarts. Clearing cookies avoids a ban unless `TRUST_PROXY` is set.

## Filters and games

- `filters.js` draws the filters on each person's own device. `face.json` is the LBP frontal-face model from the OpenCV project (https://opencv.org/license), converted to JSON. It keeps its own open-source license.
- `games.js` holds the rules for the five games. Add new "This or that" pairs to the `THIS` list.

## Friends and feedback

There are no accounts. Friends and feedback are saved in each person's own browser and signed by the server so they can't be faked. Clearing browser data, or switching device, loses them. A call needs both people to still have each other as friends and to have the site open. Feedback uses fixed, friendly tags only, so it can't be used to insult anyone; bad behaviour goes through Report.

## Copyright

© 2026 CryptoZeinab. All rights reserved. See `LICENSE`.
