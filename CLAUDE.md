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
2. **The project path has a space in it** (`Claude Code`), which breaks `bash -c "$PATH"`-style script phases in two Expo podspecs (`expo-constants`, `expo-updates`) and in React Native's own generated "Bundle React Native code and images" build phase — they double-parse the path and it word-splits on the space. If `expo run:ios` fails with `No such file or directory: /Users/240553/Desktop/Claude`, that's this bug — the fix is quoting the interpolated path at each call site (already done once; will need reapplying if `ios/` gets regenerated from scratch).

## Pending/approved-but-not-yet-built

- **"Midnight room" table redesign** — a felt-table background (real depth via gradient/rail bevel instead of a flat oval outline) in an indigo/gunmetal palette was designed and approved via mockup, but not yet implemented in the real code.

## Trust model

Any seated player can run game-state transactions client-side — no server-authoritative backend, `firestore.rules` allows any member to write most game fields (not just the host). This is deliberate: it's built for friends/family who already trust each other with real chips, not strangers. Don't "fix" this into a server-authoritative model unless explicitly asked.

## Subagents

`.claude/agents/` has four project-scoped subagents already configured: `ui-builder` (Sonnet), `backend-firestore` (Sonnet), `test-verifier` (Sonnet), `build-config-chore` (Haiku). Each has a `description` written for auto-matching — you don't need to invoke them by name for routine work in their lane.
