import { sequence, type Handle, type ServerInit } from '@sveltejs/kit/hooks';
import { withClerkHandler } from 'svelte-clerk/server';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { SecurityHeaderPolicy } from '#lib/server/http/SecurityHeaderPolicy.ts';
import { admissionService } from '#lib/server/admission/AdmissionService.ts';
import { DatabaseIndexInitializer } from '#lib/server/persistence/DatabaseIndexInitializer.ts';
import { mongoClientProvider } from '#lib/server/persistence/MongoClientProvider.ts';
import { RealtimeGateway } from '#lib/server/realtime/RealtimeGateway.ts';
import { fieldCipherProvider } from '#lib/server/security/FieldCipherProvider.ts';
import { imageService } from '#lib/server/media/ImageService.ts';
import { accountDeletionService } from '#lib/server/users/AccountDeletionService.ts';

export const init: ServerInit = () => {
	// A placeholder key stops startup, so Render keeps the previous release running.
	fieldCipherProvider.createCipher();
	mongoClientProvider.initialize();
	fieldCipherProvider.prepareInBackground();
	DatabaseIndexInitializer.ensureIndexesInBackground();
	RealtimeGateway.registerIfAttached();
	imageService.startSweeping();
	accountDeletionService.startSweeping();
};

/** Resolves the admitted application user for the Clerk session; routes enforce access. */
const resolveCurrentUser: Handle = async ({ event, resolve }) => {
	const { userId } = event.locals.auth();
	event.locals.currentUser = userId ? await admissionService.resolveCurrentUser(userId) : null;
	return resolve(event);
};

/** Resolves the request locale (cookie, then Accept-Language, then English) and sets it on the page. */
const resolveLocale: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ request, locale }) =>
		resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', locale)
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		)
	);

const applySecurityHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	SecurityHeaderPolicy.apply(response.headers, event.url.protocol === 'https:');
	return response;
};

export const handle = sequence(
	applySecurityHeaders,
	resolveLocale,
	withClerkHandler(),
	resolveCurrentUser
);
