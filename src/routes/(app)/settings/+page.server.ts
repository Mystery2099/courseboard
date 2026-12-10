import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { PageServerLoad } from './$types';

/** Settings moved into the profile space; old links land on its Account page. */
export const load: PageServerLoad = () => {
	redirect(308, resolve('/(app)/profile/account'));
};
