# Design docs and screen exports

This folder holds the active visual system, the original layout handoff, and 62 PNG exports from the initial Blueprint "Screens v1" canvas.

## Which file wins

1. **[Product spec](../product/product-spec.md)** decides what features are in scope. A screen export never makes a feature required, built, or tested.
2. **[Pioneer style](pioneer-style.md)** (November 26, 2026) sets the active colors, typography, radii, and restyled component layouts.
3. **[Blueprint handoff](blueprint-handoff.md)** (November 3, 2026) remains the reference for component behavior, responsive layout, interactions, and accessibility where Pioneer hasn't replaced it.

## Status of the 62 PNG exports

All 62 PNGs were exported before the Pioneer restyle (November 26), so **none match the current Alfred State colors or typography**. Several also predate the November 5 scope cut, the December 3 moderation delegations, the December 6 removal of course spaces, and the December 10 merge of Settings into the Profile space. They are kept as historical reference rather than deleted.

### Current flow reference (styling superseded by Pioneer)

Useful for layout, form structure, validation, empty states, and interaction flow:

- **Auth and onboarding:** [`Sign in · desktop.png`](Sign%20in%20%C2%B7%20desktop.png), [`Sign in · light.png`](Sign%20in%20%C2%B7%20light.png), [`Sign in error · 360×640.png`](Sign%20in%20error%20%C2%B7%20360%C3%97640.png), [`Create account · validation errors, dark.png`](Create%20account%20%C2%B7%20validation%20errors%2C%20dark.png), [`Create account errors · desktop dark.png`](Create%20account%20errors%20%C2%B7%20desktop%20dark.png), [`Onboarding 1 · school.png`](Onboarding%201%20%C2%B7%20school.png), [`Onboarding 2 · profile, dark.png`](Onboarding%202%20%C2%B7%20profile%2C%20dark.png), [`Onboarding 3 · courses.png`](Onboarding%203%20%C2%B7%20courses.png), [`Onboarding 3 · 360×640.png`](Onboarding%203%20%C2%B7%20360%C3%97640.png), [`Onboarding courses · desktop.png`](Onboarding%20courses%20%C2%B7%20desktop.png)
- **Discovery and search:** [`Explore · browse.png`](Explore%20%C2%B7%20browse.png), [`Search results · desktop.png`](Search%20results%20%C2%B7%20desktop.png), [`No results · 360.png`](No%20results%20%C2%B7%20360.png), [`No results · desktop dark.png`](No%20results%20%C2%B7%20desktop%20dark.png), [`Switcher sheet · 360.png`](Switcher%20sheet%20%C2%B7%20360.png), [`Switcher sheet · dark.png`](Switcher%20sheet%20%C2%B7%20dark.png)
- **History and profiles:** [`Add course to history.png`](Add%20course%20to%20history.png), [`Add course · 360.png`](Add%20course%20%C2%B7%20360.png), [`Add course · duplicate + required, dark.png`](Add%20course%20%C2%B7%20duplicate%20%2B%20required%2C%20dark.png), [`Private history · 360 dark.png`](Private%20history%20%C2%B7%20360%20dark.png), [`Delete confirmation · dark.png`](Delete%20confirmation%20%C2%B7%20dark.png), [`Your profile · dark.png`](Your%20profile%20%C2%B7%20dark.png), [`Your profile · desktop.png`](Your%20profile%20%C2%B7%20desktop.png), [`Your profile · history.png`](Your%20profile%20%C2%B7%20history.png) (history rows and visibility labels still apply; the old History/Reviews/Posts tabs and Edit profile button were replaced by the Profile, Activity, Account, and Preferences space), [`Someone else’s profile.png`](Someone%20else%E2%80%99s%20profile.png), [`Someone else’s profile · desktop dark.png`](Someone%20else%E2%80%99s%20profile%20%C2%B7%20desktop%20dark.png)
- **Reviews and threads:** [`Reviews channel · desktop.png`](Reviews%20channel%20%C2%B7%20desktop.png), [`Review gate · add to history.png`](Review%20gate%20%C2%B7%20add%20to%20history.png), [`Permission · review needs history.png`](Permission%20%C2%B7%20review%20needs%20history.png), [`Long review · dark.png`](Long%20review%20%C2%B7%20dark.png), [`Long review · full scroll.png`](Long%20review%20%C2%B7%20full%20scroll.png), [`Post options · own + moderator, dark.png`](Post%20options%20%C2%B7%20own%20%2B%20moderator%2C%20dark.png), [`Tablet portrait · dark.png`](Tablet%20portrait%20%C2%B7%20dark.png), [`Tablet portrait · overview + draft recovery.png`](Tablet%20portrait%20%C2%B7%20overview%20%2B%20draft%20recovery.png)
- **Admin and error states:** [`Admin · course catalog + requests.png`](Admin%20%C2%B7%20course%20catalog%20%2B%20requests.png) (catalog built; course requests deferred), [`Admin · space moderators.png`](Admin%20%C2%B7%20space%20moderators.png) (now **Admin → Moderators**), [`No permission · dark.png`](No%20permission%20%C2%B7%20dark.png), [`Success, error, no-permission · 360.png`](Success%2C%20error%2C%20no-permission%20%C2%B7%20360.png)

