import { createContext } from 'svelte';

/** How the signed-in reader wants messages shown, from their account and their browser. */
export interface MessageDisplayPreferences {
	/** Whether a bare image, GIF, or video link alone on its line keeps its address above the preview. */
	readonly showsMediaLinks: boolean;
	/** The time zone the server rendered times in, used until the page is interactive. */
	readonly renderedTimeZone: string;
}

export const [getMessageDisplayPreferences, setMessageDisplayPreferences] =
	createContext<MessageDisplayPreferences>();
