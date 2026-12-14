# Diagrams

**Status:** Updated December 13, 2026 to match the code. If a diagram disagrees with the [product spec](../product/product-spec.md) or the [decision register](../planning/decision-register.md), those documents win, and the diagram needs fixing.

## System context

What runs where, and which service owns what. Clerk owns identity, MongoDB owns everything the application decides, and the browser never talks to MongoDB directly.

One repository and one deployable application, with an HTTP API in front of the server services. The native clients below are possible future additions, not part of the assignment. Image bytes live in a private Cloudflare R2 bucket; MongoDB keeps each image's record, and the app is the only way to read the bytes.

```mermaid
flowchart LR
    browser["Browser<br/>phone, tablet, desktop"]
    native["Future mobile/desktop clients<br/>not in assignment scope"]

    subgraph render["Render Free"]
        app["SvelteKit server<br/>Node runtime"]
        sockets["Socket.IO<br/>same process"]
        services["Application services<br/>business rules and permissions"]
        repositories["Repositories<br/>persistence queries and mappings"]
    end

    clerk["Clerk<br/>accounts, sessions,<br/>email verification"]
    atlas[("MongoDB Atlas Free<br/>profiles, histories, content,<br/>permissions, image records")]
    r2[("Cloudflare R2<br/>private image bytes")]
    dns["Cloudflare DNS"]

    dns -. domain .-> app
    browser -- "pages, API calls, uploads" --> app
    native -- "same HTTP API and uploads" --> app
    native <-- "WebSocket notices" --> sockets
    browser <-- "WebSocket notices" --> sockets
    browser -- "sign-in UI" --> clerk
    app -- "verify session" --> clerk
    sockets -- "verify handshake" --> clerk
    app -- "API handlers and web adapters" --> services
    services --> repositories
    repositories -- "official Node.js driver" --> atlas
    services -- "store and stream images" --> r2
    sockets -. "shared permission policy" .-> services
    sockets -. "notices published after a successful write" .- app
```

## Collections and relationships

