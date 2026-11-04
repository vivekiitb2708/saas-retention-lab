# Your contribution

1. Run training and tests; inspect split counts and fraud prevalence in reports/RESULTS.md.
2. Explain why a no-alert baseline can have high accuracy but zero recall.
3. Use a copy of the validation evaluation to compare FN costs of 5, 25 and 100. Record how thresholds, alerts and false positives change. Do not retune after seeing test performance.
4. Write a capacity-constrained validation selector: choose the lowest-cost threshold among candidates flagging at most 5% of validation transactions. Explain what happens if the constraint prevents high recall.
5. Add a small hand-calculated test for this selector.
6. Document your own results, limitations and AI assistance in MY_CONTRIBUTION.md. If repeated test access influenced development, disclose it and generate a new independent holdout seed for a final check.

Questions: Why use a validation set? Why must scaling be fitted only on training data? What is the difference between precision and recall? Why is a score not automatically a calibrated probability? Why do synthetic test results not establish production value?

Further work: permitted public real data, timestamp-safe feature generation, repeated temporal folds, group-aware splitting when customer IDs repeat, calibration and uncertainty estimates. Do not retrofit a promised accuracy or recall number.