### Superseded by the Profile space merge (December 10)

Standalone Settings, Appearance, and Privacy screens were folded into the four-tab Profile space (`Profile`, `Activity`, `Account`, `Preferences`; `/settings` redirects to Account). Dark mode follows the system preference with no in-app theme switch. Superseded exports:

- [`Settings.png`](Settings.png), [`Settings · 360 dark.png`](Settings%20%C2%B7%20360%20dark.png), [`Appearance · dark.png`](Appearance%20%C2%B7%20dark.png), [`Privacy.png`](Privacy.png), [`Privacy settings · desktop.png`](Privacy%20settings%20%C2%B7%20desktop.png), [`Privacy settings · desktop dark.png`](Privacy%20settings%20%C2%B7%20desktop%20dark.png)

### Delegated (not built)

Content reporting was intentionally left out of the build; see [delegated work](../implementation/delegated-work.md):

- [`Report a post.png`](Report%20a%20post.png), [`Report dialog · light.png`](Report%20dialog%20%C2%B7%20light.png), [`Report dialog · validation error, dark.png`](Report%20dialog%20%C2%B7%20validation%20error%2C%20dark.png), [`Moderator reports · mobile.png`](Moderator%20reports%20%C2%B7%20mobile.png), [`Admin · report review.png`](Admin%20%C2%B7%20report%20review.png), [`Reports empty · dark.png`](Reports%20empty%20%C2%B7%20dark.png)

### Historical exports (not product scope)

Early Blueprint screens kept only as archive. They are not open work and should not be demoed as planned features:

- **Home feed (superseded by profile Activity + course Overview):** [`Home · feed.png`](Home%20%C2%B7%20feed.png), [`Home · desktop.png`](Home%20%C2%B7%20desktop.png), [`Home · empty, dark.png`](Home%20%C2%B7%20empty%2C%20dark.png), [`Home · empty, desktop dark.png`](Home%20%C2%B7%20empty%2C%20desktop%20dark.png), [`Home · loading.png`](Home%20%C2%B7%20loading.png), [`Home · offline, 360 dark.png`](Home%20%C2%B7%20offline%2C%20360%20dark.png)
- **Communities and the Members sheet (out of scope; the built member list is described in the [Pioneer style](pioneer-style.md)):** [`Community preview · not joined, dark.png`](Community%20preview%20%C2%B7%20not%20joined%2C%20dark.png), [`Members sheet.png`](Members%20sheet.png), [`Space options · notifications, leave.png`](Space%20options%20%C2%B7%20notifications%2C%20leave.png)
- **Tablet split layout study (not used):** [`Tablet landscape · split pane, dark.png`](Tablet%20landscape%20%C2%B7%20split%20pane%2C%20dark.png)

### Removed or never planned

- [`Onboarding 4 · spaces, dark.png`](Onboarding%204%20%C2%B7%20spaces%2C%20dark.png): the separate `spaces` collection was removed on December 6 ([data model simplification](../technical/data-model-simplification.md)); onboarding ends at the courses step.
- [`Admin · users, dark.png`](Admin%20%C2%B7%20users%2C%20dark.png): there is no Admin users page; suspensions happen on a member's profile page.
