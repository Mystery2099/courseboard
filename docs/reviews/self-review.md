# Self-review

My answers to the [self-review questions](../course/lab-self-review-questions.md) for Courseboard. The questions ask for one pass after first using the software and another after several sessions; both are below, and the second pass notes where my opinion changed. Feedback from other people is in [peer feedback](peer-feedback.md).

**December 19, 2026.** The first pass was written on December 18, while the hosted site was down because of Render's free-tier outage, so it leans on local testing and earlier hosted sessions. The second pass was written after the site came back.

## Site identity and purpose

### 1. The needs assessment

**Is it appropriate?** Mostly. The [second version](../planning/needs-assessment.md) starts from the actual problem: course information is scattered across group chats and rating sites that aren't tied to a school's courses, and students have nowhere private to keep their own history. It treats repeated chat questions and vague reviews as symptoms, which is what the lab checklist asks for. The [first version](../planning/needs-assessment-original.md) started from the designs and drifted toward a full social network. Rewriting it from scratch instead of patching it was the right call.

**Complaints and positives.** The priority table (lab, professor, usable, deferred, out of scope) was the most useful part, because it gave me something to point at when saying no to features. The weakness is that the user needs came from my own experience and our design work, not research with students. The only students actively involved were me and David Kienenberger, whose feedback is in [peer feedback](peer-feedback.md). The assessment admits this, but I never ran the wider usability checks it promised.

**Suggestions.** I should have spoken with more students, before writing requirements rather than after. Keep the assessment current as decisions change instead of freezing it and pointing to the decision register.

### 2. Goals of the software

The goal is a course-focused place where students record their academic history privately, ask about and discuss courses, and publish structured reviews, with MongoDB doing real work: privacy-aware filtering, indexed search, and aggregated review statistics. Administrators and course moderators show the variety of roles the lab asks for.

**How they're communicated.** The sign-in page briefly explains the platform and that access is by invitation, since it's the first page signed-out visitors see; an invitation link shows only a short prompt to sign up or sign in. Inside the app, each course has the same four views (Overview, Questions, Reviews, Discussion), so its purpose is clear once you're in a course. The new site map lists every page.

**Do design, navigation, security, and functionality support them?** Yes for the core flows. Privacy rules are enforced on the server through narrow database projections, not hidden in the interface, and following, history, and posting are separate actions that never silently change each other.

**Complaints.** The chat-app look (inspired by Discord) helps people find their way around, but it also makes the app look like a chat replacement, which it isn't. I spent real time saying no to direct messages, presence, a Home feed, and more emoji because the look invited them.

**Suggestions.** Say what the product is for on the first screen after onboarding, not only on the sign-in page.

### 3. Target audience

College students, mainly at one school (Alfred State in the demo): current students, transfer students, and people researching courses they might take, most of them on phones. The audience includes students with disabilities, so accessibility was a requirement from the start.

**Do the design and functionality appeal to them?** The navigation will feel familiar to anyone who uses Discord or Teams. Layouts work at 360 px, and the interface is in English and Spanish. Invitation-only access and private-by-default history fit a student audience that wouldn't want its course history public.

**Complaints.** Apart from me, David is the only student who has used it, so "appeals to the audience" is mostly my guess. Invitation-only access is right for the lab, but a real school would use its own sign-in (Microsoft at SUNY) rather than emailed invitations.

**Suggestions.** Get more students than David and me to use it, starting with informal checks on a phone: searching for a course, editing history, and posting.

### 4. Communicating available tasks

**Are the elements functional, and do they work together?** Yes. Actions sit where you'd expect them: a composer in each view, a reply bar in threads, Add course on the profile's history, and admin pages behind a role check. Pages show proper loading, empty, offline, and no-permission states, so you're never left with a blank page. A review needs a Taking or Took history entry, and the review gate explains that and links to adding one.

**Complaints.** Some of the most important rules are easy to miss. Following a course doesn't add it to your history, and writing a review reveals that you took the course. The app explains both at the moment they matter, but a new user won't know them in advance.

**Suggestions.** A short first-run tour covering follow, history, and review would help more than more help text.

## Interactions, content delivery, and accessibility

### 5. Content delivery and accessibility

**Multiple ways to deliver material.** Posts render Markdown. Images open in a lightbox with zoom and a download button, and every image requires a description. Link previews show images, video, YouTube, and Spotify. New activity arrives live over WebSockets. Keyboard shortcuts are listed in their own dialog. The interface is in two languages, with light and dark themes.

**Is it accessible?** The target was WCAG 2.1 AA. axe-core found no violations across 44 combinations of page, width, and theme. Live updates are announced to screen readers without moving focus, and new content waits behind a notice instead of shifting what you're reading. Fonts were chosen for legibility (Atkinson Hyperlegible for the interface), and every action works from the keyboard.

**Complaints.** Automated checks don't cover everything. I haven't finished a full manual pass with a real screen reader on a phone, and the Spanish text still needs a fluent speaker to review it.

**Suggestions.** Do a full screen-reader pass with TalkBack or VoiceOver, and get the Spanish reviewed.

### 6. Displaying information about content, interactions, and use

