# MongoDB model and the queries it needs to support

**Status:** Describes the built model as of December 13, 2026; sections marked **built** record what the code does. I want to be able to explain *why* I modeled the data this way, so the decisions come from the actual queries and privacy rules rather than copying a relational schema into MongoDB or embedding absolutely everything.

## A few rules before choosing collections

A course belongs to a particular institution, and its code alone isn't necessarily unique across schools. A student's self-reported history entry is different from following the course's discussion space, while a published review is its own piece of content, not simply a history entry made public. Queries and statistics must respect that separation, especially because grades and private notes should never become part of review aggregates.

Embedding can be useful when the data is small, bounded, and really owned by one document. If entries need their own visibility, filtering, independent lifecycle, or frequent updates, a referenced collection may make more sense. I want the final design to justify those tradeoffs, not just say 'MongoDB is document-oriented.'

## Collections

| Collection | Fields | What to watch |
| --- | --- | --- |
| `users` | `_id`, clerkUserId, role, status, admittedByInvitationId, admittedAt, username, displayName, primaryInstitutionId, primaryInstitutionHidden, mediaLinksShown, onboardedAt, lastVisitedCourseId, deletionRequestedAt, deletedAt | Application profile linked to Clerk; credentials stay in Clerk. Onboarding sets the username, display name, and primary institution together. `primaryInstitutionHidden` is absent until the user hides their school from other users, and `mediaLinksShown` until they choose to keep image, GIF, and video link addresses above their previews. `lastVisitedCourseId` lets sign-in resume the last course. Deleting an account sets `status` to `deleted` with `deletedAt` and removes every profile field, keeping `_id`, `clerkUserId` (the unique index needs it; the Clerk identity itself is deleted as the transaction's last step, outside it), `role`, and `admittedAt`, and sets `admittedByInvitationId` to null, so retained content joins to a nameless record. `admittedByInvitationId` is null for the bootstrap administrator, who is admitted without an invitation. Every invitation to the email of the invitation that admitted the account is deleted too. `deletionRequestedAt` is set while a deletion runs, so an hourly sweep can finish one that Clerk completed and MongoDB didn't |
| `institutions` | `_id`, name, normalizedName, createdAt | Used for course identity and discovery |
| `courses` | `_id`, institutionId, code, normalizedCode, title, description, createdAt | Don't identify courses by code alone. A course is also its discussion space: posts, follows, and moderator assignments reference `courseId`. A separate `spaces` collection was removed on December 6, 2026; see [data model simplification](data-model-simplification.md) |
| `memberships` | `_id`, userId, courseId, followedAt | Following a course; independent of academic history |
| `academicHistories` | `_id`, userId, courseId, status, term `{ season, year }` (null only while Planning), visibility, privateNote, createdAt, updatedAt | Its own collection, not embedded in `users`; see [below](#why-academic-history-has-its-own-collection). `privateNote` is only ever returned to the owner. Grades are deferred |
| `posts` | `_id`, courseId, kind (`question`/`discussion`/`review`), authorId, title, bodyMarkdown, replyCount, acceptedReplyId, lockedAt, createdAt, lastActivityAt, state, removedAt, removedById, deletedAt, reviewData, editedAt, mentions, images | Questions, discussions, and reviews are built. `replyCount` and `acceptedReplyId` live on the post so lists never read replies. Reviews embed status, term, workload, and would-take-again. New posts have state `published`; older posts without a state remain readable. Moderators remove and restore posts by changing `state`, with `removedAt` and `removedById`. An author deletes a visible or removed post by setting `state` to `deleted` with `deletedAt`, emptying `title` and `bodyMarkdown`, and unsetting `mentions`, `images`, `reviewData`, and `editedAt`; a removal's fields stay, and so do the replies. A deleted post's placeholder and replies stay readable unless it had been removed: `removedAt` keeps a removed thread hidden, so deleting it can't bring its replies back. `mentions` is on questions and discussions only; see [below](#why-mentions-live-on-posts-and-replies) |
| `replies` | `_id`, postId, parentReplyId, authorId, bodyMarkdown, submissionId, createdAt, mentions, images | Their own collection, because a thread's replies are unbounded and paged. `parentReplyId` is null or a top-level reply of the same post, so nesting stops at one level |
| `reactions` | `_id`, postId, replyId, userId, emoji, createdAt | Built. One document per person, emoji, and target; `replyId` is null for the post itself. Counts are worked out when a thread is read, never stored on posts or replies; see [below](#why-reactions-have-their-own-collection) |
| `invitations` | `_id`, email, tokenHash, createdByUserId, createdAt, expiresAt, revokedAt, redeemedAt, redeemedByClerkUserId | Built. Only the SHA-256 hash of the token is stored, so a link can't be shown again after it's created. Redeeming matches the email against the account's verified Clerk addresses and marks the invitation used in the same transaction that admits the account |
| `moderatorAssignments` | `_id`, userId, courseId, assignedBy, assignedAt | Built. Its own collection, because the role in `users` is platform-wide while an assignment covers one course |
| `moderationActions` | `_id`, kind, actorId, courseId, postId, memberId, reason, note, createdAt | Built. One entry per removal, restoration, lock, unlock, suspension, or reinstatement, written in the same transaction as the change and never edited. Names, titles, and course codes are joined when read, since usernames can't change; a deleted account's actor or member joins to nothing and shows as "Deleted user". A post its author deleted keeps its entries but shows as "Deleted post", since the log keeps no copy of deleted text |
| `images` | `_id`, uploaderId, postId, replyId, state (`uploading`/`pending`/`attached`/`deleting`), objectKey, byteSize, width, height, createdAt | Built. Records only; the bytes are in a private R2 bucket under `objectKey`. A post or reply copies each image's id, alt text, and dimensions into its own `images`, so a thread renders without reading this collection. An upload starts with a null `postId`. Creating a post or reply sets `postId` in the same transaction that claims the image. A reply's image also holds the reply's post in `postId`, so removing the post hides every image in its thread. Deleting a post moves its own images to `deleting` in the same transaction and deletes them right after; if that fails, the hourly sweep deletes them once they are a day old. A post's own image loads only while the post is visible, and its replies' images keep loading under a deleted post's placeholder |
| `profanityTerms` | `_id`, kind (`blocked`/`allowed`), text, createdById, createdAt | Built. The Word filter list, stored lowercase in the matcher's normalized form. At most 500 entries, read whole into one cached matcher, so it needs no query index beyond the unique `(kind, text)` that refuses a repeat |
| `imageStorageUsage` | `_id` (`r2`), usedBytes | Built. One counter, changed in the same transaction as image records, so a conditional `$inc` enforces the 9.5 GB limit without overshooting |

Reports are [delegated](../implementation/delegated-work.md), so there's no `reports` collection.

## Indexes

- **Users (built):** unique `clerkUserId` linking the application profile to Clerk, and a unique `username`, stored lowercase. The username index is partial, covering only documents that have one, because accounts that haven't finished onboarding don't. A sparse `deletionRequestedAt` index serves the hourly sweep that finishes interrupted account deletions; only accounts with a deletion in progress have the field. Clerk owns credentials and authentication email.
- **Institutions (built):** unique `normalizedName`.
- **Courses (built):** unique `(institutionId, normalizedCode)`, which also serves browsing one school's courses in code order with a code cursor. Revisit if campuses or cross-listed courses need separate entries.
- **Memberships (built):** unique `(userId, courseId)` for following and follow-state checks, plus `(userId, followedAt)` for the followed-course list, which joins courses and institutions with `$lookup`.
- **Histories (built):** unique `(userId, courseId, term)` for an owner's history, another user's visible entries, and review-eligibility checks. Repeated attempts give one user several entries for a course, but only one per term; a null term counts too, so a course is planned without a term only once. Before November 16, 2026 this was a non-unique `(userId, courseId)` index, which let the same course and term be added twice. `(courseId, visibility, status)` and `(visibility, status)` for people filtering; see [search and people filtering](#search-and-people-filtering-built-november-16-2026).
- **Posts (built):** `(courseId, lastActivityAt, _id)` for Overview, which reads every kind in one index range; before December 13, 2026 it merged the sorted runs of `(courseId, kind, lastActivityAt, _id)`, which still serves each channel's Active order. `(courseId, kind, createdAt, _id)` for Newest and Unanswered, added after `explain()` showed them sorting in memory. The unique partial `(courseId, authorId)` index `one_held_review_per_author` enforces one review per user per course, including concurrent submissions. It covers reviews that are published or removed, or deleted after a removal (`removedAt` exists), so deleting a published review lets its author write a new one while deleting a removed one doesn't. It replaced `one_review_per_author`, which covered every review; startup builds the new index first and only then drops the old one, so uniqueness never lapses. Partial indexes accept `$or` and `$in` from MongoDB 6.0. Going back to a release before author deletion means first deleting the deleted reviews whose author wrote another, or the old index can't be built. Its course prefix also serves the published-review match for statistics; the local verification used `IXSCAN`.
- **Reviews list (built November 20, 2026):** two partial indexes where `kind = review`, `review_filters_by_createdAt` on `(courseId, reviewData.workload, reviewData.wouldTakeAgain, createdAt, _id)` and `review_filters_by_lastActivityAt` with `lastActivityAt` instead, for the Reviews view's workload and would-take-again filters with Active, Newest, Lowest workload, and Highest workload. The query names each workload and answer pair as its own `$or` branch (at most ten), so every branch is an equality match on the index and MongoDB merges the sorted runs. Asking for `$in` on both fields instead sorted in memory for the workload orders. The cursor is an upper bound plus a `$nor` for the tie, not an `$or`, because the `$or` form made page 2 rescan from the newest review.
- **Own activity (built November 20, 2026):** `(authorId, kind, createdAt, _id)` on `posts` for a profile's Posts (`kind` as `$in`, merged) and Reviews, and `(authorId, createdAt, _id)` on `replies`. Replies are limited before joining their posts, so a page reads at most 21 replies; one under a removed post is dropped afterwards and the cursor still moves past it.
- **Replies (built):** `(postId, _id)` for a thread's replies in the order they were written. ObjectIds sort by creation time to the second, and within a second only when one server process wrote them, which holds while the app runs as a single instance; the thread page doesn't depend on a nested reply following its parent. A link to a reply reads it, and then its top-level reply, with `{ _id, postId }` on the same index, one key and one document each. Unique `(authorId, submissionId)` so a retried submission is stored once.
- **Reactions (built):** unique `(postId, replyId, emoji, userId)`, so a person uses each emoji once per target, including under concurrent requests. Its `postId` prefix also serves a thread's counts; the local verification used `IXSCAN`.
- **Mentions (built):** `(mentions.userId, createdAt, _id)` on both `posts` and `replies`, so the Mentions list reads each side as an index range, newest first; the local verification used `IXSCAN` on the replies side.
- **Moderator assignments (built):** unique `(courseId, userId)`, so a user is assigned to a course once, and the permission check behind locking and `canLock` reads only that index; the local verification used `IXSCAN`. `userId` serves removing a deleted account's assignments. The admin list sorts the whole small collection by `assignedAt` and joins courses, schools, and usernames with `$lookup`.
- **Profanity terms (built):** unique `(kind, text)`, so a word is listed once as blocked and once at most as allowed.
- **Moderation actions (built):** `(createdAt, _id)` descending for the log, newest first.
- **Invitations (built):** unique `tokenHash`, which redemption looks up, `createdAt` descending for the admin list, and `email` for account deletion.
- **Images (built):** `(state, createdAt)` for the sweep of abandoned uploads, and `(uploaderId, state)` for account deletion.
- **Search (built):** the text indexes `course_text` on courses (`title`, `code`, `description`) and `post_text` on posts (`title`, `bodyMarkdown`), a `normalizedCode` index for code lookup across schools, and the history indexes above for people filtering. Atlas Search stays deferred.

I don't want every imaginable index created 'just in case.' Seed believable fictional data, look at the actual query shapes and plans, and add indexes that solve real problems.

## Queries the app makes

1. **Course overview:** show recent activity across the course's Questions, Reviews, and Discussion views, with stable pagination. (The Home feed across followed courses is deferred.)
2. **Course view:** list one kind of post for a course, newest activity first, with an Unanswered filter for questions.
3. **My history:** show all of my entries, including private fields and visibility controls.
4. **Someone else's history:** return only Visible entries and permitted fields, with clear self-reported labels.
5. **People search:** filter using visible history, never privately recorded courses or hidden-entry counts.
6. **Review eligibility:** check whether the author has a qualifying Taking/Took entry, regardless of membership.
7. **Course statistics:** aggregate published reviews, not grades or history records.
8. **Moderation:** check the moderator's assignment for the post's course before a lock, removal, or restore. (Report queues are delegated.)
9. **Search:** filter posts and courses by context without including private information in matches or snippets.
10. **My activity:** my own posts, replies, and reviews across courses, newest first, with Load more. Only the owner can ask for this list.
11. **Filtered reviews:** a course's reviews with one workload or one would-take-again answer, ordered by activity, date, or workload.

## Search and people filtering (built November 16, 2026)

One search page with four scopes: **Everything**, **Courses**, **Posts**, and **People**. Communities stay deferred. Everything shows the top few of each kind with a link to its full list. Results come from `GET /api/search`, and the page renders the first set on the server. Every list is bounded: 20 results per page and at most five pages, which is plenty for a course catalog and keeps text search cheap without needing cursors over relevance scores.

**Courses.** If the query normalizes to something that looks like a course code (letters followed by digits, such as `cisy 2253` becoming `CISY2253`), match `normalizedCode` by prefix. With a school chosen, that uses the existing `(institutionId, normalizedCode)` index; across all schools it needs a `normalizedCode` index. Otherwise use a text index on `title` (weight 3), `code` (2), and `description` (1), sorted by text score. The school filter defaults to the searcher's primary school, and the empty state offers **Search all schools**, as in the mockup.

**Posts.** A text index on `title` (weight 3) and `bodyMarkdown` (1), leaving out removed and deleted posts, sorted by text score and then `lastActivityAt`. Posts are visible to every admitted user, so the only privacy rule is excluding removed and deleted ones. The snippet is cut on the server from the body's plain text, which `MarkdownRenderer` reads without formatting, link addresses, or code blocks, around the first matched word, at about 160 characters, on word boundaries. Results show the course code, the post kind, and the author, like the mockup. A course filter narrows posts to that course; each course header's **Search this course** opens Posts with the course and its school already chosen.

**People.** This is the lab's user filtering, and the strictest part. Filters: name or username, school, course, and history status. The rules:

- **Only visible history entries are ever queried.** Every pipeline over `academicHistories` starts with `visibility: 'visible'`, so a private entry can't match, count, or appear in a result.
- **Course and status filters** run against `academicHistories` (`courseId`, `visibility: 'visible'`, `status`), group by `userId`, then `$lookup` the users. That needs a `(courseId, visibility, status)` index, which replaces the deferred `(courseId, visibility)` one. A status filter across all schools has no course to start from, so it uses `(visibility, status)`; without it `explain()` showed a collection scan.
- **School filter:** a person matches if their primary school is that school and isn't hidden, *or* they have a visible entry for one of that school's courses. A hidden primary school never matches, as the privacy table requires. A course filter has to belong to the chosen school; one left over from another school is dropped instead of overriding the school.
- **Name filter:** a username prefix, or the start of a word in the display name, case-insensitively. Matching either one can't use an index, so a name-only search scans the accounts. It's acceptable while the other filters and the 20-result limit bound the work, and `explain()` will show whether that stays true.
- **Who appears:** only admitted, active, onboarded accounts. Suspended users and accounts without a profile never appear.
- **What a result shows:** username, display name, initials, the primary school only if it isn't hidden, and only the visible entries that matched the filter (course, status, and term, labeled self-reported). Never a count of entries, never a hint that hidden ones exist, and never a private note.

Each index was checked with `explain()` against the demo data, and the plans are in the [verification log](../implementation/verification-log.md).

## Review aggregation example

The statistics match visible, nonremoved posts where `kind = review` and `courseId` matches the chosen course, then group those reviews to calculate the review count, average workload (1 to 5), and percentage of people who said they'd take it again (yes/no). If a field can ever be missing, exclude it from that average and show the actual denominator rather than pretending everybody answered. **Private history and notes must never be involved.**

**Built:** `ReviewRepository.getStatistics()` matches `courseId`, `kind: review`, and `state: published`, then groups for count, average workload, and the average of 100/0 for would-take-again. Every review requires both ratings. An empty result returns count 0 and null averages. It doesn't join users, so a deleted account's published reviews keep counting.

## Why academic history has its own collection

My approved proposal to Professor Enke said I'd like to explore **embedded documents for academic histories**. I compared that with a separate `academicHistories` collection and chose the separate collection (November 8, 2026). This is the comparison I'll walk through in the demonstration.

| | Embedded array in `users` | Separate `academicHistories` collection |
| --- | --- | --- |
| Matches the proposal | Yes | No; explain the change |
| Size | Bounded; a student has dozens of entries, not thousands | No limit |
| Owner's history | One document read | One indexed query on `userId` |
| People filtering | `$elemMatch` on visible entries with a multikey index | Query histories, then join or look up users |
| Hiding private entries | `$filter` in an aggregation projection, so private entries and notes never leave MongoDB | Ordinary query filter on `visibility` |
| Editing one entry | Array filters or positional updates | Ordinary single-document updates |
| Risk | A careless `find` on `users` returns private notes | Less risk of returning private data by accident |

Embedding would have kept the proposal's promise and made an owner's history one read. What decided it is that `users` is read on every authenticated request and by admin user lists. With embedded entries, each of those queries would have to project out private notes, and forgetting once would leak them. A separate collection keeps private data out of every query that doesn't ask for it. Entries also behave like independent records: each has its own visibility, a course can have several attempts, reviews check eligibility against them, and account deletion removes them without touching the profile.

The demonstration still shows embedding where it fits: review details embedded in review posts, and a user's institutions on their profile. Both are small and owned by one document.

## Why reactions have their own collection

Reactions (built November 19, 2026) could have lived in three places. I compared them and chose a separate `reactions` collection with counts worked out on read.

| | Counts computed from `reactions` | Counts copied onto posts and replies, plus `reactions` | Reactor ids in an array on the post or reply |
| --- | --- | --- | --- |
| One of each emoji per person | Unique index | Unique index | `$addToSet` only; a unique index can't enforce it inside one document |
| A toggle | One insert or delete | A transaction to keep the count in step | One update |
| Reading a thread | One aggregation grouped by target and emoji | No extra read | Arrays grow with every reactor |
| Risk | An extra query per thread load | Counts drift; a count field invites sorting | Post documents grow without limit |

Only the thread page shows counts, so a stored copy would save nothing on the lists while costing a transaction per toggle. Keeping counts off `posts` also means nothing that orders, filters, or aggregates posts, including review statistics, has a reaction field to read. Review threads take no reactions at all. Account deletion deletes the account's reactions. Posts and replies are never removed from the database, so their reactions stay: a removed or deleted post keeps them, but they can't be read or changed while the post isn't visible. Reactions have no `userId` index, so account deletion scans the collection, which is fine while it is small and deletions are rare.

## Why mentions live on posts and replies

Mentions (built November 20, 2026) store `mentions: [{ userId, username }]` on the post or reply that holds them, rather than in a `mentions` collection. The server checks each `@username` before the write and saves the result with the text in the same insert, so a post can never be stored without its mentions, or the reverse. The list then reads both collections with one `$unionWith` aggregation, each side an index range, and drops removed or deleted posts and replies on them with the same `state` filter as everything else. A separate collection would add a second write, and a reply's transaction would need to cover it, for no state of its own: mentions have no read or unread flag.

The username sits beside the id so a thread renders mention links without a lookup; usernames can't be changed. Reviews take no mentions in their own text, which can be edited, but replies on a review thread can mention people. Account deletion pulls the deleted account's entries from `mentions`, so the `@username` stays as text without a link.

## Edge cases we shouldn't ignore

A student might take the same course twice or change a status from Planning to Taking to Took. Two institutions can have identically named courses; there may also be cross-listed classes. The [product spec](../product/product-spec.md) now settles deleted accounts, removed posts, and review snapshots when a history entry changes. Uploads nobody publishes within a day are deleted by a sweep that runs every hour and after each upload, bytes first and then the record, so a failed deletion is retried. Losing moderator permission takes effect on the next request, since every lock checks the assignment; an open page keeps showing the button until it reloads.

## Talking through the database with Professor Enke

He evaluates the deployed site with his own account rather than a scripted demo, so this is what I'd point to when we discuss it:

- **Documents and boundaries:** the collections table above, and why [history](#why-academic-history-has-its-own-collection) and [reactions](#why-reactions-have-their-own-collection) are separate collections while [mentions](#why-mentions-live-on-posts-and-replies), review details, and attached images are embedded.
- **Indexes:** every index above exists for a query the app makes. The [verification log](../implementation/verification-log.md) records `explain()` plans for the ones behind the main reads: on Atlas for search and people filtering, and on local copies of the data for history, threads, reviews, mentions, and moderator checks.
- **Privacy in queries:** people search reads only `visibility: 'visible'` history entries, so a private entry can't match, count, or appear, for anyone, administrators included.
- **Aggregation:** the [review statistics](#review-aggregation-example), which read published reviews only.
- **Transactions:** Atlas Free is a replica set, so redeeming an invitation, moderation actions with their log entries, and account deletion's MongoDB changes each run in one transaction. Clerk isn't part of that transaction: account deletion removes the Clerk identity as the transaction's last step, so a Clerk failure leaves everything to retry, and if Clerk succeeds but the commit fails, an hourly sweep finishes any deletion whose Clerk identity is gone. Realtime doesn't use change streams: the server publishes a Socket.IO notice after its own write succeeds.
