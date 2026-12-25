# Changelog

A change to any calculated result counts as a breaking change and is listed here.

## 0.1.0

- New: revenue check at the site root. Reads Stripe exports, monthly MRR tables and other CSV files.
- New: compares the seller's claims with the file, and MRR with payments received.
- New: command line, saved reports, CSV files and repeatable projects.
- Changed: the site root used to redirect to `/frontend/`. The SQL dashboard is still at `/frontend/`.
- New: every report accounts for every row and shows the working behind each number.
- New: an error report without customer details.
- New: Apache License 2.0.