The collections as built; the [MongoDB model](mongodb-model.md) has the fields and indexes. `ACADEMIC_HISTORY` is its own collection rather than an array embedded in `USERS`; the [model](mongodb-model.md#why-academic-history-has-its-own-collection) explains why.

```mermaid
erDiagram
    INSTITUTIONS ||--o{ COURSES : offers
    USERS }o--|| INSTITUTIONS : "primary institution"
    USERS ||--o{ ACADEMIC_HISTORY : records
    COURSES ||--o{ ACADEMIC_HISTORY : "recorded for"
    USERS ||--o{ MEMBERSHIPS : follows
    COURSES ||--o{ MEMBERSHIPS : "followed through"
    COURSES ||--o{ POSTS : contains
    USERS ||--o{ POSTS : authors
    POSTS ||--o{ REPLIES : has
    REPLIES |o--o{ REPLIES : "one level of nesting"
    POSTS |o--o{ IMAGES : "in its thread"
    REPLIES |o--o{ IMAGES : "attached to"
    USERS ||--o{ MODERATOR_ASSIGNMENTS : holds
    COURSES ||--o{ MODERATOR_ASSIGNMENTS : "moderated by"
    USERS |o--o| INVITATIONS : redeems

    USERS {
        ObjectId _id PK
        string clerkUserId UK
        string username UK
        string displayName
        ObjectId primaryInstitutionId FK
        boolean primaryInstitutionHidden
        boolean mediaLinksShown
        string role
        string status "active, suspended, deleted"
    }
    ACADEMIC_HISTORY {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId courseId FK
        string status "Planning, Taking, Took"
        object term "season and year; may be null only while Planning"
        string visibility "Private, Visible"
        binary privateNote "owner only, encrypted"
    }
    COURSES {
        ObjectId _id PK
        ObjectId institutionId FK
        string code
        string normalizedCode
        string title
    }
    POSTS {
        ObjectId _id PK
        ObjectId courseId FK
        ObjectId authorId FK
        string kind "question, discussion, review"
        array images "imageId, altText, width, height"
        string title
        string bodyMarkdown
        object reviewData "status, term, workload, wouldTakeAgain"
        ObjectId acceptedReplyId
        string state "published, removed, deleted"
        date removedAt
        ObjectId removedById FK
        date deletedAt
        date lastActivityAt
    }
    REPLIES {
        ObjectId _id PK
        ObjectId postId FK
        ObjectId parentReplyId FK
        ObjectId authorId FK
        string bodyMarkdown
        array images "imageId, altText, width, height"
        string submissionId UK "unique per author; prevents duplicate retries"
    }
    IMAGES {
        ObjectId _id PK
        ObjectId uploaderId FK
        ObjectId postId FK "null until attached"
        ObjectId replyId FK
        string state "uploading, pending, attached, deleting"
        string objectKey "R2 key"
        int byteSize
    }
```

`institutions`, `memberships`, `invitations`, and `moderatorAssignments` are small and shown only as relationships. Not drawn: `reactions` (one per person, post or reply, and emoji), `moderationActions` (the audit log), `profanityTerms` (the word filter), and `imageStorageUsage` (one counter for the R2 quota). Reports are [delegated](../implementation/delegated-work.md), so there's no `reports` collection.

## Every request passes the same checks

Pages, API routes, image requests, and socket subscriptions all go through the same chain. Each step is a server-side check, not something the Svelte component decides.

```mermaid
flowchart TD
    request["Protected request: page, API, image, or socket handshake<br/>(not sign-in, invitation pages, or /api/health)"]
    session{"Valid Clerk session?"}
    profile{"Admitted application user<br/>linked by clerkUserId?"}
    suspended{"Suspended?"}
    onboarded{"Onboarded?<br/>(app pages and writes such as<br/>posting, replying, and reacting)"}
    permission{"Allowed for this resource?<br/>owner, course moderator, or admin"}
    projection["Query with a narrow projection<br/>that returns only permitted fields"]
    signIn["Redirect to sign-in<br/>or 401"]
    invite["Sign-in page asks for the invitation link<br/>or 403"]
    onboarding["Redirect to onboarding<br/>or 409 onboarding-required"]
    denied["403 or no-permission state"]

    request --> session
    session -- no --> signIn
    session -- yes --> profile
    profile -- no --> invite
    profile -- yes --> suspended
    suspended -- yes --> denied
    suspended -- no --> onboarded
    onboarded -- no --> onboarding
    onboarded -- yes --> permission
    permission -- no --> denied
    permission -- yes --> projection
```

Owner-only data, meaning private history entries and notes, fails the permission check for everyone else, administrators included. The sign-in page, invitation pages, and `/api/health` are the only public routes, and redeeming an invitation needs only a Clerk session. A post or reply holds up to two images; an image attached to a reply also records the reply's post, so removing the post hides every image in its thread. A socket's session is checked once, at the handshake; each course subscription then rechecks admission and the course.

## Invitation and admission

An admin creates an application invitation in MongoDB. Clerk proves the person owns an email address, and the application then checks that the email matches the invitation. The link alone proves nothing.

```mermaid
sequenceDiagram
    actor Admin
    actor Student
    participant App as SvelteKit server
    participant Clerk
    participant DB as MongoDB

    Admin->>App: Create invitation for email
    App->>DB: Insert invitation (encrypted email, email hash, token hash,<br/>expiresAt = now + 7 days, single use)
    App-->>Admin: Copyable link
    Admin-->>Student: Sends link manually

    Student->>App: Open invitation link
    App-->>Student: Sign up or sign in with Clerk
    Student->>Clerk: Email/password sign-up and email verification
    Clerk-->>Student: Session
    Student->>App: Redeem invitation
    App->>Clerk: Read the user's verified email addresses
    App->>DB: In one transaction, mark invitation redeemed if its email hash matches,<br/>is unexpired, unrevoked, and unused
    alt match and redeemed
        App->>DB: Create the account linked by clerkUserId, in the same transaction
        App->>Clerk: Turn off self-deletion, so deletion goes through the app
        App-->>Student: Onboarding (username, display name, institution)
    else no match, expired, revoked, or already used
        App-->>Student: Clear error, no access
    end
```

## Writing content and the realtime notice

HTTP saves the data, and the socket only announces that something changed. Clients refetch from MongoDB, so a missed event never loses content.

```mermaid
sequenceDiagram
    actor Writer
    actor Reader
    participant App as SvelteKit server
    participant DB as MongoDB
    participant IO as Socket.IO

    Reader->>IO: Subscribe to course (authenticated handshake)
    IO->>IO: Recheck admission and that the course exists, join course room

    Writer->>App: POST reply (submissionId, Markdown)
    App->>App: Zod validation, permission, lock, and profanity checks
    App->>DB: One transaction: insert reply (unique per author and submissionId),<br/>bump the post's replyCount and lastActivityAt
    DB-->>App: Stored
    App->>IO: Emit reply.created { courseId, postId, replyId } to the course room, except the writer
    App-->>Writer: 201 with the stored reply
    IO-->>Reader: Small notice, no content body
    Reader->>Reader: Show "1 new reply" without moving the page
    Reader->>App: Load new replies when the reader asks
    App->>DB: Query with the reader's permissions
    App-->>Reader: Replies

    Note over Reader,IO: After a reconnect, refetch the current view instead of replaying events
```

## Post lifecycle

How moderator removal and author deletion interact, from the [product spec](../product/product-spec.md#moderation-and-deletion).

```mermaid
stateDiagram-v2
    [*] --> Published
    Published --> Removed: Admin or course moderator removes
    Removed --> Published: Admin or course moderator restores
    Published --> Deleted: Author deletes
    Removed --> Deleted: Author deletes
    Deleted --> [*]

    note left of Published
        The author can edit a review, which
        then shows an edited timestamp.
    end note
    note left of Removed
        Reason logged. Hidden from readers, search, statistics,
        and image delivery. Listed in the admin
        moderation log. The author can't edit.
    end note
    note right of Deleted
        Body and images erased. A "Post deleted"
        placeholder keeps the existing replies,
        unless the post had been removed.
        Excluded from search and statistics.
    end note
```

Account deletion is separate: it anonymizes the user's remaining posts, replies, and reviews as "Deleted user" without changing their state.

## Review eligibility and statistics

Who can publish a review, and what goes into course statistics.

```mermaid
flowchart TD
    start["Write a review for a course"]
    existing{"Already holds a review<br/>for this course?"}
    eligible{"Has a Taking or Took<br/>history entry with a term for it?"}
    warn["Confirm: publishing discloses the chosen entry's<br/>status and term, even if the entry is private"]
    publish["Publish review with a fixed snapshot:<br/>course, status, term"]
    edit["Edit the existing review<br/>(title, feedback, workload, take again)"]
    held["No new review: a removed one still counts,<br/>even after its author deletes it"]
    blocked["Explain: add a Taking or Took entry first"]

    start --> existing
    existing -- "yes, published" --> edit
    existing -- "yes, removed" --> held
    existing -- "no, or only a deleted published one" --> eligible
    eligible -- no --> blocked
    eligible -- yes --> warn --> publish

    publish --> stats[("Course statistics aggregate:<br/>published, nonremoved reviews only.<br/>Never history entries or notes.")]
    edit --> stats
```
