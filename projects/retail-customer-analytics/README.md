# Retail Customer Analytics

A reproducible SQL + Python learning project about repeat purchasing, revenue concentration and returns.

**Synthetic data only. AI-assisted implementation.** Generated for this portfolio exercise; no real client results, copied project code or externally sourced data. Review and extend the code before claiming proficiency. All reported numbers come from running this implementation.

![Revenue concentration](reports/sales_concentration.svg)

## Quick start

Python 3.10+; no external libraries required. From this folder:

```bash
python main.py
python -m unittest -v
```

Recreates 12,000 simulated orders across 2024–2025, saves `retail.db`, and overwrites generated reports. Source data are generated deterministically with seed 2708. See [actual results](reports/RESULTS.md) and [machine-readable metrics](reports/metrics.json).

## Questions answered

- What fraction of purchasing customers placed at least two completed orders?
- How much gross revenue came from those repeat purchasers?
- How many selling products account for at least 80% of gross revenue?
- How do refunds change revenue, and how does net revenue vary month to month and year over year?

## Method

SQL CTEs, GROUP BY, conditional aggregation, LAG and cumulative window sums. Revenue is stored in integer cents; cancellations are excluded. Refunds are negative-quantity events linked to original purchase lines, booked on their return date. An explicit calendar makes missing months zero and keeps year-over-year offsets correct. Division by zero produces N/A.

Pareto concentration uses **gross** sales to avoid misleading cumulative shares when net balances are negative. Repeat customers have at least two distinct completed purchase orders, excluding refund events; the denominator is customers with at least one completed purchase. Results are window-limited, not lifetime metrics.

## Data dictionary

| Field | Meaning |
|---|---|
| line_id | Unique event-row identifier |
| order_id | Purchase order; returns retain the original order ID |
| customer_id | Fictional customer identifier |
| sku | Fictional product identifier |
| event_date | Purchase or refund calendar date |
| quantity | Positive purchase or negative return quantity |
| price_cents | Unit price; refunds preserve original price |
| status | completed or cancelled |
| original_line_id | Original purchase line for refund events; otherwise null |

## Structure

- `main.py`: generator, analysis, reconciliation and report writer.
- `sql/`: monthly trends, customer aggregation and product Pareto queries.
- `reports/`: generated results, JSON metrics and SVG chart.
- `test_metrics.py`: hand-calculated cases for refunds, cancellations, missing months, repeat purchasing and Pareto totals.
- `LEARNING_GUIDE.md`: personal extensions and interview questions.

## Assumptions and limitations

Customer/product demand weights and holiday seasonality are programmed assumptions. Observed patterns describe this simulator, not real markets. No tax, shipping, discounts, product cost or stockouts. Returns after December 2025 are unobserved. Earlier customers have more opportunity to repeat; do not confuse the overall repeat share with cohort retention. Revenue is not profit and no causal improvement is demonstrated.

## Portfolio use

Keep the synthetic-data and AI-assistance disclosures. Add your own tested extension and document what you understood and changed. After completing that work, describe analysis of simulated orders and your actual methods; do not claim real customers, revenue generated, inventory savings or retention uplift.
