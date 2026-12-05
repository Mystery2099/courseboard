import { apiError } from './ApiResponse.ts';

export function courseNotFound(): Response {
	return apiError(404, 'course-not-found', 'This course does not exist.');
}

export function postNotFound(): Response {
	return apiError(404, 'post-not-found', 'This post does not exist.');
}

export function userNotFound(): Response {
	return apiError(404, 'user-not-found', 'This user does not exist.');
}
