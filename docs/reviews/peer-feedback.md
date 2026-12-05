# Peer feedback

Feedback from people who tried Courseboard, my response, and what I changed. The roadmap asks for this record alongside the self-reviews.

## David Kienenberger (December 3, 2026)

David tried the app and sent six notes over Discord. Codex (GPT-6.2 Sol) and OpenCode (GLM-5.3 Flash) reviewed each against the spec and the code before I decided anything.

| Feedback | What the app does now | Response |
| --- | --- | --- |
| "sign in button on invite screen" | Signed-out visitors to an invitation see **Sign up** and **Sign in**. Both return to the invitation, where a signed-in account accepts it. | Undecided. Sign in is deliberate: it's how someone who already has an account with the invited email accepts. He gave no failure, so he probably wondered why it was there. Check the hosted flow, then decide whether the prompt needs clearer wording. |
| "i want more emoji" | Six fixed reactions. | Undecided. The fixed set is a spec decision that keeps reactions from turning into votes. One or two more fit that decision; a full picker doesn't. |
| Per-user course icons that only that person sees | Courses show their course code as a tile. | Leaning toward declining. It's personalization the course code already covers, and it would need private image storage or browser-only storage that doesn't follow the account. |
| "questions and discussions are very similar, i'd just have one of them" | Separate Questions and Discussion views that share the thread interface; Overview combines them. | Leaning toward declining. Questions have accepted answers and the Unanswered filter, which the approved spec depends on. Merging them would change the course structure Professor Enke approved. |
| Open images in a popup instead of a new tab | An attached image opens full size in a new tab. | Undecided. A dialog that reuses the authorized image address fits, if it handles Escape, focus return, and phones. |
| A download button for images | No download control; the browser's own save works. | Undecided. A download link on the same-origin image address needs no server change and fits inside the image dialog. |

Both reviewers ranked these below the hosted checks still open in the [verification log](../implementation/verification-log.md#not-verified-yet), particularly invitation redemption and protected image delivery.
