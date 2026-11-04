import unittest
from main import connect,query
class RetailTest(unittest.TestCase):
    def setUp(self):
        self.c=connect()
        self.c.executemany('INSERT INTO calendar VALUES(?)',[(f'{y}-{m:02}',) for y in (2024,2025) for m in range(1,13)])
        self.c.executemany('INSERT INTO order_lines VALUES(?,?,?,?,?,?,?,?,?)',[
          (1,1,1,'A','2024-01-10',2,1000,'completed',None),
          (2,2,1,'B','2024-02-10',1,500,'completed',None),
          (3,1,1,'A','2024-02-12',-1,1000,'completed',1),
          (4,3,2,'A','2024-02-10',1,1000,'cancelled',None),
          (5,4,3,'A','2025-01-10',1,1000,'completed',None)])
    def tearDown(self):self.c.close()
    def test_refunds_and_cancellations(self):
        rows=query(self.c,'monthly.sql')
        self.assertEqual(rows[0]['net_cents'],2000)
        self.assertEqual(rows[1]['net_cents'],-500)
        self.assertEqual(rows[1]['refunds_cents'],1000)
        self.assertEqual(rows[1]['orders'],1)
        self.assertEqual(rows[12]['yoy_pct'],-50)
    def test_missing_months_and_zero_denominator(self):
        r=query(self.c,'monthly.sql')
        self.assertEqual(len(r),24)
        self.assertEqual(r[2]['net_cents'],0)
        self.assertIsNone(r[3]['mom_pct'])
    def test_repeat_not_refunds(self):
        r={x['customer_id']:x for x in query(self.c,'customers.sql')}
        self.assertEqual(r[1]['purchase_orders'],2)
        self.assertEqual(r[1]['net_cents'],1500)
        self.assertNotIn(2,r)
    def test_pareto_uses_gross(self):
        r=query(self.c,'pareto.sql')
        self.assertEqual(r[0]['sku'],'A')
        self.assertEqual(r[0]['gross_cents'],3000)
        self.assertEqual(r[-1]['cumulative_pct'],100)
if __name__=='__main__':unittest.main()
