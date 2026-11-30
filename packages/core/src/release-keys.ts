// Central management slice 4: the public keys an OpenLDR install trusts for a release's
// SHA256SUMS.sig. SPKI DER, base64. A list, so a key can be rotated: ship one version that trusts
// both the old and the new key, then drop the old one.
//
// ⛔ The one key below is a THROWAWAY development key, used by the tests and the slice 4 live check.
// Its private half was never in this repository. Before the first real signed release, the operator
// runs `pnpm release:keygen` on an offline machine and this list is replaced with that public key.
// A release refuses to run with a key whose public half is not listed here (scripts/release.ts).
export const RELEASE_PUBLIC_KEYS: readonly string[] = [
  'MCowBQYDK2VwAyEAYgIT/VoC6FeKQk1SRsvn93zT7BsJFbX/UQTtqTQE1Sc=',
];
