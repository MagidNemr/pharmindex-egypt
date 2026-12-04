export class StaticHostUnavailableError extends Error {
  constructor(message = 'Backend API route not available on static hosting') {
    super(message);
    this.name = 'StaticHostUnavailableError';
  }
}

/**
 * Fetches a backend `/api/*` route and safely parses JSON.
 * If the host (e.g. Vercel static deployment) returns HTTP 404 or plain-text/HTML
 * such as "The page could not be found", throws StaticHostUnavailableError
 * instead of `SyntaxError: Unexpected token 'T'`.
 */
export async function fetchApiJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new StaticHostUnavailableError('تعذر الاتصال بالخادم الخلفي.');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (
    res.status === 404 ||
    res.status === 405 ||
    (!contentType.includes('application/json') && !rawText.trim().startsWith('{') && !rawText.trim().startsWith('['))
  ) {
    throw new StaticHostUnavailableError(`Static host fallback triggered for ${url}`);
  }

  let parsed: unknown;
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    throw new StaticHostUnavailableError(`Non-JSON response from ${url}`);
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string };
    throw new Error(errObj?.error || `خطأ في الخادم (${res.status})`);
  }

  return parsed as T;
}
