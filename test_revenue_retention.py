import sqlite3
import unittest
from pathlib import Path

SQL = (Path(__file__).parent / "sql/revenue_retention.sql").read_text()


class RetentionTests(unittest.TestCase):
    def test_opening_cohort(self):
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE subscriptions(customer_id, month, mrr_cents)")
            # Expansion +50, contraction -30, churn -100, newly active +500.
            db.executemany("INSERT INTO subscriptions VALUES (?,?,?)", [
                (1,0,100),(1,1,150),(2,0,100),(2,1,70),
                (3,0,100),(3,1,0),(4,0,0),(4,1,500)])
            first, second = [dict(r) for r in db.execute(SQL)]
            self.assertIsNone(first["nrr_pct"])
            self.assertIsNone(first["grr_pct"])
            self.assertEqual(second["newly_active_cents"], 500)
            self.assertAlmostEqual(second["nrr_pct"], 220/3)
            self.assertAlmostEqual(second["grr_pct"], 170/3)

    def test_expansion_above_100(self):
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE subscriptions(customer_id,month,mrr_cents)")
            db.executemany("INSERT INTO subscriptions VALUES (?,?,?)", [(1,0,100),(1,1,120)])
            row = list(db.execute(SQL))[-1]
            self.assertEqual(row["nrr_pct"],120)
            self.assertEqual(row["grr_pct"],100)
