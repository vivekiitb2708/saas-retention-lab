# Your first extension

1. Run the pipeline and tests. Open reports/RESULTS.md.
2. Explain why a refund in February can make February net revenue negative even if the sale occurred in January.
3. Add `sql/refund_rates.sql`: per-product returned units / purchased units, including only completed events. Document the observation-window limitation.
4. Compare concentration using gross sales versus net revenue. Identify when negative net balances make cumulative percentages hard to interpret.
5. Add one independent hand-calculated test for your query.
6. Write MY_CONTRIBUTION.md with your question, query, actual result, interpretation, limitations and AI help used.

Questions to answer: Does two line items mean two orders? Does a refund make a repeat customer? Why do missing months matter for LAG(12)? Why is revenue different from profit? What would you need to recommend stocking more of a product?

Next improvement: use a permitted real public dataset and document its exact source, license, cleaning decisions and how its schema maps to this one. Recalculate all findings.
