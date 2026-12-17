# Courseboard site map

Open **Profile** and scroll to **Site map** at the bottom of the overview. The [in-app site map](https://courseboard.mathewtech.us/sitemap) lists your followed courses and the tools available to your account. The rail and phone dock keep their space for everyday navigation.

## Getting in

| Page | Path |
| --- | --- |
| Welcome and sign-in | `/` |
| Invitation | `/invitations/[token]` |
| Onboarding | `/onboarding` |
| Course selection | `/onboarding/courses` |

## Signed-in pages

| Page | Path | Where it leads |
| --- | --- | --- |
| Explore | `/explore` | Browse the course catalog and open a course |
| Search | `/search` | Find courses, posts, and people |
| Mentions | `/mentions` | Open the conversation where someone mentioned you |
| Student profile | `/users/[username]` | View another student's public profile |
| Your profile | `/profile` | See recent posts, followed courses, and academic history |
| Activity | `/profile/activity` | Browse your activity |
| Account | `/profile/account` | Manage your account |
| Preferences | `/profile/preferences` | Customize the app |
| Site map | `/sitemap` | Jump to a page or a followed course's channels |

## Inside a course

Each course starts at `/courses/[courseId]`. Choose a channel, then open a post to read its replies. Bracketed values stand for the selected course and post.

| Channel | List | Thread |
| --- | --- | --- |
| Questions | `/courses/[courseId]/questions` | `/courses/[courseId]/questions/[postId]` |
| Reviews | `/courses/[courseId]/reviews` | `/courses/[courseId]/reviews/[postId]` |
| Discussion | `/courses/[courseId]/discussion` | `/courses/[courseId]/discussion/[postId]` |

## Staff tools

Course moderators can open **Moderation** at `/moderation`. Administrators see these pages in the site map.

| Page | Path |
| --- | --- |
| Invitations | `/admin/invitations` |
| Course catalog | `/admin/catalog` |
| Moderators | `/admin/moderators` |
| Moderation log | `/admin/moderation-log` |
| Images | `/admin/images` |
| Word filter | `/admin/word-filter` |
