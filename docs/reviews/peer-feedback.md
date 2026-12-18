# Peer feedback

Feedback from people who tried Courseboard, my response, and what I changed. The roadmap asks for this record alongside the self-reviews.

## David Kienenberger (December 3, 2026)

David tried the app and sent six notes over Discord. Codex (GPT-6.2 Sol) and OpenCode (GLM-5.3 Flash) reviewed each against the spec and the code before I decided anything.

| Feedback | What the app did when he tried it | Response |
| --- | --- | --- |
| "sign in button on invite screen" | Signed-out visitors to an invitation see **Sign up** and **Sign in**. Both return to the invitation, where a signed-in account accepts it. | Keeping both. Sign in is how someone who already has a Clerk account with the invited email accepts. A real SUNY SSO deploy without invitations would drop this pattern. |
| "i want more emoji" | Six fixed reactions. | Declined. The fixed set keeps reactions from becoming votes or a reputation system. A full picker is product work, not a database demo; expanding the set without a picker still invites asking for every emoji. |
| Per-user course icons that only that person sees | Courses show their course code as a tile. | Declined. The course code already identifies the course; per-user icons need private image storage or browser-only storage that doesn't follow the account. |
| "questions and discussions are very similar, i'd just have one of them" | Separate Questions and Discussion views that share the thread interface; Overview combines them. | Declined. Questions have accepted answers and the Unanswered filter; merging them would break the course structure the lab demo depends on. Discussion stays the open talk channel. |
| Open images in a popup instead of a new tab | An attached image opens full size in a new tab. | Done. Selecting an image opens it in a PhotoSwipe lightbox over the thread, with pinch and keyboard zoom, through the same authorized address. |
| A download button for images | No download control; the browser's own save works. | Done. The lightbox has a Download button that saves the stored WebP. |

Both reviewers ranked these below the hosted checks still open in the [verification log](../implementation/verification-log.md#not-verified-yet), particularly invitation redemption and protected image delivery.
