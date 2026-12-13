
import postgres from "postgres";
import { z } from "zod";
import { getOrgAdapter } from "better-auth/plugins/organization";
import type { createAuth } from "./auth";
import { tenantKey, type TenantContext } from "./tenant-context";
import { removeMemberFromAuthenticatedOrganization } from "./member-removal";

type CompanySettings = {
  orgId: string;
  currency: string;
  fiscalYearStartMonth: number;
  salesThreshold: string;
};

const CompanySettingsSchema = z.object({
  orgId: z.string(),
  currency: z.string(),
  fiscalYearStartMonth: z.number(),
  salesThreshold: z.string(),
});

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

function settingsResponse(settings: CompanySettings) {
  return {
    content: [
      {
        type: "text" as const,
        text: [
          `Company settings for ${settings.orgId}`,
          `Currency: ${settings.currency}`,
          `Fiscal year start month: ${settings.fiscalYearStartMonth}`,
          `Sales threshold: ${settings.salesThreshold}`,
        ].join("\n"),
      },
    ],
    structuredContent: settings,
  };
}

async function withTenantTransaction<T>(
  sql: ReturnType<typeof postgres>,
  orgId: string,
  callback: (tx: any) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.current_org_id', ${orgId}, true)`;
    return callback(tx);
  });
}

