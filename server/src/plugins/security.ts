import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.ts';
import { forbidden } from '../errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function registerSecurity(app: FastifyInstance, config: Config): Promise<void> {
  const directives: Record<string, string[]> = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    mediaSrc: ["'self'", 'blob:'],
    fontSrc: ["'self'"],
    connectSrc: ["'self'"],
    workerSrc: ["'self'"],
    manifestSrc: ["'self'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
  };
  if (config.cookieSecure) directives.upgradeInsecureRequests = [];

  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: { useDefaults: false, directives },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: config.cookieSecure ? { maxAge: 63_072_000, includeSubDomains: true } : false,
    frameguard: { action: 'deny' },
    xPermittedCrossDomainPolicies: { permittedPolicies: 'none' },
  });

  app.addHook('onSend', async (_request, reply) => {
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  });

  /**
   * Protection CSRF en profondeur, en plus du cookie SameSite=Strict :
   *  1. Sec-Fetch-Site doit indiquer une requête de même origine ;
   *  2. l'en-tête Origin, s'il est présent, doit correspondre à l'origine publique ;
   *  3. un en-tête personnalisé est exigé : un formulaire tiers ne peut pas l'envoyer, et une
   *     requête fetch inter-origines serait bloquée par le pré-vol CORS (CORS non activé).
   */
  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method) || !request.url.startsWith('/api/')) return;
    const site = request.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') {
      throw forbidden('Requête inter-sites refusée', 'CSRF_REJECTED');
    }
    const origin = request.headers.origin;
    if (origin) {
      const expected = config.publicOrigin ?? `${request.protocol}://${request.host}`;
      if (origin !== expected) throw forbidden('Origine de la requête non autorisée', 'CSRF_REJECTED');
    }
    if (request.headers['x-nimbus-request'] !== '1') {
      throw forbidden('En-tête de sécurité manquant', 'CSRF_REJECTED');
    }
  });
}
