import sqlite3
import unittest
from main import query

class MetricsTest(unittest.TestCase):
    def setUp(self):
        self.con=sqlite3.connect(':memory:');self.con.row_factory=sqlite3.Row
        self.con.executescript('''
        CREATE TABLE customers(customer_id INTEGER, signup_month INTEGER);
        CREATE TABLE subscriptions(customer_id INTEGER, month INTEGER, mrr_cents INTEGER);
        INSERT INTO customers VALUES(1,0),(2,0),(3,1);
        INSERT INTO subscriptions VALUES
        (1,0,1000),(1,1,1500),(1,2,0),
        (2,0,2000),(2,1,1000),(2,2,1000),
        (3,0,0),(3,1,3000),(3,2,3000);
        ''')
    def tearDown(self): self.con.close()
    def test_known_movements(self):
        r=query(self.con,'monthly_metrics.sql')
        self.assertIsNone(r[0]['customer_churn_pct'])
        self.assertEqual([x['mrr_cents'] for x in r],[3000,5500,4000])
        self.assertEqual(r[1]['new_mrr'],3000)
        self.assertEqual(r[1]['expansion_mrr'],500)
        self.assertEqual(r[1]['contraction_mrr'],1000)
        self.assertEqual(r[2]['churned_mrr'],1500)
        self.assertEqual(r[2]['customer_churn_pct'],33.33)
        self.assertEqual(r[2]['arpu_usd'],20)
    def test_retention_and_censoring(self):
        r=query(self.con,'cohort_retention.sql')
        values={(x['cohort'],x['age_months']):x['retention_pct'] for x in r}
        self.assertEqual(values[(0,0)],100)
        self.assertEqual(values[(0,2)],50)
        self.assertEqual(values[(1,1)],100)
        self.assertNotIn((1,2),values)

if __name__=='__main__':unittest.main()
