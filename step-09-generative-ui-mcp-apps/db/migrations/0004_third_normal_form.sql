CREATE TABLE IF NOT EXISTS customers (
    org_id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT,
    customer_city TEXT NOT NULL,
    PRIMARY KEY (org_id, customer_id),
    UNIQUE (org_id, customer_email)
);

CREATE TABLE IF NOT EXISTS categories (
    org_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    category_name TEXT NOT NULL,
    PRIMARY KEY (org_id, category_id),
    UNIQUE (org_id, category_name)
);

CREATE TABLE IF NOT EXISTS products (
    org_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    PRIMARY KEY (org_id, product_id),
    UNIQUE (org_id, product_name),
    FOREIGN KEY (org_id, category_id)
        REFERENCES categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS orders (
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    order_date DATE NOT NULL,
    PRIMARY KEY (org_id, order_id),
    FOREIGN KEY (org_id, customer_id)
        REFERENCES customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS order_items (
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    line_number INTEGER NOT NULL,
    product_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (org_id, order_id, line_number),
    FOREIGN KEY (org_id, order_id)
        REFERENCES orders (org_id, order_id),
    FOREIGN KEY (org_id, product_id)
        REFERENCES products (org_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_orders_org_date
ON orders (org_id, order_date);

CREATE INDEX IF NOT EXISTS idx_order_items_org_product
ON order_items (org_id, product_id);