import { HttpInterceptorFn, HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';
import { API_BASE_URL } from './api.token';
import { AuthService } from './auth.service';

// On these routes a 401 means the password or passkey just given was refused,
// not that the session is over.
function isReauthentication(req: HttpRequest<unknown>, apiBaseUrl: string): boolean {
  return (
    (req.method === 'POST' && req.url === `${apiBaseUrl}/auth/password`) ||
    (req.method === 'DELETE' && req.url === `${apiBaseUrl}/auth/me`)
  );
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const authService = inject(AuthService);
  const apiBaseUrl = inject(API_BASE_URL);
  const token = localStorage.getItem('access_token');

  let authReq = req;
  if (token) {
    authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (
        error.status === 401 &&
        !req.url.includes('/auth/login') &&
        !req.url.includes('/auth/passkey/verify') &&
        !isReauthentication(req, apiBaseUrl)
      ) {
        authService.logout();
        const currentUrl = router.url;
        const isLoginUrl = currentUrl.startsWith('/login');
        const queryParams =
          currentUrl && !isLoginUrl ? { returnUrl: currentUrl } : undefined;
        router.navigate(['/login'], queryParams ? { queryParams } : undefined);
      }
      return throwError(() => error);
    }),
  );
};
