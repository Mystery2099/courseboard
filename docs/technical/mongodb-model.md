# MongoDB model and the queries it needs to support

**Status:** Describes the built model as of December 14, 2026; sections marked **built** record what the code does. I want to be able to explain *why* I modeled the data this way, so the decisions come from the actual queries and privacy rules rather than copying a relational schema into MongoDB or embedding absolutely everything.

## A few rules before choosing collections

A course belongs to a particular institution, and its code alone isn't necessarily unique across schools. A student's self-reported history entry is different from following the course's discussion space, while a published review is its own piece of content, not simply a history entry made public. Queries and statistics must respect that separation, especially because grades and private notes should never become part of review aggregates.

Embedding can be useful when the data is small, bounded, and really owned by one document. If entries need their own visibility, filtering, independent lifecycle, or frequent updates, a referenced collection may make more sense. I want the final design to justify those tradeoffs, not just say 'MongoDB is document-oriented.'

## Collections

| Collection | Fields | What to watch |
| --- | --- | --- |
| `users` | `_id`, clerkUserId, role, status, admittedByInvitationId, admittedAt, username, displayName, primaryInstitutionId, primaryInstitutionHidden, mediaLinksShown, onboardedAt, lastVisitedCourseId, deletionRequestedAt, deletedAt | Application profile linked to Clerk; credentials stay in Clerk. Onboarding sets username, display name, and primary institution together. `primaryInstitutionHidden` and `mediaLinksShown` stay absent until toggled. `lastVisitedCourseId` resumes the last course after sign-in. `admittedByInvitationId` is null for the bootstrap admin. See [account deletion retention](#account-deletion-and-retained-fields) below |
| `institutions` | `_id`, name, normalizedName, createdAt | Used for course identity and discovery |
| `courses` | `_id`, institutionId, code, normalizedCode, title, description, createdAt | Don't identify courses by code alone. A course is also its discussion space: posts, follows, and moderator assignments reference `courseId`. A separate `spaces` collection was removed on December 6, 2026; see [data model simplification](data-model-simplification.md) |
| `memberships` | `_id`, userId, courseId, followedAt | Following a course; independent of academic history |
| `academicHistories` | `_id`, userId, courseId, status, term `{ season, year }` (null only while Planning), visibility, privateNote, createdAt, updatedAt | Its own collection, not embedded in `users`; see [below](#why-academic-history-has-its-own-collection). `privateNote` is only ever returned to the owner and is stored encrypted ([field encryption](security-and-recovery.md#field-encryption)). Grades are deferred |
| `posts` | `_id`, courseId, kind (`question`/`discussion`/`review`), authorId, title, bodyMarkdown, replyCount, acceptedReplyId, lockedAt, createdAt, lastActivityAt, state, removedAt, removedById, deletedAt, reviewData, editedAt, mentions, images | Questions, discussions, and reviews. `replyCount` and `acceptedReplyId` live on the post so lists never read replies. Reviews embed status, term, workload, and would-take-again. `mentions` is on questions and discussions only; see [post states](#post-removal-and-deletion-states) and [mentions](#why-mentions-live-on-posts-and-replies) below |
| `replies` | `_id`, postId, parentReplyId, authorId, bodyMarkdown, submissionId, createdAt, editedAt, mentions, images, state, deletedAt, lastReactionWriteId | Their own collection, because a thread's replies are unbounded and paged. `parentReplyId` is null or a top-level reply of the same post, so nesting stops at one level |
| `reactions` | `_id`, postId, replyId, userId, emoji, createdAt | Built. One document per person, emoji, and target; `replyId` is null for the post itself. Counts are worked out when a thread is read, never stored on posts or replies; see [below](#why-reactions-have-their-own-collection) |
| `invitations` | `_id`, email (encrypted), emailHash (keyed hash), tokenHash, createdByUserId, createdAt, expiresAt, revokedAt, redeemedAt, redeemedByClerkUserId | Built. Only the SHA-256 hash of the token is stored, so a link can't be shown again after it's created. The email is stored encrypted with a keyed hash beside it ([field encryption](security-and-recovery.md#field-encryption)). Redeeming matches that hash against the account's verified Clerk addresses and marks the invitation used in the same transaction that admits the account |
| `encryptionKeyChecks` | `_id` (`fieldEncryption`), check | One document holding a value encrypted with the database's field encryption key, so a start with any other key is refused ([field encryption](security-and-recovery.md#field-encryption)) |
| `moderatorAssignments` | `_id`, userId, courseId, assignedBy, assignedAt | Built. Its own collection, because the role in `users` is platform-wide while an assignment covers one course |
| `moderationActions` | `_id`, kind, actorId, courseId, postId, memberId, reason, note, createdAt | Built. Append-only audit entry written in the same transaction as each removal, restoration, lock, unlock, suspension, or reinstatement. Names, titles, and course codes are joined on read; deleted accounts show as "Deleted user" and deleted posts as "Deleted post" |
| `images` | `_id`, uploaderId, postId, replyId, state (`uploading`/`pending`/`attached`/`deleting`), objectKey, byteSize, width, height, createdAt | Built. Records only; bytes live in private R2 under `objectKey`. Posts and replies embed `{ imageId, altText, width, height }` so threads render without reading this collection. See [image ownership and cleanup](#image-ownership-and-cleanup) below |
| `profanityTerms` | `_id`, kind (`blocked`/`allowed`), text, createdById, createdAt | Built. The Word filter list, stored lowercase in the matcher's normalized form. At most 500 entries, read whole into one cached matcher, so it needs no query index beyond the unique `(kind, text)` that refuses a repeat |
| `imageStorageUsage` | `_id` (`r2`), usedBytes | Built. One counter, changed in the same transaction as image records, so a conditional `$inc` enforces the 9.5 GB limit without overshooting |

Reports are [delegated](../implementation/delegated-work.md), so there's no `reports` collection.

### Account deletion and retained fields

Deleting an account sets `status` to `deleted` with `deletedAt`, nulls `admittedByInvitationId`, and strips every profile field so retained posts, replies, reviews, and moderation entries join to a nameless tombstone ("Deleted user"). Four structural fields stay: `_id`, `clerkUserId` (required by its unique index; the Clerk identity itself is deleted as the transaction's last step), `role`, and `admittedAt`. Every invitation to the email that admitted the account is deleted too. While a deletion is running, `deletionRequestedAt` is set so an hourly sweep can finish any deletion where Clerk succeeded but MongoDB didn't commit.

### Post removal and deletion states

- **Published:** new posts start with `state: 'published'` (older documents without a `state` remain readable).
- **Removed (moderator/admin):** sets `state: 'removed'`, `removedAt`, and `removedById`. Restoring flips `state` back to `published` and unsets both fields.
- **Deleted (author):** sets `state: 'deleted'` and `deletedAt`, empties `title` and `bodyMarkdown`, and unsets `mentions`, `images`, `reviewData`, and `editedAt`. Replies stay, and any prior `removedAt` / `removedById` fields stay too: a visible post becomes a **Deleted post** placeholder with readable replies, while `removedAt` keeps a previously removed thread completely hidden.

### Reply deletion

A live reply has no `state`. Author deletion sets `state: 'deleted'` and `deletedAt`, empties `bodyMarkdown`, and unsets `mentions`, `images` and `lastReactionWriteId`. The placeholder keeps the author, time, parent and submission ID so links, nested replies and retries still work. The same transaction drops the reply's reactions, releases its images, decrements the post's reply count (never below zero) and clears acceptance if it points to that reply. Adding a reaction writes its ID to `lastReactionWriteId` so that a concurrent deletion conflicts with the insert.

### Image ownership and cleanup

After Sharp processes an upload, the record is inserted as `uploading` with `postId: null` and becomes `pending` once R2 stores the bytes. Creating a post or reply claims it and sets `postId` in the same transaction. A reply's image stores the parent post's ID in `postId` as well, so removing a post hides every image in its thread. Deleting a post or reply moves its own images to `deleting` in the same transaction and deletes them from R2 immediately afterward (any failure is retried by the hourly sweep once a day old). A post's own image loads only while the post is visible; replies' images keep loading under a deleted post's placeholder.

## Indexes

- **Users (built):** unique `clerkUserId` linking the application profile to Clerk, and a unique `username`, stored lowercase. The username index is partial, covering only documents that have one, because accounts that haven't finished onboarding don't. A sparse `deletionRequestedAt` index serves the hourly sweep that finishes interrupted account deletions; only accounts with a deletion in progress have the field. Clerk owns credentials and authentication email.
- **Institutions (built):** unique `normalizedName`.
- **Courses (built):** unique `(institutionId, normalizedCode)`, which also serves browsing one school's courses in code order with a code cursor. Revisit if campuses or cross-listed courses need separate entries.
- **Memberships (built):** unique `(userId, courseId)` for following and follow-state checks, plus `(userId, followedAt)` for the followed-course list, which joins courses and institutions with `$lookup`.
- **Histories (built):** unique `(userId, courseId, term)` for an owner's history, another user's visible entries, and review-eligibility checks. Repeated attempts give one user several entries for a course, but only one per term; a null term counts too, so a course is planned without a term only once. Before November 16, 2026 this was a non-unique `(userId, courseId)` index, which let the same course and term be added twice. `(courseId, visibility, status)` and `(visibility, status)` for people filtering; see [search and people filtering](#search-and-people-filtering-built-november-16-2026).
- **Posts (built):** `(courseId, lastActivityAt, _id)` for Overview, which reads every kind in one index range; before December 13, 2026 it merged the sorted runs of `(courseId, kind, lastActivityAt, _id)`, which still serves each channel's Active order. `(courseId, kind, createdAt, _id)` for Newest and Unanswered, added after `explain()` showed them sorting in memory. The unique partial `(courseId, authorId)` index `one_held_review_per_author` enforces one review per user per course, including concurrent submissions. It covers reviews that are published or removed, or deleted after a removal (`removedAt` exists), so deleting a published review lets its author write a new one while deleting a removed one doesn't. It replaced `one_review_per_author`, which covered every review; startup builds the new index first and only then drops the old one, so uniqueness never lapses (the same build-then-drop pattern used during the [data model simplification](data-model-simplification.md#changing-existing-data)). Partial indexes accept `$or` and `$in` from MongoDB 6.0. Going back to a release before author deletion means first deleting the deleted reviews whose author wrote another, or the old index can't be built. Its course prefix also serves the published-review match for statistics; the local verification used `IXSCAN`.
- **Reviews list (built November 20, 2026):** two partial indexes where `kind = review`, `review_filters_by_createdAt` on `(courseId, reviewData.workload, reviewData.wouldTakeAgain, createdAt, _id)` and `review_filters_by_lastActivityAt` with `lastActivityAt` instead, for the Reviews view's workload and would-take-again filters with Active, Newest, Lowest workload, and Highest workload. The query names each workload and answer pair as its own `$or` branch (at most ten), so every branch is an equality match on the index and MongoDB merges the sorted runs. Asking for `$in` on both fields instead sorted in memory for the workload orders. The cursor is an upper bound plus a `$nor` for the tie, not an `$or`, because the `$or` form made page 2 rescan from the newest review.
- **Own activity (built November 20, 2026):** `(authorId, kind, createdAt, _id)` on `posts` for a profile's Posts (`kind` as `$in`, merged) and Reviews, and `(authorId, createdAt, _id)` on `replies`. Replies are limited before joining their posts, so a page reads at most 21 replies; one under a removed post is dropped afterwards and the cursor still moves past it.
- **Replies (built):** `(postId, _id)` for a thread's replies in the order they were written. ObjectIds sort by creation time to the second, and within a second only when one server process wrote them, which holds while the app runs as a single instance; the thread page doesn't depend on a nested reply following its parent. A link to a reply reads it, and then its top-level reply, with `{ _id, postId }` on the same index, one key and one document each. Unique `(authorId, submissionId)` so a retried submission is stored once.
- **Reactions (built):** unique `(postId, replyId, emoji, userId)`, so a person uses each emoji once per target, including under concurrent requests. Its `postId` prefix also serves a thread's counts; the local verification used `IXSCAN`.
- **Mentions (built):** `(mentions.userId, createdAt, _id)` on both `posts` and `replies`, so the Mentions list reads each side as an index range, newest first; the local verification used `IXSCAN` on the replies side.
- **Moderator assignments (built):** unique `(courseId, userId)`, so a user is assigned to a course once, and the permission check behind locking and `canLock` reads only that index; the local verification used `IXSCAN`. `userId` serves removing a deleted account's assignments. The admin list sorts the whole small collection by `assignedAt` and joins courses, schools, and usernames with `$lookup`.
- **Profanity terms (built):** unique `(kind, text)`, so a word is listed once as blocked and once at most as allowed.
- **Moderation actions (built):** `(createdAt, _id)` descending for the log, newest first, paged with a date-and-id cursor. `(courseId, createdAt, _id)` for a course moderator's log, which merges the sorted runs of their courses (`SORT_MERGE` over `IXSCAN` locally), and `(kind, createdAt, _id)` for the still-removed list, which reads only removals and joins each post's state before the limit.
- **Invitations (built):** unique `tokenHash`, which redemption looks up, `createdAt` descending for the admin list, and `emailHash` for redemption and account deletion. The startup field encryption migration drops the old plaintext `email` index.
- **Images (built):** `(state, createdAt)` for the sweep of abandoned uploads, and `(uploaderId, state)` for account deletion. The admin image list pages on `_id`, newest first, which is creation order while the app runs as a single instance.
- **Search (built):** the text indexes `course_text` on courses (`title`, `code`, `description`) and `post_text` on posts (`title`, `bodyMarkdown`), a `normalizedCode` index for code lookup across schools, and the history indexes above for people filtering. Atlas Search stays deferred.

I don't want every imaginable index created 'just in case.' Seed believable fictional data, look at the actual query shapes and plans, and add indexes that solve real problems.

## Queries the app makes

1. **Course overview:** show recent activity across the course's Questions, Reviews, and Discussion views, with stable pagination. (There is no cross-course Home feed; profile Activity covers the caller's own posts.)
2. **Course view:** list one kind of post for a course, newest activity first, with an Unanswered filter for questions.
3. **My history:** show all of my entries, including private fields and visibility controls.
4. **Someone else's history:** return only Visible entries and permitted fields, with clear self-reported labels.
5. **People search:** filter using visible history, never privately recorded courses or hidden-entry counts.
6. **Review eligibility:** check whether the author has a qualifying Taking/Took entry, regardless of membership.
7. **Course statistics:** aggregate published reviews, not grades or history records.
8. **Moderation:** check the moderator's assignment for the post's course before a lock, removal, or restore, and list the log for every course or a moderator's own. (Report queues are delegated.)
9. **Search:** filter posts and courses by context without including private information in matches or snippets.
10. **My activity:** my own posts, replies, and reviews across courses, newest first, with Load more. Only the owner can ask for this list.
11. **Filtered reviews:** a course's reviews with one workload or one would-take-again answer, ordered by activity, date, or workload.
12. **Word filter:** read the entire `profanityTerms` collection (at most 500 entries) into an in-memory cached matcher, refreshed when an administrator edits the list.
13. **Background cleanup sweeps:** find day-old unpublished or `deleting` image records using `(state, createdAt)`, and find interrupted account deletions (older than 10 minutes) using sparse `deletionRequestedAt`.
14. **Course members:** a course's administrators, its moderators from `moderatorAssignments`, and students grouped from Visible Taking or Took entries in `academicHistories`, using the existing `(courseId, visibility, status)` index and excluding staff in the same `$match`. Following isn't read, so it never lists anyone.

## Search and people filtering (built November 16, 2026)

One search page with four scopes: **Everything**, **Courses**, **Posts**, and **People**. Communities stay deferred. Everything shows the top few of each kind with a link to its full list. Results come from `GET /api/search`, and the page renders the first set on the server. Every list is bounded: 20 results per page and at most five pages, which is plenty for a course catalog and keeps text search cheap without needing cursors over relevance scores.

**Courses.** If the query normalizes to something that looks like a course code (letters followed by digits, such as `cisy 2253` becoming `CISY2253`), match `normalizedCode` by prefix. With a school chosen, that uses the existing `(institutionId, normalizedCode)` index; across all schools it needs a `normalizedCode` index. Otherwise use a text index on `title` (weight 3), `code` (2), and `description` (1), sorted by text score. The school filter defaults to the searcher's primary school, and the empty state offers **Search all schools**, as in the mockup.

**Course suggestions.** While a course code is typed in Everything or Courses, the search field lists up to five matching courses from `GET /api/search/course-suggestions`, after a 200 ms pause in typing. It is the same anchored `normalizedCode` prefix lookup on the same two indexes, but it also accepts a subject alone, such as `CISY`, which a submitted search sends through the text index. Only catalog fields come back, which every admitted user can already browse, so nothing private can be suggested. Suggestions have their own rate limit, so typing doesn't spend the 120 searches a minute. Arrow keys choose a course and Enter opens it; Enter without a choice, or the phone keyboard's Search key, still submits the text.

**No fuzzy matching.** Typo-tolerant matching was considered and left out on purpose:

- **Course codes are identifiers.** `CISY 2253` and `CISY 2254` are different courses, so a near match is a wrong answer, not a helpful one. Prefix completion helps someone who remembers only the subject without guessing.
- **Plain MongoDB can't do it with an index.** `$text` matches whole stemmed words, and an unanchored or edit-distance regex scans the collection. Doing it properly means Atlas Search (Lucene) indexes, which the free M0 cluster allows only three of, and which share that cluster's limited resources and update a moment behind writes, so a removed post could briefly still match.
- **Free hosting.** Courseboard runs on free plans only. Hosted engines such as Algolia, Typesense, or Meilisearch add another service to sync and secure behind invitations, with request caps or monthly costs.
- **Scale.** One college's catalog is small enough to browse. Across all of SUNY, typo tolerance for titles and names would earn its place; then the path is Atlas Search on a paid tier, keeping prefix lookup for codes and rechecking visibility in MongoDB before showing a post or person.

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

Only the thread page shows counts, so a stored copy would save nothing on the lists while costing a transaction per toggle. Keeping counts off `posts` also means nothing that orders, filters, or aggregates posts, including review statistics, has a reaction field to read. Review threads take no reactions at all. Account deletion deletes the account's reactions. Deleting a reply removes its reactions. A removed or deleted post keeps its own reactions, but they can't be read or changed while the post isn't visible. Reactions have no `userId` index, so account deletion scans the collection, which is fine while it is small and deletions are rare.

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
