"""Synthetic retail analytics; Python 3.10+, standard library only."""
from pathlib import Path
from datetime import date,timedelta
import random, sqlite3, json, math
ROOT=Path(__file__).resolve().parent
SCHEMA='''CREATE TABLE order_lines(line_id INTEGER PRIMARY KEY,order_id INTEGER,customer_id INTEGER,
sku TEXT,event_date TEXT,quantity INTEGER,price_cents INTEGER,status TEXT,original_line_id INTEGER);
CREATE TABLE calendar(month TEXT PRIMARY KEY);'''

def connect():
    con=sqlite3.connect(':memory:');con.row_factory=sqlite3.Row;con.executescript(SCHEMA);return con

def generate(seed=2708,orders=12000):
    rng=random.Random(seed);con=connect();start=date(2024,1,1);end=date(2025,12,31)
    days=[start+timedelta(days=i) for i in range((end-start).days+1)]
    weights=[1.8 if d.month in (11,12) else 1 for d in days]
    prices=[rng.randrange(500,15000) for _ in range(100)]
    cid_weights=[1/(i+1)**.65 for i in range(1500)]
    sku_weights=[1/(i+1)**.85 for i in range(100)]
    rows=[];lid=0
    for oid in range(1,orders+1):
        cid=rng.choices(range(1,1501),weights=cid_weights)[0]
        day=rng.choices(days,weights=weights)[0]
        status='cancelled' if rng.random()<.04 else 'completed'
        for _ in range(rng.randint(1,4)):
            sku=rng.choices(range(100),weights=sku_weights)[0];qty=rng.randint(1,4);lid+=1
            original=lid
            rows.append((lid,oid,cid,f'SKU{sku:03}',day.isoformat(),qty,prices[sku],status,None))
            if status=='completed' and rng.random()<.085:
                return_day=day+timedelta(days=rng.randint(1,30))
                if return_day<=end:
                    lid+=1
                    rows.append((lid,oid,cid,f'SKU{sku:03}',return_day.isoformat(),-rng.randint(1,qty),prices[sku],'completed',original))
    # Sort by timestamp for readable data; line_id preserves return linkage.
    con.executemany('INSERT INTO order_lines VALUES(?,?,?,?,?,?,?,?,?)',rows)
    con.executemany('INSERT INTO calendar VALUES(?)',[(f'{y}-{m:02}',) for y in (2024,2025) for m in range(1,13)])
    con.commit();return con

def query(con,name):return [dict(r) for r in con.execute((ROOT/'sql'/name).read_text())]

def summarize(con):
    monthly=query(con,'monthly.sql');customers=query(con,'customers.sql');pareto=query(con,'pareto.sql')
    buyers=[x for x in customers if x['purchase_orders']>0];repeat=[x for x in buyers if x['purchase_orders']>=2]
    gross=sum(x['gross_cents'] for x in monthly);net=sum(x['net_cents'] for x in monthly)
    reach=next(x for x in pareto if x['cumulative_cents']>=.8*x['total_cents'])
    summary={'data_kind':'synthetic','seed':2708,'order_line_rows':con.execute('SELECT COUNT(*) FROM order_lines').fetchone()[0],
      'gross_revenue_usd':gross/100,'refunds_usd':(gross-net)/100,'net_revenue_usd':net/100,
      'purchasing_customers':len(buyers),'repeat_customers':len(repeat),
      'repeat_customer_pct':100*len(repeat)/len(buyers),
      'repeat_customer_gross_revenue_pct':100*sum(x['gross_cents'] for x in repeat)/gross,
      'sku_count_for_80pct_gross_sales':reach['rank'],'selling_skus':reach['selling_skus']}
    assert all(x['gross_cents']-x['refunds_cents']==x['net_cents'] for x in monthly)
    assert net==sum(x['net_cents'] for x in customers)
    assert gross==sum(x['gross_cents'] for x in pareto)
    # Referential and refund constraints independent of reporting SQL.
    bad=con.execute('''SELECT COUNT(*) FROM order_lines r LEFT JOIN order_lines o ON r.original_line_id=o.line_id
    WHERE r.quantity<0 AND (o.line_id IS NULL OR -r.quantity>o.quantity OR r.price_cents!=o.price_cents
    OR r.customer_id!=o.customer_id OR r.event_date<o.event_date)''').fetchone()[0]
    assert bad==0
    return summary,monthly,customers,pareto

