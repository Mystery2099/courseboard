import { ApiRequest } from '#lib/client/ApiRequest.ts';
import type { ImageUploadResponse } from '#lib/contracts/ImageContract.ts';

export class ImageApiClient {
	static upload(file: File): Promise<ImageUploadResponse> {
		return ApiRequest.upload('/api/images', file);
	}
}
