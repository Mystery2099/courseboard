import { m } from '#lib/paraglide/messages.js';
import type { PostKind } from '#lib/contracts/PostContract.ts';
import CircleHelp from 'lucide-svelte/icons/circle-help';
import Hash from 'lucide-svelte/icons/hash';
import LayoutGrid from 'lucide-svelte/icons/layout-grid';
import Star from 'lucide-svelte/icons/star';

/** The fixed views of every course space, in display order. */
export const COURSE_CHANNELS = ['overview', 'questions', 'reviews', 'discussion'] as const;

export type CourseChannel = (typeof COURSE_CHANNELS)[number];

/** Message functions, so each label is read in the locale of the current request. */
export const COURSE_CHANNEL_LABELS: Record<CourseChannel, () => string> = {
	overview: m.course_channel_overview,
	questions: m.course_channel_questions,
	reviews: m.course_channel_reviews,
	discussion: m.course_channel_discussion
};

/** Shown beside each channel name, as chat apps mark channel types. Always decorative. */
export const COURSE_CHANNEL_ICONS: Record<CourseChannel, typeof Hash> = {
	overview: LayoutGrid,
	questions: CircleHelp,
	reviews: Star,
	discussion: Hash
};

/** Route ids to pass to `resolve()` together with `{ courseId }`. */
export const COURSE_CHANNEL_ROUTE_IDS = {
	overview: '/(app)/courses/[courseId]',
	questions: '/(app)/courses/[courseId]/questions',
	reviews: '/(app)/courses/[courseId]/reviews',
	discussion: '/(app)/courses/[courseId]/discussion'
} as const satisfies Record<CourseChannel, string>;

/** Thread pages live under the channel of their kind. */
export const THREAD_ROUTE_IDS = {
	question: '/(app)/courses/[courseId]/questions/[postId]',
	discussion: '/(app)/courses/[courseId]/discussion/[postId]',
	review: '/(app)/courses/[courseId]/reviews/[postId]'
} as const satisfies Record<PostKind, string>;

/** The channel that lists each kind of post. */
export const POST_KIND_CHANNELS = {
	question: 'questions',
	discussion: 'discussion',
	review: 'reviews'
} as const satisfies Record<PostKind, CourseChannel>;

/** The channel a route belongs to, or null outside a course space. */
export function findCourseChannel(routeId: string | null): CourseChannel | null {
	if (!routeId?.startsWith(COURSE_CHANNEL_ROUTE_IDS.overview)) return null;
	const channel = routeId.slice(COURSE_CHANNEL_ROUTE_IDS.overview.length).split('/')[1];
	return COURSE_CHANNELS.find((candidate) => candidate === channel) ?? 'overview';
}
