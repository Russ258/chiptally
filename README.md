# ChipTally

Bookkeeping for in-person poker with physical cards and chips. The host declares winners; the app tracks seats, bets, side pots, buy-ins and settlement. Trusted table members run client-side transactions.

## Development

Use Node 20 or newer, then `npm ci`. Copy `.env.example` to `.env`, supply the Firebase app configuration, and enable anonymous authentication in the Firebase project. Start with `npm start` or `npm run web`.

All amounts are **whole chip units**. Inputs reject fractions and malformed numbers instead of silently rounding them. Choose a consistent chip-to-currency convention for the table; decimal currency support is a separate future change.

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

Verify actual iPhone/iPad orientation, Android back-button dismissal, small-screen layouts, and two-device gameplay with a real staging project. The local emulator checks prove the tested rules and SDK flows, not real-device networking or App Store readiness. New features such as Resume Game, Past Sessions, password reset, account deletion and the Midnight room redesign are outside this bug-fix pass.
