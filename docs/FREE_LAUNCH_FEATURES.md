# Free-launch features

Hosting and joining remain free. All pages are portrait except the game table, which retains its portrait/landscape choice. The purchasing work remains inactive and is not exported by the launch backend.

## What changed

- Ending a game triggers server-side recording for every authenticated participant, even with their app closed. Host-added guests remain in the shared game ledger rather than receiving an invented account. Each saved result and its lifetime-total adjustment share a transaction; retries and legacy corrections cannot double count. Results offers an explicit all-player save retry. The own-player transaction remains a recovery path with rules that validate the exact final result and total difference.
- A host can close an unused lobby, preserving any existing balances. This prevents an abandoned setup from permanently blocking account deletion.
- Profile supports password-confirmed account deletion, optional invitation alerts, and exporting a readable session summary. Account creation preserves a guest UID. Signing into an existing account does not merge guest history; the sign-in sheet explains this and offers a copy first.
- Account deletion freezes writes, checks all legacy player references, blocks unfinished games with the person's buy-ins or hosting responsibility, removes private profile/results/photo/social/device data, and redacts their name from nested hand histories. Completed game amounts and opaque player identifiers remain for other players' accounting; they are no longer tied to a public profile. A server-only deletion marker prevents delayed triggers from recreating private history. Group ownership passes to a remaining member or the group closes.
- Friends links to private poker groups and an invitation inbox. Groups allow up to 30 members, invitation acceptance, ownership transfer, group-game setup, and the current player's group results. Table hosts invite accepted friends individually or members of one of their groups. Group owners invite accepted friends to membership. Acceptance creates zero-chip table membership and leaves seat/buy-in confirmation to the existing lobby.
- Invitations are deduplicated, restricted to authorized hosts/owners, and rate limited. Closed tables cannot receive a new participant through an invitation. In-app invitations work independently of optional phone alerts.
- Sessions links to cumulative chip charts, monthly totals, all-time/year/month filters, winning-night counts, average results, best night and the source sessions. Friend profiles offer the same period filters and each player's trend across nights played together. Group results show the current player's nights created for that group. These are chip totals, not direct opponent-to-opponent cash winnings or chip-to-currency conversions.
- Results adds a shared payment checklist. Only the host can mark or undo an exact suggested transfer. Server validation and an expected-state check prevent stale edits. It never transfers money or changes stacks. Transfer ordering is independent of snapshot order and device language.

## Required before release

1. Review the local changes, then deploy the coordinated client, Firestore/Storage rules and **launch** functions. The Storage rules consult the Firestore deletion marker; enable the documented cross-service rules permission during that reviewed rollout (https://firebase.google.com/docs/reference/security/storage). Nothing in this implementation has been deployed. The free game flow itself requires no payment setup.
2. Set `CHIPTALLY_STORAGE_BUCKET` in the functions environment to the same bucket used by the client, especially for projects using a `.firebasestorage.app` bucket. Avatar removal must be checked against that bucket before release.
3. Configure Expo/APNs and Android FCM push credentials for the existing EAS project using https://docs.expo.dev/push-notifications/push-notifications-setup/. Build fresh iPhone/Android apps with the notification plugin. SDK bundle exports do not install native notification support. Permission is requested only by the Profile button; no alert permission prompt appears at first launch.
4. Verify a real invitation arrives and opens the correct recipient's inbox on each phone. Verify account switching stops the old account's device alerts. Push ticket receipts are checked every 15 minutes, expired registrations are removed, and event claims/frequency caps prevent ordinary replay spam. Delivery retries may still repeat an alert after an ambiguous network failure.
5. Check the physical-phone flow in [PHONE_TEST_CHECKLIST.md](PHONE_TEST_CHECKLIST.md). Device testing is deferred until the owner can test tonight or tomorrow.

## Local verification

`npm test -- --runInBand` runs app logic checks. `npm --prefix functions test` runs server policy checks on Node 22 or newer. The backend targets Node 22.

`npm run test:emulator` retains the original gameplay/privacy checks using disposable demo data. With the demo auth/Firestore/Storage emulators running and functions dependencies installed, `node test/launch-emulator.cjs` checks the new services and actual client privacy boundaries. This intentionally replaces only its own reserved demo game fixtures.

`firebase emulators:exec --config firebase.launch-test.json --only auth,firestore,storage,functions --project demo-chiptally-trigger 'node test/launch-trigger.cjs'` checks the actual background completion trigger using a separate project and ports so it cannot disturb the browser preview. Java 21 and Node 22+ are required. All fixture scripts explicitly target demo projects and use fictional identities.

`npx expo export --platform ios --platform android --platform web` checks bundles. The browser is only a local development preview of the phone app.
