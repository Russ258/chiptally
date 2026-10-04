> **Deferred: the initial launch is free.** This document describes inactive future purchase work. Hosting and joining currently require no payment. Do not follow these deployment steps for the free launch.

# One-time hosting unlock

ChipTally's pricing decision is **one $5.00 USD purchase to unlock hosting**, with joining, playing, profiles, friends and basic history free. This is a non-consumable lifetime host entitlement, not a subscription or a per-game charge. Exact checkout prices come from the native store and may vary by region or taxes.

## Implemented locally

- Portrait hosting screen reached from Create game or Profile.
- Permanent account required before buying so the purchase maps to a recoverable Firebase UID.
- RevenueCat native SDK checkout and restore, using that UID as its custom App User ID.
- Localized price from the `hosting` offering, limited to the lifetime package/product below.
- Backend preflight before checkout prevents purchases when verification is unavailable or hosting is already unlocked.
- Account-change protection, busy guards, cancellation and pending-payment feedback, and access-verification recovery after successful checkout.
- Server-only RevenueCat verification; the client cannot create its own hosting grant.
- Firestore rules require a permanent account and a server-verified active grant checked within the past ten minutes to create a new game.
- Every normal game-creation attempt refreshes verification first. Store outages do not grant access.
- Authenticated webhook refreshes the latest store truth for purchases, refunds and transfers; stale requests cannot overwrite newer verification.
- Existing games can still be resumed and finished. Joining and player actions have no payment gate.

## Configuration still required before payments can work

1. In App Store Connect, create a **non-consumable** product `chiptally_host_lifetime`. Set the US base price to $5.00 where available in the store's pricing controls. Complete the purchase metadata and review submission.
2. In Google Play Console, create the same product ID as a **one-time, non-consumable** product; set the US price to $5.00 and configure regional prices. Do not consume this purchase.
3. Create a RevenueCat project and connect the iOS and Android store apps for `com.russ2122.chiptally`. Follow its store-credential setup instructions.
4. Create entitlement `host_lifetime`, attach both store products, and create offering `hosting` with its lifetime package pointing to those products. The IDs must match the code.
5. Set restore behavior to **Keep with original App User ID**. Customers must sign in to the ChipTally account used for purchase. Do not enable Family Sharing for this account-specific product. Follow RevenueCat's notification guidance for custom, non-UUID Firebase IDs; avoid automatically tracking unknown new purchases under mismatched IDs.
6. Add **public** SDK keys to `EXPO_PUBLIC_REVENUECAT_IOS_KEY` and `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`. Never put a secret API key into an `EXPO_PUBLIC_` variable.
7. Install backend dependencies under Node 22 or newer. Set Firebase server secrets `REVENUECAT_SECRET_API_KEY` (a RevenueCat secret key with subscriber-read permission) and `REVENUECAT_WEBHOOK_AUTH` (a random authorization value of at least 32 characters). Use Firebase Secret Manager's interactive entry; do not commit secrets.
8. After release approval, deploy the `hosting` Functions codebase. Point RevenueCat webhooks to the returned `revenueCatHostingWebhook` HTTPS URL, and set its Authorization header to the exact secret value. Enable purchase/refund/transfer events and the relevant Apple/Google server notifications.
9. Use a separate staging project with `ALLOW_SANDBOX_HOSTING=true` for sandbox receipts. **Production must keep it false.** Verification also requires an Apple/Google non-subscription transaction, so promotional entitlements alone do not unlock production hosting.
10. Rebuild native apps with the purchase SDK. Expo Go and browser previews cannot perform real checkout; their purchase actions are explicitly unavailable. JavaScript bundle exports do not validate native checkout.
11. Test sandbox purchase, cancel, pending approval, restore after reinstall, same account on another device/platform, different-account restore rejection, lost verification response, refund/revocation, and two-device free joining. Verify the actual $5.00 product price in both store dashboards and checkout.
12. Release the native client, Functions, webhook and Firestore rules as a coordinated update only after approval. Do not deploy the paid-host rules before verification and native purchases work. Older clients cannot refresh access and will lose the ability to create games with the new rules; require an app update. Existing host accounts are not silently grandfathered.

There has been **no store-product creation, real charge, cloud deployment or push** in this implementation pass. Store accounts/keys and an installed native sandbox test are the remaining external setup.

## Tests

Run app tests with `npm test -- --runInBand`; backend tests separately with `npm --prefix functions test`. Run `npm run test:emulator` for disposable Firebase rule checks. The emulator test seeds a trusted grant using the local emulator admin API only; the shipped app has no bypass.

## References

- [RevenueCat Expo installation and native testing](https://www.revenuecat.com/docs/getting-started/installation/expo)
- [Non-subscription purchases](https://www.revenuecat.com/docs/platform-resources/non-subscriptions)
- [Restore behavior](https://www.revenuecat.com/docs/projects/restore-behavior)
- [Customer verification API](https://www.revenuecat.com/docs/api-v1/customers)
- [Webhook authentication and refreshing store truth](https://www.revenuecat.com/docs/integrations/webhooks)
