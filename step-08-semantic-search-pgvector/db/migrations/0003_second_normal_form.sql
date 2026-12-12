CREATE TABLE IF NOT EXISTS staging.customers_2nf (
    org_id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT,
    customer_city TEXT NOT NULL,
    PRIMARY KEY (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS staging.orders_2nf (
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    order_date DATE NOT NULL,
    PRIMARY KEY (org_id, order_id),
    FOREIGN KEY (org_id, customer_id)
        REFERENCES staging.customers_2nf (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS staging.order_items_2nf (
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    line_number INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    product_category TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
    PRIMARY KEY (org_id, order_id, line_number),
    FOREIGN KEY (org_id, order_id)
        REFERENCES staging.orders_2nf (org_id, order_id)
);