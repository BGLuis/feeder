import { InjectionToken } from '@angular/core';
import { startAuthentication } from '@simplewebauthn/browser';

/**
 * Specs provide a fake here instead of using vi.mock on the library, which has
 * no effect once another spec file of the same worker has loaded AuthService.
 */
export const START_PASSKEY_AUTHENTICATION = new InjectionToken<typeof startAuthentication>(
  'START_PASSKEY_AUTHENTICATION',
  { providedIn: 'root', factory: () => startAuthentication },
);
