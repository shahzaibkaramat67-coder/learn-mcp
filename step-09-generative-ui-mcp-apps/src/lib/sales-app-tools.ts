import postgres from "postgres";
import { z } from "zod";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import type { TenantContext } from "./tenant-context";

type AssetFetcher = Fetcher;

const ORDERS_UI = "ui://stockroom/orders-table.html";
const SALES_UI = "ui://stockroom/sales-chart.html";
const ORDER_FORM_UI = "ui://stockroom/order-form.html";
const MAX_RESULT_CHARS = 130_000;

function result(data: Record<string, unknown>, summary: string) {
  const json = JSON.stringify(data);
  if (json.length > MAX_RESULT_CHARS) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify({ error: "Result too large", message: "Narrow the date range or reduce the page size." }) }],
      isError: true,
    };
  }
  return {
    content: [
      { type: "text" as const, text: summary },
      { type: "text" as const, text: json },
    ],
    structuredContent: data,
    _meta: { "stockroom/summary": summary },
  };
}

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  };
}

async function withTenant<T>(
  sql: ReturnType<typeof postgres>,
  orgId: string,
  callback: (tx: any) => Promise<T>,
): Promise<T> {
  if (!orgId || orgId.trim() === "" || orgId === "demo-org") {
    throw new Error("A verified company organization is required.");
  }
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.current_org_id', ${orgId}, true)`;
    return callback(tx);
  });
}

async function readWidgetAsset(
  assets: AssetFetcher,
  applicationUrl: string,
  path: string,
): Promise<string> {
  const url = new URL(path, applicationUrl);
  const response = await assets.fetch(new Request(url.toString()));
  if (!response.ok) {
    throw new Error(`Widget asset unavailable: ${path} (${response.status})`);
  }
  return response.text();
}

function registerWidgetResource(
  server: any,
  assets: AssetFetcher,
  applicationUrl: string,
  name: string,
  uri: string,
  path: string,
) {
  registerAppResource(
    server,
    name,
    uri,
    { mimeType: RESOURCE_MIME_TYPE },
    async () => {
      const html = await readWidgetAsset(assets, applicationUrl, path);
      return {
        contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
      };
    },
  );
}

