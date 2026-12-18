# Pioneer style

Nov 26, 2026 · @Mathew Kennedy-Brewer

## Overview

Pioneer replaces Blueprint's colors, type, and shapes. The demo centers on Alfred State College, so the palette comes from its [brand guide](https://www.alfredstate.edu/sites/default/files/documents/MarCom/PDF/Branding-Style-Guide_web.pdf): navy `#003C71`, light blue `#0085CA`, and gold `#FFCD00`. The structure takes more from Discord, Stoat, Teams, and Element: a navy space rail, a course banner over the channel list, channel icons, conversation cards, and replies that read as a chat timeline. It uses the school's colors but not its logo or wordmark, since this isn't an official college product.

Blueprint's [handoff](blueprint-handoff.md) still sets components, layout, interactions, and accessibility rules. Where the two disagree about how something looks, this file wins.

## Color roles

Roles keep their names in [`layout.css`](../../src/routes/layout.css), so components didn't change how they ask for color. A new theme, such as high contrast, only redefines these variables.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `background` | #F4F6F9 | #121519 | Page |
| `surface` | #FFFFFF | #1A1E24 | Cards, sheets, inputs, headers |
| `surface-container` | #ECF0F5 | #232831 | Code, stat cells, placeholders |
| `surface-sidebar` | #F7F9FB | #161A1F | Desktop channel list |
| `on-surface` / `on-surface-variant` / `body` | #141A22 / #4F5A68 / #222A35 | #EAEEF3 / #AEB7C3 / #D7DDE5 | Text |
| `primary` / `on-primary` | #003C71 / #FFFFFF | #66C2F2 / #00243F | Main buttons, links, focus ring, dock chip |
| `primary-container` / `on-…` | #D6E9F7 / #002849 | #12406A / #D6E9F7 | Question chips, mentions, course tiles |
| `secondary-container` / `on-…` | #DBE6F1 / #0F2236 | #263A52 / #EAEEF3 | Current channel, tonal buttons |
| `tertiary-container` / `on-…` | #FFF0C2 / #3D3000 | #4A3D00 / #FFF0B3 | Review and discussion chips |
| `outline` / `outline-variant` | #7A8594 / #D5DCE5 | #7F8A99 / #323843 | Control borders / dividers and card edges |
| `success-container` / `on-…` | #D7F0E1 / #0B4D2E | #1C4732 / #D3F1E0 | Answered, the accepted answer |
| `selected-chip` / `on-selected-chip` | #141A22 / #FFFFFF | #EAEEF3 / #1A1E24 | Selected filter chips, inverted so selection doesn't rest on a faint tint |
| `rail` / `on-rail` | #003C71 / #FFFFFF | #0A2A4A / #FFFFFF | Desktop space rail |
| `gold` / `on-gold` | #FFCD00 / #002849 | same | Where you are on the rail, the accepted answer's star |
| `indicator` | #0085CA | #FFCD00 | Current phone channel tab underline |
| `banner` | navy → #005A96 | #0A2A4A → #0F3A63 | Course banner, profile header |
| `inverse-surface` / `inverse-on-surface` | #1C2530 / #EEF2F7 | #EAEEF3 / #1A1E24 | Tooltips, the mention notice |
| `scrim` | #141A22 at 45% | black at 60% | Behind sheets and dialogs |

Error and warning are unchanged from Blueprint. Dark values follow the system setting (`prefers-color-scheme`); there's no theme switch in the app.

Hover and press mix a tint over the control's background at 14% and 24%, stronger than Material's 8% so hover reads clearly. The tint is the content color, except on filled and destructive buttons, which use `on-surface`. Outlined and text controls tint with their own text color at 10% and 14%, so that text keeps 4.5:1.

**Gold is rationed.** It marks the current space on the rail (tile and pill), the rail's focus ring, and the accepted answer's star. It never sits on white as a surface or text color, since gold on white is only 1.5:1. Light blue is 4.0:1 on white, so it's used for the tab underline and other non-text parts, never small text.

## Type

