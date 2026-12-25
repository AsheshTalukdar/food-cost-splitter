# DenaPaona

Split food bills in a group: read a receipt from a photo and see who owes whom.

**Open it: https://denapaona-app-0.web.app/**

Nobody needs a Claude account, a password or a PIN. One site holds several teams. People join a team from its invite link.

> **Now on Firebase.** The live version uses Google sign-in, and its code is in `web/`. To try it on your computer, run `npm run dev` and open http://localhost:5050. Everything below describes the earlier version, which runs on Netlify with Gemini.

## What is in this folder

| Path | What it does |
|---|---|
| `public/index.html`, `public/app.js` | The page everyone opens |
| `tests/` | Automated tests for the server rules, receipt reading and the page |
| `CLAUDE.md` | Notes for Claude Code about how the project works |
| `claude-artifact-version/` | The older version that runs as a Claude page. Separate from this site |
| `netlify/functions/api.mjs` | The server: teams, sign-in, saved orders, Mark paid rules, receipt reading |
| `netlify.toml` | Tells Netlify where the page and the function are |
| `package.json` | Lists the one dependency (`@netlify/blobs`, Netlify's built-in storage) |

There is no separate database or login service to set up. Teams, people and orders are stored in Netlify Blobs, which belongs to the site.

## Who can do what

There are three roles. Everyone signs in the same way, and the role decides what they see.

- **Site admin (you):** signs in with the `ADMIN_PIN` value from Netlify. Makes create-team links, sees every team's name and members, deletes teams, makes a sign-in link for anyone, and tests the Gemini key. The site admin does not see a team's orders unless they are a member of it, and can be in several teams, one, or none.
- **Team admin:** the person who created the team from a create-team link, plus anyone they promote. Resets the team's invite link, adds names, removes members, makes other team admins, and makes sign-in links for members.
- **Member:** sees the team's open debts and history, adds orders, reads receipt photos, shares the team's invite link, and can leave the team.

Rules inside a team:

- **Edit or delete an order:** the person who added it, or a team admin.
- **Mark a payment as paid:** only the person who is owed the money. Admins cannot do this for them.
- **Privacy between teams:** a team's members, orders and amounts are invisible to other teams. Only the site admin sees the member lists of all teams.

The server enforces these rules, so they hold even if someone edits the page in their browser.

## Setup

You need a computer for this part. It takes about 20 minutes.

### 1. Get a Gemini API key

1. Go to Google AI Studio (https://aistudio.google.com) and sign in with a Google account.
2. Create an API key and copy it. Keep it private.
3. In AI Studio, look at the rate limits for your project and note the code of a Flash model that shows a free limit, for example `gemini-3.6-flash`. If the default in this project is not free for you, you will set a different one in step 4.

Receipt photos sent on the free tier may be used by Google to improve its products.

### 2. Put the project on GitHub

1. Unzip this project.
2. Create a new private repository on GitHub.
3. Upload everything in the folder, keeping the folder structure (`public/`, `netlify/functions/`, and the files at the top level).

### 3. Create the Netlify site

1. Sign up at https://www.netlify.com and choose to add a new project by importing from GitHub.
2. Pick the repository. Leave the build command empty. The publish directory is `public` (Netlify reads this from `netlify.toml`).
3. Deploy. The first deploy will work, but sign-in will show an error until step 4 is done.

Drag and drop also works: drag the whole project folder onto the site's Deploys page, and do the same again for every update.

Without GitHub: install Node.js, open a terminal in the project folder, run `npm install`, then `npx netlify-cli deploy --prod` and follow the prompts.

### 4. Add the environment variables

In the Netlify site's settings, open Environment variables and add these. Make sure each one is available to Functions.

| Name | Value |
|---|---|
| `GEMINI_API_KEY` | The key from step 1 |
| `SESSION_SECRET` | A long random string, 32 characters or more. Never share it. |
| `ADMIN_PIN` | A setup code you choose. It is the site admin's sign-in, so keep it private. |
| `GEMINI_MODEL` | Optional. The first model to try. A Flash-Lite model such as `gemini-flash-lite-latest` is fastest. Default: `gemini-3.6-flash` |
| `GEMINI_FALLBACK_MODELS` | Optional. Models to try next, comma separated, when the first is slow or busy. Default: `gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-2.5-flash-lite` |
| `SCAN_TIMEOUT_MS` | Optional. How long to wait for one model before moving to the next, in milliseconds. Default: `8000` |

Then trigger a new deploy so the function picks them up.

### 5. Become the site admin

1. Open the site link.
2. Under **Site admin sign in**, enter the `ADMIN_PIN` value. The **Site admin** section appears at the bottom of the page.

### 6. Create a team

1. In **Site admin**, tap **New create-team link**.
2. Open the link yourself to run the team, or send it to the person who should. Whoever uses it first names the team, enters their own name, and becomes its team admin. Each link works once.

### 7. Invite people to the team

1. Open **Team** on the page, copy the **Invite link** and post it in that team's group chat. Every member of the team can see and share this link.
2. Each person opens it, types their name and taps **Join**. Their device stays signed in.
3. Someone already in another team on the same device keeps one account and gets a team switcher at the top of the page.

### 8. Choose the site link

In the Netlify site settings you can change the site name. The link becomes `your-name.netlify.app`. You can also attach your own domain there.

### Updating from the single-team version

Deploy this version over the old one. Your existing team, its members, its orders and its invite link are carried over as the first team, and everyone stays signed in. Then do step 5 on your own device, while signed in, so your existing account becomes the site admin.

## How sign-in works without PINs

- **Joining a team:** anyone who opens the team's invite link can join by typing a new name.
- **Signing back in (members):** open the team's invite link again and tap your name. No approval is needed.
- **Signing back in (team admins):** use your personal sign-in link. Team admins cannot be picked from the invite link. If you lost your link, another team admin or the site admin can make you a new one.
- **Signing back in (site admin):** enter the `ADMIN_PIN` value under **Site admin sign in**. If that leaves you outside your team, tap **This is me** next to your name in the Site admin section.
- **A second device:** tap **Use on another device** for a personal sign-in link. One link covers all your teams.
- **Signing out:** the page first shows your sign-in link and asks you to confirm.
- **Leaving a team:** tap **Leave team**, then tap again to confirm. Your name stays on past orders. The only team admin must make someone else a team admin first.
- **Someone who hasn't joined yet:** a team admin can add their name so they can be put on orders. They join later by tapping that name on the invite link.
- **Turning a link off:** making a new invite link or sign-in link turns the old one off. Removing a person from a team ends their access to it.

Anyone holding a team's invite link can sign in as any non-admin member of that team, including marking money owed to that member as paid. Keep each link inside its team, and make a new one if it leaks.

## Test it

Automated tests run on any computer with Node.js, with no install and no Netlify account: `node tests/run.mjs`.

Then check the live site by hand:

1. Add an order by hand and check the split.
2. Add an order from a receipt screenshot and check the items, prices and amount paid.
3. On the device of the person who paid, mark a payment as paid.
4. On someone else's device, confirm there is no Mark paid button on that payment.

## Limits built in

- Each person can read 30 receipt photos a day. Retries with fallback models for the same photo do not count extra.
- A device stays signed in for 180 days.
- A team holds up to 60 people, and a site holds up to 50 teams.
- Up to 20 unused create-team links can exist at once.
- Each team's history holds up to 2,000 orders.

## If something goes wrong

| Message | Fix |
|---|---|
| `SESSION_SECRET is not set` / `ADMIN_PIN is not set` / `GEMINI_API_KEY is not set` | Add the variable in Netlify, check it is available to Functions, redeploy |
| `Gemini does not know the model` | Set `GEMINI_MODEL` to a model code shown in Google AI Studio, redeploy |
| `Gemini rejected the API key` | Check `GEMINI_API_KEY` |
| `Gemini's free limit was reached` | Wait, or type the items in by hand |
| `None of the models read the photo in time` | Try again. If it happens often, put a faster model first in `GEMINI_MODEL`, and use **Test photo reading (Gemini)** in the Site admin section to check speeds |
| The page says it couldn't load its data | Open the function logs in Netlify to see the error |

## Good to know

- Someone who opens the plain site link without an invite sees no team names, people or orders.
- Anyone who gets a team's invite link can join that team, see its orders, and sign in as any of its non-admin members. If it leaks, make a new one and remove anyone you don't know.
- Deleting a team in the Site admin section deletes its orders for good.
- 5 wrong setup codes lock site admin sign-in for 15 minutes.
- If two people save at the same second, one change can be lost. Reload and redo it.
- Avoid changing `SESSION_SECRET` after setup. Every sign-in depends on it, so changing it signs everyone out and turns off all personal sign-in links. Invite links and the setup code would still work.
- There is no automatic backup. Deleting the Netlify site deletes the history.
