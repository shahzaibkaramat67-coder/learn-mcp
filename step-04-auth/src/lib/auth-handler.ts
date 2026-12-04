
import { createAuth } from "./auth";

interface AuthHandlerEnv {
  learn_mcp_step_04_auth: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
}

export async function handleAuthRequest(
  request: Request,
  env: AuthHandlerEnv,
): Promise<Response> {
  const auth = createAuth(env);
  return auth.handler(request);
}
