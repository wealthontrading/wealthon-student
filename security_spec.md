# Security Specification — WealthOn Trading Academy Firestore Rules

## Data Invariants
1. Default-deny catch-all blocks every path not explicitly matched.
2. Only verified authenticated users (`request.auth != null && request.auth.token.email_verified == true`) may perform protected reads or writes.
3. Admin privileges require either an entry in `/admins/{request.auth.uid}` or the verified bootstrap administrator email (`ansonmathukutty@gmail.com` with `email_verified == true`).
4. `/users/{userId}` stores private PII (`email`, `mobile`) and is strictly isolated to `userId == request.auth.uid` or verified admins. Self-escalation of `planTier` is forbidden on update.
5. `/users/{userId}/progress/{lessonId}` verifies parent `/users/{userId}` exists, enforces `ownerId == userId == request.auth.uid`, prevents regressing `isCompleted` once terminal (`true`), and validates `watchedPercentage` within `0..100`.
6. `/modules/{moduleId}`, `/modules/{moduleId}/lessons/{lessonId}`, and `/notices/{noticeId}` are strictly writable only by verified admins.
7. Every document ID path variable on single-doc operations enforces `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `size() <= 128`).
8. Every `create` validates `hasAll` + `hasOnly` keys and `createdAt == request.time` / `updatedAt == request.time`.
9. Every `update` invokes its `isValid[Entity]` helper first, preserves immutable fields (`ownerId`, `createdAt`, `moduleId`, `lessonId`), enforces `updatedAt == request.time`, and restricts changed keys via `affectedKeys().hasOnly(...)`.

## Dirty Dozen Payloads (Must All Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/u1`
2. Non-owner read of `/users/u2` by user `u1`
3. Unverified admin email spoof (`email: "ansonmathukutty@gmail.com"`, `email_verified: false`) writing to `/notices/n1`
4. Shadow field injection on `/users/u1` create (`{ ..., isAdmin: true }`)
5. Student self-upgrade on `/users/u1` update (`{ planTier: "premium", updatedAt: request.time }`)
6. Owner ID spoofing on `/users/u1/progress/l1` create (`ownerId: "u2"`)
7. Progress percentage poisoning (`watchedPercentage: 500`)
8. Terminal state reversal on completed progress (`isCompleted: false` when previously `true`)
9. Junk oversized document ID (> 128 chars or special characters) on `/users/{badId}`
10. Client-forged `createdAt` timestamp on `/notices/n1` create
11. Unbounded string poisoning (`title` > 160 chars) on `/modules/m1` create
12. Student attempt to delete `/modules/m1/lessons/l1`
