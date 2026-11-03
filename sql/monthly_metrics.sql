-- Every customer has a row every month, including before signup and after churn.
-- Prices are integer cents; revenue means contracted monthly recurring revenue.
WITH previous AS (
 SELECT *, LAG(mrr_cents,1,0) OVER(PARTITION BY customer_id ORDER BY month) AS prev_mrr
 FROM subscriptions
), totals AS (
 SELECT month,
 SUM(mrr_cents) AS mrr_cents,
 SUM(mrr_cents > 0) AS active_customers,
 SUM(prev_mrr > 0) AS opening_customers,
 SUM(prev_mrr > 0 AND mrr_cents = 0) AS churned_customers,
 SUM(CASE WHEN prev_mrr = 0 AND mrr_cents > 0 THEN mrr_cents ELSE 0 END) AS new_mrr,
 SUM(CASE WHEN prev_mrr > 0 AND mrr_cents = 0 THEN prev_mrr ELSE 0 END) AS churned_mrr,
 SUM(CASE WHEN prev_mrr > 0 AND mrr_cents > prev_mrr THEN mrr_cents-prev_mrr ELSE 0 END) AS expansion_mrr,
 SUM(CASE WHEN mrr_cents > 0 AND mrr_cents < prev_mrr THEN prev_mrr-mrr_cents ELSE 0 END) AS contraction_mrr
 FROM previous GROUP BY month
)
SELECT *, ROUND(1.0*mrr_cents/NULLIF(active_customers,0)/100,2) AS arpu_usd,
 ROUND(100.0*churned_customers/NULLIF(opening_customers,0),2) AS customer_churn_pct
FROM totals ORDER BY month;
