import {
	createInfiniteQuery,
	useQueryClient,
	type DefinedCreateInfiniteQueryResult,
	type InfiniteData
} from '@tanstack/svelte-query';
import { getReplyDeletions } from './ReplyDeletions.svelte.ts';
import { getCourseActivityNotices } from '#lib/client/realtime/CourseActivityNotices.svelte.ts';
import { tick, untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type {
	LinkedReplyResponse,
	ReplyListResponse,
	ReplyResponse
} from '#lib/contracts/PostContract.ts';
import { PostApiClient, postQueryKeys } from './PostApiClient.ts';
import { groupReplies, indexRepliesById, replyIdsOf } from './PostPresentation.ts';

/**
 * A thread's replies, loaded a page at a time, merged with replies the page shows before their page
 * is loaded. Create it while a component initializes, since it uses that component's query client.
 */
export class ThreadReplyLoader {
	readonly #postId: string;
	readonly #notices = getCourseActivityNotices();
	readonly #deletions = getReplyDeletions();

	isDeleted(replyId: string): boolean {
		return (
			this.#deletions.ids.has(replyId) || this.#shownRepliesById.get(replyId)?.isDeleted === true
		);
	}
	readonly #repliesQuery: DefinedCreateInfiniteQueryResult<InfiniteData<ReplyListResponse>>;
	readonly #queryClient = useQueryClient();
	/** Replies edited here that are shown before their page is loaded, so they show the saved edit. */
	readonly #editedUnloadedReplies = new SvelteMap<string, ReplyResponse>();

	readonly #loadedReplies = $derived.by(() =>
		this.#repliesQuery.data.pages.flatMap((page) => page.replies)
	);
	/**
	 * Replies sent from this page, and the linked reply with its top-level reply, stay visible even
	 * when their page of the thread isn't loaded yet. Once it is, they move to their place in it.
	 */
	readonly shownReplies = $derived.by(() => {
		const loadedReplyIds = replyIdsOf(this.#loadedReplies);
		const linkedReply = this.linkedReply();
		const linkedBranch = linkedReply
			? [linkedReply.parentReply, linkedReply.reply].filter((reply) => reply !== null)
			: [];
		const unloadedReplies = [...this.storedReplies(), ...linkedBranch].filter(
			(reply, index, replies) =>
				!loadedReplyIds.has(reply.id) &&
				replies.findIndex((other) => other.id === reply.id) === index
		);
		return [
			...this.#loadedReplies,
			...unloadedReplies.map((reply) => this.#editedUnloadedReplies.get(reply.id) ?? reply)
		].map((reply) =>
			this.#deletions.ids.has(reply.id)
				? {
						...reply,
						isDeleted: true,
						bodyMarkdown: '',
						mentionedUsernames: [],
						images: [],
						editedAt: undefined,
						viewerPermissions: { canEdit: false, canDelete: false }
					}
				: reply
		);
	});
	readonly replyBranches = $derived(groupReplies(this.shownReplies));
	readonly #shownRepliesById = $derived(indexRepliesById(this.shownReplies));
	readonly #shownBranchIds = $derived(replyIdsOf(this.replyBranches.map((branch) => branch.reply)));

	/** Stored replies whose branch isn't shown appear at thread level until it loads. */
	readonly storedRepliesUnderHiddenBranches = $derived.by(() =>
		this.shownReplies.filter(
			(reply) =>
				this.isUnderHiddenBranch(reply.parentReplyId) &&
				this.storedReplies().some((stored) => stored.id === reply.id)
		)
	);
	/** Replies as the list renders them; nested replies whose branch isn't loaded aren't drawn. */
	readonly renderedReplies = $derived([
		...this.replyBranches.flatMap((branch) => [branch.reply, ...branch.nestedReplies]),
		...this.storedRepliesUnderHiddenBranches
	]);
	readonly latestRenderedReply = $derived(
		this.renderedReplies.reduce<ReplyResponse | null>(
			(latest, reply) => (latest === null || reply.createdAt > latest.createdAt ? reply : latest),
			null
		)
	);

	/**
	 * `storedReplies` lists the replies this account sent from here that the server has stored.
	 * `linkedReply` is the reply the address links to, shown with its branch before its page loads.
	 * Every function argument is read live, so fresh server data for the same post seeds the query.
	 */
	constructor(
		courseId: string,
		postId: string,
		initialReplies: () => ReplyListResponse,
		initialLoadedAt: () => number,
		private readonly linkedReply: () => LinkedReplyResponse | null,
		private readonly storedReplies: () => ReplyResponse[]
	) {
		this.#postId = postId;
		// A rejoined room can miss deletions. Page refetches don't cover linked or newly sent replies beyond the cursor.
		$effect(() => {
			const version = this.#notices.subscriptionVersion;
			const linkedId = this.linkedReply()?.reply.id;
			if (!version) return;
			untrack(() => {
				const loaded = replyIdsOf(this.#loadedReplies);
				const ids = replyIdsOf(this.storedReplies());
				if (linkedId) ids.add(linkedId);
				for (const id of ids) {
					// Even a deleted linked child can have a parent that changed while disconnected.
					if (loaded.has(id) || (id !== linkedId && this.isDeleted(id))) continue;
					void PostApiClient.getLinkedReply(postId, id)
						.then(({ reply, parentReply }) => {
							for (const item of [reply, parentReply])
								if (item?.isDeleted) this.#deletions.record({ courseId, postId, replyId: item.id });
						})
						.catch(() => undefined);
				}
			});
		});
		this.#repliesQuery = createInfiniteQuery(() => ({
			queryKey: postQueryKeys.replies(postId),
			queryFn: ({ pageParam }) => PostApiClient.listReplies(postId, pageParam),
			initialPageParam: null as string | null,
			getNextPageParam: (lastPage) => lastPage.nextCursor,
			initialData: { pages: [initialReplies()], pageParams: [null] },
			initialDataUpdatedAt: initialLoadedAt()
		}));
	}

	/** Shows a reply this account just edited, wherever it is shown from. Returns it. */
	showEditedReply(editedReply: ReplyResponse): ReplyResponse {
		this.#editedUnloadedReplies.set(editedReply.id, editedReply);
		return editedReply;
	}

	get hasNextPage(): boolean {
		return this.#repliesQuery.hasNextPage;
	}

	get isFetchingNextPage(): boolean {
		return this.#repliesQuery.isFetchingNextPage;
	}

	/** A jump can join a refetch of the whole thread, so that failing counts too. */
	get hasLoadFailed(): boolean {
		return this.#repliesQuery.isFetchNextPageError || this.#repliesQuery.isRefetchError;
	}

	fetchNextPage(): void {
		void this.#repliesQuery.fetchNextPage();
	}

	/**
	 * A reply to a branch that isn't shown, such as one restored before its page of the thread was
	 * loaded, appears at thread level, both while pending and once stored, until its branch loads.
	 */
	isUnderHiddenBranch(parentReplyId: string | null): boolean {
		return parentReplyId !== null && !this.#shownBranchIds.has(parentReplyId);
	}

	/** The reply a nested reply's branch answers, when that branch is shown. */
	parentReplyOf(reply: ReplyResponse): ReplyResponse | null {
		return reply.parentReplyId !== null && !this.isUnderHiddenBranch(reply.parentReplyId)
			? (this.#shownRepliesById.get(reply.parentReplyId) ?? null)
			: null;
	}

	/**
	 * Refetches the thread. New replies are only offered once every page is loaded, so any further
	 * pages hold only replies that arrived since, including ones that filled the last page.
	 */
	async loadNewReplies(): Promise<void> {
		await Promise.all([
			this.#queryClient.invalidateQueries({ queryKey: postQueryKeys.detail(this.#postId) }),
			this.#queryClient.invalidateQueries({ queryKey: postQueryKeys.replies(this.#postId) })
		]);
		await this.loadRemainingPages();
	}

	/**
	 * Loads further pages of replies until `isTargetRendered` holds or the last page is in. Returns
	 * false when a page fails to load.
	 */
	async loadRemainingPages(isTargetRendered = () => false): Promise<boolean> {
		// Each result says whether another page follows, since the query stops updating once the
		// reader leaves the thread.
		let hasNextPage = this.#repliesQuery.hasNextPage;
		while (hasNextPage && !isTargetRendered()) {
			// Joins a page request already in flight, such as from Load more replies, instead of repeating it.
			const pageResult = await this.#repliesQuery.fetchNextPage({ cancelRefetch: false });
			if (pageResult.isError) return false;
			hasNextPage = pageResult.hasNextPage;
			await tick();
		}
		return true;
	}
}
