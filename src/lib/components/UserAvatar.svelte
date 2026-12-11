<script lang="ts">
	import { cn } from '#lib/utils.ts';
	import UserRound from 'lucide-svelte/icons/user-round';

	interface Props {
		/** Null for a deleted account, which gets a plain silhouette. */
		username: string | null;
		displayName: string;
		/** A profile photo uploaded through Clerk; initials are shown without one. */
		imageUrl?: string | null;
		size?: number;
		class?: string;
	}

	let { username, displayName, imageUrl = null, size = 40, class: className }: Props = $props();

	const initials = $derived(
		displayName
			.split(' ')
			.filter(Boolean)
			.slice(0, 2)
			.map((word) => [...word][0].toUpperCase())
			.join('')
	);

	// Container roles rather than generated hues, so initials keep their contrast in every theme.
	const COLOR_PAIRS = [
		'bg-primary-container text-on-primary-container',
		'bg-tertiary-container text-on-tertiary-container',
		'bg-secondary-container text-on-secondary-container',
		'bg-success-container text-on-success-container'
	];

	/** The same username always gets the same colors, so a person keeps one look everywhere. */
	const colorPair = $derived(
		COLOR_PAIRS[
			[...(username ?? '')].reduce(
				(hash, character) => (hash * 31 + character.charCodeAt(0)) % 997,
				7
			) % COLOR_PAIRS.length
		]
	);

	const SHAPE = 'rounded-full';
</script>

{#if username === null}
	<span
		class={cn(
			'inline-flex shrink-0 items-center justify-center bg-surface-container text-on-surface-variant',
			SHAPE,
			className
		)}
		style="width: {size}px; height: {size}px;"
		aria-hidden="true"><UserRound size={size * 0.6} /></span
	>
{:else if imageUrl}
	<img
		src={imageUrl}
		alt=""
		width={size}
		height={size}
		decoding="async"
		class={cn('shrink-0 object-cover', SHAPE, className)}
		style="width: {size}px; height: {size}px;"
	/>
{:else}
	<span
		class={cn(
			'inline-flex shrink-0 items-center justify-center font-heading font-bold',
			SHAPE,
			colorPair,
			className
		)}
		style="width: {size}px; height: {size}px; font-size: {size * 0.4}px;"
		aria-hidden="true">{initials}</span
	>
{/if}
