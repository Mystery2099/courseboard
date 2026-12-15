import {
	REALTIME_MESSAGES,
	type MentionCreatedEvent,
	type PostCreatedEvent,
	type PostEditedEvent,
	type PostLockChangedEvent,
	type PostRemovedEvent,
	type ReactionChangedEvent,
	type ReplyCreatedEvent,
	type ReplyDeletedEvent,
	type ReplyEditedEvent
} from '#lib/contracts/RealtimeContract.ts';
import { RealtimeRooms } from './RealtimeRooms.ts';

/**
 * Announces stored changes to the course's listeners. Call only after the write has committed.
 */
export interface ContentEventPublisher {
	/** Sent to everyone in the course except the author, whose page already shows it. */
	publishPostCreated(event: PostCreatedEvent, authorId: string): void;
	/** Sent to everyone in the course except the author, whose page already shows it. */
	publishReplyCreated(event: ReplyCreatedEvent, authorId: string): void;
	/** Sent to everyone in the course, the author's other tabs included. */
	publishPostEdited(event: PostEditedEvent): void;
	/** Sent to everyone in the course, the author's other tabs included. */
	publishReplyEdited(event: ReplyEditedEvent): void;
	publishReplyDeleted(
		event: ReplyDeletedEvent,
		affectedUserIds: string[],
		audience: 'course-and-accounts' | 'accounts-only'
	): void;
	/** Sent to everyone in the course, the moderator's other tabs included. */
	publishPostLockChanged(event: PostLockChangedEvent): void;
	/** Sent to everyone in the course, the moderator's other tabs included. */
	publishPostRemoved(event: PostRemovedEvent): void;
	/** Sent to everyone in the course, the reacting person's other tabs included. */
	publishReactionChanged(event: ReactionChangedEvent): void;
	/** Sent to the mentioned person's sockets only, whichever course they have open. */
	publishMentionCreated(event: MentionCreatedEvent, mentionedUserId: string): void;
}

/**
 * Emits on this process's Socket.IO server. Render runs one instance, so every socket that should
 * hear an event is attached here. The server is looked up when publishing, because services are
 * created before the host process may have attached it.
 */
export class SocketContentEventPublisher implements ContentEventPublisher {
	publishPostCreated(event: PostCreatedEvent, authorId: string): void {
		this.emit(REALTIME_MESSAGES.postCreated, event, authorId);
	}

	publishReplyCreated(event: ReplyCreatedEvent, authorId: string): void {
		this.emit(REALTIME_MESSAGES.replyCreated, event, authorId);
	}

	publishReplyDeleted(
		event: ReplyDeletedEvent,
		affectedUserIds: string[],
		audience: 'course-and-accounts' | 'accounts-only'
	): void {
		const server = globalThis.academicPlatformSocketServer;
		if (!server) return;
		const rooms = [
			...(audience === 'course-and-accounts' ? [RealtimeRooms.forCourse(event.courseId)] : []),
			...affectedUserIds.map((id) => RealtimeRooms.forUser(id))
		];
		try {
			server.to(rooms).emit(REALTIME_MESSAGES.replyDeleted, event);
		} catch (error) {
			console.error("Couldn't announce reply deletion:", error);
			// Rejoining the affected rooms refreshes the thread, activity and mentions over HTTP.
			try {
				server.in(rooms).disconnectSockets(true);
			} catch (disconnectError) {
				console.error("Couldn't reconnect affected readers:", disconnectError);
			}
		}
	}

	publishPostEdited(event: PostEditedEvent): void {
		this.emit(REALTIME_MESSAGES.postEdited, event, null);
	}

	publishReplyEdited(event: ReplyEditedEvent): void {
		this.emit(REALTIME_MESSAGES.replyEdited, event, null);
	}

	publishPostLockChanged(event: PostLockChangedEvent): void {
		this.emit(REALTIME_MESSAGES.postLockChanged, event, null);
	}

	publishPostRemoved(event: PostRemovedEvent): void {
		this.emit(REALTIME_MESSAGES.postRemoved, event, null);
	}

	publishReactionChanged(event: ReactionChangedEvent): void {
		this.emit(REALTIME_MESSAGES.reactionChanged, event, null);
	}

	publishMentionCreated(event: MentionCreatedEvent, mentionedUserId: string): void {
		const socketServer = globalThis.academicPlatformSocketServer;
		if (!socketServer) return;
		try {
			socketServer
				.to(RealtimeRooms.forUser(mentionedUserId))
				.emit(REALTIME_MESSAGES.mentionCreated, event);
		} catch (error) {
			console.error(`Couldn't publish a mention in course ${event.courseId}:`, error);
		}
	}

	/** `excludedUserId` leaves out that account's sockets; null reaches the whole course. */
	private emit(
		message: string,
		event:
			| PostCreatedEvent
			| ReplyCreatedEvent
			| PostEditedEvent
			| ReplyEditedEvent
			| PostLockChangedEvent
			| PostRemovedEvent
			| ReactionChangedEvent,
		excludedUserId: string | null
	): void {
		const socketServer = globalThis.academicPlatformSocketServer;
		if (!socketServer) return;
		// The write already succeeded; a notice that can't be sent must not turn it into an error.
		try {
			const courseRoom = socketServer.to(RealtimeRooms.forCourse(event.courseId));
			(excludedUserId ? courseRoom.except(RealtimeRooms.forUser(excludedUserId)) : courseRoom).emit(
				message,
				event
			);
		} catch (error) {
			console.error(`Couldn't publish ${message} for course ${event.courseId}:`, error);
		}
	}
}

export const contentEventPublisher: ContentEventPublisher = new SocketContentEventPublisher();
