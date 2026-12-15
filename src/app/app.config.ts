import { ApplicationConfig, DestroyRef, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import type { Transport } from '../core/playback/contract';
import { createTransport } from '../core/playback';
import { routes } from './app.routes';
import { TRANSPORT } from './transport/transport.token';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Real audio transport. For a silent wall-clock transport (no Web Audio) use `() => new SilentTransport()` from ./transport/silent-transport.
    { provide: TRANSPORT, useFactory: disposedWithApp(createTransport) },
  ],
};

/** Wraps a Transport factory so the Transport is disposed when the app is destroyed. */
function disposedWithApp(create: () => Transport): () => Transport {
  return () => {
    const transport = create();
    inject(DestroyRef).onDestroy(() => transport.dispose());
    return transport;
  };
}
