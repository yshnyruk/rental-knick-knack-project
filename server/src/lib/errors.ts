export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Не знайдено') => new AppError(404, 'not_found', what);
export const badRequest = (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details);
export const conflict = (code: string, message: string, details?: unknown) => new AppError(409, code, message, details);
export const forbidden = (message = 'Немає доступу') => new AppError(403, 'forbidden', message);
export const unauthorized = (message = 'Увійдіть, щоб продовжити') => new AppError(401, 'unauthorized', message);
export const tooMany = (message: string) => new AppError(429, 'too_many', message);
