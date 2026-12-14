# Data model simplification

**Status:** Historical (December 6, 2026). Kept as migration and rollback context for the [recovery plan](security-and-recovery.md#what-could-go-wrong).

I went through the collections looking for places where the way data is stored makes the code more complicated than it needs to be: joins that only exist because of how a document was split, and the same value copied into several collections.

## What I changed: courses no longer have a separate space

Every course had exactly one document in `spaces`, created in the same transaction as the course. The space held only `courseId` and its creation date, and the course stored the space's id back as `spaceId`. Posts, memberships, and moderator assignments then stored both `spaceId` and `courseId`. Nothing ever read the `spaces` collection, and routes, permission checks, and links all use the course id. In practice the code looked up a course's `spaceId` just to filter posts and memberships by it, so every course existed twice and every reference to one was stored twice.

The space was meant for general communities that aren't tied to a course, which are still deferred. If they are ever built, they can get their own collection then.

Now a course is its own discussion space:

- `spaces` is gone, and `spaceId` is gone from `courses`, `posts`, `memberships`, and `moderatorAssignments`.
- Creating a course is a single upsert on the existing unique `(institutionId, normalizedCode)` index, the same way institutions are created, instead of a transaction that wrote two documents.
- A membership is unique on `(userId, courseId)`, and the course views use `(courseId, kind, lastActivityAt, _id)` and `(courseId, kind, createdAt, _id)` on `posts`.
- Checking that a course exists is `courseRepository.exists()`, not reading its `spaceId`.

## Changing existing data

The app changes the indexes at startup, the same way the review index was replaced: it builds each `courseId` index first and only then drops the `spaceId` one, so uniqueness never lapses. The dropped indexes are `spaceId_1_kind_1_lastActivityAt_-1__id_-1` and `spaceId_1_kind_1_createdAt_-1__id_-1` on `posts`, and `userId_1_spaceId_1` on `memberships`. The old `(userId, spaceId)` membership index has to go before anyone follows a course, because new memberships have no `spaceId` and it would count every one after the first as a duplicate.

Existing documents already had `courseId`, so the new code reads them without a migration. The leftover fields and collection are removed by [`scripts/migrations/CourseSpaceRemovalMigration.ts`](../../scripts/migrations/CourseSpaceRemovalMigration.ts). The cutover:

1. Take an Atlas backup. Going back to an earlier release means restoring it, since that release looks courses up by `spaceId` and leaves posts without one out of course views.
2. Merge without a Render preview (`[skip preview]` in the pull request title). Previews share the production database, so a preview would swap the indexes and write new-format posts while the old release is still serving.
3. Wait until Render shows the new deploy as live and the old instance has shut down, and stop any older preview running against the database. While the old instance overlaps the new one, it leaves posts written by the new one out of its course views; that ends when it stops.
4. Restart the service once. An old process that started after the new one could have rebuilt the `(userId, spaceId)` index, which would refuse a user's second follow; startup drops it again.
5. Run `pnpm db:migrate:remove-course-spaces` with `MONGODB_URI` and `MONGODB_DATABASE_NAME` set in the environment or `.env`. It unsets `spaceId` on courses, posts, memberships, and moderator assignments, then drops `spaces`.

The migration stops without changing anything if startup hasn't replaced the membership index yet (it checks that `userId_1_courseId_1` exists and `userId_1_spaceId_1` doesn't), or if a post, membership, or assignment has a `spaceId` but no ObjectId `courseId`. It is safe to repeat.

## What I looked at and kept

- **Names joined with `$lookup`** in the moderation log, moderator list, followed courses, history, and search. Copying usernames or school names into those documents would remove a join, but account deletion would then have to find and erase every copy. These lists are short and indexed, so the join is cheaper than keeping copies in step.
- **`courseId` on posts.** It is set once and never changes, and it lets course views and permission checks start from the post without a lookup.
- **Mentions and image details copied onto posts and replies.** They are written in the same insert as the text, and the reasons are in the [MongoDB model](mongodb-model.md#why-mentions-live-on-posts-and-replies).
