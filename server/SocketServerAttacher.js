import { Server } from 'socket.io';

export const SOCKET_SERVER_PATH = '/socket.io/';
/** Clients send only small IDs, so a message never needs Socket.IO's 1 MB default. */
const MAX_SOCKET_MESSAGE_BYTES = 8 * 1024;

/**
 * Attaches a Socket.IO server (WebSocket transport only) to a Node HTTP server and publishes it
 * on globalThis so SvelteKit's `init` hook can register handlers. Used by both the Vite dev
 * server and the production entry point.
 *
 * Connections fail closed: every handshake is delegated to the authenticator that
 * `RealtimeGateway` publishes, and is rejected while none has been registered yet (before
 * SvelteKit's `init` hook runs, or while it is still connecting to MongoDB). Accepted sockets are
 * handed to the connection handler that `RealtimeGateway` publishes next to it.
 *
 * @param {import('node:http').Server} httpServer
 */
export function attachSocketServer(httpServer) {
	if (globalThis.academicPlatformSocketServer) return globalThis.academicPlatformSocketServer;
	const socketServer = new Server(httpServer, {
		transports: ['websocket'],
		maxHttpBufferSize: MAX_SOCKET_MESSAGE_BYTES
	});
	socketServer.use((socket, next) => {
		const authenticator = globalThis.academicPlatformSocketAuthenticator;
		if (!authenticator) {
			next(new Error('unavailable'));
			return;
		}
		authenticator(socket, next);
	});
	socketServer.on('connection', (socket) => {
		globalThis.academicPlatformSocketConnectionHandler?.(socket);
	});
	globalThis.academicPlatformSocketServer = socketServer;
	return socketServer;
}
