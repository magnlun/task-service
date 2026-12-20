export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: unknown = null
  ) {
    super(message);
  }
}

export class NotFoundError extends ApiError {
  constructor(
    public status: number,
    message: string,
    public body: unknown = null
  ) {
    super(status, message);
  }
}

/** DRF errors look like {"detail": "..."} or {"field": ["..."]} */
function describe(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const texts = Object.values(body).flat().filter((v): v is string => typeof v === "string");
    if (texts.length > 0) return texts.join(" ");
  }
  return `Fel ${status}`;
}

interface Options {
  token?: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
}

export async function api<T = void>(path: string, { token, method = "GET", body }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Token ${token}`;
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (res.status === 404) throw new NotFoundError(res.status, describe(data, res.status), data);
  if (!res.ok) throw new ApiError(res.status, describe(data, res.status), data);
  return data as T;
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
