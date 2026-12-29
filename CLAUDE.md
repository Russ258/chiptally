# ChipTally

A React Native/Expo + Firebase app for tracking a live, in-person poker game played with real physical chips and cards — seats, turn order, betting, buy-ins/rebuys, side pots, and an end-of-night cash settlement. It never deals cards or evaluates hands; it's pure bookkeeping.

**This is real-money-adjacent.** A wrong number on the Settlement screen means someone actually gets shortchanged in cash. Treat `lib/pokerLogic.js` and `lib/firestoreTransactions.js` with that seriousness — they're the pot/turn-order math.

## Before touching money math

- Run `npm test` after any change to `lib/pokerLogic.js`, `lib/firestoreTransactions.js`, or `lib/sessionStats.js`. No exceptions.
- If you fix a money-math bug, add a regression test for it in `lib/pokerLogic.test.js`, following the existing style — each regression test has a comment explaining the real-world scenario it locks in. Two real bugs (a side-pot over-splitting bug, a rebuy-mid-hand pot-corruption bug) were only caught via actual family playtesting, not code review — don't assume an edge case is unreachable just because it hasn't happened yet.
- `lib/pokerLogic.js` is pure and framework-free on purpose (no Firestore/UI imports) — keep it that way so it stays testable in isolation.

## Design conventions

- Dark theme by default, defined in `theme/colors.js` (`LightTheme`/`DarkTheme`) — every color lives there as a named token (`accent`, `badgeBB`, etc.), never hardcode a hex value in a component.
- `Playfair Display` serif for headings/names/buttons, `ui-monospace` for every numeric value (chips, bets, stacks).
- No emoji anywhere in the UI — text badges instead (`LEAD`, `RANK`, `BB`/`SB`/`D`), matching `components/Seat.js`.
- 44pt+ minimum touch targets on the game screen — it gets used one-handed with the phone flat on a table mid-hand.
- Host-configurable, currency-agnostic settings over hardcoded assumptions: chip denominations and table seat count are both host-set on Create Game, not fixed constants.

## Known build gotchas (not in git — see why below)

Two environment-specific bugs were patched directly in generated/vendor files, not in the repo, so they won't show up in `git status` and will resurface on a clean clone or after deleting `node_modules`/`ios/`:

1. **CocoaPods needs a UTF-8 locale.** This machine's shell defaults to `LANG=C`, which crashes CocoaPods' Ruby with `Encoding::CompatibilityError`. Fix: `export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` before any `pod install` / `expo run:ios`.
2. **Keep spaces out of the project path.** The project lives at `~/Projects/apps/chiptally`. A space anywhere in the path breaks script phases in two Expo podspecs (`expo-constants`, `expo-updates`) and in React Native's generated "Bundle React Native code and images" build phase, which word-split on it. If `expo run:ios` fails with `No such file or directory` and a path cut off at a space, that's this bug: build from a path without spaces, or use `npm run ios`, which builds in a space-free temporary copy.

## Table design

- **"Midnight room" table** — `components/TableSurface.js` draws the felt-table background (gradient felt, bevelled rail) in an indigo/gunmetal palette, and `components/TableBoard.js` places the seats on it. Its colors are the `felt*`, `rail*`, and `table*` tokens in `theme/colors.js`.

## Trust model

Live gameplay is client-side: any seated player can run game-state transactions, and `firestore.rules` allows any member to write most game fields (not just the host) until the session is complete. This is deliberate: it's built for friends/family who already trust each other with real chips, not strangers. Don't "fix" gameplay into a server-authoritative model unless explicitly asked.

Everything runs on Firebase's free plan, so the app must not depend on Cloud Functions. Saved results, the host's settled checklist (`setPaymentMark`) and account deletion (`lib/deleteAccount.js`) run on the client under `firestore.rules`. `functions/` is kept but not deployed, except that the app imports the settlement math from `functions/settlement.cjs`. Invitations and groups need it, so `INVITATIONS_ENABLED` in `lib/features.js` hides them. Only the host can complete a session, and only between hands with an empty pot.

ChipTally never holds, sends or processes money. Don't add payment links, prizes, purchases or a cut of the pot: app stores could treat it as a gambling app. Prefer bookkeeping words ("settled", not "paid").

## Subagents

`.claude/agents/` has four project-scoped subagents already configured: `ui-builder` (Sonnet), `backend-firestore` (Sonnet), `test-verifier` (Sonnet), `build-config-chore` (Haiku). Each has a `description` written for auto-matching — you don't need to invoke them by name for routine work in their lane.
