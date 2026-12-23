# Before the Scroll

A small, private Personal OS for doing one meaningful thing before your phone takes the day.

Choose one step, start it, record what actually happened, and use that to choose the next one.
The weekly aim is 4 of 7 days with a step finished before scrolling. Missed days are easy to recover from.
It runs on your own computer, with a quick phone screen and a more detailed desktop one.

## Run it

```
git clone https://github.com/eliasMohamadi/before-the-scroll.git
cd before-the-scroll
npm install        # first time only
npm start          # builds, then serves http://localhost:4310
```

Needs Node.js 22.9 or newer. Built and tested on Windows. Stop it with Ctrl+C. Settings are optional: copy `.env.example` to `.env`.

## Use it from your iPhone

The PC must be on, Personal OS running, and Tailscale connected on both devices.

1. In `.env`, set `PERSONAL_OS_HOSTS` to this PC's Tailscale name (no `https://`, no port), then restart.
2. Run `tailscale serve --bg --https=8443 http://127.0.0.1:4310`. Port 8443 avoids replacing anything you already serve on the main address.
3. Open `https://<that name>:8443` in Safari, then Share > Add to Home Screen. Open it once while connected so the offline copy is saved.

Undo step 2 with `tailscale serve --https=8443 off`. Don't use `tailscale funnel`: it would put the app on the public internet.

## How it fits together

```
iPhone --Tailscale--> 127.0.0.1:4310 --> app.ts (checks) --> store.ts (rules) --> SQLite
PC browser ---------------^
```

| File | Job |
| --- | --- |
| `src/shared/types.ts` | Every request's shape, used by both sides |
| `src/shared/day.ts` | Day boundary (4 a.m.), day status, weekly count |
| `src/server/db.ts` | Schema and migrations |
| `src/server/store.ts` | The rules, each in one transaction |
| `src/server/app.ts` | Routes and access checks |
| `src/client/useApp.ts` | Syncing, last synced copy, drafts |
| `src/client/Today.tsx` | What the main screen shows and when |
| `src/client/main.tsx` | Phone and PC layouts |

### One save, end to end

1. The form makes an id for the check-in and keeps the text in `localStorage`.
2. It sends both. The server checks them and inserts the row in a transaction.
3. If the answer is lost, the form says "Not saved yet". **Save again** sends the same id.
4. The server finds that id and answers success without adding a second row. `UNIQUE` on `check_ins.id` backs this up.

## Rules worth knowing

- Nothing rolls over or completes itself. A day with no check-in says "No record", not failed.
- Check-ins are only added. A correction is a new row, and the latest one counts.
- A plan can't be edited after it's started, so history stays honest.
- If two devices edit the same plan, the second is told instead of silently winning.

## Privacy

- Data is in `data/personal-os.db` on this PC. No AI, analytics, or outside service is used.
- Each browser also keeps the last synced copy and unsaved text, unencrypted, like any website's storage.
- There is no login. Anyone who can reach the app can use it: people at this PC and devices your Tailscale network allows.
- The database is not encrypted by the app. Use Windows device encryption.
- To erase everything, stop the app, delete `data/`, and clear the site's data in each browser.

## Backups

The app saves a copy in `data/backups` at start and every 6 hours, one file per day, keeping 14.
These are on the same disk, so copy one elsewhere now and then.

```
npm run backup
npm run restore -- data/backups/2026-01-31.db   # stop the app first; current data is kept too
```

## Checks

```
npm run check      # types, unit and API tests, then browser tests in Microsoft Edge
```

## Decisions

| Choice | Instead of | Revisit when |
| --- | --- | --- |
| Runs on this PC, SQLite | Hosted database | The PC being off costs you real check-ins |
| One app, two layouts | Two apps | The phone and PC need different data |
| Offline is view-only, failed saves become drafts | Automatic queue | You forget to save drafts |
| Tailscale is the lock | Login | Anyone else joins your network |
| No AI | Coach | There are two weeks of real history |

## License

[MIT](LICENSE)
