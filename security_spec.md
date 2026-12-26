# WeiboLens Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`actors`, `posts`, `alerts`) belongs strictly to `userId == request.auth.uid`.
2. Users must have verified email (`request.auth.token.email_verified == true`) for all reads and writes.
3. No subcollection document (`actors`, `posts`, `alerts`) may exist without its parent `/users/{userId}` document existing (Master Gate).
4. `ownerId` and `createdAt` are immutable on all documents; `createdAt` and `updatedAt` must equal `request.time`.
5. All document IDs (`userId`, `actorId`, `postId`, `alertId`) must satisfy `^[a-zA-Z0-9_\-]+$` and length <= 128.
6. All strings have explicit `.size()` caps and all lists (`knownPostIds`, `photos`, `photoUrls`) have strict max lengths (40 / 18 / 18).
7. Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid && request.auth.uid == userId`.
8. Every `allow update` calls its standalone `isValid[Entity](incoming())` helper AND scopes mutated fields with `incoming().diff(existing()).affectedKeys().hasOnly(...)`.

## 2. The Dirty Dozen Adversarial Payloads
1. **Cross-user read**: Authenticated user B reads `/users/{userA}/actors/123` -> DENIED.
2. **Unverified email write**: Authenticated user with `email_verified: false` creates `/users/{uid}` -> DENIED.
3. **Spoofed ownerId**: User A creates `/users/{userA}/actors/a1` with `ownerId: userB` -> DENIED.
4. **Shadow field injection**: User A creates actor with extra key `isAdmin: true` -> DENIED.
5. **Orphaned subcollection write**: User A creates `/users/{userA}/actors/a1` before `/users/{userA}` exists -> DENIED.
6. **ID poisoning**: User A creates actor with 200-char ID or invalid chars `../hack` -> DENIED.
7. **Immutable field tampering**: User A updates `ownerId` or `createdAt` on an actor -> DENIED.
8. **Client-forged timestamp**: User A sets `createdAt` or `updatedAt` to a past timestamp -> DENIED.
9. **Unbounded array**: User A writes 200 items into `knownPostIds` -> DENIED.
10. **Value poisoning on update**: User A updates `newPhotoCount` with a string or negative number -> DENIED.
11. **Oversized string**: User A writes 5000 chars into `caption` -> DENIED.
12. **Blanket list query**: User B runs `list` on `/users/{userA}/alerts` -> DENIED.
