/** Product limits; authorization and quota reservations are enforced server-side. */
export const REVEAL_BUDGET_MS = 10_000;
export const MAX_VIDEO_DURATION_MS = 10_000;

/** Three active moments per account; deletion frees a slot (D-25). */
export const ACTIVE_MEDIA_LIMIT = 3;

export type MediaKind = 'photo' | 'video';

/** Public cards contain opaque metadata, never an identifier or media capability. */
export type PublicProfileCard = { kind: MediaKind; createdAt: string };
export type PublicProfile = { username: string; items: PublicProfileCard[] };

/** Slots are presentation positions, not stable post identifiers or access rights. */
export type VisitorProfileCard = PublicProfileCard & { slot: string } & (
  | { state: 'locked' | 'revoked'; postId?: never; remainingMs?: never }
  | { state: 'pending'; postId: string; remainingMs?: never }
  | { state: 'available' | 'exhausted'; postId: string; remainingMs: number }
);
export type VisitorProfile = { username: string; ownerAccountId: string; momentCount: number; items: VisitorProfileCard[] };

/** Owner-only, deduplicated accepted access relationships (P-08), including exhausted moments. */
export type ProfileAccessCounts = { audienceCount: number; sharedByCount: number };
