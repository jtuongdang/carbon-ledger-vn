export async function request(
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const upload = body instanceof FormData;
  const r = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-Carbon": "1",
      ...(!upload ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: upload ? body : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (
      r.status === 401 &&
      path != "/login" &&
      path != "/me" &&
      !path.startsWith("/security/")
    )
      location.reload();
    throw Object.assign(new Error(data?.code || "Lỗi " + r.status), data);
  }
  return data;
}
export type Facility = {
  id: string;
  name: string;
  period: string;
  start: string;
  run?: string;
  profile: {
    mode: string;
    edition: string;
    expected: string[];
    gridYear?: number;
    gridReason?: string;
    address?: string;
    representative?: string;
    boundary?: string;
    infrastructure?: string;
    registration?: string;
    industry?: string;
    dataSystem?: string;
    sinks?: string;
  };
};
export type Client = {
  business: boolean;
  name: string;
  id: string;
  workspace: string;
  role: string;
};
export type Context = {
  user: string;
  base: string;
  site: Facility;
  client: Client;
  refresh: () => void;
  notify: (s: string) => void;
};
