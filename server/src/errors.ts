import type { z } from 'zod';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, message: string, code = 'ERROR') {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const badRequest = (message: string, code = 'BAD_REQUEST') => new HttpError(400, message, code);
export const unauthorized = (message = 'Authentification requise', code = 'UNAUTHENTICATED') =>
  new HttpError(401, message, code);
export const forbidden = (message = 'Action non autorisée', code = 'FORBIDDEN') => new HttpError(403, message, code);
export const notFound = (message = 'Ressource introuvable', code = 'NOT_FOUND') => new HttpError(404, message, code);
export const conflict = (message: string, code = 'CONFLICT') => new HttpError(409, message, code);

/** Valide `data` avec un schéma zod et lève une erreur 400 lisible en cas d'échec. */
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` (${issue.path.join('.')})` : '';
    throw badRequest(`${issue?.message ?? 'Requête invalide'}${where}`, 'VALIDATION_ERROR');
  }
  return result.data;
}
