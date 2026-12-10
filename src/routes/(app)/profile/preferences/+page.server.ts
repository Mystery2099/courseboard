import { OwnProfileFormActions } from '#lib/server/users/OwnProfileFormActions.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	updateMediaLinkVisibility: OwnProfileFormActions.updateMediaLinkVisibility
};
