
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  useApp,
  useHostStyles,
} from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import "./shared.css";

type Order = {
  orderId: string;
  orderDate: string;
  customerName: string;
  itemCount: number;
  total: string;
};

type OrdersPayload = {
  orders: Order[];
  total: number;
  limit: number;
  offset: number;
};

function parseResult(result: CallToolResult): OrdersPayload {
  const text = result.content
    ?.filter((item) => item.type === "text")
    .map((item) => item.text)
    .find((value) => value.trim().startsWith("{"));

  if (!text) {
    throw new Error("The server returned an empty orders response.");
  }

  const value = JSON.parse(text) as OrdersPayload & {
    error?: string;
  };

  if (value.error) {
    throw new Error(value.error);
  }

  return value;
}

function money(value: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(Number(value));
}

function OrdersTable() {
  const [data, setData] = useState<OrdersPayload | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"date" | "total">("date");

  const {
    app,
    isConnected,
    error: connectionError,
  } = useApp({
    appInfo: {
      name: "Stockroom Orders Table",
      version: "1.0.0",
    },
    capabilities: {},
    onAppCreated: (app) => {
      app.ontoolresult = (result) => {
        try {
          setData(parseResult(result));
          setError("");
        } catch (e) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to read orders."
          );
        }
      };
    },
  });

  useHostStyles(app, app?.getHostContext());

  // Apply host-provided theme, CSS variables, and fonts.
  // Also responds to host context changes.
  useHostStyles(app, app?.getHostContext());

  const visibleOrders = (data?.orders ?? [])
    .filter((order) =>
      `${order.orderId} ${order.customerName}`
        .toLowerCase()
        .includes(query.toLowerCase())
    )
    .sort((a, b) =>
      sortBy === "total"
        ? Number(b.total) - Number(a.total)
        : `${b.orderDate}-${b.orderId}`.localeCompare(
          `${a.orderDate}-${a.orderId}`
        )
    );

  return (
    <div className="panel">
      <div className="toolbar">
        <div>
          <h2>Recent orders</h2>
          <div className="muted small">
            Orders belonging to your signed-in company
          </div>
        </div>

        <span className="pill">
          {data ? `${data.total} total` : "Live data"}
        </span>
      </div>

      {connectionError && (
        <div className="error" role="alert">
          Widget connection failed: {connectionError.message}
        </div>
      )}

      {!isConnected && !connectionError && (
        <div className="empty" role="status">
          Connecting to Stockroom…
        </div>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {data && (
        <div className="form-grid">
          <label>
            Search orders
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Order ID or customer"
              aria-label="Search orders by order ID or customer"
            />
          </label>

          <label>
            Sort by
            <select
              value={sortBy}
              onChange={(event) =>
                setSortBy(event.target.value as "date" | "total")
              }
            >
              <option value="date">Newest first</option>
              <option value="total">Highest total</option>
            </select>
          </label>
        </div>
      )}

      {data && visibleOrders.length === 0 && (
        <div className="empty" role="status">
          No matching orders found.
        </div>
      )}

      {data && visibleOrders.length > 0 && (
        <div className="table-wrap">
          <table>
            <caption className="muted small">
              Company orders
            </caption>

            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Date</th>
                <th scope="col">Customer</th>
                <th scope="col" className="numeric">
                  Items
                </th>
                <th scope="col" className="numeric">
                  Total
                </th>
              </tr>
            </thead>

            <tbody>
              {visibleOrders.map((order) => (
                <tr key={order.orderId}>
                  <td>{order.orderId}</td>
                  <td>{order.orderDate}</td>
                  <td>{order.customerName}</td>
                  <td className="numeric">{order.itemCount}</td>
                  <td className="numeric">
                    {money(order.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!data && !error && isConnected && (
        <div className="empty" role="status">
          Waiting for the orders tool result…
        </div>
      )}

      <div className="muted small">
        Search and sort the returned company orders. The server
        returns at most 100 records per request.
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <OrdersTable />
);
