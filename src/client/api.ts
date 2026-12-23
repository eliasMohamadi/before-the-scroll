import type { State } from "../shared/types.ts";

/** We never got an answer. The save may or may not have happened, so retry with the same id. */
export class Unreachable extends Error {}
/** The server answered and refused. */
export class Refused extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function call(method: string, path: string, body?: unknown): Promise<State> {
  let res: Response, data: unknown;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    data = await res.json(); // a proxy error page is not JSON, so it lands in catch too
  } catch {
    throw new Unreachable("Can't reach your PC.");
  }
  if (!res.ok) throw new Refused(res.status, (data as { error?: string }).error ?? "That didn't save.");
  return data as State;
}
