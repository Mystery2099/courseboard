import { ApiRequest } from '#lib/client/ApiRequest.ts';
import { imageEndpoints, type ImageUploadResponse } from '#lib/contracts/ImageContract.ts';

export class ImageApiClient {
	static upload(file: File): Promise<ImageUploadResponse> {
		return ApiRequest.send(imageEndpoints.uploadImage, { body: file });
	}
}
