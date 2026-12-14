import { defineEnvVars } from '@sveltejs/kit/env';
import { clerkEnvVars } from 'svelte-clerk/env';
import { z } from 'zod';

/**
 * Every environment variable the application reads. SvelteKit 3 validates these at startup
 * and exposes them through `$app/env/private` and `$app/env/public`.
 */
export const variables = defineEnvVars({
	...clerkEnvVars(),
	MONGODB_URI: {
		schema: z.string().startsWith('mongodb'),
		description: 'MongoDB Atlas connection string, including credentials.'
	},
	MONGODB_DATABASE_NAME: {
		schema: z.string().min(1).default('academic_platform'),
		description: 'Name of the MongoDB database that holds application collections.'
	},
	FIELD_ENCRYPTION_KEY: {
		// 32 bytes in base64: 43 characters and one `=` of padding.
		schema: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
		description:
			'Base64 256-bit key that encrypts private notes and invitation emails in MongoDB. Every environment sharing a database needs the same key; losing it loses those fields.'
	},
	BOOTSTRAP_ADMINISTRATOR_CLERK_USER_ID: {
		schema: z.string().startsWith('user_').optional(),
		description: 'Clerk user ID that is admitted as the first administrator without an invitation.'
	},
	R2_ACCOUNT_ID: {
		schema: z
			.string()
			.regex(/^[a-f0-9]{32}$/)
			.optional(),
		description:
			'Cloudflare account ID of the R2 bucket that stores image bytes. Leave every R2 variable unset to turn image uploads off.'
	},
	R2_ACCESS_KEY_ID: {
		schema: z.string().min(1).optional(),
		description: 'Access key ID of an R2 API token limited to the image bucket.'
	},
	R2_SECRET_ACCESS_KEY: {
		schema: z.string().min(1).optional(),
		description: 'Secret access key of that R2 API token.'
	},
	R2_BUCKET_NAME: {
		schema: z.string().min(3).optional(),
		description: 'Private R2 bucket used only for images.'
	}
});
