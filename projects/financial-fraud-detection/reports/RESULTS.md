# Fraud evaluation — synthetic data only

30,000 simulated transactions. Selected **random_forest**, threshold **0.060**, using validation cost only.

False-positive cost = 1; false-negative cost = 25 arbitrary units. These are assumptions, not dollar losses.

| Split | Transactions | Fraud cases | Fraud rate |
|---|---:|---:|---:|
| train | 18099 | 282 | 1.56% |
| validation | 5891 | 90 | 1.53% |
| test | 6010 | 93 | 1.55% |

## Held-out comparison

| Model | Threshold | Precision | Recall | AP | FP | FN | Assumed cost |
|---|---:|---:|---:|---:|---:|---:|---:|
| logistic_regression | 0.025 | 9.88% | 73.12% | 0.3066 | 620 | 25 | 1245 |
| random_forest | 0.060 | 17.05% | 55.91% | 0.2578 | 253 | 41 | 1278 |
| no_alert_baseline | 1.010 | 0.00% | 0.00% | 0.0155 | 0 | 93 | 2325 |
| fixed_rule_baseline | 0.500 | 14.29% | 3.23% | 0.0196 | 18 | 90 | 2268 |

## Interpretation

A no-alert classifier can look accurate on rare events while missing every fraud. Precision, recall, average precision (AP), false positives and false negatives expose the trade-off.
AP is the scikit-learn weighted precision–recall summary, not trapezoidal PR area. Baseline AP for constant scores equals held-out prevalence.
The selected model is fixed from validation; test rankings are reported without changing the choice.
Predicted scores are uncalibrated model outputs, not validated real-world fraud probabilities.
This simulator contains no real financial records or delayed labels. Time splitting demonstrates procedure; it does not prove robustness to real drift.
There are no repeated customer identities. Real deployment requires group/leakage review, timestamp-safe feature computation, label-delay handling, calibration, monitoring and independent evaluation.
No claim of prevented fraud, money saved, business impact or production readiness is supported.
