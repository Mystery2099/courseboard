# Security and data recovery plan

**Last reviewed:** December 15, 2026

The syllabus lists a security and data recovery plan as a course objective, and the [self-review questions](../course/lab-self-review-questions.md) ask whether the app follows industry security practices and is secure enough for its users. This is where I answer both. The privacy and permission rules themselves are in the [product spec](../product/product-spec.md#privacy-and-permissions); this file covers how the app protects them and how I'd recover if something went wrong.

## What needs protecting

The app doesn't handle payments or passwords directly, but it does hold things students wouldn't want exposed: private course history and notes, invitation email addresses, and the ability to moderate or administer other people's content. Clerk stores credentials and identity, so a breach of the app's database shouldn't leak passwords. The most realistic risks are a missing permission check, private data slipping into a response, and someone abusing an endpoint because nothing slows them down.

## OWASP Top 10

I'm using the [OWASP Top 10 (2021)](https://owasp.org/Top10/) as the industry checklist. **Done** means it exists in the code today; **planned** means it's part of the build but not implemented yet.

| Risk | How the app handles it | Status |
| --- | --- | --- |
| Broken access control | Apart from the sign-in page, invitation pages, `/api/health`, and redeeming an invitation (which needs a Clerk session but not admission, since it grants admission), every page, endpoint, form action, and image request checks the session, admission, suspension, and role on the server through shared access code. A socket's Clerk session is verified at the handshake, and each course subscription rechecks admission and that the course exists. Identity and roles never come from request data. Administrators can't read private history | Done; separate-account checks on the deployed site are still open in the [verification log](../implementation/verification-log.md#not-verified-yet) |
| Cryptographic failures | Render and Atlas enforce TLS, and Atlas and R2 encrypt their disks. On top of that, the app encrypts private notes and invitation email addresses with AES-256-GCM before storing them, so a database read, export, or backup doesn't reveal them; see [field encryption](#field-encryption). Invitation tokens are 32 random bytes, and only their SHA-256 hash is stored. Clerk handles passwords and sessions | Done |
| Injection | Zod validates every JSON body, query, and form, and an id taken from the address is parsed by Zod or matched against known records before a query uses it, so MongoDB operators can't sneak in through objects where strings are expected. Queries are built with the driver, never from strings. Image uploads are bounded in size and decoded by Sharp before anything is stored. Markdown renders without raw HTML, and a Content Security Policy limits scripts | Done, with Markdown attack strings covered by `MarkdownRenderer.spec.ts` |
| Insecure design | Privacy rules are enforced through narrow database projections, not hidden in the UI. History, following, and content are separate records. Invitations require a matching verified email, so a forwarded link can't grant access | Done; the separate-account pass on the deployed site is still open |
| Security misconfiguration | Secrets live in Render's dashboard and a local `.env` that git ignores. API writes require JSON and reject other origins, and API responses aren't cached, except images, which a browser may keep privately but must revalidate on every use. SvelteKit's built-in CSP support adds nonces to its scripts, and the response hook sets `X-Content-Type-Options`, `Referrer-Policy`, frame restrictions, `Permissions-Policy`, and HSTS | Done |
| Vulnerable and outdated components | CI runs `pnpm audit` on production dependencies and fails on high-severity advisories. The lockfile pins exact versions | Done |
| Identification and authentication failures | Clerk handles sign-up, required email verification, sessions, and brute-force protection on sign-in. Suspension denies requests and disconnects sockets. MFA is off in this lab build because Clerk charges for it in production (free-tier hosting); a real org keeping Clerk would turn MFA on. Sockets verify the Clerk session token only in the handshake, and neither sockets nor `withClerkHandler` pin `authorizedParties`; one Clerk application serves only this app, and a socket only carries IDs and event details such as a post's kind, never post or reply text | Done |
| Software and data integrity failures | Render only deploys `master` after CI passes. Uploaded images are typed from their bytes, then decoded and re-encoded by Sharp, which strips metadata, rather than stored as uploaded | Done |
| Logging and monitoring failures | Moderation actions record the actor, target, reason, and time. Render keeps application logs, and `/api/health` reports database reachability | Done |
| Server-side request forgery | The server never fetches URLs supplied by users. Link previews load linked HTTPS images and videos in the reader's browser, which lets the linked host see the reader's IP address. Readers can hide an image preview, but it has already loaded by then, and video, YouTube, and Spotify previews have no hide control; the [architecture](architecture.md#hosting-and-security) explains the tradeoff | Done by design |

## Field encryption

Disk encryption only protects against someone holding Atlas's drives. Anyone who can read the database, through a leaked connection string, an over-broad Atlas user, or a backup on my laptop, still sees every field. Two fields deserve more than that:

| Field | Why | How it's stored |
| --- | --- | --- |
| `academicHistories.privateNote` | Students expect it to stay private from everyone, administrators included | AES-256-GCM, bound to its entry's id |
| `invitations.email` | The address of someone who may never join | AES-256-GCM, bound to its invitation's id, plus `emailHash`, an HMAC-SHA256 of the normalized address. Redemption and account deletion match on the hash |

`FieldCipher` derives separate encryption and hashing keys from `FIELD_ENCRYPTION_KEY` with HKDF and gives each value a fresh 96-bit nonce. Binding a value to its document means a ciphertext copied into another document fails to decrypt instead of showing up there. Encrypted values are stored as BSON binary starting with a format version byte, which leaves room for a rotation scheme later, so they can never be confused with a string written before encryption.

At startup, before any note or invitation email is read or written, `FieldEncryptionMigration` runs:

1. **Key check.** The first key to reach a database stores an encrypted check value in `encryptionKeyChecks` and logs that it did. A database that already holds encrypted values but has lost that record is refused, since its key is unknown. A different key, such as a development key pointed at Atlas, fails to decrypt it, and every note and invitation request then fails instead of writing data that production can't read. `/api/health` answers 503 until the key is verified and the sweep has finished, so Render never promotes a release with the wrong key.
2. **Plaintext sweep.** Notes and invitation emails still stored as strings, from before this release or restored from an older backup, are encrypted, and each invitation gets its hash. The old plaintext `email` index is dropped.

Both steps are safe to repeat. Account deletion and invitation redemption wait for them before starting their transactions, so neither reads an invitation before its hash exists. Deleting an account also removes plaintext invitations to the same address that an older release wrote. If a deletion still finds its admitting invitation without a hash, it fails instead of skipping the invitations, and the member can try again once the migration has run.

The first deploy of this release needs a short cutover, because the release before it can't read encrypted values and writes plaintext:

1. Open the pull request with `[skip preview]` in its title. A preview shares Atlas, so it would encrypt production while the current release still runs.
2. Take a backup as described under [data recovery](#data-recovery), then set `FIELD_ENCRYPTION_KEY` on Render (and in `.env`, with the same value) before merging. Don't run the branch locally against Atlas first: whichever key starts against a database first becomes its key, and the running release can't read what it encrypts.
3. Suspend any preview built from an older branch, and stop any local `pnpm dev` against Atlas.
4. Merge at a quiet time. While Render switches instances, the old one can still serve for a minute. An owner may see a note as unreadable, an invitation redeemed then answers that the email doesn't match, and an account deleted then keeps its other invitations, which have to be deleted by hand.
5. Once the deploy is live, restart the service once, so its sweep encrypts anything the old instance wrote during the switch, and check the log for the encryption counts.

If the new release fails its health check, Render keeps the old one, which can't read what the sweep already encrypted. Fix the release and deploy it again with the same key, since the sweep picks up where it stopped; if that can't happen soon, restore the backup from step 2 and keep running the old release. Until the next attempt, nothing with field encryption may start against that database, including step 6 of the restore below: run its reconciliation from a checkout of the old release, or the restore is encrypted again.

The rest stays readable to the database: posts, replies, and reviews are shared with other members anyway and need text search; usernames, display names, and history status need queries and sorting; moderation records need to be read by administrators. Composer drafts and unconfirmed replies stay in the browser's `localStorage` as before, scoped to the signed-in account.

The key lives in Render's dashboard and my local `.env`, never in the repository. Losing it makes notes and invitation emails unreadable, so a copy is kept in my password manager. If it leaks, a new key needs a migration that decrypts with the old key and encrypts with the new one; that isn't written yet.

## Abuse and limits

Free hosting makes abuse a practical problem, not just a security one: a flood of uploads could fill the 9.5 GB image quota, and a flood of posts could fill the database. Invitations already keep strangers out, removing most spam risk. Because the app runs on a single Render instance, an in-memory `FixedWindowRateLimiter` (which sweeps expired windows so inactive keys don't accumulate) handles rate limiting; a restart resets the counts, which only loosens limits briefly. Reports are [delegated](../implementation/delegated-work.md), along with their limit.

### Request and content bounds

| Resource | Limit | Notes |
| --- | --- | --- |
| JSON request or form body | 512 KB | Enforced server-side |
| Markdown text lengths | Title 150 chars, post body 10,000 chars, reply body 5,000 chars | Validated by contract schemas (`PostContract.ts`) |
| Uploaded image input | 8 MB, 24 megapixels | Checked before decoding; up to two images per question, discussion, review, or reply |
| Stored WebP image | 2 MB max, 2048 px max edge | Re-encoded by Sharp with metadata stripped; 9.5 GB app-wide quota |
| Upload concurrency and timeouts | At most four in progress across the server; 60 s body timeout; 30 s R2 timeout | Decoded one at a time so large images can't exhaust memory; abandoned uploads swept hourly and after each upload once a day old |
| Socket.IO message | 8 KB | Oversized messages close the connection |

### Rate limits

| Action | Limit | When exceeded |
| --- | --- | --- |
| Creating posts and reviews | 10 / hour per author | `429` with `Retry-After` |
| Creating replies | 60 / hour per author | `429` with `Retry-After` |
| Image uploads | 30 / hour per account | `429` with `Retry-After` |
| Invitation redemptions | 10 / hour per account (failed attempts with valid token formats included) | `429` with `Retry-After` |
| Storing `@username` mentions | 30 / hour per author, including at most 5 / hour to the same person | Extra mentions stay plain text so a queued reply still saves |
| Live mention notices | 1 / 10 min per author and recipient pair | Suppresses extra notices only |
| Search (page and API) | 120 / minute per account | `429 too-many-requests` |
| Mention suggestions | 180 / minute per account | `429 too-many-requests` |
| Course-code suggestions | 180 / minute per account, separate from searches | `429 too-many-requests`; the search itself keeps working |
| Socket course subscriptions | 60 / minute per account | Subscription refused (`unavailable`) |

## Data recovery

### What gets backed up

| Data | Where it lives | Recovery |
| --- | --- | --- |
| Application data, including image records | MongoDB Atlas Free | Regular `mongodump` exports, described below |
| Image bytes | Private Cloudflare R2 bucket | Not backed up; R2 stores objects redundantly. A lost image shows as broken but leaves its post or reply intact |
| Accounts and credentials | Clerk | Clerk manages its own storage; MongoDB profiles link to Clerk user IDs |
| Code and configuration | GitHub | `render.yaml` and `.env.example` describe every setting |
| Secrets | Render dashboard and my local `.env` | Also kept in my password manager so they can be re-entered or rotated |

Atlas Free doesn't include automated cloud backups, so I'll export the database myself. A dump taken while the app is writing can catch a post without its image record, so I'll first suspend the Render service and its previews and stop any local `pnpm dev`, the same as for a restore. `DB` is the app's database: the `MONGODB_DATABASE_NAME` set on Render, which `render.yaml` sets to `academic_platform`. I set it by hand rather than trusting the shell. Each backup is a folder named by database and UTC second, holding the archive and the document count of every collection, and a restore is checked against those counts. A run writes into its own temporary folder and renames it in one step once the dump has succeeded and the counts list `posts`. The rename fails if that backup already exists, so overlapping or failed runs never publish a mismatched pair. A leftover `.partial` folder is a failed run and can be deleted:

```sh
DB=academic_platform   # MONGODB_DATABASE_NAME on Render
BACKUP="backup-$DB-$(date -u +%Y-%m-%dT%H%M%SZ)"
WORK=$(mktemp -d "$BACKUP.partial.XXXXXX") \
  && mongodump --uri "$MONGODB_URI" --db "$DB" --gzip --archive="$WORK/archive.gz" \
  && mongosh "$MONGODB_URI" --quiet --eval "const d = db.getSiblingDB('$DB'); print(JSON.stringify(Object.fromEntries(d.getCollectionNames().sort().map((name) => [name, d.getCollection(name).countDocuments()]))))" > "$WORK/counts.txt" \
  && grep -q '"posts":' "$WORK/counts.txt" \
  && mv -T "$WORK" "$BACKUP" && echo "saved $BACKUP"
```

I'll run this weekly once real accounts exist, and before the demonstration, risky migrations, and the end of hosting. Backups stay on my own machine, never in the repository, because they include usernames, history, and moderation records; notes and invitation emails in them stay encrypted, except in backups taken before field encryption, such as the one before its first deploy, which hold them in plaintext. I'll keep the last few and delete the rest.

Image bytes aren't in the backup, so a restore can leave R2 out of step with it: an image uploaded after the backup keeps its object but loses its record, and the byte counter goes back to the backup's total. A restore can also bring back an unpublished upload whose bytes a sweep has since deleted. The restore and the cleanup below replace data and delete objects, so nothing may write while they run, and nothing is deleted from R2 until the restore is confirmed complete.

To restore into the same cluster, or a new one if Atlas is unavailable:

1. Stop everything that uses this database: suspend the Render service and its PR previews in the dashboard, stop any local `pnpm dev`, and don't push or open pull requests until step 7, since a new preview would be another writer. Confirm the bucket belongs to this database alone, since later steps delete objects.
2. Name the archive, its database, and the target explicitly. `DB` must match `MONGODB_DATABASE_NAME` on Render, and the host list must name the cluster I mean. A usable counts file lists `posts`; without one, follow the note after step 7:

   ```sh
   BACKUP=backup-academic_platform-YYYY-MM-DDTHHMMSSZ
   ARCHIVE="$BACKUP/archive.gz"
   COUNTS="$BACKUP/counts.txt"
   DB=academic_platform   # MONGODB_DATABASE_NAME on Render
   RESTORE_URI="mongodb+srv://…"   # the cluster being restored into
   count_documents() { mongosh "$RESTORE_URI" --quiet --eval "const d = db.getSiblingDB('$1'); print(JSON.stringify(Object.fromEntries(d.getCollectionNames().sort().map((name) => [name, d.getCollection(name).countDocuments()]))))"; }
   grep -q '"posts":' "$COUNTS" && echo "counts usable" || echo "no usable counts: follow the note after step 7"
   mongosh "$RESTORE_URI" --quiet --eval "db.hello().hosts"
   ```

3. Prove the archive restores before touching the live database: restore it into a new scratch database on the same cluster. Its name is random, and the check stops if the random part is missing or the name is already taken, so it never touches a database it didn't create. It passes only if the restore succeeds and every collection's count matches `$COUNTS`. A dry run isn't enough, since it never reads the documents. The cluster needs room for a second copy of the database; if it runs out, the check fails and nothing live has been touched. The scratch copy is dropped either way:

   ```sh
   CHECK_DB="restore_check_$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
   echo "$CHECK_DB" | grep -Eqx 'restore_check_[0-9a-f]{16}' \
     && mongosh "$RESTORE_URI" --quiet --eval "quit(db.getMongo().getDBNames().includes('$CHECK_DB') ? 1 : 0)" && {
     mongorestore --uri "$RESTORE_URI" --nsInclude "$DB.*" --nsFrom "$DB.*" --nsTo "$CHECK_DB.*" --gzip --archive="$ARCHIVE" \
       && count_documents "$CHECK_DB" | diff - "$COUNTS" && echo "archive verified"
     mongosh "$RESTORE_URI" --quiet --eval "db.getSiblingDB('$CHECK_DB').dropDatabase()"
   }
   ```

   Only after `archive verified`, empty the live database, so collections the backup doesn't have, such as `images` in a backup older than image uploads, don't survive, and restore it. Anything but `restore verified` means the live data is incomplete: keep everything suspended and run this block again until it passes:

   ```sh
   mongosh "$RESTORE_URI" --quiet --eval "db.getSiblingDB('$DB').dropDatabase()" \
     && mongorestore --uri "$RESTORE_URI" --nsInclude "$DB.*" --gzip --archive="$ARCHIVE" \
     && count_documents "$DB" | diff - "$COUNTS" && echo "restore verified"
   ```

4. Open `mongosh "$RESTORE_URI"`, run `use <DB>`, and delete the restored records of images nobody published: `db.images.deleteMany({ state: { $ne: 'attached' } })`. Their uploads were never sent with a post, so nothing is lost.
5. List the bucket's keys, for example with `AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto aws s3 ls "s3://$R2_BUCKET_NAME/images/" --endpoint-url "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"` (the AWS CLI reads only its own variable names), and delete every object whose ID has no record in `images`. Then delete every record whose object isn't in the listing, such as a published image removed after the backup; its post shows the image as unavailable either way. Finally, rebuild the counter from the records that remain, in the same `mongosh` session:

   ```js
   const [total] = db.images.aggregate([{ $group: { _id: null, bytes: { $sum: '$byteSize' } } }]).toArray();
   db.imageStorageUsage.updateOne({ _id: 'r2' }, { $set: { usedBytes: total?.bytes ?? 0 } }, { upsert: true });
   ```

6. **Reconcile accounts deleted since the backup** (this step hasn't been run yet). A restore brings back any account deleted after the backup, including its profile, visible history, and notes, even though its Clerk identity is gone:
   - In `mongosh`, list non-deleted real accounts: `db.users.find({ status: { $ne: 'deleted' }, demoSeed: { $exists: false } }, { clerkUserId: 1 })` (fictional `demoSeed` accounts never had Clerk identities, so leave them out).
   - Compare those IDs against the Clerk dashboard (or query the Clerk API by user ID if there are many accounts) and mark **only** accounts Clerk reports as not found: `db.users.updateMany({ clerkUserId: { $in: [ … ] } }, { $set: { status: 'active', deletionRequestedAt: new Date(0) } })`. Setting `active` also covers an account that was suspended in the backup (nobody can sign in to it).
   - With Render still suspended, run `pnpm build && MONGODB_URI="$RESTORE_URI" MONGODB_DATABASE_NAME="$DB" FIELD_ENCRYPTION_KEY="$RENDER_FIELD_ENCRYPTION_KEY" HOST=127.0.0.1 pnpm start` locally once, after `read -rs RENDER_FIELD_ENCRYPTION_KEY` and pasting the key from my password manager so it stays out of shell history, with Render's Clerk keys and field encryption key, so only this machine can reach it, `.env` can't point the sweep at another database, and a backup from before encryption doesn't record a development key as its key. The startup sweep finishes up to 50 deletions per run.
   - Stop the server once no marked account still has `deletionRequestedAt` (restart if there are more than 50 or if a logged failure needs a retry). Confirm each marked account now has `status: 'deleted'`. If one stayed `active`, the sweep found its Clerk identity and cleared the mark: verify it in Clerk and restore its suspension by hand if it had one.
7. If the restore went to a new cluster, set `RESTORE_URI` as `MONGODB_URI` on the Render service, on each preview (they keep their own copy), and in my local `.env`. Then resume the service and its previews.

An archive made before these steps, such as `backup-2026-11-08.gz`, has no counts file, and one whose counts file is empty or lacks `posts` can't be trusted either. Its restore can't be checked, so I set `ARCHIVE` to its file name instead of using `BACKUP`, and `DB` by hand as usual. I'll still restore it with steps 1 to 3, replacing each `diff` with reading `count_documents` and checking that the restore succeeded and the counts look plausible, and delete unpublished records as in step 4, but skip deleting anything from R2 in step 5 and only rebuild the counter. Objects left without a record then use space the counter doesn't see; I'll remove them by hand once the restored posts look right.

The app recreates its indexes on startup.

**Restores have been tested.** On December 3 the runbook's backup, counts, and restore commands ran against scratch databases in a local MongoDB container, including a damaged archive and overlapping backups. On December 6, before removing spaces, a production backup was restored into a throwaway local replica set and every collection's count matched. The [verification log](../implementation/verification-log.md) has the details. A full restore into Atlas, with R2 cleanup, hasn't been run; I'd only do that for a real incident.

### What could go wrong

| Situation | Response |
| --- | --- |
| A bad deploy breaks the site | Roll back to the previous deploy in Render, then fix it on a branch. Don't roll back past the December 6 release that removed spaces: older code expects `spaceId` fields that no longer exist, so going back that far also needs the backup taken before the cutover, and anything written since is lost. Keep the service and its previews suspended until that older release is deployed, so the current code can't write to the restored data first ([data model simplification](data-model-simplification.md)). Releases before field encryption can't read encrypted notes or match encrypted invitations, so don't roll back past it either. A preview built from an older branch writes plaintext, which the next start of the current release encrypts |
| Data is deleted or corrupted | Restore the latest backup; anything after it is lost, which is acceptable for an assignment with fictional data |
| Atlas pauses the idle free cluster | Resume it from the Atlas dashboard |
| A secret leaks | Rotate the Clerk keys, MongoDB password, or R2 token, update Render and `.env`, and redeploy. A leaked field encryption key also needs its data re-encrypted ([field encryption](#field-encryption)) |
| An account deletion stops partway | Clerk's identity is deleted last, so a Clerk failure leaves everything in place for the member to retry. If Clerk deleted the identity but MongoDB didn't finish, a sweep that runs at startup and every hour finishes it |
| A free-tier limit is reached | Uploads fail clearly at the image quota while existing content keeps working; check usage under **Admin → Images** before grading |
| Hosting ends after grading | Take a final backup, then delete the Render service, Atlas cluster, R2 bucket, and Clerk application |
