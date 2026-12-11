import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectId } from 'mongodb';
import { CourseModerationAccess } from '#lib/server/moderation/CourseModerationAccess.ts';
import { ModeratorAssignmentRepository } from '#lib/server/moderation/ModeratorAssignmentRepository.ts';
import type { ApplicationUser } from '#lib/server/users/ApplicationUser.ts';
import type { PostDetail } from './Post.ts';
import { PostRepository } from './PostRepository.ts';
import { ReactionRepository } from './ReactionRepository.ts';
import type { ReplyWithAuthor } from './Reply.ts';
import { ReplyRepository } from './ReplyRepository.ts';
import { ThreadPageService } from './ThreadPageService.ts';

const student: ApplicationUser = {
	id: '000000000000000000000001',
	clerkUserId: 'student',
	role: 'member',
	status: 'active',
	profile: {
		username: 'alex_m',
		displayName: 'Alex M',
		primaryInstitutionId: '000000000000000000000009',
		isPrimaryInstitutionHidden: false,
		showsMediaLinks: false
	}
};

const courseId = new ObjectId('000000000000000000000003');
const postId = new ObjectId('000000000000000000000005');
const parentReplyId = new ObjectId('000000000000000000000006');
const nestedReplyId = new ObjectId('000000000000000000000007');

const question: PostDetail = {
	_id: postId,
	courseId,
	kind: 'question',
	authorId: new ObjectId(student.id),
	author: { username: 'alex_m', displayName: 'Alex M' },
	title: 'How do compound indexes work?',
	bodyMarkdown: 'Order of fields?',
	replyCount: 2,
	acceptedReplyId: null,
	lockedAt: null,
	createdAt: new Date('2026-11-01T10:00:00Z'),
	lastActivityAt: new Date('2026-11-02T10:00:00Z')
};

const parentReply: ReplyWithAuthor = {
	_id: parentReplyId,
	postId,
	parentReplyId: null,
	bodyMarkdown: 'Equality, sort, range.',
	createdAt: new Date('2026-11-01T11:00:00Z'),
	author: { username: 'sam', displayName: 'Sam' }
};

const nestedReply: ReplyWithAuthor = {
	_id: nestedReplyId,
	postId,
	parentReplyId,
	bodyMarkdown: 'Thanks!',
	createdAt: new Date('2026-11-01T12:00:00Z'),
	author: { username: 'alex_m', displayName: 'Alex M' }
};

afterEach(() => vi.restoreAllMocks());

describe('thread page service', () => {
	it('loads post, replies, reactions, and linked reply in parallel and reuses first-page parent replies', async () => {
		const posts = new PostRepository();
		const replies = new ReplyRepository();
		const reactions = new ReactionRepository();
		const assignments = new ModeratorAssignmentRepository();

		vi.spyOn(posts, 'findReadableById').mockResolvedValue(question);
		vi.spyOn(replies, 'findPage').mockResolvedValue([parentReply]);
		const findInPost = vi.spyOn(replies, 'findInPost').mockResolvedValue(nestedReply);
		const countReactions = vi.spyOn(reactions, 'countForThread').mockResolvedValue([]);
		vi.spyOn(assignments, 'isAssigned').mockResolvedValue(false);

		const service = new ThreadPageService(
			posts,
			replies,
			reactions,
			new CourseModerationAccess(assignments)
		);
		const loaded = await service.loadThread(
			courseId.toHexString(),
			postId.toHexString(),
			'question',
			nestedReplyId.toHexString(),
			student
		);

		expect(loaded).not.toBeNull();
		expect(loaded?.post.id).toBe(postId.toHexString());
		expect(loaded?.reactions).toEqual({ post: [], replies: {} });
		expect(loaded?.linkedReply?.parentReply?.id).toBe(parentReplyId.toHexString());
		// Parent came from the first page, so findInPost ran once for the nested reply only.
		expect(findInPost).toHaveBeenCalledTimes(1);
		expect(countReactions).toHaveBeenCalledTimes(1);
	});

	it('skips querying reactions on review threads and returns null on channel mismatch', async () => {
		const posts = new PostRepository();
		const replies = new ReplyRepository();
		const reactions = new ReactionRepository();
		const assignments = new ModeratorAssignmentRepository();

		vi.spyOn(posts, 'findReadableById').mockResolvedValue({ ...question, kind: 'review' });
		vi.spyOn(replies, 'findPage').mockResolvedValue([]);
		const countReactions = vi.spyOn(reactions, 'countForThread').mockResolvedValue([]);
		vi.spyOn(assignments, 'isAssigned').mockResolvedValue(false);

		const service = new ThreadPageService(
			posts,
			replies,
			reactions,
			new CourseModerationAccess(assignments)
		);

		const review = await service.loadThread(
			courseId.toHexString(),
			postId.toHexString(),
			'review',
			null,
			student
		);
		expect(review?.reactions).toBeNull();
		expect(countReactions).not.toHaveBeenCalled();

		const wrongChannel = await service.loadThread(
			courseId.toHexString(),
			postId.toHexString(),
			'question',
			null,
			student
		);
		expect(wrongChannel).toBeNull();
	});
});
