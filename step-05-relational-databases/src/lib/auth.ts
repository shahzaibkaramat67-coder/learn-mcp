
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { sso } from "@better-auth/sso";

interface AuthEnv {
  learn_mcp_step_04_auth: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
}

export function getMcpResource(env: AuthEnv): string {
  return new URL("/mcp", env.BETTER_AUTH_URL).toString();
}

export function createAuth(env: AuthEnv) {
  // The auth reference is used by the after-hook after initialization.
  let auth: any;

  auth = betterAuth({
    database: env.learn_mcp_step_04_auth,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },

    disabledPaths: ["/token"],

    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        const newSession = ctx.context.newSession;

        if (!newSession) return;

        const user = newSession.user;
        let organizationId: string | null = null;

        // Create a personal company when a user signs up.
        if (ctx.path === "/sign-up/email") {
          const company = await auth.api.createOrganization({
            body: {
              name: `${user.name}'s Company`,
              slug: `personal-${user.id}`,
              userId: user.id,
            },
          });

          organizationId = company.id;
        }

        // Restore the user's organization after email sign-in.
        if (ctx.path === "/sign-in/email") {
          const membership = await env.learn_mcp_step_04_auth
            .prepare(
              `SELECT organizationId
               FROM member
               WHERE userId = ?
               ORDER BY createdAt
               LIMIT 1`,
            )
            .bind(user.id)
            .first<{ organizationId: string }>();

          organizationId = membership?.organizationId ?? null;
        }

        // Set the active organization on the new session.
        if (organizationId) {
          await env.learn_mcp_step_04_auth
            .prepare(
              `UPDATE session
               SET activeOrganizationId = ?
               WHERE token = ?`,
            )
            .bind(organizationId, newSession.session.token)
            .run();
        }
      }),
    },

    plugins: [
      jwt({
        disableSettingJwtHeader: true,
      }),

      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: getMcpResource(env),

        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",

        clientRegistrationDefaultScopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "mcp:tools",
        ],

        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "mcp:tools",
        ],

        customAccessTokenClaims: ({ referenceId }) => ({
          orgId: referenceId,
        }),

        refreshTokenReuseInterval: 0,

        postLogin: {
          page: "/select-organization",

          shouldRedirect: ({ session }) =>
            !session.activeOrganizationId,

          consentReferenceId: ({ session }) =>
            session.activeOrganizationId as string | undefined,
        },
      }),

      organization({
        creatorRole: "admin",
      }),

      // Supports company identity providers through OIDC and SAML.
      sso(),
    ],
  });

  return auth;
}
