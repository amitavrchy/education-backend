/** Tiny client for the ShikkhaAI REST API (for maintenance scripts). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`${status} ${code}: ${message}`);
  }
}

export class Api {
  private token = '';
  get accessToken() {
    return this.token;
  }
  constructor(readonly base = process.env.API ?? 'http://localhost:4000/api/v1') {}

  async login(
    identifier = process.env.ADMIN ?? 'super@shikkha.ai',
    password = process.env.PASSWORD,
  ) {
    if (!password) throw new Error('Set PASSWORD (the admin password) in the environment');
    const res = await this.call<{
      session?: { accessToken: string };
      accessToken?: string;
      otpRequired?: boolean;
    }>('POST', '/auth/login', { identifier, password });
    if (res.otpRequired)
      throw new Error('This admin has 2FA on; use an account without it for scripts');
    this.token = res.session?.accessToken ?? res.accessToken ?? '';
    if (!this.token) throw new Error('Login returned no access token');
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      code?: string;
      message?: string;
      error?: { code?: string; message?: string };
    };
    if (!res.ok)
      throw new ApiError(
        res.status,
        json.code ?? json.error?.code ?? 'HTTP_ERROR',
        json.message ?? json.error?.message ?? res.statusText,
      );
    return (json.data ?? json) as T;
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
