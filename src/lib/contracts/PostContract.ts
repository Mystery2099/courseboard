import { z } from 'zod';
import { MULTILINE_TEXT_PATTERN, objectIdSchema, timestampIdCursorSchema } from './ApiContract.ts';
import type { ValidationErrorCode } from './ErrorContract.ts';
import { imageAttachmentsSchema, type AttachedImageResponse } from './ImageContract.ts';
import type { ReviewData } from './ReviewContract.ts';
import { ApiEndpoint, emptyRequestBodySchema } from './ApiEndpoint.ts';

/** Questions and discussions use the general composer; reviews have their own publishing rules. */
export const THREAD_KINDS = ['question', 'discussion'] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];
export const POST_KINDS = [...THREAD_KINDS, 'review'] as const;
export type PostKind = (typeof POST_KINDS)[number];

/**
 * `active` orders by latest reply or creation; `unanswered` lists questions without replies. The
 * workload orders list reviews only, by workload and then newest first.
 */
export const POST_LIST_FILTERS = [
	'active',
	'newest',
	'unanswered',
	'lowest-workload',
	'highest-workload'
] as const;
export type PostListFilter = (typeof POST_LIST_FILTERS)[number];

export const REVIEW_LIST_ORDERS = [
	'active',
	'newest',
	'lowest-workload',
	'highest-workload'
] as const satisfies readonly PostListFilter[];
export type ReviewListOrder = (typeof REVIEW_LIST_ORDERS)[number];

export const REVIEW_WORKLOADS = [1, 2, 3, 4, 5] as const;
export const MAX_REVIEW_WORKLOAD = REVIEW_WORKLOADS[REVIEW_WORKLOADS.length - 1];

/** A workload order's `nextCursor`: the last review's workload, then a timestamp and a post id. */
const workloadCursorSchema = z.string().regex(/^[1-5]_\d{1,15}_[a-f0-9]{24}$/);

export function isWorkloadOrder(filter: PostListFilter): boolean {
	return filter === 'lowest-workload' || filter === 'highest-workload';
}

export const POST_TITLE_MAX_LENGTH = 150;
export const POST_BODY_MAX_LENGTH = 10_000;
export const REPLY_BODY_MAX_LENGTH = 5_000;

export const postIdSchema = objectIdSchema;

const titleSchema = z
	.string()
	.trim()
	.min(1, 'title-required' satisfies ValidationErrorCode)
	.max(POST_TITLE_MAX_LENGTH, 'text-too-long' satisfies ValidationErrorCode)
	.regex(/^[^\p{Cc}\p{Cs}]*$/u, 'single-line-required' satisfies ValidationErrorCode);

function bodySchema(maxLength: number) {
	return z
		.string()
		.trim()
		.min(1, 'body-required' satisfies ValidationErrorCode)
		.max(maxLength, 'text-too-long' satisfies ValidationErrorCode)
		.regex(MULTILINE_TEXT_PATTERN, 'control-characters' satisfies ValidationErrorCode);
}

export const createPostSchema = z.object({
	kind: z.enum(THREAD_KINDS),
	title: titleSchema,
	bodyMarkdown: bodySchema(POST_BODY_MAX_LENGTH),
	images: imageAttachmentsSchema
});

export type CreatePostRequest = z.input<typeof createPostSchema>;
export type ParsedCreatePostRequest = z.output<typeof createPostSchema>;

/**
 * The whole edited question or discussion. `images` lists the images to keep, by their ids, and newly
 * uploaded ones, in display order; any image left out is deleted.
 */
export const updatePostSchema = createPostSchema.pick({
	title: true,
	bodyMarkdown: true,
	images: true
});

export type UpdatePostRequest = z.input<typeof updatePostSchema>;
export type ParsedUpdatePostRequest = z.output<typeof updatePostSchema>;

