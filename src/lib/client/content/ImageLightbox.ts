import type PhotoSwipeLightbox from 'photoswipe/lightbox';
import type { Attachment } from 'svelte/attachments';
import { m } from '#lib/paraglide/messages.js';

/** Marks a link to a full-size image so the lightbox around it opens the image in place. */
export const LIGHTBOX_IMAGE_LINK_CLASS = 'lightbox-image-link';

const DOWNLOAD_ICON_PATH =
	'M20.5 14.3 17.1 18V10h-2.2v7.9l-3.4-3.6L10 16l6 6.1 6-6.1ZM23 23H9v2h14Z';

interface LoadedLightboxModules {
	PhotoSwipeLightbox: typeof PhotoSwipeLightbox;
	photoSwipeModule: typeof import('photoswipe');
}

let lightboxModulesPromise: Promise<LoadedLightboxModules> | null = null;

function loadLightboxModules(): Promise<LoadedLightboxModules> {
	lightboxModulesPromise ??= Promise.all([
		import('photoswipe/lightbox'),
		import('photoswipe'),
		import('photoswipe/style.css'),
		import('./ImageLightbox.css')
	])
		.then(([lightboxModule, photoSwipeModule]) => ({
			PhotoSwipeLightbox: lightboxModule.default,
			photoSwipeModule
		}))
		.catch((cause) => {
			lightboxModulesPromise = null;
			throw cause;
		});
	return lightboxModulesPromise;
}

function downloadFileNameFor(imageAddress: string): string {
	const imageId = new URL(imageAddress, location.href).pathname.split('/').pop();
	return `courseboard-image-${imageId}.webp`;
}

function isShown(control: HTMLElement): boolean {
	return control.getClientRects().length > 0 && getComputedStyle(control).visibility === 'visible';
}

/**
 * Wraps Tab and Shift+Tab around the lightbox's controls, so focus can't leave it for the browser or
 * the thread behind, including while it fades in.
 */
function keepTabInside(dialog: HTMLElement, event: KeyboardEvent) {
	if (event.key !== 'Tab') return;
	const controls = [...dialog.querySelectorAll<HTMLElement>('button, a[href]')].filter(isShown);
	const first = controls.at(0);
	const last = controls.at(-1);
	if (!first || !last) return;
	const active = document.activeElement;
	if (!dialog.contains(active)) {
		event.preventDefault();
		(event.shiftKey ? last : first).focus();
	} else if (event.shiftKey && (active === first || active === dialog)) {
		event.preventDefault();
		last.focus();
	} else if (!event.shiftKey && active === last) {
		event.preventDefault();
		first.focus();
	}
}

/**
 * Opens the images linked inside an element in a PhotoSwipe lightbox, with pinch and keyboard zoom
 * and a download button, instead of following the link to a new page. `onOpenChange` lets the page
 * pause its own shortcuts while the lightbox is open.
 *
 * PhotoSwipe and its styles load dynamically when a gallery with images mounts, so threads without
 * images never download them and initial thread hydration stays unblocked.
 */
export function imageLightbox(onOpenChange: (isOpen: boolean) => void): Attachment<HTMLElement> {
	return (gallery) => {
		let isDestroyed = false;
		let lightbox: PhotoSwipeLightbox | null = null;

		const ready = loadLightboxModules()
			.then(({ PhotoSwipeLightbox: PhotoSwipeLightboxClass, photoSwipeModule }) => {
				if (isDestroyed) return null;
				const instance = new PhotoSwipeLightboxClass({
					gallery,
					children: `a.${LIGHTBOX_IMAGE_LINK_CLASS}`,
					pswpModule: () => Promise.resolve(photoSwipeModule),
					showHideAnimationType: 'fade',
					closeTitle: m.common_close(),
					zoomTitle: m.image_lightbox_zoom(),
					arrowPrevTitle: m.image_lightbox_previous(),
					arrowNextTitle: m.image_lightbox_next(),
					errorMsg: m.image_lightbox_load_failed()
				});

				// The thread behind stays where it was, rather than scrolling with Page Down or Space.
				let previousPageOverflow = '';
				instance.on('beforeOpen', () => {
					previousPageOverflow = document.documentElement.style.overflow;
					document.documentElement.style.overflow = 'hidden';
					onOpenChange(true);
					instance.pswp?.events.add(document, 'keydown', (event) => {
						const dialog = instance.pswp?.element;
						if (dialog) keepTabInside(dialog, event as KeyboardEvent);
					});
				});
				instance.on('destroy', () => {
					document.documentElement.style.overflow = previousPageOverflow;
					onOpenChange(false);
				});
				// PhotoSwipe only moves focus inside, and back on close, when it was opened from the keyboard.
				// Forgetting where the pointer opened it makes it treat every opening that way.
				instance.on('init', () => {
					if (instance.pswp) instance.pswp.options.initialPointerPos = null;
				});
				instance.on('afterInit', () => instance.pswp?.element?.setAttribute('aria-modal', 'true'));

				instance.on('uiRegister', () => {
					instance.pswp?.ui?.registerElement({
						name: 'download-button',
						order: 8,
						isButton: true,
						tagName: 'a',
						title: m.image_lightbox_download(),
						ariaLabel: m.image_lightbox_download(),
						html: {
							isCustomSVG: true,
							inner: `<path d="${DOWNLOAD_ICON_PATH}" id="pswp__icn-download"/>`,
							outlineID: 'pswp__icn-download'
						},
						onInit: (element, pswp) => {
							pswp.on('change', () => {
								const imageAddress = pswp.currSlide?.data.src ?? '';
								element.setAttribute('href', imageAddress);
								element.setAttribute('download', downloadFileNameFor(imageAddress));
								pswp.element?.setAttribute('aria-label', pswp.currSlide?.data.alt ?? '');
							});
						}
					});
				});

				instance.init();
				lightbox = instance;
				return instance;
			})
			.catch((cause) => {
				console.warn('Could not load image lightbox:', cause);
				return null;
			});

		// Intercepts clicks made while PhotoSwipe is still loading on a cold page so the link does not
		// navigate away from the thread; falls back to following the link if loading fails.
		const handleEarlyClick = (event: MouseEvent) => {
			if (lightbox || event.defaultPrevented || event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const link = (event.target as Element | null)?.closest<HTMLAnchorElement>(
				`a.${LIGHTBOX_IMAGE_LINK_CLASS}`
			);
			if (!link || !gallery.contains(link)) return;
			event.preventDefault();
			void ready.then((instance) => {
				if (isDestroyed) return;
				if (!instance) {
					location.assign(link.href);
					return;
				}
				// Recompute the index against the current gallery in case an earlier image was hidden while loading.
				const currentLinks = [
					...gallery.querySelectorAll<HTMLAnchorElement>(`a.${LIGHTBOX_IMAGE_LINK_CLASS}`)
				];
				const clickedIndex = currentLinks.indexOf(link);
				if (clickedIndex >= 0) instance.loadAndOpen(clickedIndex, { gallery });
			});
		};
		gallery.addEventListener('click', handleEarlyClick);

		return () => {
			isDestroyed = true;
			gallery.removeEventListener('click', handleEarlyClick);
			if (!lightbox) return;
			// PhotoSwipe can't close during its opening fade, so a viewer removed then finishes first.
			const pswp = lightbox.pswp;
			if (pswp && !pswp.opener.isOpen && !pswp.isDestroying) {
				pswp.on('openingAnimationEnd', () => pswp.destroy());
			}
			lightbox.destroy();
		};
	};
}
