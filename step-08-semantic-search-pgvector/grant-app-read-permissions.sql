GRANT USAGE ON SCHEMA public, staging TO learn_mcp_app;

GRANT SELECT ON
  public.categories,
  public.customers,
  public.products,
  public.orders,
  public.order_items,
  public.sales_provisioning,
  staging.flat_sales,
  staging.sales_1nf,
  staging.customers_2nf,
  staging.orders_2nf,
  staging.order_items_2nf
TO learn_mcp_app;
