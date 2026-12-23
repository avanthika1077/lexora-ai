# LegalEase AI Security Specification

## 1. Data Invariants
1. Every private user profile (`/users/{userId}`) is readable and writable only by its owning verified user (`request.auth.uid == userId`) or a verified admin.
2. Every agreement (`/agreements/{agreementId}`), extracted page (`/agreements/{agreementId}/pages/{pageId}`), and analysis (`/agreements/{agreementId}/analyses/{analysisId}`) belongs strictly to one `ownerId`. Cross-user reads, lists, updates, or deletes are denied.
3. Subcollection writes/reads verify the parent document's `ownerId == request.auth.uid` via the Master Gate (`get()`), preventing orphaned or unauthorized sub-records.
4. Conversations (`/conversations/{conversationId}`) and messages (`/conversations/{conversationId}/messages/{messageId}`) are isolated to `ownerId == request.auth.uid`.
5. Deadlines (`/deadlines/{deadlineId}`) are isolated to `ownerId == request.auth.uid` and require an existing parent agreement owned by the caller on creation.
6. Feedback (`/feedback/{feedbackId}`) can be created and read by its owner (`ownerId == request.auth.uid`). Only verified admins can list all feedback or update moderation `status` (`new` -> `reviewed` -> `resolved`).
7. Immutable identity and temporal fields (`ownerId`, `uid`, `createdAt`, `agreementId`) cannot be changed after creation. Timestamps must equal `request.time`.
8. Document IDs match `^[a-zA-Z0-9_\-]+$` and are at most 128 characters. All strings enforce `.size()` limits and all arrays enforce bounded sizes.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** of `/agreements/{id}` without `request.auth`.
2. **Cross-user agreement read**: User B attempts `get` on User A's `/agreements/{id}`.
3. **Blanket list scraping**: User B executes an unscoped `list` on `/agreements` without `where('ownerId', '==', uid)`.
4. **Owner spoofing on create**: User A creates `/agreements/{id}` with `ownerId: "userB"`.
5. **Shadow field injection**: User A creates `/users/{uid}` with extra field `{ isAdmin: true }`.
6. **Admin email spoofing**: Caller presents `email: "avantipala@gmail.com"` with `email_verified: false`.
7. **Invalid mobile format**: User A sets `mobileNumber: "12345"` on `/users/{uid}` (fails Indian `+91[6-9]XXXXXXXXX` regex).
8. **Feedback status privilege escalation**: User A creates `/feedback/{id}` with `status: "resolved"` or updates another user's feedback `status`.
9. **Immutable owner mutation**: User A updates `/agreements/{id}` trying to change `ownerId` or `createdAt`.
10. **Client-forged timestamp**: User A creates `/deadlines/{id}` with a past `createdAt` instead of `serverTimestamp()`.
11. **Oversized string / ID poisoning**: User A attempts to write a 200-char document ID or a 5,000-char `comment` into `/feedback/{id}`.
12. **Orphaned subcollection write**: User A attempts to write `/conversations/{otherConvId}/messages/{msgId}` where `{otherConvId}` belongs to User B.
