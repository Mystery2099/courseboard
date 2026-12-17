import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { imageEndpoints } from '#lib/contracts/ImageContract.ts';

/** Administrator-only deletion of stored images. */
export class ImageAdministrationApiClient {
	static deleteStoredImage(imageId: string): Promise<void> {
		return ApiRequest.send(imageEndpoints.deleteStoredImage, { params: { imageId } });
	}
}
