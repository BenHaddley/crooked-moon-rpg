import { apiUrl } from "./urls.js";

export class ApiError extends Error {
  status: number;
  details?: unknown;
  // Set for structured errors shaped { code, message } (e.g. STORAGE_FULL
  // from the storage-health guards) - most routes still just send
  // { error }, which leaves this undefined.
  code?: string;

  constructor(status: number, message: string, details?: unknown, code?: string) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Only declare a JSON body when one is actually being sent - Fastify's
  // built-in JSON parser rejects a request outright (400
  // FST_ERR_CTP_EMPTY_JSON_BODY) when Content-Type: application/json is
  // set but the body is empty, which every bodyless call (api.delete(),
  // and any api.post()/put()/patch() called with no body argument) was
  // doing unconditionally before this. Confirmed live: every DELETE call
  // in the app was silently 400ing.
  const response = await fetch(apiUrl(path), {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? body?.message ?? response.statusText, body?.details, body?.code);
  }

  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body !== undefined ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
