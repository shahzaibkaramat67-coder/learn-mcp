import postgres from "postgres";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const branches = [
  {
    name: "Shared",
    appUrl: process.env.DATABASE_URL,
    adminUrl: process.env.ADMIN_DATABASE_URL,
  },
  {
    name: "Enterprise",
    appUrl: process.env.ENTERPRISE_DATABASE_URL,
    adminUrl: process.env.ENTERPRISE_ADMIN_DATABASE_URL,
  },
];

const clients = [];

after(async () => {
  await Promise.all(clients.map((client) => client.end()));
});

function makeVector(index) {
  const values = Array(1024).fill(0);
  values[index] = 1;
  return `[${values.join(",")}]`;
}

async function runSemanticIsolationTest(branch) {
  assert.ok(branch.appUrl, `${branch.name}: application URL is required`);
  assert.ok(branch.adminUrl, `${branch.name}: administrator URL is required`);

  const app = postgres(branch.appUrl, {
    max: 1,
    prepare: false,
  });

  const admin = postgres(branch.adminUrl, {
    max: 1,
    prepare: false,
  });

  clients.push(app, admin);

  const orgA = `semantic-test-a-${randomUUID()}`;
  const orgB = `semantic-test-b-${randomUUID()}`;

  const categoryA = `category-${randomUUID()}`;
  const categoryB = `category-${randomUUID()}`;

  const productA = `product-${randomUUID()}`;
  const productB = `product-${randomUUID()}`;

  const documentA = `policy-${randomUUID()}`;
  const documentB = `policy-${randomUUID()}`;

  const vectorA = makeVector(0);
  const vectorB = makeVector(1);

  try {
    const role = await app`SELECT current_user AS role`;

    assert.equal(
      role[0].role,
      "learn_mcp_app",
      `${branch.name}: tests must use the restricted application role`,
    );

    // Create isolated fixtures using the administrator connection.
    await admin`
      INSERT INTO public.categories (org_id, category_id, category_name)
      VALUES
        (${orgA}, ${categoryA}, 'Semantic Test Category A'),
        (${orgB}, ${categoryB}, 'Semantic Test Category B')
    `;

    await admin`
      INSERT INTO public.products (
        org_id,
        product_id,
        category_id,
        product_name
      )
      VALUES
        (${orgA}, ${productA}, ${categoryA}, 'Semantic Test Product A'),
        (${orgB}, ${productB}, ${categoryB}, 'Semantic Test Product B')
    `;

    // Add policy documents through the controlled database function.
    const insertedA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT public.add_policy_document(
          ${orgA},
          ${documentA},
          'Tenant A Policy',
          ${tx.json([
            {
              line: 1,
              content: 'Tenant A confidential policy passage.',
              embedding: vectorA,
            },
          ])}
        ) AS inserted
      `;
    });

    assert.equal(Number(insertedA[0].inserted), 1);

    const insertedB = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgB}, true)`;

      return tx`
        SELECT public.add_policy_document(
          ${orgB},
          ${documentB},
          'Tenant B Policy',
          ${tx.json([
            {
              line: 1,
              content: 'Tenant B confidential policy passage.',
              embedding: vectorB,
            },
          ])}
        ) AS inserted
      `;
    });

    assert.equal(Number(insertedB[0].inserted), 1);

    // Save product embeddings through the controlled function.
    const updatedA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT public.update_product_embeddings(
          ${orgA},
          ${tx.json([
            {
              product_id: productA,
              description: 'Tenant A semantic product description.',
              embedding: vectorA,
            },
          ])}
        ) AS updated
      `;
    });

    assert.equal(Number(updatedA[0].updated), 1);

    const updatedB = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgB}, true)`;

      return tx`
        SELECT public.update_product_embeddings(
          ${orgB},
          ${tx.json([
            {
              product_id: productB,
              description: 'Tenant B semantic product description.',
              embedding: vectorB,
            },
          ])}
        ) AS updated
      `;
    });

    assert.equal(Number(updatedB[0].updated), 1);

    // Verify policy RLS and explicit tenant filtering.
    const policiesA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT document_id, title
        FROM public.policy_documents
        WHERE org_id = ${orgB}
      `;
    });

    assert.equal(policiesA.length, 0);

    const visiblePoliciesA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT org_id, document_id
        FROM public.policy_documents
      `;
    });

    assert.equal(visiblePoliciesA.length, 1);
    assert.equal(visiblePoliciesA[0].org_id, orgA);
    assert.equal(visiblePoliciesA[0].document_id, documentA);

    // Verify policy nearest-neighbor ranking for Tenant A.
    const policySearchA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT document_id, content
        FROM public.policy_passages
        WHERE org_id = ${orgA}
        ORDER BY embedding <=> ${vectorA}::public.vector(1024)
        LIMIT 5
      `;
    });

    assert.equal(policySearchA.length, 1);
    assert.equal(policySearchA[0].document_id, documentA);

    // Verify product RLS and explicit tenant filtering.
    const productsA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT product_id, org_id
        FROM public.products
        WHERE org_id = ${orgB}
      `;
    });

    assert.equal(productsA.length, 0);

    const visibleProductsA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT org_id, product_id, description
        FROM public.products
        WHERE description_embedding IS NOT NULL
      `;
    });

    assert.equal(visibleProductsA.length, 1);
    assert.equal(visibleProductsA[0].org_id, orgA);
    assert.equal(visibleProductsA[0].product_id, productA);

    // Verify product nearest-neighbor ranking for Tenant A.
    const productSearchA = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT product_id
        FROM public.products
        WHERE org_id = ${orgA}
          AND description_embedding IS NOT NULL
        ORDER BY description_embedding <=> ${vectorA}::public.vector(1024)
        LIMIT 5
      `;
    });

    assert.equal(productSearchA.length, 1);
    assert.equal(productSearchA[0].product_id, productA);

    // Verify both semantic tables return no rows without tenant context.
    const noContext = await app.begin(async (tx) => {
      const policies = await tx`
        SELECT org_id FROM public.policy_documents
      `;

      const passages = await tx`
        SELECT org_id FROM public.policy_passages
      `;

      const products = await tx`
        SELECT org_id FROM public.products
        WHERE description_embedding IS NOT NULL
      `;

      return { policies, passages, products };
    });

    assert.equal(noContext.policies.length, 0);
    assert.equal(noContext.passages.length, 0);
    assert.equal(noContext.products.length, 0);

    // Verify the policy function rejects a mismatched tenant context.
    await assert.rejects(
      app.begin(async (tx) => {
        await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

        return tx`
          SELECT public.add_policy_document(
            ${orgB},
            ${`unauthorized-${randomUUID()}`},
            'Unauthorized policy',
            ${tx.json([
              {
                line: 1,
                content: 'This must not be inserted.',
                embedding: vectorA,
              },
            ])}
          )
        `;
      }),
      /tenant context mismatch/i,
    );

    // Verify the product function rejects cross-tenant product updates.
    await assert.rejects(
      app.begin(async (tx) => {
        await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

        return tx`
          SELECT public.update_product_embeddings(
            ${orgA},
            ${tx.json([
              {
                product_id: productB,
                description: 'Unauthorized product update.',
                embedding: vectorA,
              },
            ])}
          )
        `;
      }),
      /do not belong to the requested organization/i,
    );

    // Verify the rejected operation did not change Tenant B's product.
    const unchangedB = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgB}, true)`;

      return tx`
        SELECT description
        FROM public.products
        WHERE org_id = ${orgB}
          AND product_id = ${productB}
      `;
    });

    assert.equal(unchangedB.length, 1);
    assert.equal(
      unchangedB[0].description,
      'Tenant B semantic product description.',
    );

    // Verify failed policy replacement rolls back the previous document.
    await assert.rejects(
      app.begin(async (tx) => {
        await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

        return tx`
          SELECT public.add_policy_document(
            ${orgA},
            ${documentA},
            'Invalid replacement',
            ${tx.json([
              {
                line: 1,
                content: 'This replacement must fail.',
                embedding: 'not-a-valid-vector',
              },
            ])}
          )
        `;
      }),
    );

    const preservedPolicy = await app.begin(async (tx) => {
      await tx`SELECT set_config('app.current_org_id', ${orgA}, true)`;

      return tx`
        SELECT document.title, passage.content
        FROM public.policy_documents AS document
        JOIN public.policy_passages AS passage
          ON passage.org_id = document.org_id
          AND passage.document_id = document.document_id
        WHERE document.org_id = ${orgA}
          AND document.document_id = ${documentA}
      `;
    });

    assert.equal(preservedPolicy.length, 1);
    assert.equal(preservedPolicy[0].title, 'Tenant A Policy');
    assert.equal(
      preservedPolicy[0].content,
      'Tenant A confidential policy passage.',
    );

    console.log(`${branch.name}: semantic isolation checks passed.`);
  } finally {
    // Delete only this test's uniquely generated fixtures.
    await admin.begin(async (tx) => {
      await tx`
        DELETE FROM public.policy_documents
        WHERE org_id IN (${orgA}, ${orgB})
      `;

      await tx`
        DELETE FROM public.products
        WHERE org_id IN (${orgA}, ${orgB})
      `;

      await tx`
        DELETE FROM public.categories
        WHERE org_id IN (${orgA}, ${orgB})
      `;
    });
  }
}

for (const branch of branches) {
  test(`${branch.name} semantic search enforces tenant isolation`, async () => {
    await runSemanticIsolationTest(branch);
  });
}
