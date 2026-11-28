/** The authenticated preview can read current records without writing to the operational backend. */
export function previewRequestAllowed(url: URL, method: string, backendOrigin: string): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return true;
  if (method.toUpperCase() !== 'POST' || url.origin !== backendOrigin) return false;
  if (url.pathname === '/auth/v1/logout') return true;
  return url.pathname === '/auth/v1/token' && ['password', 'refresh_token'].includes(url.searchParams.get('grant_type') ?? '');
}
