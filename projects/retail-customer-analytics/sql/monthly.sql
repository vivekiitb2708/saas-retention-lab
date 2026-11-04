-- Event-month revenue: return amounts reduce revenue in the return month.
WITH totals AS (
 SELECT substr(event_date,1,7) AS month,
 SUM(CASE WHEN quantity>0 THEN quantity*price_cents ELSE 0 END) AS gross_cents,
 -SUM(CASE WHEN quantity<0 THEN quantity*price_cents ELSE 0 END) AS refunds_cents,
 SUM(quantity*price_cents) AS net_cents,
 COUNT(DISTINCT CASE WHEN quantity>0 THEN order_id END) AS orders
 FROM order_lines WHERE status='completed' GROUP BY 1
), complete AS (
 SELECT c.month, COALESCE(t.gross_cents,0) AS gross_cents,
 COALESCE(t.refunds_cents,0) AS refunds_cents, COALESCE(t.net_cents,0) AS net_cents,
 COALESCE(t.orders,0) AS orders FROM calendar c LEFT JOIN totals t USING(month)
), lagged AS (
 SELECT *, LAG(net_cents) OVER(ORDER BY month) AS prior_month_cents,
 LAG(net_cents,12) OVER(ORDER BY month) AS prior_year_cents FROM complete
)
SELECT *, ROUND(100.0*(net_cents-prior_month_cents)/NULLIF(prior_month_cents,0),2) AS mom_pct,
 ROUND(100.0*(net_cents-prior_year_cents)/NULLIF(prior_year_cents,0),2) AS yoy_pct
FROM lagged ORDER BY month;
