export async function apiPostJson<T = any>(
  url: string,
  payload: unknown
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err: unknown) {
    throw new Error(
      err instanceof Error ? err.message : 'Network connection error.'
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text().catch(() => '');
    if (text.trim().startsWith('<') || res.status >= 500) {
      throw new Error(
        res.status === 503
          ? 'The AI model is currently experiencing high demand. Please try again in a moment.'
          : 'Server is temporarily busy or starting up. Please try again in a moment.'
      );
    }
    throw new Error(`Unexpected server response (${res.status}).`);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}