export const postListQuerySchema = z
	.object({
		/** Left out on the course overview, which lists every kind. */
		kind: z.enum(POST_KINDS).optional(),
		filter: z.enum(POST_LIST_FILTERS).default('active'),
		/** Reviews only: one workload from 1 to 5. */
		workload: z.coerce.number().int().min(1).max(MAX_REVIEW_WORKLOAD).optional(),
		/** Reviews only. */
		wouldTakeAgain: z.enum(['yes', 'no']).optional(),
		/** The `nextCursor` of the previous page. */
		after: z.union([timestampIdCursorSchema, workloadCursorSchema]).optional()
	})
	.refine((query) => query.filter !== 'unanswered' || query.kind === 'question', {
		path: ['filter'],
		message: 'unanswered-requires-question' satisfies ValidationErrorCode
	})
	.refine(
		(query) =>
			query.kind === 'review' ||
			(!isWorkloadOrder(query.filter) &&
				query.workload === undefined &&
				query.wouldTakeAgain === undefined),
		{ path: ['kind'], message: 'review-filter-requires-review' satisfies ValidationErrorCode }
	)
	.refine(
		(query) =>
			query.after === undefined ||
			workloadCursorSchema.safeParse(query.after).success === isWorkloadOrder(query.filter),
		{ path: ['after'], message: 'cursor-order-mismatch' satisfies ValidationErrorCode }
	);

export type PostListQuery = z.output<typeof postListQuerySchema>;

export const createReplySchema = z.object({
	bodyMarkdown: bodySchema(REPLY_BODY_MAX_LENGTH),
	/** A top-level reply of the same post. Replies nest one level, so a nested reply can't be a parent. */
	parentReplyId: objectIdSchema.nullable().default(null),
	/** Chosen once per reply by the client and reused on Retry, so a retry never stores a duplicate. */
	submissionId: z.uuid(),
	images: imageAttachmentsSchema
});

export type CreateReplyRequest = z.input<typeof createReplySchema>;
export type ParsedCreateReplyRequest = z.output<typeof createReplySchema>;

/** The whole edited reply, with its images as `updatePostSchema` takes them. */
export const updateReplySchema = createReplySchema.pick({ bodyMarkdown: true, images: true });

export type UpdateReplyRequest = z.input<typeof updateReplySchema>;
export type ParsedUpdateReplyRequest = z.output<typeof updateReplySchema>;

export const replyListQuerySchema = z.object({
	/** The `nextCursor` of the previous page. */
	after: objectIdSchema.optional()
});

export type ReplyListQuery = z.output<typeof replyListQuerySchema>;

export const acceptReplySchema = z.object({ replyId: objectIdSchema });

export interface PostAuthorResponse {
	username: string;
	displayName: string;
}

export interface PostSummaryResponse {
	id: string;
	courseId: string;
	kind: PostKind;
	title: string;
	/** Null when the author deleted their account; shown as "Deleted user". */
	author: PostAuthorResponse | null;
	createdAt: string;
	/** Advances on creation and new replies only. */
	lastActivityAt: string;
	replyCount: number;
	hasAcceptedReply: boolean;
	isLocked: boolean;
	reviewData?: ReviewData;
	editedAt?: string;
}

export interface PostListResponse {
	posts: PostSummaryResponse[];
	/** Pass as `after` to load the next page; null on the last page. */
	nextCursor: string | null;
}

export interface PostDetailResponse extends PostSummaryResponse {
	/** The author deleted it: its title and body are empty and only its replies remain. */
	isDeleted: boolean;
	bodyMarkdown: string;
	/** The `@username` mentions the server confirmed, which the body links to profiles. */
	mentionedUsernames: string[];
	images: AttachedImageResponse[];
	acceptedReplyId: string | null;
	/** What the caller may do here, so the client shows only controls the server will accept. */
	viewerPermissions: {
		canChooseAcceptedReply: boolean;
		canLock: boolean;
		canRemove: boolean;
		canEditReview: boolean;
		/** Questions and discussions; reviews use `canEditReview`. */
		canEditPost: boolean;
		canDelete: boolean;
	};
}

export interface ReplyResponse {
	isDeleted: boolean;
	id: string;
	postId: string;
	parentReplyId: string | null;
	/** Null when the author deleted their account; shown as "Deleted user". */
	author: PostAuthorResponse | null;
	bodyMarkdown: string;
	/** The `@username` mentions the server confirmed, which the body links to profiles. */
	mentionedUsernames: string[];
	images: AttachedImageResponse[];
	createdAt: string;
	/** Absent on a deleted reply. */
	editedAt?: string;
	viewerPermissions: { canEdit: boolean; canDelete: boolean };
}

