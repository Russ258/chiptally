import { serverTimestamp } from 'firebase/firestore';

// Builds the default field set for a new player doc, merged with any seat/stack overrides supplied at creation time.
export function buildPlayerDoc(displayName, overrides = {}) {
  return {
    displayName,
    seatIndex: null,
    stack: 0,
    totalBuyIn: 0,
    currentStreetBet: 0,
    handContribution: 0,
    hasActedThisStreet: false,
    lastActedBet: null,
    isFolded: false,
    isAllIn: false,
    isActive: true,
    joinedAt: serverTimestamp(),
    ...overrides,
  };
}

// Generates a unique client-side id for a host-added guest player who has no phone/auth session of their own.
export function generateGuestId() {
  return `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
