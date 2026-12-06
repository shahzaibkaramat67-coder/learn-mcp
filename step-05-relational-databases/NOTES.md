# Step 05 — Relational Databases and Normal Forms

**Live MCP URL:** https://learn-mcp-step-05.shahzaibkaramat67.workers.dev/mcp

## 1. Database architecture

This step uses Neon PostgreSQL as the business database and Cloudflare D1 for authentication.

The database stores sales information for each company using `org_id` to keep tenant data separate. The MCP server provides read-only tools with fixed SQL queries instead of allowing the model to execute arbitrary SQL.

## 2. Normalization walkthrough

### Original flat table

Migration `0001_create_staging.sql` creates `staging.flat_sales`.

The table stores order, customer and product information together. Customer details are repeated across orders, and multiple product names, categories, quantities and prices can be stored as comma-separated values in a single cell.

This causes update, insertion and deletion anomalies.

For example, customer `CUST-001`, Ali Khan, appears with Lahore and Islamabad as different cities in the sample data.

### First Normal Form (1NF)

**Rule:** Each cell must contain one atomic value. There should be no repeating groups or multiple values in one cell.

Migration `0002_first_normal_form.sql` creates `staging.sales_1nf`.

Migration `0006_populate_1nf.sql` splits the comma-separated product names, categories, quantities and prices into separate rows.

Each row now represents one order line, with one product, quantity and unit price.

### Second Normal Form (2NF)

**Rule:** Every non-key attribute must depend on the whole primary key, not just part of a composite key.

Migration `0003_second_normal_form.sql` creates:

- `staging.customers_2nf`
- `staging.orders_2nf`
- `staging.order_items_2nf`

Migration `0007_populate_2nf.sql` separates customer information from orders and order items.

Each customer is stored once, each order references its customer, and order items belong to their respective orders.

When customer records conflict, the migration selects the earliest recorded details.

### Third Normal Form (3NF)

**Rule:** Non-key attributes must depend on the key, the whole key, and nothing but the key. Non-key attributes should not depend on other non-key attributes.

Migration `0004_third_normal_form.sql` creates the final tables:

- `customers`
- `categories`
- `products`
- `orders`
- `order_items`

Migration `0008_populate_3nf.sql` transfers the data into these tables.

Product categories are stored separately from products, and orders reference customers. Order items reference both orders and products.

The tables use company-scoped composite primary and foreign keys involving `org_id`, preventing relationships across different companies.

**Price stored on purpose:** `unit_price` remains in `order_items` because it represents the price charged at the time of purchase. It must not change when a product's current catalog price changes.

## 3. Entity Relationship Diagram

```mermaid
erDiagram
    CUSTOMERS {
        text org_id PK
        text customer_id PK
        text customer_name
        text customer_email
        text customer_city
    }

    CATEGORIES {
        text org_id PK
        text category_id PK
        text category_name
    }

    PRODUCTS {
        text org_id PK
        text product_id PK
        text category_id FK
        text product_name
    }

    ORDERS {
        text org_id PK
        text order_id PK
        text customer_id FK
        date order_date
    }

    ORDER_ITEMS {
        text org_id PK
        text order_id PK,FK
        int line_number PK
        text product_id FK
        int quantity
        decimal unit_price
    }

    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    CATEGORIES ||--o{ PRODUCTS : classifies
    PRODUCTS ||--o{ ORDER_ITEMS : appears_in
```

## 4. MCP tools and verification

The deployed MCP server exposes these tools:

| Tool | Purpose | Verification |
|---|---|---|
| `describe_schema` | Describes tables, columns and keys | Passed |
| `answer_business_question` | Answers predefined sales questions | Passed |
| `compare_designs` | Compares flat and normalized data | Passed |
| `list_company_members` | Lists company members; admin-only | Not tested with an admin account |

### Business query results

- Total revenue: 852,000.00
- Total orders: 12
- Monthly revenue: matched for all 12 months.
- `compare_designs` returned `match: true` for total revenue, total orders and monthly revenue.

The `list_company_members` tool requires an admin account. My current authenticated account has the member role, so I could not verify this tool with that account.

## 5. Reflection


**What I learned:** I learned how relational databases work, how to connect Neon PostgreSQL with a Cloudflare Worker, and how to normalize sales data into 1NF, 2NF and 3NF. I also learned how primary keys, foreign keys and fixed SQL queries help maintain accurate and secure business data.

**What was hard and how I got past it:** Connecting Neon with Cloudflare Workers, configuring database access and testing the MCP tools were challenging. I solved these problems by checking the configuration, fixing errors step by step, running migrations and testing the deployed tools through MCP Inspector.

**What I will learn next on my own:** I will learn more advanced SQL queries, database performance optimization, indexing and multi-tenant database security. I also want to improve how AI agents retrieve and analyze real business data.