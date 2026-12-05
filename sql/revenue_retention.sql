-- Monthly retention uses only the opening paid cohort, excluding new MRR.
-- Assumes a complete, contiguous customer-month panel as in main.generate.
WITH transitions AS (
 SELECT month, mrr_cents,
 LAG(mrr_cents,1,0) OVER(PARTITION BY customer_id ORDER BY month) AS opening
 FROM subscriptions
), totals AS (
 SELECT month,
 SUM(opening) AS opening_cents,
 SUM(CASE WHEN opening > 0 THEN mrr_cents ELSE 0 END) AS retained_cents,
 SUM(CASE WHEN opening > 0 THEN MIN(opening,mrr_cents) ELSE 0 END) AS gross_retained_cents,
 SUM(CASE WHEN opening = 0 THEN mrr_cents ELSE 0 END) AS newly_active_cents
 FROM transitions GROUP BY month
)
SELECT *,
 100.0*retained_cents/NULLIF(opening_cents,0) AS nrr_pct,
 100.0*gross_retained_cents/NULLIF(opening_cents,0) AS grr_pct
FROM totals ORDER BY month;
