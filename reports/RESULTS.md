# Results: synthetic data only

Generated with seed 2708: 1,200 fictional customers and 14,400 customer-month records.
Month 0 represents January 2025; month 11 represents December 2025. USD is illustrative.

| Month | MRR (USD) | Active customers | ARPU (USD) | Customer churn |
|---|---:|---:|---:|---:|
| 1 | 4,724.00 | 86 | 54.93 | N/A |
| 2 | 11,054.00 | 196 | 56.4 | 2.33% |
| 3 | 15,550.00 | 290 | 53.62 | 5.1% |
| 4 | 20,607.00 | 373 | 55.25 | 4.48% |
| 5 | 24,687.00 | 443 | 55.73 | 5.9% |
| 6 | 29,192.00 | 518 | 56.36 | 4.74% |
| 7 | 33,921.00 | 599 | 56.63 | 4.44% |
| 8 | 38,599.00 | 681 | 56.68 | 3.51% |
| 9 | 42,092.00 | 748 | 56.27 | 4.41% |
| 10 | 46,647.00 | 823 | 56.68 | 4.28% |
| 11 | 50,156.00 | 894 | 56.1 | 4.01% |
| 12 | 53,172.00 | 948 | 56.09 | 5.03% |

## Interpretation

Final-month MRR is $53,172.00, with 948 active customers.
Growth reflects simulated acquisition, churn and plan changes. These are descriptive results, not causal evidence.
Investigate retention by acquisition channel, but remember channel churn differences were explicitly programmed into this dataset.
Recommendations are hypotheses: evaluate onboarding improvements with a randomized experiment before claiming impact.

## Limitations

No refunds, taxes, annual plans, reactivations, failed payments or usage billing. MRR is not cash collected or accounting revenue.
No LTV estimate: a short synthetic history does not establish stable lifetime economics.
Young cohorts have fewer observed months. Missing future retention cells are unknown, not zero.