def chart(pareto):
    points=' '.join(f'{70+700*(i+1)/len(pareto):.1f},{335-250*r["cumulative_cents"]/r["total_cents"]:.1f}' for i,r in enumerate(pareto))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="850" height="430" viewBox="0 0 850 430">
    <rect width="850" height="430" fill="#f8fafc"/><g font-family="Arial" fill="#0f172a">
    <text x="45" y="35" font-size="23">Retail sales concentration — synthetic data</text>
    <text x="45" y="62" font-size="14">Cumulative gross sales by product, ranked highest first</text>
    <line x1="70" y1="135" x2="770" y2="135" stroke="#f97316" stroke-dasharray="6 4"/>
    <text x="20" y="140">80%</text><text x="25" y="90">100%</text><text x="35" y="340">0%</text>
    <polyline fill="none" stroke="#2563eb" stroke-width="3" points="70,335 {points}"/>
    <line x1="70" y1="335" x2="770" y2="335" stroke="#64748b"/>
    <text x="70" y="365">0</text><text x="750" y="365">{len(pareto)}</text>
    <text x="290" y="400">Number of products included</text></g></svg>'''

def main():
    con=generate();s,m,c,p=summarize(con);out=ROOT/'reports';out.mkdir(exist_ok=True)
    (out/'metrics.json').write_text(json.dumps({'summary':s,'monthly':m,'sku_pareto':p},indent=2))
    (out/'sales_concentration.svg').write_text(chart(p))
    lines=['# Retail results — synthetic data only','',
      f"Analyzed {s['order_line_rows']:,} order-line and refund records for 12,000 simulated orders across 2024–2025.",'',
      '| Measure | Result |','|---|---:|',
      f"| Gross sales | ${s['gross_revenue_usd']:,.2f} |",f"| Refunds | ${s['refunds_usd']:,.2f} |",
      f"| Net revenue | ${s['net_revenue_usd']:,.2f} |",f"| Repeat purchasers / all purchasers | {s['repeat_customer_pct']:.2f}% |",
      f"| Gross revenue from repeat purchasers | {s['repeat_customer_gross_revenue_pct']:.2f}% |",
      f"| Products needed to reach 80% of gross revenue | {s['sku_count_for_80pct_gross_sales']} / {s['selling_skus']} |",'',
      '## Monthly revenue','', '| Month | Net USD | MoM % | YoY % |','|---|---:|---:|---:|']
    for r in m:lines.append(f"| {r['month']} | {r['net_cents']/100:,.2f} | {r['mom_pct'] if r['mom_pct'] is not None else 'N/A'} | {r['yoy_pct'] if r['yoy_pct'] is not None else 'N/A'} |")
    lines+=['','## Interpretation and limits','',
      'Repeat purchasing is measured within the observation window, not over complete customer lifetimes. Earlier customers have more opportunity to repeat.',
      'Return events reduce revenue in the month of return. Excluding refunds overstates net revenue by the refund total shown above.',
      'Revenue concentration and holiday peaks were encouraged by simulator assumptions; they do not establish real customer behavior.',
      'Inventory and retention suggestions are hypotheses only. Check margins, stockouts and controlled experiments before recommending investment.',
      'No taxes, discounts, shipping or cost of goods. Revenue is not profit. Returns after the end of the observation window are unobserved.']
    (out/'RESULTS.md').write_text('\n'.join(lines)+'\n')
    disk=sqlite3.connect(ROOT/'retail.db');con.backup(disk);disk.close();con.close()
    print(json.dumps(s,indent=2));print('PASS: revenue reconciliation and refund checks')
if __name__=='__main__':main()
