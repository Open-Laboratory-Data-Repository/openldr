// Central management slice 4: the public keys an OpenLDR install trusts for a release's
// SHA256SUMS.sig. SPKI DER, base64. A list, so a key can be rotated: ship one version that trusts
// both the old and the new key, then drop the old one.
//
// Production keys only. Empty until the operator runs `pnpm release:keygen` on an offline machine
// and pastes the public key here. With the list empty, no install trusts any release and
// scripts/release.ts refuses to publish. A test or development key never goes in this list: the
// tests make their own pairs, and the slice 4 live check adds its throwaway key in a scratch commit
// that is never merged.
export const RELEASE_PUBLIC_KEYS: readonly string[] = [
  // Made 2026-12-03 on the operator's Windows laptop; SHA-256 of the SPKI DER
  // 34792bc26f333431dc1d86adf42063369ffb0be5505a0491786e34aea5f860e6.
  'MCowBQYDK2VwAyEAha04smRxxvh72qBLNxvO8l1b5an5md/bJu8myajvx5Q=',
];
