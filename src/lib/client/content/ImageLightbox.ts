import PhotoSwipeLightbox from 'photoswipe/lightbox';
import 'photoswipe/style.css';
import './ImageLightbox.css';
import type { Attachment } from 'svelte/attachments';
import { m } from '#lib/paraglide/messages.js';

/** Marks a link to a full-size image so the lightbox around it opens the image in place. */
export const LIGHTBOX_IMAGE_LINK_CLASS = 'lightbox-image-link';

const DOWNLOAD_ICON_PATH =
	'M20.5 14.3 17.1 18V10h-2.2v7.9l-3.4-3.6L10 16l6 6.1 6-6.1ZM23 23H9v2h14Z';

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
 */
export function imageLightbox(onOpenChange: (isOpen: boolean) => void): Attachment<HTMLElement> {
	return (gallery) => {
		const lightbox = new PhotoSwipeLightbox({
			gallery,
			children: `a.${LIGHTBOX_IMAGE_LINK_CLASS}`,
			pswpModule: () => import('photoswipe'),
			showHideAnimationType: 'fade',
			closeTitle: m.common_close(),
			zoomTitle: m.image_lightbox_zoom(),
			arrowPrevTitle: m.image_lightbox_previous(),
			arrowNextTitle: m.image_lightbox_next(),
			errorMsg: m.image_lightbox_load_failed()
		});

		// The thread behind stays where it was, rather than scrolling with Page Down or Space.
		let previousPageOverflow = '';
		lightbox.on('beforeOpen', () => {
			previousPageOverflow = document.documentElement.style.overflow;
			document.documentElement.style.overflow = 'hidden';
			onOpenChange(true);
			lightbox.pswp?.events.add(document, 'keydown', (event) => {
				const dialog = lightbox.pswp?.element;
				if (dialog) keepTabInside(dialog, event as KeyboardEvent);
			});
		});
		lightbox.on('destroy', () => {
			document.documentElement.style.overflow = previousPageOverflow;
			onOpenChange(false);
		});
		// PhotoSwipe only moves focus inside, and back on close, when it was opened from the keyboard.
		// Forgetting where the pointer opened it makes it treat every opening that way.
		lightbox.on('init', () => {
			if (lightbox.pswp) lightbox.pswp.options.initialPointerPos = null;
		});
		lightbox.on('afterInit', () => lightbox.pswp?.element?.setAttribute('aria-modal', 'true'));

		lightbox.on('uiRegister', () => {
			lightbox.pswp?.ui?.registerElement({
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

		lightbox.init();
		return () => {
			// PhotoSwipe can't close during its opening fade, so a viewer removed then finishes first.
			const pswp = lightbox.pswp;
			if (pswp && !pswp.opener.isOpen && !pswp.isDestroying) {
				pswp.on('openingAnimationEnd', () => pswp.destroy());
			}
			lightbox.destroy();
		};
	};
}