export function registerCompanyTools(
  server: any,
  databaseUrl: string,
  baseUrl: string,
  kv: KVNamespace,
  authDatabase: D1Database,
  identity: TenantContext,
  auth: ReturnType<typeof createAuth>,
) {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  server.registerTool(
    "list_my_companies",
    {
      title: "List My Companies",
      description:
        "List the companies you belong to, including your role in each company.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const result = await authDatabase
          .prepare(
            `SELECT
               organization.id AS orgId,
               organization.name,
               organization.slug,
               member.role
             FROM member
             INNER JOIN organization
               ON organization.id = member.organizationId
             WHERE member.userId = ?
             ORDER BY organization.name`,
          )
          .bind(identity.userId)
          .all<{
            orgId: string;
            name: string;
            slug: string;
            role: string;
          }>();

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `You belong to ${result.results.length} company/companies.`,
                "",
                ...result.results.map((company, index) =>
                  [
                    `${index + 1}. ${company.name}`,
                    `Slug: ${company.slug}`,
                    `Your role: ${company.role}`,
                  ].join("\n"),
                ),
                "",
                "To work in another company, reconnect and select that company in the sign-in flow.",
              ].join("\n\n"),
            },
          ],
          structuredContent: {
            companies: result.results,
            count: result.results.length,
          },
        };
      } catch (error) {
        console.error("Unable to list companies:", error);
        return toolError("Unable to list your companies.");
      }
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "List members of the authenticated company. Administrators only.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      if (identity.role !== "admin") {
        return toolError("Permission denied. Admin role required.");
      }

      try {
        const result = await authDatabase
          .prepare(
            `SELECT user.id, user.name, user.email, member.role
             FROM member
             INNER JOIN user ON user.id = member.userId
             WHERE member.organizationId = ?
             ORDER BY user.name`,
          )
          .bind(identity.orgId)
          .all<{
            id: string;
            name: string;
            email: string;
            role: string;
          }>();

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `Found ${result.results.length} company member(s).`,
                "",
                ...result.results.map((member, index) =>
                  [
                    `${index + 1}. ${member.name}`,
                    `Email: ${member.email}`,
                    `Role: ${member.role}`,
                  ].join("\n"),
                ),
              ].join("\n\n"),
            },
          ],
          structuredContent: {
            members: result.results,
            count: result.results.length,
          },
        };
      } catch (error) {
        console.error("Unable to list company members:", error);
        return toolError("Unable to list company members.");
      }
    },
  );

  // Company settings are shared by all members of this organization.
  const cacheKey = tenantKey(identity, "settings");

  // TOOL: Read company settings.
  server.registerTool(
    "get_company_settings",
    {
      title: "Get Company Settings",
      description:
        "Get the authenticated company's currency, fiscal year start month, and sales threshold.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const cached = await kv.get<CompanySettings>(
          cacheKey,
          "json",
        );

        if (cached) {
          const parsed = CompanySettingsSchema.safeParse(cached);

          if (parsed.success && parsed.data.orgId === identity.orgId) {
            return settingsResponse(parsed.data);
          }
        }

        const settings = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            const rows = await tx`
              SELECT
                org_id AS "orgId",
                currency,
                fiscal_year_start_month AS "fiscalYearStartMonth",
                sales_threshold::text AS "salesThreshold"
              FROM public.company_settings
              LIMIT 1
            `;

            if (rows.length === 0) {
              return {
                orgId: identity.orgId,
                currency: "USD",
                fiscalYearStartMonth: 1,
                salesThreshold: "0.00",
              };
            }

            return rows[0] as CompanySettings;
          },
        );

        await kv.put(cacheKey, JSON.stringify(settings), {
          expirationTtl: 300,
        });

        return settingsResponse(settings);
      } catch (error) {
        console.error("Unable to read company settings:", error);
        return toolError("Unable to retrieve company settings.");
      }
    },
  );

  // TOOL: Update company settings (administrators only).
  server.registerTool(
    "update_company_settings",
    {
      title: "Update Company Settings",
      description:
        "Update your company's currency, fiscal year start month, and sales threshold. Administrators only.",
      inputSchema: z.object({
        currency: z.string().regex(
          /^[A-Z]{3}$/,
          "Currency must be a three-letter uppercase code.",
        ),
        fiscalYearStartMonth: z.number().int().min(1).max(12),
        salesThreshold: z.number().finite().min(0).max(999999999999.99),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({
      currency,
      fiscalYearStartMonth,
      salesThreshold,
    }: {
      currency: string;
      fiscalYearStartMonth: number;
      salesThreshold: number;
    }) => {
      if (identity.role !== "admin") {
        return toolError("Permission denied. Admin role required.");
      }

      try {
        const settings = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            const rows = await tx`
              SELECT
                org_id AS "orgId",
                currency,
                fiscal_year_start_month AS "fiscalYearStartMonth",
                sales_threshold::text AS "salesThreshold"
              FROM public.update_company_settings(
                ${identity.orgId}::text,
                ${currency}::varchar(3),
                ${fiscalYearStartMonth}::smallint,
                ${salesThreshold}::numeric(14, 2)
              )
            `;

            if (!rows[0]) {
              throw new Error(
                "The database did not return updated company settings.",
              );
            }

            return rows[0] as CompanySettings;
          },
        );

        // Invalidate the company-wide cache after a successful update.
        try {
          await kv.delete(cacheKey);
        } catch (cacheError) {
          console.error(
            "Settings were saved, but cache invalidation failed:",
            cacheError,
          );

          // Try to replace a potentially stale cache with fresh settings.
          try {
            await kv.put(cacheKey, JSON.stringify(settings), {
              expirationTtl: 300,
            });
          } catch (refreshError) {
            console.error(
              "Unable to refresh the company settings cache:",
              refreshError,
            );
          }
        }

        return settingsResponse(settings);
      } catch (error) {
        console.error("Unable to update company settings:", error);
        return toolError("Unable to update company settings.");
      }
    },
  );

  // TOOL: Invite a member (administrators only).
  server.registerTool(
    "invite_member",
    {
      title: "Invite Company Member",
      description:
        "Create a pending invitation for a new member of the authenticated company. Administrators only. The invitation link can be shared manually.",
      inputSchema: z.object({
        email: z.string().trim().email().max(254),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ email }: { email: string }) => {
      if (identity.role !== "admin") {
        return toolError("Permission denied. Admin role required.");
      }

      try {
        const normalizedEmail = email.trim().toLowerCase();
        const authContext = await auth.$context;
        const organizationAdapter = getOrgAdapter(authContext);

        const existingMember =
          await organizationAdapter.findMemberByEmail({
            email: normalizedEmail,
            organizationId: identity.orgId,
          });

        if (existingMember) {
          return toolError("This user is already a company member.");
        }

        const pendingInvitation =
          await organizationAdapter.findPendingInvitation({
            email: normalizedEmail,
            organizationId: identity.orgId,
          });

        if (pendingInvitation) {
          return toolError(
            "A pending invitation already exists for this email.",
          );
        }

        const inviter =
          await authContext.internalAdapter.findUserById(identity.userId);

        if (!inviter) {
          return toolError("Unable to verify the inviting administrator.");
        }

        const invitation = await organizationAdapter.createInvitation({
          invitation: {
            email: normalizedEmail,
            role: "member",
            organizationId: identity.orgId,
            teamIds: [],
          },
          user: inviter,
        });

        const invitationUrl = new URL("/accept-invitation", baseUrl);
        invitationUrl.searchParams.set("id", invitation.id);

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `Invitation created for ${normalizedEmail}.`,
                `Role: ${invitation.role}`,
                `Expires: ${invitation.expiresAt.toISOString()}`,
                "Share this invitation link with the recipient:",
                invitationUrl.toString(),
              ].join("\n"),
            },
          ],
          structuredContent: {
            invitationId: invitation.id,
            invitationUrl: invitationUrl.toString(),
            email: invitation.email,
            role: invitation.role,
            status: invitation.status,
            expiresAt: invitation.expiresAt.toISOString(),
          },
        };
      } catch (error) {
        console.error("Unable to invite company member:", error);
        return toolError("Unable to create the company invitation.");
      }
    },
  );

  // TOOL: Remove a member (administrators only).
  server.registerTool(
    "remove_member",
    {
      title: "Remove Company Member",
      description:
        "Remove a member from the authenticated company. Administrators only. Cannot remove the last company administrator.",
      inputSchema: z.object({
        memberId: z.string().trim().min(1),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ memberId }: { memberId: string }) => {
      if (identity.role !== "admin") {
        return toolError("Permission denied. Admin role required.");
      }

      try {
        const result = await removeMemberFromAuthenticatedOrganization({
          auth,
          authDatabase,
          identity,
          memberId,
        });

        if (!result.removed) {
          if (result.reason === "forbidden") {
            return toolError("Permission denied. Admin role required.");
          }

          if (result.reason === "last-admin") {
            return toolError(
              "Cannot remove the last administrator from the company.",
            );
          }

          if (result.reason === "before-hook-failed") {
            return toolError(
              "Member removal was not performed because the removal policy check failed.",
            );
          }

          if (result.reason === "removal-failed") {
            return toolError(
              "The member could not be removed. No successful removal is being reported.",
            );
          }

          return toolError(
            "Member not found in your authenticated company.",
          );
        }

        if (result.postRemovalErrors.length > 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Member ${result.email} was removed. Post-removal cleanup/audit warnings: ${result.postRemovalErrors.join(", ")}.`,
              },
            ],
            structuredContent: {
              removed: true,
              memberId: result.memberId,
              email: result.email,
              organizationId: identity.orgId,
              postRemovalErrors: result.postRemovalErrors,
            },
          };
        }

        return {
          content: [
            {
              type: "text" as const,
              text: `Member ${result.email} was removed from the company.`,
            },
          ],
          structuredContent: {
            removed: true,
            memberId: result.memberId,
            email: result.email,
            organizationId: identity.orgId,
          },
        };
      } catch (error) {
        console.error("Unable to remove company member:", error);
        return toolError("Unable to remove the company member.");
      }
    },
  );
}
