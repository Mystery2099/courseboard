# Assignment requirements

## What the lab actually requires

The [NoSQL Database Lab 1 handout](../course/NoSQL%20Database%20Lab%201.md) says:

> In this lab, you are being asked to create a database management system that allows for the storage and manipulation of user entered academic histories and opinions. Assuming that this is being implemented in a social media setting, this lab also requires user filtering and commenting. Your solution should be web hosted and demonstrate a variety of administrative roles.

It also tells me to discuss the database choice and implementation with Professor Enke, get his approval on the system requirements, then demonstrate and discuss the finished work before submitting all the files I've created through Blackboard once approved. This is one of the two required database labs, so I want the result to demonstrate MongoDB properly without letting the project become an entire social network.

The handout doesn't require Discord-like navigation, an expressive design system, a rich post editor, or half the other things we've explored. Those are **my project choices**, and I want that distinction to stay clear when deciding what belongs in the first build. The [product spec](../product/product-spec.md) has the current scope.

## What every lab needs

Professor Enke's [lab checklist](../course/lab-checklist.md) applies to all labs: his approval, a needs assessment (with revisions as the project evolves), self-evaluations that record my response to each peer evaluation, working functionality that meets the client's demands, secure coding, an appropriate interface, deployment readiness, and a demonstration before submission. The [self-review questions](../course/lab-self-review-questions.md) cover goals, audience, accessibility, UI/UX, and security. The [syllabus](../course/CISY%208503%20Fall%2025%20syllabus.docx) also lists a security and data recovery plan as a course objective and requires a cover page on every submission. The [roadmap](../implementation/roadmap-and-acceptance.md) tracks each of these.

## Connecting the assignment to the app

| The lab asks for | How Courseboard covers it |
| --- | --- |
| Academic histories | Students can add, edit, and delete their own self-reported courses, statuses, terms, and private notes, with private-by-default visibility |
| Academic opinions | Structured reviews, questions, and discussions attached to actual course records |
| User filtering | The People search filters by name, school, course, and status. Course and status match only history entries people chose to show, and school also matches a primary school they haven't hidden, so private history is never exposed |
| Commenting | Replies under questions, discussions, and reviews, nested one level, with accepted answers, reactions, and `@username` mentions |
| Web hosting | A real browser-accessible deployment at courseboard.mathewtech.us: SvelteKit on Render Free, MongoDB on Atlas Free, images in Cloudflare R2 |
| Different administrative roles | Regular users, course moderators, and platform administrators with server-enforced permissions. Moderators lock and remove posts in their assigned courses; administrators also manage invitations, the catalog, moderators, the word filter, suspensions, and the moderation log |
| WebSockets (Professor Enke) | Socket.IO announces saved posts, replies, reactions, locks, removals, and mentions to other sessions |
| Markdown (Professor Enke) | Posts and replies render safe Markdown through markdown-it |
| Database choice and approval | Approved November 4, 2026; the [MongoDB model](../technical/mongodb-model.md) explains why it fits |
| Demonstration and submission | Professor Enke makes an account from an invitation and uses the production site himself; we discuss it, then I submit as instructed |

## Professor approval

I emailed Professor Enke a proposal on November 3, 2026: a web-based academic discussion platform loosely inspired by Discord, with academic profiles and histories, course posts, comments, profile and experience filtering, moderators and administrators, MongoDB with SvelteKit and TypeScript, embedded academic histories, and filtering, indexing, and aggregation queries.

He replied on November 4: "Your lab sounds good!" We'd already discussed it in person. He said the proposal was good, that he **expects WebSockets**, and that **Markdown support is a given**. Neither is written in the handout, but both are requirements for this project.

The scope has narrowed since the proposal: general communities and Experience posts are out of scope, reports and removing individual replies are [delegated](../implementation/delegated-work.md), and academic history is kept in its own collection instead of embedded (see the [decision register](decision-register.md)). I'll point out those changes when we discuss the lab rather than presenting the original proposal as what was built.
