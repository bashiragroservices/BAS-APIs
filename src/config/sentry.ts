import * as Sentry from '@sentry/node';
import type { AppEnv } from './env.js';

let sentryInitialized = false;

export function initSentry(config: AppEnv): void {
  if (!config.sentryDsn || sentryInitialized) return;

  Sentry.init({
    dsn: config.sentryDsn,
    environment: config.nodeEnv,
    tracesSampleRate: config.sentryTracesSampleRate,
    beforeSend(event) {
      if (event.request?.headers) {
        delete event.request.headers['authorization'];
        delete event.request.headers['cookie'];
      }
      if (event.request) {
        delete event.request.cookies;
        if (typeof event.request.data === 'object' && event.request.data !== null) {
          event.request.data = '[REDACTED]';
        }
      }
      return event;
    },
  });

  sentryInitialized = true;
}

export function captureExceptionSafe(err: unknown, context?: Record<string, unknown>): void {
  if (!sentryInitialized) return;
  Sentry.withScope((scope) => {
    if (context) {
      scope.setContext('metadata', context);
    }
    Sentry.captureException(err);
  });
}

export async function flushSentry(timeoutMs = 2000): Promise<void> {
  if (!sentryInitialized) return;
  await Sentry.close(timeoutMs);
}
