/**
 * Baseline browser protections for every server response.
 * ponytail: the CSP covers framing, plugins and <base> only. A full script/connect policy needs
 * nonces for Start's inline hydration scripts plus the Supabase and Sentry origins; add it when
 * that is wired. GitHub Pages cannot send headers, so the Pages build has none of these.
 */
export const securityHeaders: Record<string, string> = {
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // The barcode scanner needs the camera; nothing needs location or the microphone.
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=()",
};

/** Adds the baseline headers without overriding any a route already set. */
export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders))
    if (!headers.has(name)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