export function registerSalesAppTools(
  server: any,
  databaseUrl: string,
  identity: TenantContext,
  assets: AssetFetcher,
  applicationUrl: string,
) {
  const sql = postgres(databaseUrl, { max: 1, prepare: false });

  registerWidgetResource(server, assets, applicationUrl, "Stockroom Orders Table", ORDERS_UI, "/widgets/orders-table.html");
  registerWidgetResource(server, assets, applicationUrl, "Stockroom Sales Chart", SALES_UI, "/widgets/sales-chart.html");
  registerWidgetResource(server, assets, applicationUrl, "Stockroom Order Form", ORDER_FORM_UI, "/widgets/order-form.html");

  registerAppTool(
    server,
    "list_orders",
    {
      title: "Show Orders Table",
      description: "Show a readable, interactive table of recent orders for the authenticated company. Use this when the user asks to list, browse, inspect, or find recent orders. The result contains only the signed-in company's orders.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(25).describe("Number of recent orders to show (1-100)."),
        offset: z.number().int().min(0).max(10000).default(0).describe("Pagination offset."),
      }),
      annotations: { title: "Orders", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: ORDERS_UI } },
    },
    async ({ limit, offset }: { limit: number; offset: number }) => {
      try {
        const data = await withTenant(sql, identity.orgId, async (tx) => {
          const countRows = await tx`
            SELECT COUNT(*)::integer AS total
            FROM public.orders
            WHERE org_id = ${identity.orgId}
          `;
          const rows = await tx`
            SELECT
              o.order_id AS "orderId",
              o.order_date::text AS "orderDate",
              c.customer_name AS "customerName",
              COUNT(oi.line_number)::integer AS "itemCount",
              COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(12,2)::text AS total
            FROM public.orders AS o
            JOIN public.customers AS c
              ON c.org_id = o.org_id AND c.customer_id = o.customer_id
            LEFT JOIN public.order_items AS oi
              ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            WHERE o.org_id = ${identity.orgId}
            GROUP BY o.org_id, o.order_id, o.order_date, c.customer_name
            ORDER BY o.order_date DESC, o.order_id DESC
            LIMIT ${limit} OFFSET ${offset}
          `;
          return { orders: rows, total: countRows[0]?.total ?? 0, limit, offset };
        });
        return result(data, `Showing ${data.orders.length} of ${data.total} company orders.`);
      } catch (error) {
        console.error("list_orders failed:", error);
        return toolError("Unable to load company orders. Please try again.");
      }
    },
  );

  registerAppTool(
    server,
    "get_sales_summary",
    {
      title: "Show Sales Chart",
      description: "Show an interactive monthly sales revenue chart for the authenticated company. Use this when the user asks about sales trends, revenue over time, monthly performance, or a sales chart. The result contains only the signed-in company's sales.",
      inputSchema: z.object({
        months: z.number().int().min(1).max(36).default(12).describe("Number of recent months to include (1-36)."),
      }),
      annotations: { title: "Sales Chart", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SALES_UI } },
    },
    async ({ months }: { months: number }) => {
      try {
        const data = await withTenant(sql, identity.orgId, async (tx) => {
          const rows = await tx`
            SELECT
              TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month,
              COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(14,2)::text AS revenue,
              COUNT(DISTINCT o.order_id)::integer AS orders
            FROM public.orders AS o
            JOIN public.order_items AS oi
              ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            WHERE o.org_id = ${identity.orgId}
              AND o.order_date >= CURRENT_DATE - (${months} * INTERVAL '1 month')
            GROUP BY DATE_TRUNC('month', o.order_date)
            ORDER BY DATE_TRUNC('month', o.order_date)
          `;
          return { months, currency: "USD", points: rows };
        });
        const totalRevenue = data.points.reduce((sum: number, point: { revenue: string }) => sum + Number(point.revenue), 0);
        return result(data, `Sales chart covers ${data.points.length} months; total revenue in the displayed period is ${totalRevenue.toFixed(2)} USD.`);
      } catch (error) {
        console.error("get_sales_summary failed:", error);
        return toolError("Unable to load the company's sales summary. Please try again.");
      }
    },
  );

  const createOrderInput = z.object({
    customerId: z.string().min(1).optional().describe("Customer ID selected in the order form."),
    items: z.array(z.object({
      productId: z.string().min(1),
      quantity: z.number().int().min(1).max(1000),
    })).min(1).max(20).optional().describe("One to twenty order lines."),
    idempotencyKey: z.string().min(8).max(128).optional().describe("Unique retry key generated by the widget."),
  });

  registerAppTool(
    server,
    "create_order",
    {
      title: "Open Order Entry Form",
      description: "Open the interactive order-entry form for the authenticated company. When called without arguments, it loads that company's customers and products into the form. The widget then calls this same tool with customerId, items, and an idempotencyKey to submit the order. Use this when the user asks to create, enter, or place a new sales order. Never invent customer or product IDs.",
      inputSchema: createOrderInput,
      annotations: { title: "Create Order", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: ORDER_FORM_UI } },
    },
    async (input: { customerId?: string; items?: { productId: string; quantity: number }[]; idempotencyKey?: string }) => {
      try {
        const isFormRequest = !input.customerId && !input.items && !input.idempotencyKey;
        if (isFormRequest) {
          const options = await withTenant(sql, identity.orgId, async (tx) => {
            const customers = await tx`
              SELECT customer_id AS "customerId", customer_name AS "customerName", customer_city AS city
              FROM public.customers
              WHERE org_id = ${identity.orgId}
              ORDER BY customer_name
              LIMIT 250
            `;
            const products = await tx`
              SELECT
                p.product_id AS "productId",
                p.product_name AS "productName",
                c.category_name AS category,
                COALESCE((
                  SELECT oi.unit_price
                  FROM public.order_items AS oi
                  JOIN public.orders AS o
                    ON o.org_id = oi.org_id AND o.order_id = oi.order_id
                  WHERE oi.org_id = p.org_id AND oi.product_id = p.product_id
                  ORDER BY o.order_date DESC, o.order_id DESC, oi.line_number DESC
                  LIMIT 1
                ), 0)::numeric(12,2)::text AS "suggestedUnitPrice"
              FROM public.products AS p
              JOIN public.categories AS c
                ON c.org_id = p.org_id AND c.category_id = p.category_id
              WHERE p.org_id = ${identity.orgId}
                AND EXISTS (SELECT 1 FROM public.order_items AS priced WHERE priced.org_id = p.org_id AND priced.product_id = p.product_id)
              ORDER BY p.product_name
              LIMIT 250
            `;
            return { mode: "form", customers, products, currency: "USD" };
          });
          return result(options, `Order form ready with ${options.customers.length} customers and ${options.products.length} products.`);
        }

        if (!input.customerId || !input.items || !input.idempotencyKey) {
          return toolError("Order submission requires a customer, at least one item, and an idempotency key.");
        }

        const itemsJson = JSON.stringify(input.items.map((item) => ({ productId: item.productId, quantity: item.quantity })));
        const created = await withTenant(sql, identity.orgId, async (tx) => {
          const rows = await tx`
            SELECT public.create_company_order(
              ${identity.orgId},
              ${input.customerId},
              ${itemsJson}::jsonb,
              ${input.idempotencyKey}
            ) AS order_result
          `;
          return rows[0]?.order_result;
        });
        if (!created || typeof created !== "object") {
          return toolError("The order could not be created. Please check the form and try again.");
        }
        return result(created as Record<string, unknown>, `Order ${String((created as { orderId?: string }).orderId ?? "")} was submitted successfully.`);
      } catch (error) {
        console.error("create_order failed:", error);
        return toolError("Unable to create the order. Verify the selected customer and products, then try again.");
      }
    },
  );
}
