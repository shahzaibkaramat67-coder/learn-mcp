import { getOrgAdapter } from "better-auth/plugins/organization";
import type { createAuth } from "./auth";
import type { TenantContext } from "./tenant-context";
import { canRemoveMember, hasMemberRole } from "./member-safety";

export type MemberRemovalResult =
  | {
      removed: true;
      memberId: string;
      email: string;
      postRemovalErrors: string[];
    }
  | {
      removed: false;
      reason:
        | "forbidden"
        | "not-found"
        | "last-admin"
        | "before-hook-failed"
        | "removal-failed";
    };

export async function removeMemberFromAuthenticatedOrganization(params: {
  auth: ReturnType<typeof createAuth>;
  authDatabase: D1Database;
  identity: TenantContext;
  memberId: string;
}): Promise<MemberRemovalResult> {
  if (params.identity.role !== "admin") {
    return { removed: false, reason: "forbidden" };
  }

  const authContext = await params.auth.$context;
  const organizationAdapter = getOrgAdapter(authContext);

  const target = await organizationAdapter.findMemberById(params.memberId);

  if (!target || target.organizationId !== params.identity.orgId) {
    return { removed: false, reason: "not-found" };
  }

  if (hasMemberRole(String(target.role), "admin")) {
    const { members } = await organizationAdapter.listMembers({
      organizationId: params.identity.orgId,
      limit: 1000,
    });

    const adminCount = members.filter((member) =>
      hasMemberRole(String(member.role), "admin"),
    ).length;

    if (!canRemoveMember({
      targetRole: String(target.role),
      adminCount,
    })) {
      return { removed: false, reason: "last-admin" };
    }
  }

  const organization =
    await organizationAdapter.findOrganizationById(params.identity.orgId);
  const user = await authContext.internalAdapter.findUserById(target.userId);

  if (!organization || !user) {
    return { removed: false, reason: "not-found" };
  }

  const hooks = authContext.orgOptions?.organizationHooks;

  if (hooks?.beforeRemoveMember) {
    try {
      await hooks.beforeRemoveMember({
        member: target,
        user,
        organization,
      });
    } catch (error) {
      console.error("Better Auth beforeRemoveMember hook failed:", error);
      return { removed: false, reason: "before-hook-failed" };
    }
  }

  try {
    await organizationAdapter.deleteMember({
      memberId: target.id,
      organizationId: params.identity.orgId,
      userId: target.userId,
    });
  } catch (error) {
    console.error("Better Auth member deletion failed:", error);
    return { removed: false, reason: "removal-failed" };
  }

  const postRemovalErrors: string[] = [];

  try {
    await params.authDatabase
      .prepare(
        `UPDATE session
         SET activeOrganizationId = NULL
         WHERE userId = ?
           AND activeOrganizationId = ?`,
      )
      .bind(target.userId, params.identity.orgId)
      .run();
  } catch (error) {
    postRemovalErrors.push("session-cleanup");
    console.error(
      "Member removed but active organization cleanup failed:",
      error,
    );
  }

  try {
    const auditId = crypto.randomUUID();
    const timestamp = new Date().toISOString();

    await params.authDatabase
      .prepare(
        `INSERT INTO member_removal_audit (
           id,
           orgId,
           removedMemberId,
           removedUserId,
           removedByUserId,
           createdAt
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        auditId,
        params.identity.orgId,
        target.id,
        target.userId,
        params.identity.userId,
        timestamp,
      )
      .run();
  } catch (error) {
    postRemovalErrors.push("audit");
    console.error(
      "Member removed but removal audit insertion failed:",
      error,
    );
  }

  if (hooks?.afterRemoveMember) {
    try {
      await hooks.afterRemoveMember({
        member: target,
        user,
        organization,
      });
    } catch (error) {
      postRemovalErrors.push("after-hook");
      console.error(
        "Member removed but afterRemoveMember hook failed:",
        error,
      );
    }
  }

  return {
    removed: true,
    memberId: target.id,
    email: target.user.email,
    postRemovalErrors,
  };
}
