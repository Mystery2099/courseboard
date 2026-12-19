# Academic course platform

**Status:** Confirmed assignment scope, November 5, 2026. Professor Enke approved the proposal on November 4, 2026, expects WebSockets, and treats Markdown support as a given. Updated December 14, 2026 to describe the built app; anything not built yet says so. The [verification log](../implementation/verification-log.md) records what has been checked, and the [decision register](../planning/decision-register.md) records the reasoning and the remaining open questions.

## Access and accounts

Use Clerk through community-maintained `svelte-clerk`, with email/password and required email verification. MFA stays out of this lab build because production Clerk MFA needs a paid plan, which conflicts with free-tier hosting. If a real organization ran Courseboard on Clerk, MFA would be expected. Google login is out of this version (invite-only access); a real SUNY deployment would lean on school SSO such as Microsoft, not Google.

Application access requires an individual, single-use invitation stored in MongoDB. Invitations match an independently verified Clerk email, expire after seven days, and can be revoked and replaced. An admin screen produces copyable links for manual delivery. Redeem atomically. A forwarded invitation alone cannot prove email ownership. After admission, verified email changes preserve access through the same Clerk user ID, and roles and suspension stay tied to that identity.

The sign-in page briefly explains what the platform is for and that access is by invitation, since logged-out visitors can't see anything else. An authenticated account without admission cannot access academic content. Bootstrap the first administrator using my explicitly configured Clerk user ID. Invitations create regular users. Only existing admins grant elevated permissions.

Onboarding requires username, display name, and primary institution. History and course following are optional, offered on a last step that lists the school's courses. Avatars use the profile photo uploaded through Clerk's account settings, falling back to initials with consistent generated colors. Neither a photo nor a bio is required. Clerk's own first and last name fields are turned off, so the display name is edited only in the app. Users have a unique username and an editable display name. Username changes are out of this version. In a real SUNY deployment the username would come from the school email local-part (at Alfred State, everything before `@alfredstate.edu`) instead of a free pick. Email addresses stay private. Seeded fictional member accounts populate search and course content (see [accounts on the site](../implementation/setup-and-access.md#accounts-on-the-site)), and Professor Enke will receive an invitation to create his own account.

## Courses and navigation

Admins manage institutions and courses. Demo data centers on Alfred State College, alongside fictional schools; people and posts stay fictional. Each course belongs to an institution and is its own discussion space, with no separate record to create. Course codes alone are not globally unique. Defer student course creation, course requests, and catalog imports.

Each course has Overview, Questions, Reviews, and Discussion. Overview combines activity from the other views and has no separate post type. Discussion is the unstructured course talk channel; an ordinary “General” thread there covers catch-all chat without another channel. Separate social “communities” outside courses are out of scope.

After sign-in, resume the last accessible course or open Explore. New users start with discovery. Followed courses are navigation shortcuts, independent of academic history. There is no standalone Home feed across followed courses: your own Activity page lists your posts, replies, and reviews, and each course Overview already mixes that course’s recent threads.

Discovery defaults to the primary institution but allows other institutions. Admitted users can read, ask, discuss, and reply without following a course or claiming attendance.

Course channels (Questions, Discussion, Reviews) default to **Active** (latest reply or creation), with **Newest** (creation date) and, on Questions, **Unanswered** (no remaining replies). Overview combines all three kinds in **Active** order with no order selector. Reviews can also be ordered by lowest or highest workload and narrowed to one workload or one would-take-again answer. Replies remain chronological. Thread activity advances only on creation and new replies, not edits, moderation actions, or accepted-answer changes.

## Histories and profiles

History entries are self-reported Planning, Taking, or Took records. Support repeated attempts with independent terms, statuses, and visibility, with at most one entry per course and term. Terms use season and year; Planning may omit a term. Each person can keep up to 200 entries.

Entries start Private. Visible on profile exposes permitted course, status, and term fields to other admitted users. Private notes stay private. Grade entry and storage are out of this version; the lab needs histories and opinions, not a gradebook. Own profiles include all entries and a Preview as others option.

