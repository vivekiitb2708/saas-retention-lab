"""Compare acquisition channels at a common three-month cohort age."""
from main import ROOT, generate

with generate() as db:
    rows = db.execute("""
        SELECT c.channel, COUNT(*), SUM(s.mrr_cents > 0)
        FROM customers c
        JOIN subscriptions s ON s.customer_id = c.customer_id
          AND s.month = c.signup_month + 3
        GROUP BY c.channel ORDER BY c.channel
    """).fetchall()
    assert sum(row[1] for row in rows) == db.execute(
        "SELECT COUNT(*) FROM customers WHERE signup_month <= 8"
    ).fetchone()[0]

lines = ["# Acquisition channel retention", "",
         "Which channels warrant a closer look after three months?", "",
         "| Channel | Eligible customers | Active at month 3 | Retention |",
         "|---|---:|---:|---:|"]
lines += [f"| {channel} | {total} | {active} | {active / total:.1%} |"
          for channel, total, active in rows]
lines += ["", "Each customer gets the same three-month observation window. "
          "Later cohorts without that much follow-up are excluded. The simulator assigns "
          "different churn rates by channel, so the ranking is a check on the simulation. "
          "For a real budget decision, compare acquisition cost and retained revenue before reallocating spend."]
report = "\n".join(lines) + "\n"
(ROOT / "reports" / "CASE_STUDY.md").write_text(report, encoding="utf-8")
print(report)
