# DenaPaona

A bill splitter for daily office food orders, deployed on Netlify. Each person pays for what they ordered, and discounts, fees and refunds are shared in proportion. Receipt photos are read by the Gemini API. See README.md for setup and the user-facing behaviour.

## Move to Firebase (in progress)

The app is moving from Netlify to Firebase project `denapaona-app-0` on the free Spark plan, so there are no Cloud Functions and no server code. Until the new page is finished, everything below still describes the live Netlify version, so keep it working.

- `web/`: the new page, plain ES modules with no build step. `app.js` draws the page, `data.js` holds every Firestore read and write, `split.js` the calculation and form checks, `scan.js` the photo reading, and `firebase.js` the connection. Firebase comes from Google's CDN, with the version in each URL.
- `npm run dev`: runs `web/` at http://localhost:5050 with pretend people and a throwaway local database. Needs the Firebase CLI and Java. Ashesh is the site admin there. Photo reading uses the key in `.env`.
- `data.js`, `split.js` and `scan.js` take Firebase as arguments or don't use it, so Node can test them. Keep it that way.
- Photo reading on the live site goes through Firebase AI Logic, which holds the Gemini key on Google's side. App Check (reCAPTCHA Enterprise, `recaptchaSiteKey` in `web/firebase-config.js`) guards it.
- `firestore.rules`: all permissions, with the data layout described at the top. The page only hides buttons.
- `firestore.indexes.json`: lets a person find their own teams with a collection group query on `access.uid`.
- `web/firebase-config.js`: the public project config. Not a secret.
- `tests/rules/`: rules tests, which also run the page's own `data.js` against the rules. They need Java and `npm install` in that folder. Run `npm test` there after every change to the rules.
- Orders store member ids, not names. `transfers` and `paid` are maps with the same `from_to` keys. A debt counts as paid only when `paid[key].amount` equals `transfers[key].amount`.
- The page must recalculate transfers with `compute()` when it shows an order, because rules can't check the arithmetic.
- Either the person who owes or the person owed can mark a payment. Methods: bKash (default), Cash, Bank, or none.
- Three ways into a team: the invite link (joins right away, and any member can share it), asking to join from the team list (a team admin accepts), or requesting a new team (the site admin approves). `directory/{teamId}` holds only the team's name, because any signed-in person can read it.
- Each team has one `owner` (whoever it was created for; teams without the field count `admins[0]`). Admins can add admins, remove ordinary members and step down. Only the owner can remove an admin or hand over the team, and the owner can't leave before doing so. People are managed in the profile under the expanded team, not on the team page.
- Archived teams: people in them can read only `teams/{t}` itself, so the profile can say it's archived. A team admin can ask for it back (`askBack`), and only the site admin can unarchive. The page follows each of my teams' documents in `state.docs`.
- Deleting a team (site admin only) sets `deleting`, which can't be taken back, then removes everything inside and the team itself. `deletedTeams/{t}` keeps the name and date. The site admin can read a team's contents only while `deleting` is set, because the page must list what it removes.
- All photos of an order go to one model in one request. The next model gets all of them when one fails, takes over 45 seconds or finds no items.
- Each answer is checked: items - discount + fees must equal the printed total. If it does, that answer is used at once. If not, or there is no total, or a photo was `unreadable`, another model reads the photos and the prices are compared. Prices that differ are marked in the form.
- The order keeps `scan: {model, photos, failed, check, by}`, shown by `scanNote()` in the history and the text download. The rules stop it from changing after the order is made. Orders from before the check have no `check`.
- If the first model hasn't answered after 20 seconds, the second starts beside it and whichever proves itself first is used.
- Orders hold `votes: {uid: 1 or -1}` and `notes: {uid: {text, at}}`, one of each per person, keyed by Google account id so a claimed name keeps them. A vote is final. The rules let each person write only their own, and editing an order can't touch them.
- The expanded team in the profile has the text download and the member list with how often each person voted up and down, which everyone in the team can see. Admins also get the buttons to manage people there.
- Best restaurants and Food trends are pages of their own (`#best`, `#food`), opened from the sidebar and drawn by `teamPage()`. They show the open team, and picking another team there opens it. An order being typed is kept in `ui.forms` while another team is open.
- Best restaurants comes from `bestPlaces()` over the loaded orders: places with votes, most upvotes first, 10 at most.
- Food trends comes from `foodTrends()` over the loaded orders. Each item row is one portion, and everyone sharing it counts as having it once. Names match when they have the same words in any order, ignoring capitals and punctuation. Unnamed items ("Item") are skipped. Team admins can merge different names: `foodNames: {key: {from, into}}` on the team, where `key` is `foodKey(from)`. Orders are never changed by a merge.
- Rising foods (`risingFoods()`) always compares the last 30 days with the 30 before, whatever time is picked. A food needs 3 portions and at least 2 more than before.
- Light and dark: `data-theme` on `<html>`, set by a small script in `index.html` before the page is drawn and switched by the icon in the sidebar. The choice stays on the device in localStorage (`denapaona-theme`). Until someone chooses, it follows the device.
- The monthly summary (profile) comes from `spending()`, worked out on the device for the signed-in person across their open teams. It is never saved. Teammates can still see each order's costs in the team's history.
- Navigation is a sidebar (`<dialog id="menu">`) that is closed by default. Pages are `state.view`: `home` (the open team), `best`, `food`, `profile`, `find`, `new` and `site`, kept in the address as `#profile` and so on, so the browser's back button works. Orders and history appear only on the team page.
- The first sign-in asks only for a nickname. The bKash number is set later in the profile.
- A site admin is a `siteAdmins/{uid}` document added by hand in the Firebase console.
- Photo reading model order: `gemini-4-hydrogen`, `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`.