Your own profile is a space with Profile, Activity, Account, and Preferences pages, and the old `/settings` address redirects to Account. Activity lists your posts, replies, and reviews, newest first, with Load more. Other profiles don't show this list. Other profiles group visible entries by institution and term and show course and status. Profiles with no visible entries show a neutral empty state that doesn't reveal whether private entries exist.

Users can hide their primary institution from profiles and other users' institution filters while retaining it privately for discovery defaults. Show other institutions only when they have visible history entries.

## Privacy and permissions

I'd rather be overly careful here than discover we've accidentally leaked somebody's information. These boundaries need to hold **in the database queries and server responses**, not just on the screen.

**Following a course**, **academic history**, and **published content** are separate records. Following means someone wants the course in their navigation. History means they personally recorded a relationship to a course. Published content is what they've deliberately shared. None of them should automatically update the others, and following must never be treated as evidence that a student took the course.

| Information | Default | Who can see it / important detail |
| --- | --- | --- |
| Course, status, and term in a history entry | Private | Other admitted users only when that specific entry is set to **Visible on profile** |
| Private history note | Always private | The owner only; administrators can't read it through the app either |
| Review course association | Shown with the published review | Readers see it labeled **self-reported**, with a warning before publishing |
| Following a course | Not shown to others; never puts anyone on a course's member list | Does **not** imply Taking/Took |
| Course member list | Administrators, the course's moderators, and students with a **Visible on profile** Taking or Took entry for the course | Planning and private entries never list anyone. Each person appears once, under their highest role. No presence or online status |
| Posts and replies | Visible to admitted users | Logged-out visitors can't read anything, including images |
| Course stats | Calculated from published, nonremoved reviews | Never from history entries or notes |
| Primary institution | Visible, unless the user hides it | A hidden primary institution doesn't appear in other users' institution filters |
| Other institutions | Shown only with a visible history entry there | Private entries don't reveal past schools |

Don't expose the number of hidden history entries, hint at private courses anywhere, or make self-reported information look verified. Hidden history must stay hidden consistently in people search, profiles, counts, snippets, and every other route that could disclose it.

| Action | Regular user | Course moderator | Platform admin |
| --- | --- | --- | --- |
| Browse, read, follow courses | Yes | Yes | Yes |
| Ask, discuss, and reply | Yes; no need to follow the course | Yes | Yes |
| Write a review | Requires a Taking/Took entry | Same | Same |
| Delete own posts and replies, edit own posts, replies, and reviews | Yes, except editing moderator-removed content | Same | Same |
| Remove content, lock discussions | No | Only assigned courses | Across the platform |
| See removed content | No | Title, reason, and actor in their courses' moderation log | Title, reason, and actor in the moderation log |
| Restore removed content | No | Only assigned courses, from their moderation log | Yes, from the moderation log |
| Assign moderators, manage invitations | No | No | Yes |
| Manage the course catalog and profanity list | No | No | Yes |
| Suspend users | No | No | Yes |
| Read another user's private history or notes | No | No | No |

Courses have no owner. Being a moderator in one course doesn't confer permissions anywhere else. Whoever runs the database can still see stored data; these rules are about what the app allows.

Check sessions, admission, suspension, and permissions on every page, API, image request, and socket subscription. Users must not be able to forge the owner, author, role, or visibility of a record through request data. Use **narrow database projections** that return only fields the current user may read, rather than returning everything and hoping the Svelte component hides the sensitive parts.

## Content and reviews

Initial post types are questions, discussions, and reviews. Experience posts (an early design for a fourth freeform “share your experience” post type, separate from structured reviews) are out of scope. Replies nest at most one level. The question author can select, replace, or clear one accepted reply. Deleting the accepted answer clears acceptance. Questions, discussions, and their replies take reactions from a fixed set of six emoji, one of each per person. Reactions never rank, sort, or filter anything, and review threads don't take them. Authors can delete their own posts and replies and edit their posts, replies, and reviews. A deleted reply can't be edited. Defer votes and reputation.

Publishing a review requires a Taking/Took entry; Planning doesn't qualify. Permit one editable review per person per course, even with repeated attempts. Record workload from 1 to 5, would-take-again yes/no, term, participation status, and written feedback. Before publishing, warn that the review discloses self-reported participation even when the history entry is private. Publishing never changes history visibility, and nothing should claim a school verified it.