| Role | Family | Notes |
| --- | --- | --- |
| Headings | Roboto Condensed | Alfred State's own typeface. Bold, for titles and card headings |
| Interface and replies | Atkinson Hyperlegible Next | Designed for legibility at small sizes |
| Posts and reviews | Literata | Unchanged |
| Course codes and code | IBM Plex Mono | Unchanged |

Section labels (`text-overline`) are sentence case now, not tracked capitals.

## Shape

- **Radius:** chip 8 · field 10 · card 12 · tile 14 · sheet and dialog 28 (unchanged) · buttons and the dock stay pills.
- **Avatars** are plain circles. Blueprint's squared-off corner, scalloped hero, and tilted create button are gone.
- **No grid backgrounds.** Headers are plain surfaces; the desktop course banner and profile header use the `banner` gradient.

## Components

- **Space rail:** navy in both themes. The current space gets a gold tile and a gold pill on the rail's edge, as in Discord, instead of a ring.
- **Course sidebar (desktop):** a banner with the code, title, and school, then the channels with icons (grid, question, star, #) and Search this course. Since the banner names the course, the main column has no course header there, and threads have no back bar. From 900 to 1279px, Overview keeps a header with the description and the Follow and Add to my history buttons.
- **About and Members (1280px and up):** two cards beside the posts on every channel and thread, so no course needs a header there. About has the description and the course buttons; Members lists staff, then students Taking now, then those who Took it, and stays in view while the posts scroll. The column is 320px wide, and 384px from 1600px. About comes before the posts in the page for keyboards, and Members after them.
- **Members below 1280px:** a Members item under Search this course in the desktop sidebar, and a people icon beside Search in the phone and tablet header (and at the end of a thread's back bar), open the same list in a dialog.
- **Course header (phone and tablet):** the code, school, and title above the channel tabs. The description (clamped to two lines, with Show more) and the course buttons show only on Overview, so the other channels start with their posts.
- **Channel tabs (phone):** four equal tabs with an underline replace the scrolling chip strip, so every channel shows without scrolling.
- **Post lists:** separate conversation cards, as in Teams: the title with the reply count at its end (the number, with the words for screen readers), then one row with the author, time, and badges. The Questions channel doesn't repeat the Question badge. Cards don't show an excerpt yet, since the list API doesn't send post text.
- **Reviews:** Write a review sits beside the heading, the statistics share one compact line (two on narrow phones), and the order is a select beside the filters, so reviews start high on a phone. Who may write one is explained when Write a review is opened.
- **Replies:** no bubble; they read as a chat timeline. Only the accepted answer gets a tinted panel, with a gold star beside "Accepted answer". From tablet up, reactions, Reply, and the menu share the byline's row.
- **Profile sidebar (desktop):** your own profile is a space like a course: a banner with your avatar, display name, and username, then Profile, Activity, Account, and Preferences with icons. Phones show the four as underlined tabs, like channel tabs, in 12px text below 360px so Preferences fits.
- **Profiles:** a short banner and an 80px avatar. Other people's profiles are one column. Your own Profile page is a dashboard up to 1536px wide: four count tiles (two per row on phones), then Recent posts beside Your courses (stacked on phones), then History across the full width. History's terms flow into two CSS columns once the section is 1024px wide, so a long history doesn't leave the sides empty and terms of different lengths leave no gaps; they read newest first down each column. History rows switch to their wide layout by the width of their term card, not the window, which the public history list shares. The columns follow that space with container queries, not the window, so the sidebar can't squeeze the history table.
- **Explore:** course cards in a grid, two columns from tablet and three from 1280px.
- **Page widths:** reading pages (course posts, threads, Search, Mentions, Activity, Account, Preferences, other people's profiles) are 768px wide; Explore and your Profile dashboard widen for their grids.
- **Dock:** the space chip is filled with `primary`. Its buttons are sized in px, and its text labels (tablets) and the chip's channel name show only when the dock or chip is wide enough in rem, so enlarged text falls back to icons and the course code, wrapping onto a taller dock rather than pushing buttons off screen.

## Accessibility

Every text pair above passes WCAG 2.1 AA for normal text in both themes, and borders on controls are at least 3:1. Signals never rely on color alone: the current channel is bold with a fill or underline, the current space has a pill and a gold tile, and the accepted answer and mentions keep their words.
