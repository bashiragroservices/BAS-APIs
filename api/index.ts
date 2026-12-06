import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { initSentry } from '../src/config/sentry.js';

initSentry(env);

const app = createApp();

export default app;