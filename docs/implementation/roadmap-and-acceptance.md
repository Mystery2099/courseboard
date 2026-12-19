# Build plan and acceptance

**Last updated:** December 14, 2026

The [verification log](verification-log.md) records the evidence and distinguishes local checks from hosted checks. Use the [product spec](../product/product-spec.md) for intended behavior and the [lab checklist](../course/lab-checklist.md) for submission requirements. Unchecked items are tagged with what they wait on: `[hosted]` deployed site, `[two profiles]` two accounts, `[browser]` live browser check, `[manual pass]` cross-device sweep, `[usability]` student checks, `[self-review]` author self-reviews, `[submission]` professor invite and Blackboard turn-in.

## Stage 0: prove the infrastructure

- [x] Confirm requirements with Professor Enke. He approved the proposal on November 4, 2026, expects WebSockets, and treats Markdown as a given.
- [x] Decide whether academic history is embedded in `users` or kept in its own collection. It has its own collection; see the [decision register](../planning/decision-register.md).
- [x] Revise the [needs assessment](../planning/needs-assessment.md) to match the current scope, keeping the original as the first version.
- [x] Write the [security and recovery plan](../technical/security-and-recovery.md) and add a dependency audit to CI.
- [x] Add security headers and a Content Security Policy. *Checked in a local production build while signed out. The Clerk bot-protection loader was also checked on a Render preview.*
- [ ] `[hosted]` Verify the signed-in Content Security Policy on the deployed site, including Clerk's bot check, profile images, and account menu.
- [ ] `[hosted]` Verify Render Free, Atlas Free, and Clerk work without payment details or billable services.
- [x] Verify that WebSocket handshakes reach the server through Render and Cloudflare and that the server rejects invalid tokens.
- [ ] `[hosted]` Verify Clerk sign-up, email verification, sign-in, protected server routes, sign-out, and authenticated Socket.IO connections on the deployed site, including cold starts and token expiry.
- [ ] `[hosted, two profiles]` Prove application invitation redemption with independent verified-email matching, expiration, revocation, and single-use enforcement.
- [x] Set up TanStack Query with account-isolated caching, request-scoped SSR clients, and one owner for interactive server data.
- [ ] `[browser]` Verify cache isolation when changing accounts in a signed-in browser, including initial data and targeted invalidation.
- [x] Bootstrap the administrator and link MongoDB profiles through unique Clerk user IDs.
- [ ] `[hosted]` Prove a processed image upload and authorized retrieval through the hosted application.
- [x] Use pnpm and verify MongoDB text search, Zod validation, and markdown-it rendering. *Search index plans, input validation tests, and Markdown checks are recorded in the verification log.*
- [x] Define image input byte and pixel limits and verify Sharp processing. *8 MB and 24 megapixels, checked before decoding; output is WebP up to 2048 px. See the verification log.*
- [x] Build invitations as the first feature on the client/server structure: HTTP endpoints, application services, and repositories, with web pages calling the same services. Services and route handlers have tests; the hosted checks above still apply.

## Stage 1: finish one course workflow

- [x] Load the demo institution and course catalog repeatably from the admin page. Each course is its own discussion space, so loading creates nothing else.
- [x] ~~Make the full demonstration dataset repeatable.~~ Dropped December 10, 2026: Professor Enke evaluates the deployed site with his own account, so there's no scripted demo to reset. *Fictional accounts, histories, and posts stay in the shared Atlas database so search has something to find.*
- [x] Implement primary-institution onboarding, unique usernames, editable display names, course discovery, following, and last-course navigation. *Onboarding asks for the school, then the username and display name, then offers the school's courses to add to history or follow.*
- [x] Implement private-by-default history entries, repeated attempts, season/year terms, private notes, and profile visibility. *Built on the profile page, course pages, other students' profile pages, and the last onboarding step, with Preview as others and a setting that hides the primary institution.*
- [x] Implement questions, discussions, one-level replies, accepted answers, and locked discussions. *Built on the Overview, Questions, and Discussion views with thread pages. Bodies render as Markdown since Stage 3. Administrators and each course's moderators can lock.*
- [x] Check that following, history, and publishing remain independent. *The onboarding preview verified following and adding history separately. The MongoDB review test verified that publishing leaves private history and following unchanged.*
- [x] Expose the catalog, following, history, profiles, posts, and replies through the HTTP API. Web pages reuse the same services.
- [x] Check server-side access rules independently of the UI for history, profiles, posts, and replies. *The full separate-account acceptance pass is in Stage 4.*

## Stage 2: reviews and discovery

- [x] Implement one review per user/course, Taking/Took eligibility, disclosure warning, and publication-time participation snapshot. *Built with an expandable composer, editable feedback and ratings, and review threads using the existing replies. Status and term stay fixed even when history changes.*
- [x] Aggregate review count, workload, and would-take-again results from published nonremoved reviews. *Computed from review posts only, without reading history. Empty courses have no averages.*
- [x] Implement course/post search and privacy-safe people filtering with stable bounded pagination.
- [x] Inspect actual query plans and add indexes for demonstrated query shapes. *The log records Atlas search plans and MongoDB checks for history, threads, reviews, and profile activity.*
- [x] Verify that private history stays out of another user's search matches and results, and that course statistics use published reviews only. *Covered by the people-search and review workflow checks.*

