// API base for the server. Default '.' keeps same-origin relative requests
// ('./api/...') for the web deployment (including under a subpath). When the
// bundled app runs natively (Capacitor), set
// `window.EINKAUFSLISTE_API_BASE = 'https://<server-host>'` before loading
// the app code to target a remote server instead of the local origin.
const API_BASE =
  (typeof window !== 'undefined' && window.EINKAUFSLISTE_API_BASE
    ? String(window.EINKAUFSLISTE_API_BASE).replace(/\/+$/, '')
    : '.') || '.';

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function parseErrorMessage(response) {
  try {
    const json = await response.json();
    if (json && typeof json.error === 'string') return { message: json.error, payload: json };
    return { message: `HTTP ${response.status}`, payload: json };
  } catch {
    return { message: `HTTP ${response.status}`, payload: null };
  }
}

export async function createRemoteList({ listId, authToken, iv, ciphertext }) {
  const response = await fetch(`${API_BASE}/api/lists`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ id: listId, iv, ciphertext }),
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });

  if (response.status === 201) {
    return { created: true, data: await response.json() };
  }
  if (response.status === 409) {
    return { created: false };
  }
  const { message, payload } = await parseErrorMessage(response);
  throw new ApiError(message, response.status, payload);
}

export async function fetchRemoteList({ listId, authToken, etag = null }) {
  const headers = {
    Authorization: `Bearer ${authToken}`,
  };
  if (etag) {
    headers['If-None-Match'] = etag;
  }

  const response = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(listId)}`, {
    method: 'GET',
    headers,
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });

  if (response.status === 304) {
    return { notModified: true };
  }
  if (response.ok) {
    return { notModified: false, data: await response.json() };
  }
  const { message, payload } = await parseErrorMessage(response);
  throw new ApiError(message, response.status, payload);
}

export async function updateRemoteList({ listId, authToken, expectedVersion, iv, ciphertext }) {
  const response = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(listId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ expectedVersion, iv, ciphertext }),
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });

  if (response.ok) {
    return { ok: true, data: await response.json() };
  }
  if (response.status === 409) {
    const payload = await response.json().catch(() => null);
    return { ok: false, conflict: true, current: payload?.current ?? null };
  }
  const { message, payload } = await parseErrorMessage(response);
  throw new ApiError(message, response.status, payload);
}

export async function deleteRemoteList({ listId, authToken }) {
  const response = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(listId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });

  if (response.status === 204 || response.status === 404) {
    return true;
  }
  const { message, payload } = await parseErrorMessage(response);
  throw new ApiError(message, response.status, payload);
}

export async function subscribeListEvents({
  listId,
  authToken,
  signal,
  onReady,
  onUpdate,
  onDeleted,
  onError,
}) {
  try {
    const response = await fetch(`${API_BASE}/api/lists/${encodeURIComponent(listId)}/events`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${authToken}`,
        Accept: 'text/event-stream',
      },
      signal,
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });

    if (!response.ok || !response.body) {
      const { message, payload } = await parseErrorMessage(response);
      onError?.(new ApiError(message, response.status, payload));
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const rawEvent = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        sepIndex = buffer.indexOf('\n\n');

        let eventName = 'message';
        const dataLines = [];

        for (const line of rawEvent.split('\n')) {
          if (line.startsWith(':')) continue;
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (dataLines.length === 0) continue;
        let data = null;
        try {
          data = JSON.parse(dataLines.join('\n'));
        } catch {
          continue;
        }

        if (eventName === 'ready') onReady?.(data);
        else if (eventName === 'update') onUpdate?.(data);
        else if (eventName === 'deleted') onDeleted?.(data);
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
    onError?.(err);
  }
}
