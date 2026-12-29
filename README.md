# ChipTally

Bookkeeping for in-person poker with physical cards and chips. The host declares winners; the app tracks seats, bets, side pots, buy-ins and settlement. Trusted table members run client-side transactions.

## Try the before-and-after demo

Use Node 20.19+ and a Git checkout with history back to `5d5391d`. From the repo root, run

```sh
npm ci
npm run demo
```

Open the local URL printed after the web build. Try **Call 10** on one side, switch to **Settlement** to mark a payment paid, or choose **Reset demo** to start over. On a phone-sized window, use **Before** and **After** to switch views.

The demo compares the original screens from Git with your working tree. It uses Git and `tar` to build in a temporary directory under `.expo` and serves only on loopback. Each side has its own in-memory sample game. No Firebase configuration, emulators or accounts are needed. Invitations and multiplayer are disabled. Press Ctrl+C to stop.

## Development

Use Node 20 or newer, then `npm ci`. Copy `.env.example` to `.env`, supply the Firebase app configuration, and enable anonymous authentication in the Firebase project. Start with `npm start` or `npm run web`.

Gameplay uses **whole chips**. The host can optionally set the cash price of a buy-in, which converts final player balances to whole cents at settlement. The app tracks payments without moving money.

## Checks

- `npm test -- --runInBand`: pure logic and optimistic transaction regressions.
- `npm run test:emulator`: real SDK checks against the disposable `demo-chiptally` project. Requires Firebase CLI and Java 21+. Covers joining, private reads, guest seats, member actions, rebuys, completed results, friendships and avatar permissions. It never connects to the live project.
- `npx expo export --platform web --platform ios`: JavaScript/Hermes bundle checks. This does not replace a device test or signed native build.

A local browser test can use the emulators with these environment settings:

```
EXPO_PUBLIC_FIREBASE_API_KEY=demo-key
EXPO_PUBLIC_FIREBASE_PROJECT_ID=demo-chiptally
EXPO_PUBLIC_FIREBASE_APP_ID=demo-app
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-chiptally.appspot.com
EXPO_PUBLIC_USE_EMULATORS=true
EXPO_PUBLIC_EMULATOR_HOST=127.0.0.1
```

Only project IDs beginning with `demo-` can enable the emulator switch. For a physical device, set the emulator host to the development machine's reachable address.

## Native builds

`npm run ios` builds a fresh source copy in a temporary path without spaces and sets a UTF-8 locale. This avoids the project's documented CocoaPods locale and generated script quoting failures without editing vendor files. It prints the temporary workspace location for inspection; remove that workspace when no longer needed. The original source, installed dependencies and existing native project remain intact.

Orientation and the `chiptally://join/CODE` scheme are configured in `app.json`. Native configuration changes require rebuilding the native app; an over-the-air JavaScript update is insufficient.

## Backend rollout

The bug-fix release adds `publicProfiles/{uid}` for name/photo/account status and `friendCodes/{code}` for atomic code reservations. `users/{uid}` keeps lifetime totals private to the owner and accepted friends. Game point lookups remain available for joining; game listing and table details are private to members.

Existing users mirror public profiles on sign-in. Existing friend codes are reserved when their owner opens Friends; if a legacy duplicate already exists, one owner receives a new code. Until an owner runs the new client and opens Friends, their old code may not resolve through the new registry. This migration changes reads used by older clients, so deploy the client and rules together as a coordinated release, after review. Existing older clients must be updated; do not release the new code while keeping the old rules.

`firebase.json` includes Firestore and avatar Storage rules. Review and deploy both together when publishing the backend update. No backend is deployed by the app's test or build commands.

Session results are derived from the completed game’s stored player balances. A legacy result saved prematurely is repaired by its difference when that player opens Settlement again. Anonymous identities preserve their UID when upgraded to an account. Switching to a different existing account resets navigation and does not merge the anonymous UID's records.

## Before release

Verify actual iPhone/iPad orientation, Android back-button dismissal, small-screen layouts, and two-device gameplay with a real staging project. The local emulator checks prove the tested rules and SDK flows, not real-device networking or App Store readiness. Password reset and account deletion are implemented in the current launch pass; their real-device and staging checks remain required.

## Sessions and table controls

Home offers Resume game for known open tables, and Past sessions links to final results, settlement and hand history. Session references are stored privately under `users/{uid}/sessionLinks/{gameCode}`, with a local fallback cache tied to the same identity. Existing saved results are included; older games without a saved result or link appear after being reopened by code. Leaving the table for Home keeps the seat and chips; leaving the seat remains a separate confirmed action.

The table menu groups history, appearance/orientation, rebuys, undo, break and end-session controls. Tap a host-managed guest seat for its chip controls. A separate raise builder previews the contribution and remaining stack before confirmation. Landscape phones show two to nine fixed seats around a textured indigo felt table, with circular profiles, stack amounts, separate on-felt bets and a compact action dock. Portrait keeps a readable roster; unusually short or narrow viewports can scroll the board rather than hide seats or shrink touch targets. Deploy the additional owner-only session-link rules with the updated client.

## Free initial launch

Hosting and joining are free, including for anonymous players. Create game opens table setup directly; no purchase, hosting entitlement, permanent account, or purchase backend is required. Accounts remain optional for gameplay and are required for social features.

The earlier purchase modules are retained as inactive development work. The app does not mount their provider, expose their screen, or call purchase verification when creating games. Only the free-launch functions are exported; purchasing functions are not enabled. Do not configure store products or deploy purchasing for this launch. See [the deferred hosting setup guide](docs/HOSTING_PURCHASES.md) only if monetization is approved again later.

## Launch features

Automatic all-player results, password-confirmed account deletion, poker groups, private invitations, optional phone alerts, progress charts, friend trend filters and a shared host-managed paid checklist are implemented locally. These features require the launch backend and coordinated rules release; push alerts additionally need platform credentials and a fresh native build. See [the release setup guide](docs/FREE_LAUNCH_FEATURES.md) and [phone test checklist](docs/PHONE_TEST_CHECKLIST.md). No changes are published by testing.
