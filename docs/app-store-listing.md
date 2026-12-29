# ChipTally — App Store Listing & Positioning

## Why this needs deliberate handling

Apple's App Store Review Guideline 5.3 covers "real-money gaming." The trigger isn't whether an app *processes* payments — it's whether the app *facilitates* wagering, even informally. ChipTally tracks poker chip stacks and calculates settlement, but it never deals cards, never determines a winner algorithmically, and never touches money. Getting through review cleanly is mostly about explicitly preempting that question rather than anything about the app's actual behavior.

## Category & name

- **Category**: Utilities (primary) — not Games, and not Games → Casino. Casino category triggers stricter automatic review flags.
- **App name**: ChipTally — neutral, doesn't lead with "Poker."
- **Subtitle** (30-char line under the name): *"Home Game Chip Tracker"* — "tracker," not "play" or "bet."

## App Store description (public copy)

Lead with the disclaimer, don't bury it:

> ChipTally is a bookkeeping tool for home poker games — it tracks seats, turn order, chip stacks, and calculates who owes who at the end of the night. ChipTally does not deal cards, determine hands, or process any real money. Bring your own cards and settle up however your group prefers — ChipTally just keeps score.
>
> Features:
> • Track buy-ins, rebuys, and stacks for the whole table
> • Guests without the app can be added by the host
> • Automatic turn order, pot tracking, and side-pot math
> • End-of-night settlement — see exactly who owes who
> • Optional accounts to track your results across game nights with friends

## Notes for App Review (private field, reviewers only)

Highest-leverage place to head off a 5.3 flag directly — fill this into App Store Connect's "Notes for Review" field:

> ChipTally is a scorekeeping/bookkeeping utility for existing home poker games played with physical cards and chips. The app has no gambling functionality: it does not deal or evaluate cards, does not determine winners (the host enters results manually based on the physical game), and does not process, hold, or transfer any money. The "settlement" screen only calculates and displays who owes whom, in chips or, if the host opts in, at a price per buy-in the host sets. "Mark settled" is a checklist note. There are no payment links and no in-app purchases; anything players owe is settled outside the app. There is no real-money wagering facilitated by ChipTally itself.

## Privacy policy

Live at **https://chiptally-9029e.web.app** — deployed via Firebase Hosting (`hosting/index.html` in this repo). Paste this URL into App Store Connect's "Privacy Policy URL" field. To update the policy, edit `hosting/index.html` and run `firebase deploy --only hosting`.

## Other details to lock in

- **Age rating**: self-select 17+ with the "Simulated Gambling" content descriptor rather than leaving it lower — Apple's questionnaire will likely land there anyway given poker terminology throughout, and choosing it proactively reads as more credible than getting bumped there by the reviewer.
- **Screenshots**: show the actual seat/stack/settlement UI, not anything card- or casino-themed.
- **Copy to avoid everywhere** (listing, keywords, in-app marketing): "bet," "wager," "cash out," "odds," "gambling." Google Play's gambling policy also restricts companion features for real-money games, such as payout and performance tracking; read it in full before submitting there. In-app poker terms like Raise/Call/All-In are fine — accurate poker terminology for bookkeeping, not marketing language.

## Release status

The privacy policy source is in `hosting/index.html`, and EAS build channels are configured in `eas.json`. Verify current hosting and Apple Developer access before release. See `README.md` for native build setup and the coordinated Firestore/Storage rollout; these changes have not been deployed.
