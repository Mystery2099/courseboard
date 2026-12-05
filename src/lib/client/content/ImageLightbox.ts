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

		lightbox.on('beforeOpen', () => onOpenChange(true));
		lightbox.on('destroy', () => onOpenChange(false));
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
		return () => lightbox.destroy();
	};
}
