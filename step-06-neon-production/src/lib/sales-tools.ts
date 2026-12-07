
import postgres from "postgres";
import { z } from "zod";

type SalesToolIdentity = {
  orgId: string;
};

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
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

export function registerSalesTools(
  server: any,
  databaseUrl: string,
  identity: SalesToolIdentity,
) {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  // TOOL 1: Describe the sales database schema.
  server.registerTool(
    "describe_schema",
    {
      title: "Describe Sales Database Schema",
      description:
        "Describe the sales database tables, columns, data types, primary keys, and foreign keys. Only inspect the authenticated company's database schema.",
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
        const { tables, columns, constraints } =
          await withTenantTransaction(
            sql,
            identity.orgId,
            async (tx) => {
              const tables = await tx.unsafe(
                `SELECT table_schema, table_name
                 FROM information_schema.tables
                 WHERE table_type = 'BASE TABLE'
                   AND (
                     (table_schema = 'staging' AND table_name IN (
                       'flat_sales',
                       'sales_1nf',
                       'customers_2nf',
                       'orders_2nf',
                       'order_items_2nf'
                     ))
                     OR
                     (table_schema = 'public' AND table_name IN (
                       'customers',
                       'categories',
                       'products',
                       'orders',
                       'order_items'
                     ))
                   )
                 ORDER BY table_schema, table_name`,
              );

              const columns = await tx.unsafe(
                `SELECT
                   table_schema,
                   table_name,
                   column_name,
                   data_type,
                   is_nullable,
                   ordinal_position
                 FROM information_schema.columns
                 WHERE
                   (table_schema = 'staging' AND table_name IN (
                     'flat_sales',
                     'sales_1nf',
                     'customers_2nf',
                     'orders_2nf',
                     'order_items_2nf'
                   ))
                   OR
                   (table_schema = 'public' AND table_name IN (
                     'customers',
                     'categories',
                     'products',
                     'orders',
                     'order_items'
                   ))
                 ORDER BY table_schema, table_name, ordinal_position`,
              );

              const constraints = await tx.unsafe(
                `SELECT
                   tc.table_schema,
                   tc.table_name,
                   tc.constraint_type,
                   tc.constraint_name,
                   kcu.column_name,
                   ccu.table_schema AS foreign_table_schema,
                   ccu.table_name AS foreign_table_name,
                   ccu.column_name AS foreign_column_name
                 FROM information_schema.table_constraints AS tc
                 LEFT JOIN information_schema.key_column_usage AS kcu
                   ON tc.constraint_name = kcu.constraint_name
                   AND tc.table_schema = kcu.table_schema
                   AND tc.table_name = kcu.table_name
                 LEFT JOIN information_schema.constraint_column_usage AS ccu
                   ON tc.constraint_name = ccu.constraint_name
                   AND tc.table_schema = ccu.table_schema
                 WHERE tc.constraint_type IN (
                   'PRIMARY KEY',
                   'FOREIGN KEY',
                   'UNIQUE'
                 )
                   AND (
                     (tc.table_schema = 'staging' AND tc.table_name IN (
                       'flat_sales',
                       'sales_1nf',
                       'customers_2nf',
                       'orders_2nf',
                       'order_items_2nf'
                     ))
                     OR
                     (tc.table_schema = 'public' AND tc.table_name IN (
                       'customers',
                       'categories',
                       'products',
                       'orders',
                       'order_items'
                     ))
                   )
                 ORDER BY tc.table_schema, tc.table_name, tc.constraint_name,
                          kcu.ordinal_position`,
              );

              return { tables, columns, constraints };
            },
          );

        const output = {
          companyId: identity.orgId,
          tables,
          columns,
          constraints,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(output, null, 2),
            },
          ],
          structuredContent: output,
        };
      } catch (error) {
        console.error("Schema inspection failed:", error);
        return toolError("Unable to describe the sales database schema.");
      }
    },
  );

  // TOOL 2: Answer predefined business questions.
  const businessQuestionSchema = z.enum([
    "monthly_revenue",
    "top_products",
    "best_customers",
    "total_revenue",
    "total_orders",
    "average_order_value",
    "top_categories",
    "monthly_order_count",
    "top_cities",
    "recent_orders",
  ]);

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer Business Question",
      description:
        "Answer one predefined business question using the authenticated company's normalized sales data. Never accepts SQL.",
      inputSchema: z.object({
        question: businessQuestionSchema.describe(
          "Choose one predefined business question.",
        ),
        limit: z.number().int().min(1).max(20).default(5).describe(
          "Maximum number of rows for ranked or recent results.",
        ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({
      question,
      limit,
    }: {
      question:
        | "monthly_revenue"
        | "top_products"
        | "best_customers"
        | "total_revenue"
        | "total_orders"
        | "average_order_value"
        | "top_categories"
        | "monthly_order_count"
        | "top_cities"
        | "recent_orders";
      limit: number;
    }) => {
      try {
        let query: string;
        let parameters: (string | number)[];

        switch (question) {
          case "monthly_revenue":
            query = `
              SELECT
                TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM')
                  AS month,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS revenue
              FROM orders AS o
              JOIN order_items AS oi
                ON oi.org_id = o.org_id
               AND oi.order_id = o.order_id
              WHERE o.org_id = $1
              GROUP BY DATE_TRUNC('month', o.order_date)
              ORDER BY DATE_TRUNC('month', o.order_date)
            `;
            parameters = [identity.orgId];
            break;

          case "top_products":
            query = `
              SELECT
                p.product_name,
                SUM(oi.quantity)::INTEGER AS units_sold,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS revenue
              FROM order_items AS oi
              JOIN products AS p
                ON p.org_id = oi.org_id
               AND p.product_id = oi.product_id
              WHERE oi.org_id = $1
              GROUP BY p.product_id, p.product_name
              ORDER BY revenue DESC
              LIMIT $2
            `;
            parameters = [identity.orgId, limit];
            break;

          case "best_customers":
            query = `
              SELECT
                c.customer_id,
                c.customer_name,
                COUNT(DISTINCT o.order_id)::INTEGER AS order_count,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS total_spent
              FROM customers AS c
              JOIN orders AS o
                ON o.org_id = c.org_id
               AND o.customer_id = c.customer_id
              JOIN order_items AS oi
                ON oi.org_id = o.org_id
               AND oi.order_id = o.order_id
              WHERE c.org_id = $1
              GROUP BY c.customer_id, c.customer_name
              ORDER BY total_spent DESC
              LIMIT $2
            `;
            parameters = [identity.orgId, limit];
            break;

          case "total_revenue":
            query = `
              SELECT
                COALESCE(
                  SUM(oi.quantity * oi.unit_price),
                  0
                )::NUMERIC(12, 2) AS total_revenue
              FROM order_items AS oi
              WHERE oi.org_id = $1
            `;
            parameters = [identity.orgId];
            break;

          case "total_orders":
            query = `
              SELECT COUNT(*)::INTEGER AS total_orders
              FROM orders
              WHERE org_id = $1
            `;
            parameters = [identity.orgId];
            break;

          case "average_order_value":
            query = `
              SELECT
                COALESCE(AVG(order_totals.order_total), 0)
                  ::NUMERIC(12, 2) AS average_order_value
              FROM (
                SELECT
                  o.order_id,
                  SUM(oi.quantity * oi.unit_price) AS order_total
                FROM orders AS o
                JOIN order_items AS oi
                  ON oi.org_id = o.org_id
                 AND oi.order_id = o.order_id
                WHERE o.org_id = $1
                GROUP BY o.order_id
              ) AS order_totals
            `;
            parameters = [identity.orgId];
            break;

          case "top_categories":
            query = `
              SELECT
                c.category_name,
                SUM(oi.quantity)::INTEGER AS units_sold,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS revenue
              FROM order_items AS oi
              JOIN products AS p
                ON p.org_id = oi.org_id
               AND p.product_id = oi.product_id
              JOIN categories AS c
                ON c.org_id = p.org_id
               AND c.category_id = p.category_id
              WHERE oi.org_id = $1
              GROUP BY c.category_id, c.category_name
              ORDER BY revenue DESC
              LIMIT $2
            `;
            parameters = [identity.orgId, limit];
            break;

          case "monthly_order_count":
            query = `
              SELECT
                TO_CHAR(DATE_TRUNC('month', order_date), 'YYYY-MM')
                  AS month,
                COUNT(*)::INTEGER AS order_count
              FROM orders
              WHERE org_id = $1
              GROUP BY DATE_TRUNC('month', order_date)
              ORDER BY DATE_TRUNC('month', order_date)
            `;
            parameters = [identity.orgId];
            break;

          case "top_cities":
            query = `
              SELECT
                c.customer_city,
                COUNT(DISTINCT o.order_id)::INTEGER AS order_count,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS revenue
              FROM customers AS c
              JOIN orders AS o
                ON o.org_id = c.org_id
               AND o.customer_id = c.customer_id
              JOIN order_items AS oi
                ON oi.org_id = o.org_id
               AND oi.order_id = o.order_id
              WHERE c.org_id = $1
              GROUP BY c.customer_city
              ORDER BY revenue DESC
              LIMIT $2
            `;
            parameters = [identity.orgId, limit];
            break;

          case "recent_orders":
            query = `
              SELECT
                o.order_id,
                o.order_date,
                c.customer_name,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS order_total
              FROM orders AS o
              JOIN customers AS c
                ON c.org_id = o.org_id
               AND c.customer_id = o.customer_id
              JOIN order_items AS oi
                ON oi.org_id = o.org_id
               AND oi.order_id = o.order_id
              WHERE o.org_id = $1
              GROUP BY o.order_id, o.order_date, c.customer_name
              ORDER BY o.order_date DESC, o.order_id
              LIMIT $2
            `;
            parameters = [identity.orgId, limit];
            break;
        }

        const rows = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => tx.unsafe(query, parameters),
        );

        const output = {
          question,
          companyId: identity.orgId,
          rowCount: rows.length,
          results: rows,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(output, null, 2),
            },
          ],
          structuredContent: output,
        };
      } catch (error) {
        console.error("Business question failed:", error);
        return toolError(
          "Unable to answer this business question. Please try again later.",
        );
      }
    },
  );

  // TOOL 3: Compare the flat spreadsheet design with normalized tables.
  server.registerTool(
    "compare_designs",
    {
      title: "Compare Database Designs",
      description:
        "Compare a predefined business question between the original flat sales spreadsheet and normalized sales tables. Never accepts SQL.",
      inputSchema: z.object({
        question: z.enum([
          "total_revenue",
          "total_orders",
          "monthly_revenue",
        ]).describe("Choose a business question to compare."),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ question }: {
      question: "total_revenue" | "total_orders" | "monthly_revenue";
    }) => {
      try {
        let flatQuery = "";
        let normalizedQuery = "";

        switch (question) {
          case "total_revenue":
            flatQuery = `
              SELECT COALESCE(SUM(total_amount), 0)::NUMERIC(12, 2)
                AS total_revenue
              FROM staging.flat_sales
              WHERE org_id = $1
            `;
            normalizedQuery = `
              SELECT COALESCE(
                SUM(quantity * unit_price), 0
              )::NUMERIC(12, 2) AS total_revenue
              FROM order_items
              WHERE org_id = $1
            `;
            break;

          case "total_orders":
            flatQuery = `
              SELECT COUNT(DISTINCT order_id)::INTEGER AS total_orders
              FROM staging.flat_sales
              WHERE org_id = $1
            `;
            normalizedQuery = `
              SELECT COUNT(*)::INTEGER AS total_orders
              FROM orders
              WHERE org_id = $1
            `;
            break;

          case "monthly_revenue":
            flatQuery = `
              SELECT
                TO_CHAR(DATE_TRUNC('month', order_date), 'YYYY-MM')
                  AS month,
                SUM(total_amount)::NUMERIC(12, 2) AS revenue
              FROM staging.flat_sales
              WHERE org_id = $1
              GROUP BY DATE_TRUNC('month', order_date)
              ORDER BY DATE_TRUNC('month', order_date)
            `;
            normalizedQuery = `
              SELECT
                TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM')
                  AS month,
                SUM(oi.quantity * oi.unit_price)::NUMERIC(12, 2)
                  AS revenue
              FROM orders AS o
              JOIN order_items AS oi
                ON oi.org_id = o.org_id
               AND oi.order_id = o.order_id
              WHERE o.org_id = $1
              GROUP BY DATE_TRUNC('month', o.order_date)
              ORDER BY DATE_TRUNC('month', o.order_date)
            `;
            break;
        }

        const [flatResults, normalizedResults] =
          await withTenantTransaction(
            sql,
            identity.orgId,
            async (tx) => {
              const flatResults = await tx.unsafe(
                flatQuery,
                [identity.orgId],
              );

              const normalizedResults = await tx.unsafe(
                normalizedQuery,
                [identity.orgId],
              );

              return [flatResults, normalizedResults] as const;
            },
          );

        const differences = {
          flat: flatResults,
          normalized: normalizedResults,
          match:
            JSON.stringify(flatResults) ===
            JSON.stringify(normalizedResults),
        };

        const output = {
          question,
          companyId: identity.orgId,
          comparison: differences,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(output, null, 2),
            },
          ],
          structuredContent: output,
        };
      } catch (error) {
        console.error("Database design comparison failed:", error);
        return toolError("Unable to compare the database designs.");
      }
    },
  );
}