**Positives.** Each review shows its term and participation status, so readers can judge how recent and how real the opinion is, which general rating sites don't show. Course review statistics come from a MongoDB aggregation. Edited timestamps, Deleted post placeholders, and moderation reasons keep threads honest.

**Complaints.** The amount of state can feel busy: drafts, pending replies, reconnecting banners, reaction counts, and live notices. Each one is justified on its own, but together they can be a lot on a phone.

**Suggestions.** Trim the less important indicators on small screens.

### 7. Do the functional elements work well?

**Do they work, and are they timely?** Locally, yes: all 281 automated tests pass against a test database, and the flows I tested in a browser behave as specified. On the hosted site, cold starts on Render's free tier make the first request slow, and on December 18 the site wouldn't wake at all because of a Render outage. Invitations, sign-up, and onboarding were checked on the hosted site on December 19, but most other hosted checks, such as image uploads and two accounts seeing each other's posts live, are still listed as unverified in the [verification log](../implementation/verification-log.md#not-verified-yet).

**Instructions or intuitive?** Mostly intuitive for anyone who has used a chat app. There's no help page; the Markdown help line was dropped on purpose.

**Complaints.** "Works locally" isn't the same as "works for the professor on the live site." The hosted checks should have been done before more features were added.

**Suggestions.** Verify on the deployed site after each feature, not at the end.

## User interface and user experience

### 8. Is the interface appropriate for its uses and audience?

Yes. The Pioneer style uses Alfred State's navy, light blue, and gold, so it feels connected to the school. Layouts are responsive from 360 px to desktop. The chat-style structure fits how students already talk about classes.

**Complaints.** Clerk's development instance shows a "Development mode" badge and caps the number of users. That's acceptable for an invite-only demo, but it looks unfinished.

**Suggestions.** Move to a Clerk production instance on the real domain if the app keeps running after grading.

### 9. Are the design layout guidelines appropriate?

The layouts came from a design handoff ("Blueprint") with screens for every state, then moved to the Pioneer visual style. Each font has a defined role, and spacing and color come from design tokens. Having screens for empty, error, offline, and permission states up front is why the app handles those states well.

**Complaints.** The handoff designed more than the lab needed (communities, Focus mode, split panes, a command palette, a Home feed), and it took time to scope back. Some of those screens still sit in `docs/design/`.

**Suggestions.** Design from the requirements, not the other way around.

## Software security

### 10. Does it follow industry security practices?

Yes. I used the OWASP Top 10 (2021) as the checklist; how the app handles each risk is in the [security and recovery plan](../technical/security-and-recovery.md). Every page, endpoint, image request, and socket subscription checks the session, admission, suspension, and role on the server. Zod validates every input, queries are built with the driver, and Markdown renders without raw HTML or unsafe links. A Content Security Policy and security headers are set. Private notes and invitation email addresses are encrypted with AES-256-GCM before they're stored. CI runs `pnpm audit`, and Render deploys only after CI passes. Uploaded images are decoded and re-encoded, which strips their metadata.

**Complaints.** There's no MFA, because Clerk charges for it. Rate limits are kept in memory, which works for one free instance but wouldn't survive scaling out.

**Suggestions.** Turn on MFA for staff accounts, and move rate limits to a shared store, if this ever ran beyond the lab.

### 11. Is it appropriately secure for its needs?

For an invitation-only class platform holding course history and opinions, yes, arguably more than it needs. The most sensitive data, private history and notes, is never used in search, snippets, or counts, and administrators can't read it either. Leaving password storage to Clerk removes the biggest risk entirely.

**Complaints.** The separate-account privacy checks on the deployed site haven't been done yet, so some of this is verified only locally.

**Suggestions.** Finish the two-account privacy pass on the deployed site before calling security done.

## Overall reflection

**What went well.** I liked working with Clerk. Sign-up, email verification, sessions, and account management came prebuilt, and it let me spend my time on the parts the lab is actually about. MongoDB ended up doing meaningful work: separate collections for history and reactions, text and prefix indexes, aggregation pipelines for review statistics, and transactions for account deletion.

**How it was built.** I wrote less of this project, and read less of its code, than any project I've done before. Most of the implementation was produced and reviewed through my "council" workflow: three AI models from different providers review each change in parallel and score it, and fixes go through more rounds until all three are satisfied. That got a lot built in six weeks (more than 700 commits across about 86 pull requests), and the reviews caught real bugs. But it also means I know the code less well than I'd want to for something I'm submitting as my own, and I'd have a harder time explaining or changing some parts of it without help.

**How I feel about the result.** Honestly, I'm not particularly happy with how this turned out. It just didn't come out how I wanted it.

**What I'd do differently.** Talk with more students early instead of relying on myself and one peer, keep the scope to what the handout asks for, verify each feature on the deployed site before starting the next, and write the core of the data layer myself so I understand it end to end, using the council for review instead of authorship.

## Second pass

Not much changed my mind. The first pass already leaned on several weeks of use, so most of what's above held up.

The main difference is on the hosted site. When I started the first pass it was down because of Render's outage; it came back later on December 18, and on December 19 I signed up three new accounts through invitations on it, from sign-up and email verification through onboarding, which had only been checked locally before. That made me a little more confident in the live site, but the outage is still the best example of how fragile free hosting makes a demo, and the two-account privacy checks are still left to do there.
