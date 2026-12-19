# Setup and access

**Last updated:** December 14, 2026

Courseboard runs at https://courseboard.mathewtech.us. This guide covers how Professor Enke gets an account, the accounts already on the site, and how to set the app up from scratch. Current deployment facts are in the [verification log](verification-log.md#deployment).

## How Professor Enke gets an account

Courseboard is invitation-only. A Clerk account alone can't see anything; the app admits an account only after it redeems an invitation sent to one of its verified email addresses.

1. I sign in as the administrator, open **Admin → Invitations**, enter Professor Enke's college email address, and choose **Create invitation**.
2. I copy the link right away, since it can't be shown again, and email it to him. It works once, only for that email address, and expires after 7 days. If it expires, I create a new one. His current invitation was created on December 19, 2026 and **expires on December 26, 2026**.
3. He opens the link and chooses **Sign up** (or **Sign in** if he already has a Clerk account with that address). He creates a Clerk account with the same email address and a password of at least 15 characters. Clerk emails a code to verify the address, and asks for a new code whenever he signs in on a new device.
4. Back on the invitation page, he chooses **Accept invitation**.
5. Onboarding asks for his school (Alfred State College), then a username and display name, then offers courses to add to his history or follow. Both are optional, and his history entries are private by default.

He starts as a member, like any other student. Render's free plan sleeps after about 15 minutes without traffic, so the first page can take up to a minute to load.

Clerk runs a development instance, so its pages show a "Development mode" badge. That's expected for this lab submission ([decision register](../planning/decision-register.md)).

## Accounts on the site

| Account | Role | Notes |
| --- | --- | --- |
| `@kennedmr` (me) | Administrator, the bootstrap account | Invitations, the course catalog, moderators, and the word filter |
| `@testaccount` | Member | My second account for checks that need two people. I keep its password; it's never written in the repository |
| `@test_admin` | Administrator | Test account for Professor Enke, `courseboard.admin@example.com`. Promoted in MongoDB, since the app has no way to make another administrator |
| `@test_moderator` | Member, course moderator of CISY 8503 | Test account for Professor Enke, `courseboard.moderator@example.com` |
| `@test_student` | Member | Test account for Professor Enke, `courseboard.student@example.com` |
| `@demo_ana`, `@demo_ben`, `@demo_chloe`, `@demo_dev`, `@demo_elena`, `@demo_farid`, `@demo_student_01`–`24` | Fictional members | Profiles, history, posts, and reviews so search and filtering have something to find. They have no Clerk identity and can't sign in |

