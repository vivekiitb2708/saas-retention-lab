# Make this project yours through work you understand

## First focused session: approximately 2–4 hours, depending on Python/SQL familiarity

1. Run `python main.py`; open reports/RESULTS.md. Explain MRR vs cash revenue in your own words.
2. Read the monthly SQL. Track one customer's change from $19 to $49, then cancellation. Predict each month's new/expansion/churn movements before querying.
3. Run the tests. Change one expected result intentionally, observe the failure, and restore it.
4. Add a SQL report grouping customers by acquisition channel. Report cohort sizes and 3-month retention only for cohorts old enough to have 3 months of follow-up. Compare like-for-like observation windows.
5. Write MY_CONTRIBUTION.md: what you changed, why, the query, actual results, limitations, and how you checked them. Include AI assistance used.
6. Record a 2-minute walkthrough: question → data → SQL → one finding → one limitation.

## Optional next extensions

- Add reactivation events and distinguish reactivation MRR from new MRR.
- Calculate net revenue retention for the opening customer base: (opening MRR + expansion − contraction − churned MRR) / opening MRR. Exclude new customers.
- Add annual plans with monthly-normalized recurring revenue.
- Replace the simulator with a permitted public dataset; document its source, license, field mapping and missing values. Do not upload private customer data.

## Five questions you should answer without reading the code

1. Why does customer churn use opening customers rather than closing customers?
2. How can MRR rise even when some customers churn?
3. Why are young cohorts not comparable at unobserved ages?
4. Why do programmed channel differences fail to prove a causal marketing effect?
5. What must change if a cancelled customer can return?

## Next two portfolio projects — build separately

### Retail customer analytics

Use a public, licensed retail transactions dataset. Preserve source/license attribution. Clean cancelled orders and returns, define net revenue, compute repeat purchasing and Pareto concentration, and explain how results change when returns are excluded. Deliver SQL, data dictionary, report and reproducible checks. Do not copy the friend's 72%/97%/80% findings: calculate your own.

### Fraud-model evaluation

Use a public, licensed labelled dataset. Start with a simple baseline and compare a model using an appropriate held-out split. Fit preprocessing only on training data. Report class balance, confusion matrix, precision, recall, PR-AUC and threshold trade-offs; check leakage and compare against a no-skill baseline. Explain false-positive cost. Do not use accuracy alone or reuse the friend's 99.6% recall. This project takes longer than a quick SQL exercise because honest evaluation needs care.

Complete one understandable project before starting the next. Repository count alone does not demonstrate competence.
