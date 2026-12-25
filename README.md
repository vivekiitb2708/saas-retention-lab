# Retention Lab

[![Tests](https://github.com/vivekiitb2708/saas-retention-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/vivekiitb2708/saas-retention-lab/actions/workflows/tests.yml)

**Check the MRR before you buy the business.** Open the seller's Stripe or CSV export and see whether the revenue they claim is in the file, how fast customers leave, and which payments never arrived.

**Early version. Tested on sample data only, not yet on a real company export.**

It runs in your browser from one file, `index.html`. Nothing is uploaded, there is no account, and it works offline.

## Try it

Open `index.html` and choose "See the full report for a made-up company". Or use the command line (Node.js 22, nothing to install):

```sh
node cli.mjs samples/synthetic-stripe-subscriptions.csv \
  --payments samples/synthetic-stripe-payments.csv \
  --claim-mrr 16300 --claim-customers 180 --html report.html
```

All sample data is made up.

## What it does

- **Compares the claim with the file.** If the figures differ, it tries the usual counting differences, such as free trials counted as paying, and shows which would give the seller's number.
- **Checks the money arrived.** Each paying customer is matched to a successful payment for the current billing period, after refunds.
- **Rebuilds MRR month by month.** New, returned, upgrades, downgrades and lost add up to the closing figure in every month. Click a figure to see the customers and file rows behind it.
- **Shows churn and cohorts**, with a range that reflects how few customers there may be.
- **Writes the questions to send the seller.**
- **Explains itself.** Every report shows where the data came from, how each number was worked out, and what happened to every row, including the ones left out.
- **Makes an error report that is safe to send.** It holds counts and fixed words only, and is shown in full before you save it.
- **Can be repeated.** The report carries file fingerprints and every setting. A saved project recalculates the same numbers and says so if anything differs. It holds no customer data.

## Files it reads

| File | Gives you |
|---|---|
| Stripe subscriptions export, every status selected | MRR, churn, cohorts, all checks |
| Stripe payments export | Which MRR is backed by a payment |
| MRR by customer and month (one column per month, or one row per month) | The above plus net and gross revenue retention, without the subscription and payment checks |
| Any other CSV of subscriptions | The same as Stripe, after you match the columns |

It reads commas, semicolons or tabs, UTF-8 or UTF-16, and decimal points or commas. If dates or decimals could be read two ways, it asks. Excel files must be saved as CSV first.

## When it refuses to give a number

- **No cancelled subscriptions in the file:** churn and cohorts are withheld, because retention would look like 100%.
- **Only today's prices in the file:** net revenue retention is withheld. A subscriptions export does not contain past price changes.
- **No exchange rate for a currency:** those rows are left out and reported, never added as if they were the same money.
- **A missing month in a monthly table:** churn is withheld, because everyone would look lost.

## Definitions

- **MRR:** price x quantity, turned into a monthly amount, at the last moment of the month in UTC. Yearly is divided by 12, weekly multiplied by 52/12. Taxes included in prices are removed. Coupon discounts count once you enter them, because the export does not hold their value.
- **Paying:** active and past-due, as in [Stripe's definition](https://docs.stripe.com/billing/subscriptions/analytics). Trials and unpaid accounts are left out. Each choice can be changed and is printed on the report.
- **Customer churn:** customers lost in a month / customers at its start, pooled over 12 complete months, with a 95% Wilson interval. Stripe's own formula is shown beside it when you enter a churn claim.
- **Backed by a payment:** a successful payment, after refunds, of at least 99% of the price within one billing period plus 10 days.

The limits that trigger warnings are in `LIMITS` in `src/engine.js`. They are this project's choices, not an industry standard.

## How it was tested

- Hand-worked cases, with the arithmetic written beside each expected value: `node --test tests/engine.test.mjs tests/parse.test.mjs tests/trust.test.mjs`
- A separate calculation in Python and SQL that shares no code with the engine, compared for every month and cohort of the sample: `python -m unittest`
- The built page, the old dashboard and the links in a real browser: `node tests/browser.mjs` and `node tests/site.mjs` (need Playwright)

**Not yet tested on a real company's export.** The Stripe column layout comes from public test files that agree with each other, not from a live account. No outside user or accountant has reviewed it.

## Limits

It checks the files it is given and cannot tell whether someone edited them first. It leaves out usage-based billing and does not track changing exchange rates. It is not an audit, a valuation or financial advice.

## Change it

Edit `src/`, then run `node scripts/build.mjs` to rebuild `index.html`. The font is Archivo, under the SIL Open Font License (`src/font/OFL.txt`).

This is an AI-assisted project by Vivek Verma.

## Licence

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for the font.

---

# The original SQL lab

The project began as a SQL and Python exercise on made-up data. It still works, and its SQL now checks the engine above.

[Open the SQL demo dashboard](https://vivekiitb2708.github.io/saas-retention-lab/frontend/)

**All data is synthetic.** This is an AI-assisted starter implementation, not client work. The code and synthetic dataset were generated for this learning project. Project themes are common analytics exercises. Review, run and extend this work before presenting it as evidence of your skills.

### Case study

**890 eligible customers.** Three-month retention was 93.1% for referral, 86.9% for organic and 79.6% for paid acquisition in the simulation. Each channel is compared at the same follow-up age.

[Read the analysis and limitations](reports/CASE_STUDY.md). Reproduce with `python case_study.py`.

![Monthly recurring revenue](reports/mrr.svg)

### Run in two steps

1. Install Python 3.10 or later, extract this folder and open a terminal inside it.
2. Run `python main.py` (or `python3 main.py` on systems that use that command).

No third-party packages, accounts or API keys are needed. The script writes `saas.db`, `reports/metrics.json`, `reports/RESULTS.md` and `reports/mrr.svg`. It overwrites these generated files on rerun. Run `python -m unittest -v` to check known edge cases.

### Business question

How do new subscriptions, churn and plan changes contribute to MRR, and how does customer retention vary by signup cohort?

### Files

- `main.py`: seeded data generation, SQL execution, validation and report generation.
- `sql/monthly_metrics.sql`: LAG window function and CTEs for revenue movements.
- `sql/cohort_retention.sql`: retention by signup month and elapsed month.
- `test_metrics.py`: small hand-calculated fixture to check definitions.
- `reports/RESULTS.md`: actual results from the included synthetic experiment.
- `LEARNING_GUIDE.md`: exercises and interview questions.

### Definitions

- MRR: sum of positive monthly subscription prices at month end, in USD; stored as integer cents.
- Active customers: customers with positive month-end MRR.
- ARPU: month-end MRR / active customers.
- Customer churn: customers active last month and inactive this month / customers active last month.
- New MRR: transition from zero to positive MRR. The generator has no reactivation; with real data, split new customers from reactivations.
- Expansion/contraction: positive/negative price change among customers active in both months.
- Cohort retention: active customers from a signup cohort / initial size of that cohort.

Month 0 has no opening customers; its churn rate is undefined, not 0%. Cohort age 0 is signup month. Future cohort ages are absent, not zero. January–December 2025 is an illustrative observation window.

### Reconciliation

Closing MRR = opening MRR + new MRR + expansion MRR − contraction MRR − churned MRR.

The script checks this identity monthly and independently verifies direct revenue totals. The fixture tests known movements and cohort retention. These checks validate arithmetic, not realism or business impact.

### Assumptions and limits

1,200 fictional customers sign up uniformly across 12 months. Prices are $19/$49/$99. Simulated monthly churn probabilities are 3.5% organic, 7.5% paid, 2.5% referral. These assumptions deliberately create differences; do not describe channel effects as independent empirical discoveries. Plan changes are random. There are no refunds, annual contracts, taxes, failed payments, reactivations or real customers.


### Repository

https://github.com/vivekiitb2708/saas-retention-lab
### Interactive SaaS Analytics Dashboard

### Revenue & Customer Analytics

![SaaS Revenue Dashboard](saas-dashboard.png)

Interactive visualization of monthly recurring revenue,
active customers, churn, ARPU and revenue movements.

### Cohort Retention Analysis

![Customer Cohort Retention](saas-cohort-retention.png)

Customer retention analysis by signup cohort and
subscription age using reproducible synthetic data.

### Launch the Dashboard

```bash
python -m http.server 8001 --bind 127.0.0.1 --directory frontend
```

Open http://localhost:8001 in your browser.

All displayed metrics are based on simulated customer data.
### Additional portfolio learning projects

- [Retail Customer Analytics](https://github.com/vivekiitb2708/retail-customer-analytics): SQL revenue analysis, refunds, repeat purchasing and product concentration.
- [Financial Fraud Detection Lab](https://github.com/vivekiitb2708/financial-fraud-detection): Python model comparison, chronological evaluation, charts and optional local Streamlit demo.

Both use clearly labelled synthetic data and include runnable code, reports, tests and learning guides. These are AI-assisted learning implementations, not evidence of real client outcomes.


### Interactive frontend

A responsive white-and-black dashboard is available in `frontend/`. It includes month selection, MRR/customer charts, monthly revenue reconciliation, cohort filtering, and CSV export. It uses the generated synthetic data snapshot; it does not connect to live customer accounts.

Run from the repository root:

```sh
python -m http.server 8000 --directory frontend
```

Open http://localhost:8000. No frontend dependencies or build step are required.

To refresh the dashboard after running `python main.py`, copy `reports/metrics.json` to `frontend/metrics.json` (for example, `python -c "import shutil; shutil.copyfile('reports/metrics.json', 'frontend/metrics.json')"`).

For static hosting, use `frontend` as the publish/output directory with no build command.


### Continuous integration

GitHub Actions runs the tests on Windows, macOS and Ubuntu, and the page in Chromium, Firefox and WebKit. See the status badge above for the latest run. Synthetic data and tests do not establish production performance.

For GitHub Pages, select main / (root) under Settings → Pages. The revenue check is served at the root and this dashboard at `/frontend/`. The browser data snapshot is verified against the original report by CI.
