import { InjectionToken } from '@angular/core';
import type { Transport } from '../../core/playback/contract';

/**
 * The one Transport of the app (contract: core/playback/contract.ts). Provided in app.config.ts —
 * SilentTransport until core/playback's createTransport() is wired in there.
 */
export const TRANSPORT = new InjectionToken<Transport>('Transport');