## Layout

- `public/index.html`: page shell and all CSS. Light and dark themes come from the tokens in `:root`.
- `public/app.js`: the whole client, plain JavaScript with no build step and no framework. It renders with a small `h(tag, attrs, ...children)` helper and one `state` object. Each section has a `renderX()` function, and `renderAll()` redraws everything.
- `netlify/functions/api.mjs`: the whole server, a single Netlify Function routed at `/api/*`.
- `tests/`: Node tests that need no npm install, no network and no Netlify account.
- `scripts/check-gemini.mjs`: checks the key in `.env` against each planned Gemini model, using any photos in the git-ignored `receipts/`.
- `claude-artifact-version/index.html`: the separate, older version that runs as a Claude artifact page on claude.ai. It shares no data with the Netlify site. Leave it alone unless asked.

## Commands

- Run tests: `node tests/run.mjs` (or `npm test`). Run them after every change to `api.mjs` or `app.js`.
- Local server: `npm install`, then `npx netlify-cli dev`. Environment variables go in a local `.env` file, which is git-ignored.
- Deploy: the live site is updated by dragging the whole project folder onto the site's Deploys page in Netlify. `npx netlify-cli deploy --prod` also works.

## The split (keep it identical on client and server)

`compute()` exists in both `app.js` (live preview) and `api.mjs` (what gets saved). Change both together.

1. Final bill = total paid minus refund.
2. A shared item's price is divided equally among the people tapped on it.
3. Each person's cost = their share of menu prices ÷ all menu prices × final bill, rounded down. The leftover taka go to the largest fractions, so the costs add up to the final bill exactly.
4. Balances (paid minus cost minus refund received) are settled greedily, largest debtor to largest creditor, which keeps the number of transfers small.

Check against the 16 Nov order in `tests/scan.test.mjs`: final bill Tk 1,206, with Nawaz 272, Shafin 238, Ahsan 150 and Ashesh 67, all paying Shamms.

## Data (Netlify Blobs, store `food-split`, strong consistency)

The app was renamed from Office Food Split to DenaPaona. The store and localStorage keys keep the `food-split` name, because renaming them would lose the data and sign everyone out.

- `users`: `[{id, ver, keyHash}]`. One per person, shared across teams. Changing `ver` signs that user out everywhere. `keyHash` is the HMAC of their personal sign-in link.
- `teams`: `[{id, name, invite, members:[{id, userId, name, admin}]}]`. A member with an empty `userId` was added by name and hasn't joined yet.
- `site`: `{adminUserId, createLinks:[{code, createdAt}], fails, lockUntil}`.
- `orders-<teamId>`: that team's orders. Orders store member names, not ids.
- `scan-counts`: per-user receipt reads for the current UTC day.
- `people`, `team`, `orders`: the old single-team layout. `loadAll()` moves them into the layout above the first time it runs. Keep that migration working.

Every write reloads and saves a whole document, so two saves in the same second can overwrite each other. That is a known, accepted limit.

## Auth and roles

- A session token is `base64url(JSON {id, v, exp}) + "." + HMAC`, keyed with `SESSION_SECRET`. The client keeps it in localStorage under `food-split-token`, and the selected team under `food-split-team`.
- Site admin: signs in with the `ADMIN_PIN` env value. Makes single-use create-team links, sees every team's name and members (never their orders unless they are a member), deletes teams, and makes sign-in links for anyone.
- Team admin: whoever used the create-team link, plus anyone promoted. Resets the invite link, adds names, removes members, and promotes others.
- Member: sees their team's debts and history, adds orders, reads photos, shares the invite link, and can leave.
- The invite link lets anyone join, or sign back in as an existing non-admin member by tapping their name. Team admins can't be picked there. They use their personal sign-in link instead.
- Only the person owed the money can mark a payment paid. Only the order's creator or a team admin can edit or delete an order. The last team admin can't leave.
- The server enforces every rule. The client only hides controls, so never rely on the client for permissions.

## Receipt reading

- `POST /api/scan` with `{mime, data, try}`. `try` selects the model: `GEMINI_MODEL` first, then `GEMINI_FALLBACK_MODELS` in order, five at most.
- Each attempt is a separate request, aborted after `SCAN_TIMEOUT_MS` (default 8000) to stay inside Netlify's function time limit. The page retries with the next model when the response has `retry` and `more` set.
- Only the first attempt for a photo counts toward the 30-a-day limit.
- The request asks for JSON and minimal thinking, then falls back to simpler settings when a model rejects them with a 400.
- Quantity lines such as "2x Tk 340" are split into one row per portion on the client.

## Environment variables

`GEMINI_API_KEY`, `SESSION_SECRET` (never change it once live), `ADMIN_PIN`, and the optional `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` and `SCAN_TIMEOUT_MS`. Never commit their values.

## Conventions

- Plain ES modules and Node built-ins only. The server's one dependency is `@netlify/blobs`.
- Server errors are `throw new HttpError(status, message)`. The message is shown to people as is, so write it as a plain sentence that says what to do.
- Money is whole taka, as integers. Dates are `YYYY-MM-DD` strings.
- Set user-provided text with `textContent` (the `text` attribute in `h()`), never `innerHTML`.
