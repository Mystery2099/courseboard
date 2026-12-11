import { Server } from 'socket.io';

export const SOCKET_SERVER_PATH = '/socket.io/';
/** Client events carry only tiny IDs; capping frame size prevents memory exhaustion. */
const MAX_SOCKET_MESSAGE_BYTES = 8 * 1024;

/**
 * Resolves the expected origin for an incoming WebSocket upgrade request, matching
 * `@sveltejs/adapter-node`'s `ORIGIN` and `PROTOCOL_HEADER` conventions.
 *
 * @param {import('node:http').IncomingMessage} request
 * @returns {string | null}
 */
export function resolveExpectedSocketOrigin(request) {
	if (process.env.ORIGIN) {
		try {
			return new URL(process.env.ORIGIN).origin;
		} catch {
			return null;
		}
	}
	const hostHeader = request.headers.host;
	if (!hostHeader) return null;
	const protocolHeaderName = process.env.PROTOCOL_HEADER?.toLowerCase();
	const forwardedProtocol = protocolHeaderName ? request.headers[protocolHeaderName] : undefined;
	const rawProtocol = Array.isArray(forwardedProtocol) ? forwardedProtocol[0] : forwardedProtocol;
	const protocol =
		rawProtocol?.split(',')[0].trim() ||
		('encrypted' in request.socket && request.socket.encrypted ? 'https' : 'http');
	if (protocol !== 'http' && protocol !== 'https') return null;
	return `${protocol}://${hostHeader}`;
}

/**
 * Rejects browser WebSocket upgrades whose `Origin` header does not match this server's origin.
 * Non-browser clients (such as integration tests) send no `Origin` header and still pass JWT auth.
 *
 * @param {import('node:http').IncomingMessage} request
 * @returns {boolean}
 */
export function isAllowedSocketOrigin(request) {
	const origin = request.headers.origin;
	if (!origin) return true;
	const expectedOrigin = resolveExpectedSocketOrigin(request);
	return expectedOrigin !== null && origin === expectedOrigin;
}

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
		maxHttpBufferSize: MAX_SOCKET_MESSAGE_BYTES,
		allowRequest: (request, callback) => {
			if (!isAllowedSocketOrigin(request)) {
				callback('Cross-origin WebSocket connections are not allowed.', false);
				return;
			}
			callback(null, true);
		}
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
