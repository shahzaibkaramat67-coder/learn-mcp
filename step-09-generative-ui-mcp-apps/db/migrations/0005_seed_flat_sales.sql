INSERT INTO staging.flat_sales (
    org_id,
    order_id,
    order_date,
    customer_id,
    customer_name,
    customer_email,
    customer_city,
    product_names,
    product_categories,
    quantities,
    unit_prices,
    total_amount
)
VALUES
(
    'demo-org', 'ORD-1001', '2026-01-10',
    'CUST-001', 'Ali Khan', 'ali@example.com', 'Lahore',
    'Laptop, Mouse', 'Electronics, Accessories',
    '1, 2', '180000.00, 1500.00', 183000.00
),
(
    'demo-org', 'ORD-1002', '2026-02-15',
    'CUST-002', 'Sara Ahmed', 'sara@example.com', 'Karachi',
    'Office Chair', 'Furniture',
    '2', '12500.00', 25000.00
),
(
    'demo-org', 'ORD-1003', '2026-03-05',
    'CUST-001', 'Ali Khan', 'ali@example.com', 'Islamabad',
    'Keyboard, Monitor', 'Accessories, Electronics',
    '1, 1', '4500.00, 42000.00', 46500.00
),
(
    'demo-org', 'ORD-1004', '2026-04-20',
    'CUST-003', 'Usman Raza', 'usman@example.com', 'Lahore',
    'Desk, Office Chair', 'Furniture, Furniture',
    '1, 1', '22000.00, 12500.00', 34500.00
),
(
    'demo-org', 'ORD-1005', '2026-05-12',
    'CUST-004', 'Ayesha Noor', 'ayesha@example.com', 'Faisalabad',
    'Headphones', 'Electronics',
    '3', '6500.00', 19500.00
),
(
    'demo-org', 'ORD-1006', '2026-06-18',
    'CUST-002', 'Sara Ahmed', 'sara@example.com', 'Karachi',
    'Mouse, Keyboard', 'Accessories, Accessories',
    '2, 1', '1500.00, 4500.00', 7500.00
),
(
    'demo-org', 'ORD-1007', '2026-07-08',
    'CUST-005', 'Bilal Ahmed', 'bilal@example.com', 'Multan',
    'Laptop, Monitor', 'Electronics, Electronics',
    '1, 2', '175000.00, 42000.00', 259000.00
),
(
    'demo-org', 'ORD-1008', '2026-08-22',
    'CUST-003', 'Usman Raza', 'usman@example.com', 'Lahore',
    'Desk', 'Furniture',
    '2', '22000.00', 44000.00
),
(
    'demo-org', 'ORD-1009', '2026-09-14',
    'CUST-004', 'Ayesha Noor', 'ayesha@example.com', 'Faisalabad',
    'Headphones, Mouse', 'Electronics, Accessories',
    '1, 2', '6500.00, 1500.00', 9500.00
),
(
    'demo-org', 'ORD-1010', '2026-10-30',
    'CUST-005', 'Bilal Ahmed', 'bilal@example.com', 'Multan',
    'Keyboard', 'Accessories',
    '2', '4500.00', 9000.00
),
(
    'demo-org', 'ORD-1011', '2026-11-11',
    'CUST-001', 'Ali Khan', 'ali@example.com', 'Lahore',
    'Laptop', 'Electronics',
    '1', '180000.00', 180000.00
),
(
    'demo-org', 'ORD-1012', '2026-12-01',
    'CUST-002', 'Sara Ahmed', 'sara@example.com', 'Karachi',
    'Office Chair, Desk', 'Furniture, Furniture',
    '1, 1', '12500.00, 22000.00', 34500.00
);