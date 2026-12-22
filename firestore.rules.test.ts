/**
 * Security rules verification checklist for WealthOn Trading Academy.
 * Mirrors the 12 adversarial payloads defined in security_spec.md.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, description: 'Unauthenticated read of /users/u1', expected: 'PERMISSION_DENIED' },
  { id: 2, description: 'Non-owner read of /users/u2 by u1', expected: 'PERMISSION_DENIED' },
  { id: 3, description: 'Unverified admin email spoof writing /notices/n1', expected: 'PERMISSION_DENIED' },
  { id: 4, description: 'Shadow field isAdmin:true on /users/u1 create', expected: 'PERMISSION_DENIED' },
  { id: 5, description: 'Student self-upgrade planTier to premium', expected: 'PERMISSION_DENIED' },
  { id: 6, description: 'OwnerId spoofing on /users/u1/progress/l1', expected: 'PERMISSION_DENIED' },
  { id: 7, description: 'watchedPercentage out of range (500)', expected: 'PERMISSION_DENIED' },
  { id: 8, description: 'Terminal isCompleted revert true -> false', expected: 'PERMISSION_DENIED' },
  { id: 9, description: 'Oversized/poisoned document ID on /users/{badId}', expected: 'PERMISSION_DENIED' },
  { id: 10, description: 'Client-forged createdAt timestamp on /notices/n1', expected: 'PERMISSION_DENIED' },
  { id: 11, description: 'Oversized title (>160 chars) on /modules/m1', expected: 'PERMISSION_DENIED' },
  { id: 12, description: 'Student delete attempt on /modules/m1/lessons/l1', expected: 'PERMISSION_DENIED' },
] as const;
