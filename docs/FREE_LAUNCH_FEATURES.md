# Launch features and the free plan

ChipTally runs on Firebase's free Spark plan. Cloud Functions need the paid Blaze plan, so the app does not use them.

## What works without Cloud Functions

- **Results.** Each player's phone saves its own result when Results is opened. The write is one transaction, so retries cannot count a night twice. Someone who never opens Results has no saved result or lifetime total for that night until they do; the shared game still has their chips.
- **Settled checklist.** Only the host can mark or undo a suggested transfer, only after the session ends. `firestore.rules` checks the host, the two players and the record's shape. It cannot recompute the settlement, so it does not check the amount. The checklist never moves money or changes a stack.
- **Account deletion.** Runs from the phone after a password check, and is blocked while the person hosts, or has chips in, an unfinished game. It removes the profile, photo, private results, session links, friendships, friend code, groups, invitations and sign-in. Finished games keep the chip totals under "Deleted player". The hand history is append-only, so a name already written there stays. An interrupted deletion can be retried.

## Hidden: invitations and groups

`INVITATIONS_ENABLED` in `lib/features.js` hides them. The screens and the `functions/` backend remain. To bring them back:

1. Move the Firebase project to Blaze.
2. Add `"functions": { "source": "functions", "codebase": "launch" }` to `firebase.json` and set `CHIPTALLY_STORAGE_BUCKET` if the project uses a `.firebasestorage.app` bucket.
3. Deploy with Node 22, set the flag to `true`, and test with two accounts.

Phone alerts and purchases were removed from the app, not hidden, because their packages add native code to every build. They are in the Git history before this change.

## Profile photos

Photos use Cloud Storage, which newer Firebase projects may only offer on Blaze. Check that a photo uploads in the live project before release. Everything else works without it.

## Checks

- `npm test -- --runInBand`: app logic.
- `npm run test:emulator`: rules and SDK checks, without Cloud Functions, matching the live setup.
- `npm --prefix functions test`, `node test/launch-emulator.cjs` and `node test/launch-trigger.cjs`: the undeployed backend. `firebase.launch-test.json` still includes it.
