
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  useApp,
  useHostStyles,
} from "@modelcontextprotocol/ext-apps/react";
import type { CallToolResult } from "@modelcontextprotocol/client";
import "./shared.css";

type Point = {
  month: string;
  revenue: string;
  orders: number;
};

type Payload = {
  months: number;
  currency: string;
  points: Point[];
};

function parseResult(result: CallToolResult): Payload {
  const text = result.content
    ?.filter((item) => item.type === "text")
    .map((item) => item.text)
    .find((value) => value.trim().startsWith("{"));

  if (!text) {
    throw new Error("The server returned an empty sales response.");
  }

  const value = JSON.parse(text) as Payload & {
    error?: string;
  };

  if (value.error) {
    throw new Error(value.error);
  }

  return value;
}

function SalesChart() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<"revenue" | "orders">(
    "revenue"
  );

  const {
    app,
    isConnected,
    error: connectionError,
  } = useApp({
    appInfo: {
      name: "Stockroom Sales Chart",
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
              : "Unable to read sales data."
          );
        }
      };
    },
  });

  // Apply host-provided theme, CSS variables, and fonts.
  useHostStyles(app, app?.getHostContext());

  const points = data?.points ?? [];

  const values = points.map((point) =>
    metric === "revenue"
      ? Number(point.revenue)
      : point.orders
  );

  const max = Math.max(1, ...values);

  const totalRevenue = points.reduce(
    (sum, point) => sum + Number(point.revenue),
    0
  );

  const totalOrders = points.reduce(
    (sum, point) => sum + point.orders,
    0
  );

  const currency = data?.currency ?? "USD";

  const revenueFormatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  });

  const formatter = new Intl.NumberFormat(
    undefined,
    metric === "revenue"
      ? {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }
      : {
        maximumFractionDigits: 0,
      }
  );

  const metricLabel =
    metric === "revenue" ? "Revenue" : "Orders";

  const chartWidth = 640;
  const chartHeight = 230;
  const left = 46;
  const bottom = 190;
  const usableWidth = 570;
  const usableHeight = 150;

  const barWidth = points.length
    ? Math.max(
      8,
      Math.min(38, usableWidth / points.length - 8)
    )
    : 24;

  return (
    <div className="panel">
      <div className="toolbar">
        <div>
          <h2>Monthly sales</h2>
          <div className="muted small">
            Revenue trend for your company
          </div>
        </div>

        <div
          role="group"
          aria-label="Select sales chart metric"
        >
          <button
            type="button"
            aria-pressed={metric === "revenue"}
            onClick={() => setMetric("revenue")}
          >
            Revenue
          </button>{" "}
          <button
            type="button"
            aria-pressed={metric === "orders"}
            onClick={() => setMetric("orders")}
          >
            Orders
          </button>
        </div>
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
        <>
          <div className="kpis">
            <div className="kpi">
              <span className="muted small">
                Revenue in period
              </span>
              <strong>
                {revenueFormatter.format(totalRevenue)}
              </strong>
            </div>

            <div className="kpi">
              <span className="muted small">
                Orders in returned months
              </span>
              <strong>{totalOrders.toLocaleString()}</strong>
            </div>
          </div>

          {points.length === 0 ? (
            <div className="empty" role="status">
              No sales recorded in this period.
            </div>
          ) : (
            <svg
              className="chart"
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              role="img"
              aria-label={`Monthly ${metricLabel.toLowerCase()} bar chart`}
            >
              <title>
                Monthly {metricLabel.toLowerCase()}
              </title>

              {[
                0,
                0.25,
                0.5,
                0.75,
                1,
              ].map((fraction) => {
                const y =
                  bottom - fraction * usableHeight;

                return (
                  <g key={fraction}>
                    <line
                      x1={left}
                      x2={chartWidth - 12}
                      y1={y}
                      y2={y}
                      stroke="var(--color-border-default, #d7dce2)"
                      strokeDasharray="3 4"
                    />

                    <text
                      x={left - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="var(--color-text-secondary, #667085)"
                      fontSize="11"
                    >
                      {formatter.format(max * fraction)}
                    </text>
                  </g>
                );
              })}

              {points.map((point, index) => {
                const value = values[index];

                const x =
                  left +
                  (index + 0.5) *
                  (usableWidth / points.length) -
                  barWidth / 2;

                const height =
                  (value / max) * usableHeight;

                return (
                  <g key={point.month}>
                    <rect
                      x={x}
                      y={bottom - height}
                      width={barWidth}
                      height={height}
                      rx="4"
                      fill="var(--color-accent, #2563eb)"
                      opacity=".86"
                    >
                      <title>
                        {`${point.month}: ${formatter.format(value)} ${metricLabel.toLowerCase()}`}
                      </title>
                    </rect>

                    <text
                      x={x + barWidth / 2}
                      y={bottom + 18}
                      textAnchor="middle"
                      fill="var(--color-text-secondary, #667085)"
                      fontSize="11"
                    >
                      {point.month.slice(2)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </>
      )}

      {!data && !error && isConnected && (
        <div className="empty" role="status">
          Waiting for the sales summary tool result…
        </div>
      )}

      <div className="muted small">
        Switch between monthly revenue and order count.
        Values come from this company's normalized orders.
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <SalesChart />
);
