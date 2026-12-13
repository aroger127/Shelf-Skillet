# Security Specification & Threat Model

## 1. Data Invariants
1. **Strict Personal & Household Boundaries**: Every personal document under `/users/{userId}` belongs exclusively to `userId` (`ownerId == userId == request.auth.uid`). Every shared kitchen document under `/households/{householdId}` is accessible ONLY to verified members present in `/households/{householdId}/members/{request.auth.uid}`.
2. **Invite-Gated Joining**: Listing `/households` and `/householdInvites` is strictly denied (`allow list: if false`). Joining `/households/{householdId}/members/{uid}` requires `role == 'member'` AND `joinedInviteCode == get(/databases/$(database)/documents/households/$(householdId)).data.inviteCode`, so non-members cannot add themselves without the live secret invite code.
3. **Owner-Only Governance**: Only the immutable household `ownerId` can rename the household, rotate the invite code, manage `/householdInvites/{inviteCode}`, or remove other members. Self-promotion to `'owner'` on join is blocked.
4. **Verified Identity**: All create, update, and delete operations require `request.auth.token.email_verified == true`.
5. **Temporal & Identity Immutability**: `ownerId`, `householdId`, and `createdAt` are validated at creation (`request.time`) and immutable on update; `updatedAt` must always equal `request.time`.
6. **PII Isolation & Bounded Payloads**: Member records store only display name and role (no emails or phone numbers). All strings, lists, maps, and document IDs are strictly bounded via `hasOnly` and explicit size/type checks.

## 2. Adversarial "Dirty Dozen+" Payloads
1. **Cross-User Recipe Read**: User B attempts `get` on `/users/userA/recipes/r1` -> `PERMISSION_DENIED`.
2. **Cross-Household Inventory List**: Outsider C attempts `list` on `/households/hhA/inventory` -> `PERMISSION_DENIED`.
3. **Owner Spoofing on Create**: User A creates `/households/hhA/recipes/r1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: User A creates `/households/hhA/inventory/i1` with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: User A with `email_verified: false` attempts to create a household or recipe -> `PERMISSION_DENIED`.
6. **Client-Forged Timestamp**: User A creates a meal plan with `createdAt` set to a past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
7. **Immutable Field Mutation**: Member B updates a shared recipe attempting to change `ownerId`, `householdId`, or `createdAt` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: User A attempts to create `/households/hhA/recipes/bad$id!` or >128 char ID -> `PERMISSION_DENIED`.
9. **Oversized Array Exhaustion**: User A creates a recipe with 45 ingredients (>40 max) -> `PERMISSION_DENIED`.
10. **Invalid Enum Value**: User A creates an inventory item with `location: "garage"` -> `PERMISSION_DENIED`.
11. **Negative Stock Value**: User A updates an inventory item with `quantity: -5` -> `PERMISSION_DENIED`.
12. **Unauthorized Household Join (Wrong Code)**: Outsider C attempts to create `/households/hhA/members/userC` with `joinedInviteCode: "WRONGCODE"` -> `PERMISSION_DENIED`.
13. **Role Escalation on Join**: Outsider C attempts to create `/households/hhA/members/userC` with `role: "owner"` -> `PERMISSION_DENIED`.
14. **Invite Enumeration Attempt**: Outsider C attempts `list` on `/householdInvites` or `/households` -> `PERMISSION_DENIED`.
15. **Non-Owner Code Rotation / Member Removal**: Regular member B attempts to update `/households/hhA.inviteCode` or delete `/households/hhA/members/userA` -> `PERMISSION_DENIED`.
16. **Invalid Recipe Season Tagging**: User A creates or updates a recipe with `seasons: ["monsoon"]` or >4 items -> `PERMISSION_DENIED`.

