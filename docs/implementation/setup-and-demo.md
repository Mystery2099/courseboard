# Setup, access, and demonstration

**Last updated:** December 1, 2026

The demonstration runs on the deployed site, https://courseboard.mathewtech.us. This guide covers how Professor Enke gets an account, the accounts used in the demo, a demo script, and how to set the app up from scratch. Current deployment facts are in the [verification log](verification-log.md#deployment).

## How Professor Enke gets an account

Courseboard is invitation-only. A Clerk account alone can't see anything; the app admits an account only after it redeems an invitation sent to one of its verified email addresses.

1. I sign in as the administrator, open **Admin → Invitations**, enter Professor Enke's college email address, and choose **Create invitation**.
2. I copy the link right away, since it can't be shown again, and email it to him. It works once, only for that email address, and expires after 7 days. If it expires, I create a new one.
3. He opens the link and chooses **Sign up** (or **Sign in** if he already has a Clerk account with that address). He creates a Clerk account with the same email address and a password of at least 15 characters. Clerk emails a code to verify the address, and asks for a new code whenever he signs in on a new device.
4. Back on the invitation page, he chooses **Accept invitation**.
5. Onboarding asks for his school (Alfred State College), then a username and display name, then offers courses to add to his history or follow. Both are optional, and his history entries are private by default.

He starts as a member and can follow along during the demo.

Clerk runs a development instance, so its pages show a "Development mode" badge. That's expected for now ([D21](../planning/decision-register.md)).

## Demo accounts

| Account | Role | Used for |
| --- | --- | --- |
| `@kennedmr` (me) | Administrator, the bootstrap account | Invitations, the course catalog, and assigning moderators |
| `@testaccount` | Member, then moderator of CISY 8503 during the demo | A second signed-in browser for live updates and the moderator step. I keep its password; it's never written in the repository |
| Professor Enke's account | Member | Created from his invitation before the demo, if he wants to follow along |
| `@demo_ana`, `@demo_ben`, `@demo_chloe`, `@demo_dev`, `@demo_elena`, `@demo_farid`, `@demo_student_01`–`24` | Fictional members | Profiles, history, posts, and reviews for searching and filtering. They have no Clerk identity and can't sign in |