Authors may edit written feedback, workload, and would-take-again. Course, participation status, and term stay fixed as the publication snapshot. Changing the reviewed course requires deleting and recreating the review. Preserve the snapshot if the history entry is deleted or changed to Planning. Aggregate published, nonremoved reviews for workload, would-take-again percentage, and count. Anonymized reviews from deleted accounts stay in statistics while published. Never aggregate private history or notes.

Use basic Markdown input without a toolbar, preview, or on-page formatting help; platform-aware inline formatting shortcuts (`Ctrl/⌘+B` bold, `Ctrl/⌘+I` italic, `Ctrl/⌘+Shift+M` inline code) work in Markdown fields and are listed in the keyboard shortcuts dialog. Render published formatting safely and disable raw HTML and Markdown image syntax. No syntax highlighting in this version: code blocks already preserve formatting, and the extra dependency, security surface, and performance cost aren't worth it for this lab; revisit later if needed. Whitespace and horizontal scrolling in code blocks stay.

Below a body, up to four HTTPS links show a preview built from the address alone: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, and `.avif` images, `.mp4` and `.webm` videos, Giphy GIFs, Imgur `.gifv` clips, YouTube videos, and Spotify items. Because the linked site serves the preview directly, it sees the reader's IP address; readers can hide any image preview.

Attach images with their own control rather than Markdown image syntax; in the reply bar, Add image sits inside the message box beside Send. Preserve account-isolated local drafts per post/reply target, clearing them after successful submission and on logout.

## Image uploads

Allow two images per question, discussion, review, or reply. Accept JPEG, PNG, and WebP uploads up to 8 MB and 24 megapixels, checked before decoding, stored as WebP of at most 2 MB, with a 9.5 GB application-wide stored-image quota. Validate on the server, resize without cropping, preserve aspect ratio, and strip metadata. Keep screenshots and diagrams readable rather than maximizing compression. Browser compression is only a convenience.

Keep image records in MongoDB and the bytes in a private Cloudflare R2 bucket. Serve them through authenticated, authorized endpoints. Require alt text and show upload failures clearly. Show attached images like image link previews; selecting one opens a post's or reply's images in a lightbox over the thread, with zoom and a download button. Media attached to removed content must not remain accessible through direct URLs. Uploads that no post or reply claims within a day are deleted.

At the quota, existing content keeps working and new uploads fail clearly. **Admin → Images** shows usage against the quota and lists stored images with their uploader, size, and post or reply, and an administrator can delete one to free its space; deleting a published image also takes it out of its post or reply. Don't automatically delete published images.

## Search and realtime