The fictional accounts, their history, and their posts carry `demoSeed: 'search-2026-11-16'`; the [verification log](verification-log.md#testing-notes) explains how to remove them. The sample questions, discussions, and reviews in the current Alfred State courses have no `demoSeed` field. Their titles start with "[Sample".

The three `@test_` accounts use `example.com` addresses, which can't receive mail, so nobody can sign in to them with an email code or reset their passwords. Clerk's client trust is bypassed for them, so the password alone signs in from a new device. Their passwords went to Professor Enke with the submission and are never written in the repository.

## Running it yourself

### Requirements

- **Node.js 24**, as CI and Render use. `package.json` allows newer versions, but Node 25 and later no longer include Corepack, so install it separately there.
- **pnpm 12.8.1**, the version pinned in `package.json`. Run `corepack enable` and Corepack installs it.
- **A MongoDB replica set.** Redeeming an invitation, publishing a post or reply, uploading an image, moderation, and deleting an account use transactions, which need a replica set. A free Atlas cluster already is one. Locally, start `mongod` with `--replSet` and run `rs.initiate()` once.
- **A Clerk application**, free.
- `mongosh`, optionally, to inspect the database.

### Clerk

1. Create an application in the Clerk dashboard.
2. Under **User & authentication**, leave sign-ups open, since Courseboard handles invitations itself. Require an email address, verified with an email code, and require a password. Leave Clerk usernames off; Courseboard asks for its own during onboarding. The deployed site also configures a 15-character minimum password length in Clerk.
3. Copy the publishable key and secret key from **API keys** into `.env`.

The Content Security Policy takes Clerk's host from the publishable key when the app is built, so changing keys needs a rebuild.

### Environment variables

Copy `.env.example` to `.env` and fill it in. SvelteKit checks the app's variables against `src/env.ts` when it builds and starts, so a malformed value stops it.

| Variable | Required | What it's for |
| --- | --- | --- |
| `PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key (`pk_test_…` for a development instance). The CSP reads it at build time |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key |
| `MONGODB_URI` | Yes | MongoDB connection string, including credentials |
| `MONGODB_DATABASE_NAME` | No | Database name; defaults to `academic_platform` |
| `FIELD_ENCRYPTION_KEY` | Yes | 32 random bytes in base64 (`openssl rand -base64 32`) that encrypt private notes and invitation email addresses. Everything that uses the same database needs the same key, and losing it loses those fields. A local database gets its own key; against Atlas, use Render's. The all-zero value in `.env.example` passes the build but the app refuses to start with it, and a key other than the one a database was first encrypted with is refused at its key check ([field encryption](../technical/security-and-recovery.md#field-encryption)) |
| `BOOTSTRAP_ADMINISTRATOR_CLERK_USER_ID` | No | Clerk user ID of the first administrator (`user_…`) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | No, but all four or none | A private Cloudflare R2 bucket for image bytes and an API token limited to it. Without all four, image uploads are off; a partial set also logs an error |
| `BODY_SIZE_LIMIT` | Built server only | `9M`. adapter-node otherwise refuses bodies over 512 KB, which would turn away most image uploads |
| `PROTOCOL_HEADER` | Built server only | `x-forwarded-proto` on Render, so the app sees the public HTTPS address. Without it, adapter-node assumes HTTPS |
| `ORIGIN` | No | adapter-node's alternative to `PROTOCOL_HEADER`, which fixes the origin to one address. `render.yaml` doesn't set it |
| `PORT`, `HOST` | No | Where the built server listens; default `3000` and `0.0.0.0`. Render sets `PORT` |
| `TEST_MONGODB_URI` | Tests only | A throwaway replica set for the integration specs, which are skipped without it. They drop the database they use, so never point it at Atlas |

On Render, `render.yaml` sets the Node version, the database name, `PROTOCOL_HEADER`, and `BODY_SIZE_LIMIT` (9 MB, for image uploads). The Clerk keys, MongoDB URI, field encryption key, bootstrap ID, and R2 settings are entered in the Render dashboard. Keep a copy of the encryption key outside Render, such as in a password manager, since backups are useless without it.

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

The demo catalog is loaded by an administrator, not a script, because Render's free plan has no shell. On a new database, onboarding shows the administrator **Load demo catalog**; afterward, use **Admin → Course catalog**. It adds Alfred State College and six fictional schools with their courses, and skips entries that already exist, so it's safe to run again. The server creates the indexes when it starts.

The fictional accounts, histories, and posts in the shared Atlas database were added directly for search checks and can't be recreated from the app.

### Running the tests

- **Type check, lint, and i18n:** `pnpm check`, `pnpm lint`, `pnpm i18n:check`.
- **Unit and component tests:** `pnpm exec vitest run` runs both the `server` (Node) and `client` (Playwright Chromium) projects defined in `vite.config.ts`. Install Chromium once with `pnpm exec playwright install chromium`. To run only the server suite (as CI does), pass `--project server`. (Playwright is configured for `*.e2e.{ts,js}`, though no standalone end-to-end specs exist yet.) While Vitest runs, `vite.config.ts` points `MONGODB_URI` at a closed local port, so a spec that forgets to mock the database fails instead of reaching the one in `.env`.
- **MongoDB integration tests:** the integration specs (`src/lib/server/**/*.integration.spec.ts`) are skipped unless `TEST_MONGODB_URI` points at a local throwaway replica set on `127.0.0.1`. Each spec creates a random database name and drops it afterward, so never point `TEST_MONGODB_URI` at Atlas. Example setup with Podman (or Docker) and MongoDB 8.0, bound to loopback only:

```sh
podman run -d --name cb-mongo-test -p 127.0.0.1:27017:27017 mongo:8.0 --replSet review-test
until podman exec cb-mongo-test mongosh --quiet --eval "db.adminCommand('ping').ok" >/dev/null 2>&1; do sleep 0.5; done \
  && podman exec cb-mongo-test mongosh --quiet --eval "rs.initiate({_id:'review-test', members:[{_id:0, host:'127.0.0.1:27017'}]})" \
  && TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?replicaSet=review-test&directConnection=true" pnpm exec vitest run --project server
```

### Production

`pnpm build`, then `pnpm start`, which loads `.env` itself. Over plain HTTP on localhost, Clerk's sign-in fails unless `PROTOCOL_HEADER` is set and every request sends that header, as the [testing notes](verification-log.md#testing-notes) explain; `pnpm dev` avoids this. Render starts `node server/ProductionServer.js` directly. It builds with `corepack pnpm install --frozen-lockfile && corepack pnpm build`, deploys `master` only after CI passes, runs in Render's Virginia region beside the Atlas cluster, and checks `/api/health`, which fails while the database is unreachable. Local checks are in the [README](../../README.md#running-locally-deploying-and-testing).

### Maintenance and recovery

- **Pull request previews share the production database.** Render builds a preview for each PR against the same Atlas database and Clerk instance. For schema or index cutovers where old and new releases can't coexist, put `[skip preview]` in the PR title (see [data model simplification](../technical/data-model-simplification.md)).
- **Reply deletion rollout.** Use `[skip preview]` for the first release. Keep older previews and local builds off the shared database. [Render switches new traffic to the replacement instance](https://render.com/docs/deploys#zero-downtime-deploys), but requests on the previous instance can finish. Deploy between class sessions and let the old instance drain before using deletion. Older builds can still accept answers and add reactions to deleted replies.
- **Moderation and accounts:** administrators manage invitations, courses, moderators, and the word filter under **Admin**, review and restore removed posts under **Admin → Moderation log**, check image storage and delete stored images under **Admin → Images**, and suspend or reinstate members from the member's `/users/{username}` profile page. Course moderators who aren't administrators review and restore their courses' removed posts under **Moderation**.
- **Backups and recovery:** Atlas Free has no automated backups. Run manual `mongodump` exports and follow the [security and recovery plan](../technical/security-and-recovery.md#data-recovery). Local and scratch-database restores have been tested; account reconciliation (step 6) and a full Atlas/R2 restore haven't been run yet.

## Free-tier limits

Everything runs on free plans. Cloudflare R2 requires a payment method on file (the 9.5 GB cap keeps storage inside the free storage allowance; reads and writes have separate monthly allowances and bill past them); whether Render, Atlas, or Clerk has asked for a card is still [unverified](verification-log.md#not-verified-yet).

- **Render Free:** sleeps after about 15 minutes idle, with a cold start of up to a minute; 750 instance hours a month, enough for one service.
- **MongoDB Atlas Free (M0):** 512 MB of storage and shared resources.
- **Cloudflare R2 Free:** 10 GB of storage, 1 million writes and 10 million reads a month, and no download fees. The app stops accepting images at 9.5 GB, since R2 bills past the free tier instead of refusing.
- **Clerk development instance:** a "Development mode" badge and a cap on users, far more than this class needs.

Limits can change, so check the providers' pages before relying on these.