The fictional accounts, their history, and the search posts carry `demoSeed: 'search-2026-11-16'`; the [verification log](verification-log.md#testing-notes) explains how to remove them. The sample questions, discussions, and reviews in the current Alfred State courses have no `demoSeed` field. Their titles start with "[Sample".

## Before the demo

- Render's free plan sleeps after about 15 minutes without traffic, and the first request then takes up to a minute. Open https://courseboard.mathewtech.us/api/health a few minutes early; it should report MongoDB as reachable.
- Sign in as `@kennedmr` in one browser and `@testaccount` in a second browser or a separate profile, so both sessions stay independent.
- Open `mongosh` with the Atlas connection string from my local `.env`, and switch to the database: `use academic_platform`. The Atlas Data Explorer works too, but `mongosh` shows `explain()` output more clearly. Every command below only reads.
- Confirm Professor Enke's invitation was redeemed, or create a new one.

## Demo script

About 15 minutes. Each step names what to show and what it demonstrates.

### 1. MongoDB documents

Show a course, one of its reviews, and a history entry:

```js
const course = db.courses.findOne({ code: 'CISY 8503' });
course;
db.posts.findOne({ courseId: course._id, kind: 'review', state: 'published' });
db.academicHistories.findOne(
	{ courseId: course._id, visibility: 'visible' },
	{ _id: 0, courseId: 1, status: 1, term: 1, visibility: 1 }
);
```

Points to make:

- The course references its institution and its one discussion space by id.
- The review is a post with an embedded `reviewData` (status, term, workload, would-take-again). It's small and owned by that post, so it's embedded.
- History entries live in their own collection, not in `users`, so private entries and notes never ride along on the user reads that happen on every request. The [MongoDB model](../technical/mongodb-model.md#why-academic-history-has-its-own-collection) has the comparison with embedding, which my proposal originally suggested.

### 2. An indexed filter

People search filters by course and status using only visible history entries:

```js
db.academicHistories
	.find({ courseId: course._id, visibility: 'visible', status: 'took' })
	.explain('executionStats');
```

The winning plan is an `IXSCAN` on `courseId_1_visibility_1_status_1`, and `totalKeysExamined` equals `nReturned`: MongoDB reads only matching entries. Because every people-search read of academic history includes `visibility: 'visible'`, a private entry can't match, count, or appear. Then show the same filter in the app: **Search → People**, school Alfred State College, course CISY 8503, status Took.

### 3. Review statistics

The aggregation behind a course's Reviews view:

```js
db.posts.aggregate([
	{ $match: { courseId: course._id, kind: 'review', state: 'published' } },
	{
		$group: {
			_id: null,
			reviewCount: { $sum: 1 },
			averageWorkload: { $avg: '$reviewData.workload' },
			wouldTakeAgainPercentage: { $avg: { $cond: ['$reviewData.wouldTakeAgain', 100, 0] } }
		}
	},
	{ $project: { _id: 0 } }
]);
```

Compare the result with the numbers at the top of CISY 8503's **Reviews** view. It reads only published reviews: never grades, private history, or notes. Its `explain()` shows the `$match` using the `courseId` prefix of the `one_review_per_author` index.

### 4. WebSockets

1. Open the same unlocked CISY 8503 question in both browsers. Pick one with fewer than 30 replies, so every reply is loaded and new ones appear live.
2. Reply as `@testaccount`. The reply appears in `@kennedmr`'s browser without a reload, at the end of the thread, or behind a notice while reading earlier replies.
3. React to the reply with an emoji in one browser; the count changes in the other.
4. Post a new question as one account while the other is on the course's Overview; **Show 1 new post** appears.

Updates are sent through Socket.IO over WebSockets only after MongoDB saves the write. A browser whose socket stays disconnected for three seconds shows Reconnecting… above the page and refreshes when it comes back. An offline browser says so, and anything sent meanwhile fails with that reason and keeps its text.

### 5. Administrator → moderator → member

1. As `@testaccount`, open a CISY 8503 thread: there's no **Lock thread** option, because members can't lock.
2. As `@kennedmr`, open **Admin → Moderators** and assign `@testaccount` to CISY 8503.
3. Back as `@testaccount`, reload the thread and choose **Lock thread**. Show that `@kennedmr` sees it locked live and can no longer reply.
4. Show that `@testaccount` has no lock option in another course, then go back to the CISY 8503 thread and unlock it as `@testaccount`.
5. Show the assignment in MongoDB with the query below, then remove it from **Admin → Moderators**.

Only administrators reach **Admin**. The platform role (`member` or `administrator`) lives on the `users` document; a moderator assignment is a separate `moderatorAssignments` document for one course. Administrators can lock in every course; a member needs an assignment, which is checked on every lock request:

```js
const testAccount = db.users.findOne({ username: 'testaccount' });
db.moderatorAssignments.find(
	{ userId: testAccount._id, courseId: course._id },
	{ _id: 0, userId: 1, courseId: 1, assignedAt: 1 }
);
```

Content reports are still planned, so they aren't part of this demo.

## Running it yourself

### Requirements

- **Node.js 24**, as CI and Render use. `package.json` allows newer versions, but Node 25 and later no longer include Corepack, so install it separately there.
- **pnpm 12.8.1**, the version pinned in `package.json`. Run `corepack enable` and Corepack installs it.
- **A MongoDB replica set.** Creating a course and redeeming an invitation use transactions, which need a replica set. A free Atlas cluster already is one. Locally, start `mongod` with `--replSet` and run `rs.initiate()` once.
- **A Clerk application**, free.
- `mongosh` for the database parts of the demo.

### Clerk

1. Create an application in the Clerk dashboard.
2. Under **User & authentication**, leave sign-ups open, since Courseboard handles invitations itself. Require an email address, verified with an email code, and require a password. Leave Clerk usernames off; Courseboard asks for its own during onboarding. Production also sets a 15-character minimum password length.
3. Copy the publishable key and secret key from **API keys** into `.env`.

The Content Security Policy takes Clerk's host from the publishable key when the app is built, so changing keys needs a rebuild.

### Environment variables

Copy `.env.example` to `.env` and fill it in:

| Variable | Value |
| --- | --- |
| `PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (`pk_test_…` for a development instance) |
| `CLERK_SECRET_KEY` | Clerk secret key |
| `MONGODB_URI` | MongoDB connection string, including credentials |
| `MONGODB_DATABASE_NAME` | Database name; defaults to `academic_platform` |
| `BOOTSTRAP_ADMINISTRATOR_CLERK_USER_ID` | Optional. Clerk user ID of the first administrator (`user_…`) |
| `BODY_SIZE_LIMIT` | `9M`, read by the built server only. adapter-node otherwise refuses bodies over 512 KB, which would turn away most image uploads |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Optional, all four or none. A private Cloudflare R2 bucket for image bytes and an API token limited to it. Without all four, image uploads are off; a partial set also logs an error |

On Render, `render.yaml` sets the Node version, the database name, `PROTOCOL_HEADER`, and `BODY_SIZE_LIMIT` (9 MB, for image uploads). The Clerk keys, MongoDB URI, bootstrap ID, and R2 settings are entered in the Render dashboard.

### Image storage

1. In the Cloudflare dashboard, create a private R2 bucket used only for images, with the Standard storage class. Give each database its own bucket: local development against a local database uses a separate bucket (or none), so recovering one never touches the other's images.
2. Under **R2 → API Tokens**, create a token with **Object Read & Write** on that bucket only, and copy its access key ID and secret into the R2 variables. The account ID is in the bucket's S3 endpoint.

### First administrator

1. Run `pnpm install`, then `pnpm dev`, and open http://localhost:5173.
2. Choose **Sign in**, then **Sign up** on Clerk's page. After signing up, the app says "Your account doesn't have access yet"; that's expected.
3. Copy the account's user ID from **Users** in the Clerk dashboard into `BOOTSTRAP_ADMINISTRATOR_CLERK_USER_ID`, then restart the server.
4. Reload. On its first signed-in request, that account is admitted as an administrator, with no invitation.

The bootstrap only works for a Clerk account that has never been admitted; an account that already has a MongoDB profile, even an invited member who hasn't finished onboarding, isn't promoted. Changing the variable later doesn't demote anyone, and there's no way to make another administrator in the app; everyone else joins through an invitation as a member.

### Course catalog

The demo catalog is loaded by an administrator, not a script, because Render's free plan has no shell. On a new database, onboarding shows the administrator **Load demo catalog**; afterward, use **Admin → Course catalog**. It adds Alfred State College and six fictional schools with their courses, each with its discussion space, and skips entries that already exist, so it's safe to run again. The server creates the indexes when it starts.

The fictional accounts, histories, and posts in the shared Atlas database were added directly for search checks and aren't reproducible from the app yet; the [roadmap](roadmap-and-acceptance.md) tracks that.

### Production

`pnpm build`, then `pnpm start`. Over plain HTTP on localhost, Clerk's sign-in fails unless `PROTOCOL_HEADER` is set and every request sends that header, as the [testing notes](verification-log.md#testing-notes) explain; `pnpm dev` avoids this. Render starts `node server/ProductionServer.js` directly. It builds with `corepack enable && pnpm install --frozen-lockfile && pnpm build` and deploys `master` only after CI passes. Local checks are in the [README](../../README.md#where-to-start).

## Free-tier limits

Everything runs on free plans. Whether any provider has asked for a card is still [unverified](verification-log.md#not-verified-yet).

- **Render Free:** sleeps after about 15 minutes idle, with a cold start of up to a minute; 750 instance hours a month, enough for one service.
- **MongoDB Atlas Free (M0):** 512 MB of storage and shared resources.
- **Cloudflare R2 Free:** 10 GB of storage, 1 million writes and 10 million reads a month, and no download fees. The app stops accepting images at 9.5 GB, since R2 bills past the free tier instead of refusing.
- **Clerk development instance:** a "Development mode" badge and a cap on users, far more than this class needs.

Limits can change, so check the providers' pages before relying on these.
