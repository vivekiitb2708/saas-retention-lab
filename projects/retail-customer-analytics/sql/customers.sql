-- Refund events do not count as repeat purchases. Cancelled orders excluded.
SELECT customer_id,
 COUNT(DISTINCT CASE WHEN quantity>0 THEN order_id END) AS purchase_orders,
 SUM(CASE WHEN quantity>0 THEN quantity*price_cents ELSE 0 END) AS gross_cents,
 SUM(quantity*price_cents) AS net_cents,
 MAX(CASE WHEN quantity>0 THEN event_date END) AS last_purchase
FROM order_lines WHERE status='completed' GROUP BY customer_id ORDER BY net_cents DESC,customer_id;
