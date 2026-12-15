# Delegated work

**Last reviewed:** December 13, 2026

Some moderation features are handed off instead of built in this project. Each section below says what a production version would do and why it isn't worth building here. The rest of the moderation work is built: removal reasons, the moderation log, restoring removed posts, live removal events, closing a suspended member's open sockets, and the word filter (see [architecture](../technical/architecture.md#moderator-assignment-http-api)).

## Reports

**In production:** any member reports a post or reply with one of the removal reasons and an optional explanation. Reports go into a `reports` collection keyed by course, with a unique `(reporterId, target)` index so one person can't pile up reports on one post, and an index on `(courseId, state, createdAt)` for the queue. A course's moderators see only their courses' open reports, and administrators see every course. Resolving a report dismisses it or removes the post, copying the report's reason into the removal and the moderation log. Reports are rate-limited like uploads, and the author never learns who reported them. The designs in `docs/design/` (Report dialog, Moderator reports, Admin report review, Reports empty) already cover the screens.

**Why it isn't built here:** reports need a dialog, two queues, rate limiting, and resolution that ties into removal, which is more than the rest of the course schedule allows. The platform is invitation-only with a few dozen accounts, so a student who sees a problem can tell a moderator or me directly, and a moderator can remove the post with a reason in two clicks. The pieces reports would reuse are built: the reason list is shared with removal, every removal and restoration is logged, and course-scoped permission checks exist. The admin review design also shows an escalation tab, which decision D13 rules out, so that design would need a pass first.

## Removing replies

Authors can permanently delete their own replies. This section covers moderators removing someone else’s reply and retaining it for review.

**In production:** moderators set a separate `removed` state with `removedAt` and `removedById` as on posts. Every read that returns reply content filters on them: thread pages, linked replies, mentions, profile activity, and reactions. A removed top-level reply shows a "removed" placeholder so its answers keep their place. Removing the accepted answer clears `acceptedReplyId` and decrements `replyCount` in the same transaction, and a `reply.removed` event updates open threads.

**Why it isn't built here:** author deletion erases the text. Restorable moderation would keep that text and the images, so every read would have to hide them consistently. The risk of exposing removed content outweighs the benefit for a small invite-only class. Until then, a moderator can lock a thread with a bad reply, or remove the whole post with a reason and restore it later.

## A course moderator's own log

**In production:** moderators see a moderation log scoped to their assigned courses, with Restore on their courses' removals, using a `(courseId, createdAt)` index on `moderationActions`.

**Why it isn't built here:** the log page sits under **Admin**, which only administrators can open, and right now the administrators are the only people moderating. A moderator can still restore a post through `DELETE /api/posts/{postId}/removal`, which checks their course assignment. Adding a second, course-scoped page is a small change if moderators who aren't administrators start using the app.

## Paging the moderation log

**In production:** the log pages back through every action, and a separate list shows every post that is still removed, so Restore is always reachable.

**Why it isn't built here:** the log shows the newest 200 actions and says when older ones are hidden. An invitation-only class produces a few actions a week, so a removal won't fall off the page during the course. An older removal can still be restored through `DELETE /api/posts/{postId}/removal`.

## Telling an author why a post was removed

**In production:** the author gets a notice with the removal reason, and can ask for a review.

**Why it isn't built here:** the spec doesn't promise authors a reason, and notices would need the notification inbox the spec defers. Removal notes are written for other moderators, not for the author, so showing them would also change how moderators write them.
