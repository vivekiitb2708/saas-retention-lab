-- Only observed cohort ages appear: future periods must not be treated as zero.
SELECT c.signup_month AS cohort, s.month-c.signup_month AS age_months,
 COUNT(*) AS cohort_size, SUM(s.mrr_cents > 0) AS retained_customers,
 ROUND(100.0*SUM(s.mrr_cents > 0)/COUNT(*),2) AS retention_pct
FROM customers c JOIN subscriptions s USING(customer_id)
WHERE s.month >= c.signup_month
GROUP BY c.signup_month, s.month ORDER BY cohort, age_months;
