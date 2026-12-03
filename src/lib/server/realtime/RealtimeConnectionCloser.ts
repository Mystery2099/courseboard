import { RealtimeRooms } from './RealtimeRooms.ts';

/**
 * Ends an account's open sockets, so a suspended member stops hearing course events at once instead
 * of when the socket next reconnects. Render runs one instance, so every socket of the account is
 * attached to this process.
 */
export class RealtimeConnectionCloser {
	closeConnectionsOf(userId: string): void {
		const socketServer = globalThis.academicPlatformSocketServer;
		if (!socketServer) return;
		try {
			socketServer.in(RealtimeRooms.forUser(userId)).disconnectSockets(true);
		} catch (error) {
			// The account is already suspended; its next handshake or subscription is refused anyway.
			console.error(`Couldn't close the sockets of account ${userId}:`, error);
		}
	}
}

export const realtimeConnectionCloser = new RealtimeConnectionCloser();