/** The query parameter of a reply's link, so the server can load that reply even past the first page. */
export const LINKED_REPLY_QUERY_PARAMETER = 'reply';

/** The reply a link points at, with its top-level reply when it is nested. */
export interface LinkedReplyResponse {
	reply: ReplyResponse;
	parentReply: ReplyResponse | null;
}

export interface ReplyListResponse {
	/** Ordered by id, which is chronological to the second. */
	replies: ReplyResponse[];
	/** Pass as `after` to load the next page; null on the last page. */
	nextCursor: string | null;
}

export type PostCreationResult =
	| { kind: 'created'; post: PostDetailResponse }
	| { kind: 'course-not-found' }
	| { kind: 'image-unavailable' };

export type ReplyCreationResult =
	| { kind: 'created'; reply: ReplyResponse }
	| { kind: 'post-not-found' }
	| { kind: 'post-locked' }
	| { kind: 'parent-reply-unavailable' }
	| { kind: 'image-unavailable' };

export type PostUpdateResult =
	| { kind: 'updated'; post: PostDetailResponse }
	| { kind: 'post-not-found' }
	| { kind: 'image-unavailable' };

export type ReplyUpdateResult =
	| { kind: 'updated'; reply: ReplyResponse }
	| { kind: 'reply-not-found' }
	| { kind: 'image-unavailable' };

export type AcceptedReplyChangeResult =
	| { kind: 'changed'; post: PostDetailResponse }
	| { kind: 'post-not-found' }
	| { kind: 'not-a-question' }
	| { kind: 'reply-not-found' };

export const postEndpoints = {
	/** One page of the course's posts, without their bodies. */
	listPosts: ApiEndpoint.get('/api/courses/[courseId]/posts')
		.withQuery(postListQuerySchema)
		.returning<PostListResponse>(),
	createPost: ApiEndpoint.post('/api/courses/[courseId]/posts')
		.withJsonBody(createPostSchema)
		.creating<PostDetailResponse>(),
	getPost: ApiEndpoint.get('/api/posts/[postId]').returning<PostDetailResponse>(),
	/** Replaces a question's or discussion's title, body, and images. Its author only. */
	updatePost: ApiEndpoint.put('/api/posts/[postId]')
		.withJsonBody(updatePostSchema)
		.returning<PostDetailResponse>(),
	getLinkedReply: ApiEndpoint.get(
		'/api/posts/[postId]/replies/[replyId]'
	).returning<LinkedReplyResponse>(),
	deleteReply: ApiEndpoint.delete('/api/posts/[postId]/replies/[replyId]'),
	/** Deletes the post, leaving a placeholder with its replies. Its author only. */
	deletePost: ApiEndpoint.delete('/api/posts/[postId]'),
	/** One page of the thread's replies, oldest first. */
	listReplies: ApiEndpoint.get('/api/posts/[postId]/replies')
		.withQuery(replyListQuerySchema)
		.returning<ReplyListResponse>(),
	/** Repeating a request with the same `submissionId` returns the reply stored the first time. */
	createReply: ApiEndpoint.post('/api/posts/[postId]/replies')
		.withJsonBody(createReplySchema)
		.creating<ReplyResponse>(),
	/** Replaces the reply's body and images. Its author only. */
	updateReply: ApiEndpoint.put('/api/posts/[postId]/replies/[replyId]')
		.withJsonBody(updateReplySchema)
		.returning<ReplyResponse>(),
	/** Chooses or replaces the accepted reply. Only the question's author may. */
	chooseAcceptedReply: ApiEndpoint.put('/api/posts/[postId]/accepted-reply')
		.withJsonBody(acceptReplySchema)
		.returning<PostDetailResponse>(),
	clearAcceptedReply: ApiEndpoint.delete(
		'/api/posts/[postId]/accepted-reply'
	).returning<PostDetailResponse>(),
	/** Locks the thread against new replies. The course's moderators and administrators only. */
	lockPost: ApiEndpoint.put('/api/posts/[postId]/lock')
		.withJsonBody(emptyRequestBodySchema)
		.returning<PostDetailResponse>(),
	unlockPost: ApiEndpoint.delete('/api/posts/[postId]/lock').returning<PostDetailResponse>()
};
