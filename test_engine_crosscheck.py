"""Check the JavaScript engine against a second, separate calculation.

This file reads the sample export with Python's own csv module, builds the
customer-by-month table from scratch, runs the project's original SQL on it and
compares every month and cohort with what cli.mjs writes. No code is shared.
"""
import csv
import io
import math
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from datetime import datetime
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXPORT = ROOT / "samples" / "synthetic-stripe-subscriptions.csv"
DIVISOR = {"month": 1, "year": 12}


def when(text):
    return datetime.strptime(text, "%Y-%m-%d %H:%M") if text else None


def index(d):
    return d.year * 12 + d.month - 1


def start_of(i):
    return datetime(i // 12, i % 12 + 1, 1)


def panel(as_of_end):
    """{customer: {month: cents}} using the published definitions."""
    spans = []
    for r in csv.DictReader(io.StringIO(EXPORT.read_text(encoding="utf-8"))):
        begin, trial = when(r["Start Date (UTC)"]), when(r["Trial End (UTC)"])
        if trial and trial > begin:
            begin = trial
        end = when(r["Ended At (UTC)"])
        if r["Status"] == "unpaid":
            end = when(r["Current Period Start (UTC)"])
        if begin >= as_of_end or (end and end <= begin):
            continue
        cents = Fraction(r["Amount"]) * 100 * int(r["Quantity"]) / DIVISOR[r["Interval"]]
        spans.append((r["Customer ID"], begin, end, cents))
    first, last = min(index(s[1]) for s in spans), index(as_of_end) if as_of_end.day > 1 else index(as_of_end) - 1
    table = {}
    for customer, begin, end, cents in spans:
        for m in range(first, last + 1):
            point = min(start_of(m + 1), as_of_end)
            if begin < point and (end is None or end >= point):
                table.setdefault(customer, {}).setdefault(m, Fraction(0))
                table[customer][m] += cents
    return first, last, {c: {m: math.floor(v + Fraction(1, 2)) for m, v in row.items()} for c, row in table.items()}


@unittest.skipUnless(shutil.which("node"), "needs Node.js")
class CrossCheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "months.csv"
            done = subprocess.run(["node", str(ROOT / "cli.mjs"), str(EXPORT), "--as-of", "2026-11-30", "--csv", str(out)], capture_output=True, text=True, encoding="utf-8")
            if done.returncode == 1:
                raise AssertionError(done.stderr)
            rows = list(csv.reader(io.StringIO(out.read_text(encoding="utf-8-sig"))))
        split = next(i for i, r in enumerate(rows) if r and r[0] == "First paid")
        cls.months = [r for r in rows[1:split] if any(r)]
        cls.cohorts = [r for r in rows[split + 1:] if any(r)]
        first, last, table = panel(datetime(2026, 12, 1))
        db = cls.db = sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        db.execute("CREATE TABLE customers(customer_id TEXT PRIMARY KEY, signup_month INTEGER)")
        db.execute("CREATE TABLE subscriptions(customer_id TEXT, month INTEGER, mrr_cents INTEGER)")
        for customer, row in table.items():
            db.execute("INSERT INTO customers VALUES (?,?)", (customer, min(row) - first))
            db.executemany("INSERT INTO subscriptions VALUES (?,?,?)", [(customer, m - first, row.get(m, 0)) for m in range(first, last + 1)])

    @classmethod
    def tearDownClass(cls):
        cls.db.close()

    def sql(self, name):
        return [dict(r) for r in self.db.execute((ROOT / "sql" / name).read_text())]

    def test_every_month(self):
        cents = lambda text: round(float(text) * 100)
        theirs = self.sql("monthly_metrics.sql")
        self.assertEqual(len(theirs), len(self.months))
        self.assertGreater(len(theirs), 24)
        for ours, sql in zip(self.months, theirs):
            with self.subTest(ours[0]):
                _, _, _, new, back, up, down, lost, closing, opening_n, _, _, lost_n, end_n = ours
                self.assertEqual(cents(closing), sql["mrr_cents"])
                self.assertEqual(cents(new) + cents(back), sql["new_mrr"])
                self.assertEqual(cents(up), sql["expansion_mrr"])
                self.assertEqual(cents(down), sql["contraction_mrr"])
                self.assertEqual(cents(lost), sql["churned_mrr"])
                self.assertEqual((int(opening_n), int(lost_n), int(end_n)), (sql["opening_customers"], sql["churned_customers"], sql["active_customers"]))

    def test_every_cohort_cell(self):
        cells = {(r["cohort"], r["age_months"]): r["retained_customers"] for r in self.sql("cohort_retention.sql")}
        order = sorted({c for c, _ in cells})
        self.assertEqual(len(order), len(self.cohorts))
        compared = 0
        for cohort, row in zip(order, self.cohorts):
            for age, value in enumerate(v for v in row[2:] if v != ""):
                self.assertEqual(int(value), cells[(cohort, age)], (row[0], age))
                compared += 1
        self.assertEqual(compared, len(cells))


if __name__ == "__main__":
    unittest.main()
