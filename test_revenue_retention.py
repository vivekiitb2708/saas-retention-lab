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

    def test_reactivation_rejoins_next_opening_cohort(self):
        with sqlite3.connect(":memory:") as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE subscriptions(customer_id, month, mrr_cents)")
            db.executemany("INSERT INTO subscriptions VALUES (?,?,?)", [
                (1,0,100),(1,1,0),(1,2,120),(1,3,150),
                (2,0,200),(2,1,180),(2,2,160),(2,3,160),
                (3,0,0),(3,1,0),(3,2,50),(3,3,50)])
            _, churn, reactivation, following = [dict(r) for r in db.execute(SQL)]
            self.assertEqual(churn["opening_cents"], 300)
            self.assertEqual(churn["nrr_pct"], 60)
            self.assertEqual(churn["grr_pct"], 60)
            # Returning 120 + first-time 50 are outside the opening cohort.
            self.assertEqual(reactivation["opening_cents"], 180)
            self.assertEqual(reactivation["retained_cents"], 160)
            self.assertEqual(reactivation["gross_retained_cents"], 160)
            self.assertEqual(reactivation["newly_active_cents"], 170)
            self.assertAlmostEqual(reactivation["nrr_pct"], 100 * 160 / 180)
            self.assertAlmostEqual(reactivation["grr_pct"], 100 * 160 / 180)
            # Both customers join the next month's opening cohort.
            self.assertEqual(following["opening_cents"], 330)
            self.assertEqual(following["retained_cents"], 360)
            self.assertEqual(following["gross_retained_cents"], 330)
            self.assertEqual(following["newly_active_cents"], 0)
            self.assertAlmostEqual(following["nrr_pct"], 100 * 360 / 330)
            self.assertEqual(following["grr_pct"], 100)
