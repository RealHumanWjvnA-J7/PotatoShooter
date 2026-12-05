# Firebase setup (online play)

Online play uses Firebase Authentication (email and password) and the Realtime Database, both on the free Spark plan. The project's public config is in `src/net/firebase.js`. To use your own Firebase project, replace `FIREBASE_CONFIG` there.

Do these steps once.

## 1. Enable email/password sign-in

1. Open the [Firebase console](https://console.firebase.google.com) and choose your project.
2. Go to **Build → Authentication** and click **Get started** if you haven't yet.
3. Under **Sign-in method**, turn on **Email/Password** and save.

## 2. Publish the database rules

1. Go to **Build → Realtime Database → Rules**.
2. Replace everything with the contents of [`database.rules.json`](../database.rules.json) from this repository.
3. Click **Publish**.

**Republish whenever this file changes.** The overhauled client writes slightly different data than the old one, so the old rules will reject some of it. It needs an index on `events/$room/t` and allows the new player fields.

What the rules enforce, on Google's servers rather than in the browser:

- **Players** can write only their own `players/$room/$uid` node. Every field is type-checked and range-checked: hp 0–250, name 1–24 characters, non-negative kills, deaths and score, and no unknown fields.
- **Events** must carry the sender's own uid in `from`. A death event can only report yourself as the victim, and a hit can't target yourself. Damage is capped at 300 per event. Events can be created but not edited. They can be deleted by their sender, or by anyone once they're more than 15 s old (the janitor).
- **Banned** accounts can't write player data, events or match state.
- **`banned`** is writable only by accounts listed under `admins`.
- **`admins`** is read-only for everyone, admins included. It can only be edited in the Firebase console, so no code path in the game can grant admin.
- **`matchState`** is shared room state that any signed-in player advances through transactions. Votes can only be cast under your own uid.
- **`serverMeta/lastReset`** may only move forward in time.

What the rules **cannot** do is verify that a shot really hit. Hit detection runs in the shooter's browser, so a modified client can still claim hits that didn't happen. The rules only stop absurd values. Real server-side hit validation would need a game server or Cloud Functions on a paid plan.

## 3. Create your account

Open the game, choose **Sign up** and enter an email and password. The email doesn't have to be a real inbox. Don't reuse an important password.

## 4. Make yourself admin

1. In the Firebase console, go to **Authentication → Users** and copy your **User UID**.
2. Go to **Realtime Database → Data**, add a child `admins` at the root, and under it add your UID with the **boolean** value `true` (not the string `"true"`).
3. Log in again. Admin status is checked at login.

Admins get:
- noclip (`[`) and freecam (`]`)
- debug tracer and hitbox toggles in Settings
- a **Ban** button next to players in the Tab scoreboard

## Banning

Press Tab in game and click **Ban** next to the player. A banned player is kicked from their current match straight away, can't log in again, and the database rules reject any further writes from them. You can also ban by hand: add `banned/<uid>: true` in the Data tab. Delete that entry to unban.

## Rooms

There are five rooms, "Server 1" to "Server 5". They're listed in `ROOMS` in `src/config/game.js`. Each room is a separate match with its own players, events and match state.

## Round rotation

`matchState/$room` drives the round lifecycle: playing, a 10 s summary, a 15 s mode vote, a 15 s map vote, then playing again. There's no server and no Cloud Function. Every connected client checks once a second whether the current phase is over and tries to advance it in a transaction. Only one attempt wins, and everyone sees the result. Round setup (team split, patient zero) is computed inside the same transaction, so all clients agree on it.

## Scheduled reset (every 8 hours)

Every 8 hours since the last reset, everyone in every room is kicked back to the menu for a clean reconnect. Like the round rotation, this is driven by clients through a transaction on `serverMeta/lastReset`. The very first time the timestamp is written counts as initialisation, not a reset.

Limitations:
- The interval rolls from the last reset. It doesn't land on fixed clock times.
- The reset only fires while someone is connected. If every room is empty, an overdue reset happens as soon as someone joins, which is harmless.
