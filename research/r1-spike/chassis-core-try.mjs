// Can chassis-core's lower-level pieces run under plain Fastify, with no chassis-http?
import Fastify from 'fastify';
import { Type } from 'typebox';
import { loadConfigOrExit, createChassisLogger, createLifecycle, installDrain } from '@outer-pale/chassis-core';
const config = loadConfigOrExit({ schema: Type.Object({ port: Type.Number() }), file: './config.yaml', env: process.env, secrets: ['client_secret'], secretsRoot: './secrets' });
const logger = createChassisLogger({ service: 'web-session', secrets: { client_secret: config.secret('client_secret') } });
const lifecycle = createLifecycle();
const app = Fastify({ loggerInstance: logger });
app.get('/livez', async () => ({ ok: true }));
app.get('/readyz', async (_, reply) => lifecycle.ready && !lifecycle.draining ? { ok: true } : reply.code(503).send({ ok: false }));
lifecycle.registerDrainer(() => app.close());
installDrain(logger, { lifecycle, exit: (c) => { console.error('exit', c); process.exit(c); } });
await app.listen({ port: config.settings.port, host: '127.0.0.1' });
lifecycle.markReady();
logger.info({ leaked: config.secret('client_secret') }, 'started');
