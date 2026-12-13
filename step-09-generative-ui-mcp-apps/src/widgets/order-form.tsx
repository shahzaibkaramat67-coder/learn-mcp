
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  useApp,
  useHostStyles,
} from "@modelcontextprotocol/ext-apps/react";
import type { App } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/client";
import "./shared.css";

type Customer = {
  customerId: string;
  customerName: string;
  city: string;
};

type Product = {
  productId: string;
  productName: string;
  category: string;
  suggestedUnitPrice: string;
};

type FormPayload = {
  mode: "form";
  customers: Customer[];
  products: Product[];
  currency: string;
};

type CreatedPayload = {
  mode: "created";
  orderId: string;
  orderDate: string;
  total: string;
  currency: string;
  alreadyCreated: boolean;
};

type Line = {
  productId: string;
  quantity: number;
};

function parseResult(
  result: CallToolResult
): FormPayload | CreatedPayload {
  const text = result.content
    ?.filter((item) => item.type === "text")
    .map((item) => item.text)
    .find((value) => value.trim().startsWith("{"));

  if (!text) {
    throw new Error("The server returned an empty order response.");
  }

  const value = JSON.parse(text) as
    | FormPayload
    | CreatedPayload
    | { error?: string };

  if ("error" in value && value.error) {
    throw new Error(value.error);
  }

  return value as FormPayload | CreatedPayload;
}

function newKey() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `order-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function OrderForm() {
  const [app, setApp] = useState<App | null>(null);
  const [form, setForm] = useState<FormPayload | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [lines, setLines] = useState<Line[]>([
    { productId: "", quantity: 1 },
  ]);
  const [key, setKey] = useState(newKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedPayload | null>(
    null
  );

  const {
    isConnected,
    error: connectionError,
  } = useApp({
    appInfo: {
      name: "Stockroom Order Form",
      version: "1.0.0",
    },
    capabilities: {},
    onAppCreated: (instance) => {
      setApp(instance);

      instance.ontoolresult = (result) => {
        try {
          const payload = parseResult(result);

          if (payload.mode === "form") {
            setForm(payload);
            setCreated(null);
            setCustomerId(
              payload.customers[0]?.customerId ?? ""
            );
            setLines([
              {
                productId:
                  payload.products[0]?.productId ?? "",
                quantity: 1,
              },
            ]);
            setError("");
          } else {
            setCreated(payload);
            setError("");
            setBusy(false);
          }
        } catch (e) {
          setError(
            e instanceof Error
              ? e.message
              : "Unable to process the server response."
          );
          setBusy(false);
        }
      };
    },
  });

  useHostStyles(app, app?.getHostContext());

  // Apply host-provided theme, CSS variables, and fonts.
  useHostStyles(app, app?.getHostContext());

  const addLine = () => {
    setLines((current) => [
      ...current,
      {
        productId: form?.products[0]?.productId ?? "",
        quantity: 1,
      },
    ]);
  };

  const updateLine = (
    index: number,
    patch: Partial<Line>
  ) => {
    setLines((current) =>
      current.map((line, i) =>
        i === index ? { ...line, ...patch } : line
      )
    );
  };

  const submit = async () => {
    if (
      !app ||
      !customerId ||
      lines.length === 0 ||
      lines.some(
        (line) =>
          !line.productId ||
          !Number.isInteger(line.quantity) ||
          line.quantity < 1 ||
          line.quantity > 1000
      )
    ) {
      setError(
        "Choose a customer and valid product quantities before submitting."
      );
      return;
    }

    setBusy(true);
    setError("");

    try {
      const response = await app.callServerTool({
        name: "create_order",
        arguments: {
          customerId,
          items: lines,
          idempotencyKey: key,
        },
      });

      const payload = parseResult(
        response as CallToolResult
      );

      if (payload.mode === "created") {
        setCreated(payload);
        setKey(newKey());
      } else {
        throw new Error(
          "The server did not confirm the order."
        );
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Order submission failed."
      );
    } finally {
      setBusy(false);
    }
  };

  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: form?.currency ?? created?.currency ?? "USD",
  });

  return (
    <div className="panel">
      <div className="toolbar">
        <div>
          <h2>New sales order</h2>
          <div className="muted small">
            Create an order for your signed-in company
          </div>
        </div>
        <span className="pill">Secure submission</span>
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

      {created && (
        <div className="kpi" role="status">
          <span className="muted small">
            Order submitted
          </span>

          <strong>{created.orderId}</strong>

          <span className="muted small">
            {created.orderDate} ·{" "}
            {formatter.format(Number(created.total))}
            {created.alreadyCreated
              ? " · duplicate retry safely recognized"
              : ""}
          </span>

          <button
            type="button"
            className="primary"
            onClick={() => {
              setCreated(null);
              setError("");
              setKey(newKey());
            }}
          >
            Create another order
          </button>
        </div>
      )}

      {!created && form && (
        <>
          <label>
            Customer
            <select
              value={customerId}
              onChange={(event) =>
                setCustomerId(event.target.value)
              }
              required
              aria-label="Select customer"
            >
              <option value="">Select a customer</option>
              {form.customers.map((customer) => (
                <option
                  key={customer.customerId}
                  value={customer.customerId}
                >
                  {customer.customerName} · {customer.city}
                </option>
              ))}
            </select>
          </label>

          <div className="toolbar">
            <strong>Order items</strong>
            <button
              type="button"
              onClick={addLine}
              disabled={lines.length >= 20 || busy}
            >
              Add item
            </button>
          </div>

          {lines.map((line, index) => (
            <div className="item-row" key={index}>
              <label>
                Product
                <select
                  value={line.productId}
                  onChange={(event) =>
                    updateLine(index, {
                      productId: event.target.value,
                    })
                  }
                  required
                  aria-label={`Product for item ${index + 1}`}
                >
                  <option value="">Select a product</option>
                  {form.products.map((product) => (
                    <option
                      key={product.productId}
                      value={product.productId}
                    >
                      {product.productName} ·{" "}
                      {product.category} ·{" "}
                      {formatter.format(
                        Number(product.suggestedUnitPrice)
                      )}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Quantity
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="1"
                  value={line.quantity}
                  onChange={(event) =>
                    updateLine(index, {
                      quantity: Number(event.target.value),
                    })
                  }
                  required
                  aria-label={`Quantity for item ${index + 1}`}
                />
              </label>

              <button
                type="button"
                aria-label={`Remove item ${index + 1}`}
                onClick={() =>
                  setLines((current) =>
                    current.filter((_, i) => i !== index)
                  )
                }
                disabled={lines.length === 1 || busy}
              >
                Remove
              </button>
            </div>
          ))}

          {form.customers.length === 0 && (
            <div className="error" role="alert">
              No customers are available for this company.
            </div>
          )}

          {form.products.length === 0 && (
            <div className="error" role="alert">
              No products are available for this company.
            </div>
          )}

          <button
            type="button"
            className="primary"
            onClick={submit}
            disabled={
              busy ||
              !app ||
              form.customers.length === 0 ||
              form.products.length === 0
            }
          >
            {busy ? "Submitting…" : "Submit order"}
          </button>
        </>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {!form && !created && !error && isConnected && (
        <div className="empty" role="status">
          Waiting for the order form tool result…
        </div>
      )}

      <div className="muted small">
        Prices are assigned by the server from the latest
        recorded sale price. The form cannot choose another
        company's customer or products.
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <OrderForm />
);