One search page covers everything, courses, posts, and people, with institution context. People filters cover name/username, institution, course, and history status, using visible academic information only. Use course-code prefix lookup and ordinary text search. While a course code is typed in Everything or Courses, the field suggests up to five matching courses at the chosen school; picking one opens the course, and Enter without picking one still searches. Other autocomplete and fuzzy (typo-tolerant) matching stay out of this version: Atlas Search still needs separate indexes and load on a constrained free cluster, and third-party search adds sync, limits, and cost; see the [decision register](../planning/decision-register.md#what-we-turned-down).

Persist writes through authenticated HTTP requests before publishing small Socket.IO notices. Authenticate sockets, authorize subscriptions, and refetch persisted content on reconnect.

- **New activity:** queues behind a notice instead of shifting reading content, except that new replies appear directly in an open thread when the reader is already at the bottom, has no sheet or dialog open, and isn't typing (screen readers hear them announced without losing focus).
- **Mentions:** typing `@` in a post or reply offers username autocomplete. A published `@username` links to that person's profile, sends a live notice if they're connected, and adds the post to their **Mentions** list (only showing posts they can still read). Mentions have no badges, emails, or read state.
- **Out of this version:** presence indicators, a general notification inbox, notification emails, and cross-course unread badges. Live Socket.IO notices and the Mentions list cover “someone needs you” for the lab; a simple in-app notification list could come later if Mentions stop being enough.

## Moderation and deletion

Course moderators can lock discussions, preventing new replies, and remove posts with a reason. Reports and moderator removal of individual replies are [delegated](../implementation/delegated-work.md): a student who sees a problem tells a moderator or me directly. Admins manage catalog, invitations, roles, and platform moderation. Suspension denies requests and disconnects sockets while preserving records.

Admins manage a short profanity list and exception list. Block submissions with clear validation feedback and preserve drafts. Match whole words case-insensitively in titles, prose, image descriptions, usernames, and display names. Exempt email addresses everywhere, and fenced/inline code and bare web addresses in Markdown bodies; titles and names are checked as plain text. Private notes and passwords aren't checked. Changes apply to future submissions and edits, without rewriting existing content.

Show edited timestamps but defer post-version history. Log moderation actor, target, reason, and time. Moderator removal hides content from ordinary readers, search, statistics, and image delivery while retaining it for review and restoration. Admins see removals in the moderation log, which pages back through every action and lists the posts still removed, and can restore them there; assigned-course moderators get the same log and Restore for their own courses. Nobody can open a removed thread. Permanent wipe of removed content stays out of this version: hide-and-restore means a bad removal can be undone, and the moderation log still has something concrete to show. Authors cannot edit removed content but can delete its body and attachments (clearing their own content is different from erasing a moderation action); preserve the action record without the deleted text.

Limit how fast one person can create things, so a stolen session or a script can't flood the platform: 10 posts an hour (questions, discussions, and reviews together), 60 replies an hour, 30 image uploads an hour, and 10 invitation redemption attempts an hour per account, failed ones included. The limits are well above what a student in a small invitation-only class needs. Edits aren't limited. A refused submission keeps its text and says to try again later. Reports will need a limit if they're built.

Authors can delete their own replies, even in locked threads. Explain before confirmation that deletion permanently removes the text, images and reactions. The author's name, timestamp, link and any nested replies remain. A deleted reply shows a localized placeholder, leaves Mentions and Activity, and no longer counts toward the thread's reply count. A question with no remaining replies returns to Unanswered. Nobody can react to or accept a placeholder or add replies under a deleted parent.

Author deletion removes the post body and attachments, preserves a deleted placeholder and replies (unless the post had been removed, which keeps the thread hidden), and excludes the post from feeds, search, and statistics. Account deletion removes private history and profile data and anonymizes retained content as Deleted user. Remove images attached only to deleted content. Explain retention before confirmation. Retained prose may still contain identifying details.

## Performance and loading

Prioritize low memory use, fast transitions/loading, and perceived responsiveness with realistic content on modest devices. Cold starts remain an accepted free-hosting limitation.

Course and post lists use automatic infinite scrolling with a visible Load more fallback and bounded database pagination. Replies use explicit Load more. Preserve reading position when returning from threads and when loading additional replies.

Show clearly marked pending replies during submission, retaining failed text with Retry and preventing duplicate retries. Wait for confirmation before showing reviews, moderation actions, or permission changes as successful.

Show same-account cached content while refreshing, with quiet refresh/error feedback. Use static skeletons only when there's no content to show, avoid shimmer/pulse animation, and keep dimensions stable. Cached content never authorizes actions. Clear account caches on logout or account changes.

## Hosting and design

Host the app on Render Free and the database on Atlas Free, independently of my personal server. Keep Cloudflare for domain DNS and R2 image storage. No payment method or overage billing, except R2, which needs a payment method on file and bills reads and writes past its free monthly allowance; the app's image quota keeps storage inside the free tier. Use fictional demonstration people and content. Keep the hosted app up through the end of December 2026 unless Professor Enke asks otherwise, and document export/recovery and free-tier inactivity behavior.

Build responsive, accessible core workflows and complete loading, error, empty, and permission states. The interface is available in English and Spanish, chosen from the browser's language or the language picker; posts and reviews appear in the language they were written in. Keyboard shortcuts use modifier keys and are listed in a dialog opened with Ctrl+/ or from Preferences. Use the Pioneer visual direction, including its documented light/dark themes and typography. Presence and Markdown toolbar/preview stay out of this version. Direct messages are out of scope: the UI borrows chat-app patterns, but the product is academic histories and self-reported course discussion, not private messaging.
