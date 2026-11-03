"""Reproducible synthetic SaaS analytics. Python 3.10+; no dependencies."""
from pathlib import Path
import random
import sqlite3
import json

ROOT = Path(__file__).resolve().parent

def generate(seed=2708, customers=1200, months=12):
    rng = random.Random(seed)
    con = sqlite3.connect(':memory:')
    con.row_factory = sqlite3.Row
    con.executescript('''
    CREATE TABLE customers(customer_id INTEGER PRIMARY KEY, signup_month INTEGER, channel TEXT);
    CREATE TABLE subscriptions(customer_id INTEGER, month INTEGER, mrr_cents INTEGER CHECK(mrr_cents>=0),
      PRIMARY KEY(customer_id,month), FOREIGN KEY(customer_id) REFERENCES customers(customer_id));
    ''')
    for cid in range(1, customers+1):
        signup = rng.randrange(months)
        channel = rng.choice(['organic','paid','referral'])
        price = rng.choice([1900,4900,9900])
        active = True
        con.execute('INSERT INTO customers VALUES(?,?,?)',(cid,signup,channel))
        for month in range(months):
            if month > signup and active:
                # Deliberately assumed channel churn differences, not discoveries about real users.
                if rng.random() < {'organic':.035,'paid':.075,'referral':.025}[channel]:
                    active = False
                elif rng.random() < .08:
                    price = rng.choice([1900,4900,9900])
            mrr = price if month >= signup and active else 0
            con.execute('INSERT INTO subscriptions VALUES(?,?,?)',(cid,month,mrr))
    return con

def query(con, name):
    return [dict(r) for r in con.execute((ROOT/'sql'/name).read_text())]

def validate(con, rows):
    # Independent direct totals and accounting identities check SQL aggregation.
    previous=0
    for r in rows:
        assert r['mrr_cents']==con.execute('SELECT SUM(mrr_cents) FROM subscriptions WHERE month=?',(r['month'],)).fetchone()[0]
        assert r['mrr_cents']==previous+r['new_mrr']+r['expansion_mrr']-r['contraction_mrr']-r['churned_mrr']
        assert r['churned_customers']<=r['opening_customers']
        previous=r['mrr_cents']
    assert con.execute('SELECT COUNT(*) FROM subscriptions').fetchone()[0]==1200*12

def main():
    con=generate()
    monthly=query(con,'monthly_metrics.sql')
    cohorts=query(con,'cohort_retention.sql')
    validate(con,monthly)
    out=ROOT/'reports';out.mkdir(exist_ok=True)
    (out/'metrics.json').write_text(json.dumps({'monthly':monthly,'cohorts':cohorts},indent=2))
    con.commit()
    disk=sqlite3.connect(ROOT/'saas.db');con.backup(disk);disk.close()
    lines=['# Results: synthetic data only','',
           'Generated with seed 2708: 1,200 fictional customers and 14,400 customer-month records.',
           'Month 0 represents January 2025; month 11 represents December 2025. USD is illustrative.',
           '', '| Month | MRR (USD) | Active customers | ARPU (USD) | Customer churn |',
           '|---|---:|---:|---:|---:|']
    for r in monthly:
        churn='N/A' if r['customer_churn_pct'] is None else str(r['customer_churn_pct'])+'%'
        lines.append(f"| {r['month']+1} | {r['mrr_cents']/100:,.2f} | {r['active_customers']} | {r['arpu_usd']} | {churn} |")
    last=monthly[-1]
    lines += ['', '## Interpretation', '',
      f"Final-month MRR is ${last['mrr_cents']/100:,.2f}, with {last['active_customers']} active customers.",
      'Growth reflects simulated acquisition, churn and plan changes. These are descriptive results, not causal evidence.',
      'Investigate retention by acquisition channel, but remember channel churn differences were explicitly programmed into this dataset.',
      'Recommendations are hypotheses: evaluate onboarding improvements with a randomized experiment before claiming impact.',
      '', '## Limitations', '',
      'No refunds, taxes, annual plans, reactivations, failed payments or usage billing. MRR is not cash collected or accounting revenue.',
      'No LTV estimate: a short synthetic history does not establish stable lifetime economics.',
      'Young cohorts have fewer observed months. Missing future retention cells are unknown, not zero.']
    (out/'RESULTS.md').write_text('\n'.join(lines)+'\n')
    # A small standalone vector chart, with values derived directly from SQL results.
    top=max(r['mrr_cents'] for r in monthly)/100
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="960" height="440" viewBox="0 0 960 440">',
         '<rect width="960" height="440" fill="#f8fafc"/>',
         '<g font-family="Arial" fill="#0f172a"><text x="40" y="38" font-size="24">Monthly recurring revenue — synthetic SaaS</text>',
         '<text x="40" y="65" font-size="14">2025 · USD · generated data, not actual business results</text>']
    for i,r in enumerate(monthly):
        val=r['mrr_cents']/100;h=val/top*260;x=65+i*72
        svg += [f'<rect x="{x}" y="{355-h:.1f}" width="45" height="{h:.1f}" rx="4" fill="#2563eb"/>',
                f'<text x="{x+22}" y="{345-h:.1f}" text-anchor="middle" font-size="11">{val:,.0f}</text>',
                f'<text x="{x+22}" y="380" text-anchor="middle" font-size="12">{i+1:02}</text>']
    svg += ['<text x="450" y="415" font-size="13">Month</text></g></svg>']
    (out/'mrr.svg').write_text('\n'.join(svg))
    print(f"PASS: accounting checks. Final MRR ${last['mrr_cents']/100:,.2f}. See reports/RESULTS.md")

if __name__=='__main__': main()
