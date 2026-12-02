import { mockPost } from './mock.js';
import type { PostProvider } from './types.js';

export const post: PostProvider = mockPost;
export const POST_SERVICE_NAMES = { NOVA_POST: 'Нова пошта', UKRPOSHTA: 'Укрпошта', MEEST: 'Meest' } as const;