## Stage 3: content safety and realtime

- [x] Implement safe Markdown rendering and account-isolated local drafts without a toolbar or preview. *Rendering is built with markdown-it. Drafts are kept in local storage per account for the reply bar and new posts. The formatting help line was removed on December 6, 2026.*
- [x] Implement two-image post attachments, server validation/processing, metadata stripping, authorized delivery, and atomic quota enforcement. *Questions, discussions, reviews, and replies. **Admin → Images** shows usage and deletes stored images.*
- [x] Let administrators assign course moderators who can lock and unlock threads in their assigned courses. *Checked through the page and API, including a refused lock in another course.*
- [x] Implement removal reasons, restoration, audit records, live removal events, and active socket disconnection on suspension. *Built and checked locally, including a paged log, a Still removed list, and a course moderator's own log. Reports and removing replies are [delegated](delegated-work.md).*
- [x] Rate-limit invitation redemption, image uploads, and creating posts and replies. *Per hour: 10 posts (questions, discussions, and reviews together) and 60 replies per author, 30 uploads per person, and 10 redemption attempts per account, failed ones included. The API answers 429 with `Retry-After`. Reports aren't built, so they're [delegated](delegated-work.md) with their limit.*
- [x] Implement administrator-managed profanity terms/exceptions and code exemptions. *Built as the Word filter admin page. Titles, post, reply, and review bodies, image descriptions, usernames, and display names are checked when written; Markdown code, web addresses, and email addresses are exempt.*
- [x] Publish persisted changes through Socket.IO WebSockets, show new-item notices, and refetch on reconnect. *Local checks covered posts, reviews, replies, reactions, and thread locks. New replies appear immediately at the end of a thread when the reader is there and no control has focus.*
- [ ] `[hosted, two profiles]` Verify on the deployed site that two signed-in accounts see each other's new posts and replies.
- [x] Add `@username` mentions with autocomplete, profile links, a live notice, and a Mentions list, without badges, emails, or read state. *Built and checked locally; mentions are rate-limited per author and per person.*
- [x] Implement author deletion and coordinated account deletion, including private data cleanup and documented retained content. *Author deletion keeps a placeholder with the replies and drops the post from feeds, search, and statistics. Account deletion, on the profile's Account page, removes the profile, history and notes, follows, reactions, moderator roles, mention links, unposted uploads, every invitation to the email it was admitted with, and the Clerk identity; posts, replies, and reviews stay as "Deleted user", and published reviews keep counting. Administrators can't delete their account.*

## Stage 4: polish and demonstrate

- [ ] `[manual pass]` Finish checking core flows at 360 × 640, larger phones, tablet, and desktop with keyboard and touch access. *The log records responsive layout, keyboard focus, automated accessibility, and Android checks for specific flows.*
- [x] Complete loading, empty, offline, validation, permission, upload-failure, and failed-submission states. *The [verification log](verification-log.md) has the audit. Admin forms keep the page with a message when a submit gets no result, since December 10.*
- [ ] `[hosted, two profiles]` Verify privacy and permissions with separate accounts. At minimum:
  - Another student can't retrieve my private course or note through a direct ID, profile, search result, or statistic, and neither can an administrator.
  - Following a course doesn't create a history entry or expose one that already exists, and publishing a review doesn't change a history entry's visibility.
  - A `Planning` entry can't be used to publish a review.
  - A forged request or socket message can't grant moderation rights, and a moderator in one course can't moderate another.
  - A logged-out visitor, or a signed-in account without admission, can't load a course page, API response, image, or socket subscription. A forwarded invitation link doesn't get around this.
  - User Markdown or image metadata can't inject scripts into another person's browser.
- [x] Explain Courseboard and invitation-only access on the sign-in page.
- [ ] `[usability]` Verify that new users have enough guidance to find courses, record history, and post.
- [ ] `[usability]` Run a few informal usability checks with students, mainly searching for a course, editing history, and posting on a phone.
- [x] Self-review the app with the [self-review questions](../course/lab-self-review-questions.md) after first using it and again after several sessions. Record the answers, and any peer evaluations with my response and what I changed, in `docs/reviews/`. *David Kienenberger's feedback and my responses are in [peer feedback](../reviews/peer-feedback.md); my answers, both passes, are in the [self-review](../reviews/self-review.md).*
- [x] Document setup, environment variables, deployment, free-tier limits, and the accounts on the site. *In the [setup and access guide](setup-and-access.md).*
- [x] Test a restore from backup, following the recovery plan. *A production backup was restored into a local replica set with matching counts on December 6, and the runbook's commands were tested on scratch databases on December 3. A full restore into Atlas is left for a real incident.*
- [x] Invite Professor Enke, following [how he gets an account](setup-and-access.md#how-professor-enke-gets-an-account). He evaluates the production site with his own account instead of a scripted demo. *Invited December 19, 2026; the invitation expires December 26. Test accounts for each role are listed in the [README](../../README.md#for-professor-enke).*
- [ ] `[submission]` Discuss the lab with Professor Enke after he's used it, then submit the GitHub repository link through Blackboard, as he asked, with a cover page (my name, the professor's name, and a description of the lab). The syllabus allows at most two submissions a week, so plan around other assignments.
