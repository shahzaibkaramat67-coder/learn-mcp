Live MCP Server: https://learn-mcp-step-04.shahzaibkaramat67.workers.dev/mcp

# Step 04 - OAuth Authentication, SSO, and Enterprise Authorization

## Enterprise-Managed Authorization (ID-JAG)

### Difference between SSO and ID-JAG

SSO authenticates a user through an enterprise identity provider using OIDC or SAML. ID-JAG is a delegated authorization mechanism that allows an enterprise identity provider to issue a signed authorization assertion for a particular MCP authorization server.

The MCP client exchanges the user's identity assertion for an ID-JAG, then presents that grant to the MCP authorization server to obtain an MCP access token.

### What an authorization server must do

To accept ID-JAG, an authorization server must:

1. Retrieve trusted signing keys from the enterprise IdP's JWKS endpoint.
2. Verify the JWT signature.
3. Validate issuer, audience, expiration, and relevant claims.
4. Map the issuer and subject to a local user and organization.
5. Enforce local permissions and issue its own MCP access token.

### Better Auth support

Better Auth provides an MCP OAuth authorization server plugin and supports OIDC/SAML SSO through its SSO plugin. However, its documented MCP plugin does not provide native ID-JAG acceptance or the JWT Authorization Grant flow.

Better Auth GitHub issue #10338 requests native Enterprise-Managed Authorization / ID-JAG support and was still open when researched on December 5, 2026.

I did not implement a custom ID-JAG flow because native support was not documented. The existing OAuth authorization flow remains in use.

## Implementation and verification

- Configured Better Auth OAuth authentication for the MCP server.
- Added organization and user-level note isolation.
- Added an admin-only `list_company_members` tool.
- Integrated the Better Auth SSO plugin and added an SSO administration page.
- Applied the SSO provider database migration.
- Verified OAuth authorization server and protected resource metadata.
- Tested the MCP server with ChatGPT and Claude.
- Verified that an organization member cannot use the admin-only tool.
- Verified that an administrator can list company members.
- Verified that notes are scoped to the authenticated user and organization.
- Ran `npm run typecheck` successfully.
- Ran `npm test` successfully: all 7 tests passed.

**SSO limitation:** The SSO plugin and administration page are integrated, but a real external OIDC or SAML identity provider was not configured and tested. The SSO provider flow should not be considered fully verified.

**Testing note:** The Vitest configuration uses a mock for the SSO plugin to avoid its dependency-resolution issue in the Cloudflare test environment. The production application uses the actual SSO plugin.

## References

- MCP Enterprise-Managed Authorization: https://modelcontextprotocol.io/extensions/auth/enterprise-managed-authorization
- IETF ID-JAG draft: https://datatracker.ietf.org/doc/html/draft-ietf-oauth-identity-assertion-authz-grant
- Better Auth MCP plugin: https://better-auth.com/docs/plugins/mcp
- Better Auth feature request: https://github.com/better-auth/better-auth/issues/10338

## Three-line reflection

**Learned:** I learned how OAuth authentication, MCP authorization, organization membership, and user-level access control work together.

**Hardest part:** Integrating authentication and SSO while maintaining tenant isolation and resolving test dependency issues. I addressed these issues through debugging, migrations, and targeted tests.

**Next to learn independently:** I want to learn how to configure a real OIDC/SAML identity provider and implement enterprise-managed authorization when supported.
