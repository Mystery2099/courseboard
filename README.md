# Courseboard

**Course:** CISY 8503, Applied Database Management  
**Assignment:** NoSQL Database Lab 1

Professor Enke approved the Courseboard proposal on November 4, 2026. The core course workflow is implemented, including invitation-only access, academic history, discussions, structured reviews, search, and live updates over WebSockets. The [verification log](docs/implementation/verification-log.md) records local and hosted checks.

For my NoSQL lab, I'm building a course-focused discussion platform where students can keep track of their academic histories, ask questions, discuss classes, and share structured reviews. Discord inspired some of the navigation, but the academic information should stay useful outside an active conversation.

My goal is to finish a polished assignment without turning it into an entire social network. MongoDB needs to do meaningful work: storing academic records, supporting privacy-aware filtering, indexing real queries, and calculating review statistics. Professor Enke expects WebSockets, so the demonstration should show updates across browser sessions after the data is saved. He also treats Markdown support as a given.

## For Professor Enke

The live app is at https://courseboard.mathewtech.us. The first page can take up to a minute to load, because Render's free plan sleeps when idle.

- **Your own account:** I've sent your invitation for `enkeeg@alfredstate.edu` separately. It works once and **expires on December 26, 2026**; if it has expired, let me know and I'll send a new one. The [setup and access guide](docs/implementation/setup-and-access.md#how-professor-enke-gets-an-account) walks through redeeming it.
- **Test accounts:** one for each role, so you can try what each can do without waiting on invitations. Their passwords came with my submission rather than in this repository, which is public. They use Clerk test addresses, so when Clerk asks for an email code, enter `424242`.

| Role | Email | Username | What it can do |
| --- | --- | --- | --- |
| Administrator | `courseboard.admin+clerk_test@example.com` | `@test_admin` | Everything under **Admin**: invitations, course catalog, moderators, word filter, moderation log, and images; suspend members from their profiles |
| Course moderator | `courseboard.moderator+clerk_test@example.com` | `@test_moderator` | Lock threads and remove or restore posts in CISY 8503 Applied Database Management only, with its own **Moderation** log |
| Member | `courseboard.student+clerk_test@example.com` | `@test_student` | An ordinary student: academic history, profile, questions, discussions, replies, and reviews |

## What's built

Students get access through individual invitations tied to a verified email address. Once admitted, they can browse courses, follow them for navigation, record their own history, and participate in discussions. Logged-out visitors can't read course content.

Every course belongs to an institution and gets one discussion space with Overview, Questions, Reviews, and Discussion. Overview combines activity from the other views. Following a course, recording it in your history, and publishing something about it are separate actions. None of them should silently change the others.

- Private-by-default history entries with Planning, Taking, or Took status, season/year terms, repeated attempts, and private notes.
- Profiles that expose only the academic information someone chooses to share. Grades are deferred.
- Questions, discussions, one-level replies, and an accepted answer selected by the question's author.
- One editable review per person per course, with workload, term, whether they'd take it again, and written feedback. Reviews disclose self-reported participation after a warning, even if the history entry stays private.
- Course and post search, plus people filtering that never uses hidden history in matches, snippets, or counts.
- Safe Markdown rendering, link previews, and local draft recovery.
- Up to two images on each question, discussion, and reply: picked, pasted, or dropped, with a required description. They're stored as WebP in a private Cloudflare R2 bucket and served only through the app.
- Authors can edit their own questions, discussions, and replies, images included, and an edited timestamp shows. Authors can delete their own posts and reviews. A **Deleted post** placeholder keeps the replies, and the post leaves feeds, search, and review statistics. A removed review that its author deletes still counts as their one review.
- A member list beside each course, as in Discord: administrators, the course's moderators, and students who show the course as Taking or Took on their profile. Private entries and following never put anyone on it, and there's no online status.
- Platform administrators assign course moderators, who can lock and unlock threads and remove posts, with a reason, in their assigned courses. Administrators can also suspend and reinstate members, and see every moderation action in a log where removed posts can be restored.
- An administrator-managed word filter refuses titles, posts, replies, reviews, image descriptions, usernames, and display names that use a blocked word, naming the word; code and addresses are exempt.
- WebSocket updates for new posts, reviews, and replies, plus live reactions, mention notices, thread locking, and removals. New activity waits behind a notice while someone is reading earlier content, and the app refreshes after reconnecting.

Signing in resumes the last accessible course, with Explore as the fallback. Followed courses are shortcuts rather than a combined Home feed. Browsing lists use infinite scrolling with a Load more fallback; replies use explicit Load more.

Images on reviews remain planned; content reports and removing replies are [delegated](docs/implementation/delegated-work.md). Presence, a notification inbox, and code highlighting can wait. Standalone communities, Experience posts, a cross-course Home feed, DMs, voice/video, bots, and verified enrollment aren't part of this assignment. The [product spec](docs/product/product-spec.md) has the detailed behavior and deletion rules.

## Tools we've chosen

| Part | Choice | Why I'm using it |
| --- | --- | --- |
| Application | SvelteKit, Svelte, TypeScript | The web app and its server-side routes |
| Package manager | pnpm | My preferred package manager |
| Authentication | Clerk through community-maintained `svelte-clerk` | Prebuilt authentication and account-management UI |
| Database | MongoDB Atlas Free, official Node.js driver | The database this lab is meant to demonstrate |
| Validation | Zod | Validate boundary inputs and infer types from schemas |
| Languages | Paraglide JS (inlang) | English and Spanish UI text as typed messages; more languages are message files |
| Client data | TanStack Query | Cache interactive server data from the start |
| Forms | TanStack Form | Hold form values and put each schema error on its field in the review and history forms |
| Realtime | Socket.IO with WebSocket transport | Authenticated course/thread subscriptions and reconnect handling |
| Markdown | markdown-it | Render posts and replies safely, the same way on the server and in the browser |
| Image viewer | PhotoSwipe | Open attached images in place with pinch and keyboard zoom and a download button |
| Keyboard shortcuts | TanStack Hotkeys | Declare every shortcut in one place and list them in a shortcuts dialog |
| UI | Tailwind CSS, Bits UI, selected shadcn-svelte components, Lucide | Build the Pioneer interface with accessible behavior |
| Hosting | Render Free | Run the application separately from Atlas and my personal server |
| Search | MongoDB text indexes and ordinary indexes | Basic text search, exact course-code lookup, and structured filters |

TanStack Virtual, for browsing lists that grow long, and TanStack Table, for richer admin tables, are possible later additions; neither is used yet.

Clerk's Svelte integration is community-maintained. MFA is deferred, and Google login is out of this version.

## Client/server architecture

Everything lives in one repository and deploys as one application, but with a clear line between client and server. Core reads and writes go through an HTTP API backed by application services and repositories. The server owns business rules, permissions, validation, and database access; the client only handles presentation and interaction. Web pages reuse the same services, and server-rendered pages call them directly instead of making HTTP requests to their own API.

That way a mobile or desktop client could use the same API later, although only the web client is part of the assignment. I don't need a separate backend framework, microservices, or multiple packages for this. Every feature is built this way except the word filter, whose admin page uses form actions only. The [architecture](docs/technical/architecture.md) lists every endpoint.

## Priorities

I care about low memory usage, fast transitions and loading, and perceived responsiveness. Privacy has to hold on the server, not just in the UI: a Clerk account alone doesn't grant access, and even administrators can't read another student's private history through the app. Everything runs on free plans: Cloudflare R2 needs a payment method on file (its 9.5 GB app cap keeps storage inside the free tier, while reads and writes have separate monthly free allowances and bill past them), and whether Render, Atlas, or Clerk asks for a card is tracked in the [verification log](docs/implementation/verification-log.md#not-verified-yet). Render's cold starts are an accepted tradeoff. The design is **Pioneer**, built on Alfred State's colors, with light and dark themes; Blueprint's layouts and interactions still apply.

## Where to start

Read the [product spec](docs/product/product-spec.md) and [decision register](docs/planning/decision-register.md) first. The spec describes how the app behaves, and the register records why. The [roadmap](docs/implementation/roadmap-and-acceptance.md) turns those decisions into build stages and acceptance checks.

Administrators assign course moderators from **Admin → Moderators** and load the demo catalog from **Admin → Course catalog**. The catalog centers on Alfred State College and can be loaded repeatedly. Reviews require a Taking or Took history entry and preserve the disclosed status and term when history changes. Authors can edit their feedback and ratings. Course statistics aggregate published reviews only.

## Running locally, deploying, and testing

The [setup and access guide](docs/implementation/setup-and-access.md) covers how Professor Enke gets an account, the accounts already on the site, Clerk and MongoDB setup, and the first administrator.

- **Local dev:** copy `.env.example` to `.env`, fill in Clerk and MongoDB values, replace `FIELD_ENCRYPTION_KEY` with `openssl rand -base64 32` (or Render's key, against Atlas), then run `pnpm install` and `pnpm dev`.
- **Production:** run `pnpm build` and `pnpm start`; [`render.yaml`](render.yaml) describes the Render service. The live app runs at https://courseboard.mathewtech.us, and `GET /api/health` reports whether MongoDB is reachable and field encryption is ready.
- **Local checks:** run `pnpm check`, `pnpm lint`, `pnpm exec vitest run`, and `pnpm build`. Component tests run in Chromium, which needs a one-time `pnpm exec playwright install chromium`.
- **CI:** GitHub Actions runs `pnpm audit --prod --audit-level high`, `pnpm lint`, `pnpm check`, `pnpm i18n:check`, server tests (`pnpm exec vitest run --project server`), and `pnpm build` on every pull request and push to `master`. Render deploys `master` only after those checks pass.
- **MongoDB integration tests:** the integration specs (`src/lib/server/**/*.integration.spec.ts`) are skipped unless `TEST_MONGODB_URI` points at a throwaway replica set on `127.0.0.1` (for example `mongodb://127.0.0.1:27017/?replicaSet=review-test&directConnection=true`). Each uses a random test database, drops it afterward, and never touches the app's configured database. They were last run against MongoDB 8.0.

## Documentation

| Document | What it's for |
| --- | --- |
| [Course materials](docs/course/) | Professor Enke's handout, syllabus, lab checklist, and self-review questions, kept as provided |
| [Assignment requirements](docs/planning/assignment-and-scope.md) | The lab handout, how the app covers it, and Professor Enke's approval |
| [Decision register](docs/planning/decision-register.md) | What we decided, why, what we turned down, and open questions |
| [Needs assessment](docs/planning/needs-assessment.md) | The early problem statement, users, requirements, and risks, with the [first version](docs/planning/needs-assessment-original.md) kept for comparison |
| [Student feature research](docs/planning/student-feature-research.md) | What students use in course discussion tools, the interface conventions they expect, and how both compare with Courseboard |
| [Product spec](docs/product/product-spec.md) | Current behavior, privacy and permissions, moderation, and first-release scope |
| [Site map](docs/product/site-map.md) | Pages, course channels, and staff tools, with their paths |
| [Architecture](docs/technical/architecture.md) | Client/server structure, the HTTP API, caching, and realtime behavior |
| [MongoDB model](docs/technical/mongodb-model.md) | Collections, indexes, queries, and review aggregation as built, and why history and reactions are separate collections |
| [Data model simplification](docs/technical/data-model-simplification.md) | Why courses no longer have a separate space, and the migration that removed it |
| [Security and recovery](docs/technical/security-and-recovery.md) | OWASP Top 10 coverage, abuse limits, backups, and recovery |
| [Diagrams](docs/technical/diagrams.md) | System context, collections, request checks, admission, realtime, post lifecycle, and review eligibility |
| [Design index](docs/design/README.md) | Which design docs and exported screens are current, superseded, deferred, or delegated |
| [Pioneer style](docs/design/pioneer-style.md) | Colors, type, shapes, and the components restyled for them |
| [Blueprint handoff](docs/design/blueprint-handoff.md) | Components, layout, interactions, and which artboards are current |
| [Roadmap and acceptance](docs/implementation/roadmap-and-acceptance.md) | Build order, verification, and what's left before submission |
| [Setup and access guide](docs/implementation/setup-and-access.md) | Professor access, the accounts on the site, setup, environment variables, testing, and free-tier limits |
| [Verification log](docs/implementation/verification-log.md) | Local and hosted checks, their results, and what still needs verification |
| [Development notes](docs/implementation/development-notes.md) | Problems that cost real time, what I tried, and what stuck, for the development reflections |
| [Delegated work](docs/implementation/delegated-work.md) | Moderation features left out of the build and what production versions would look like |
| [Peer feedback](docs/reviews/peer-feedback.md) | What testers said, my response, and what I changed |
| [Translation guide](messages/translation-guide.md) | English and Spanish UI copy rules, glossary, and how `i18n:*` scripts work |

## When documents disagree

The assignment and requirements Professor Enke explicitly approves come first. Newer decisions I've made supersede older proposals. Use the product spec and decision register for behavior and scope, the [Pioneer style](docs/design/pioneer-style.md) for colors, type, and shapes, and the Blueprint handoff for layouts and interactions that haven't been superseded. The original needs assessment and some screenshots still show deferred features; a screen export doesn't make a feature required, implemented, or tested.

This is separate from my PostgreSQL Capstone Ticket System and TicketTinker. Their requirements and architectures don't carry over automatically.
