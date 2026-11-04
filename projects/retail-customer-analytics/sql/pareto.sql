-- Concentration uses nonnegative gross sales, not potentially negative net balances.
WITH sales AS (
 SELECT sku, SUM(quantity*price_cents) AS gross_cents FROM order_lines
 WHERE status='completed' AND quantity>0 GROUP BY sku
), cumulative AS (
 SELECT *, ROW_NUMBER() OVER(ORDER BY gross_cents DESC,sku) AS rank,
 SUM(gross_cents) OVER(ORDER BY gross_cents DESC,sku ROWS UNBOUNDED PRECEDING) AS cumulative_cents,
 SUM(gross_cents) OVER() AS total_cents, COUNT(*) OVER() AS selling_skus
 FROM sales
)
SELECT *, ROUND(100.0*cumulative_cents/total_cents,2) AS cumulative_pct
FROM cumulative ORDER BY rank;
