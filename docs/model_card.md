# WhyKart Phase 4 model card

**Status:** The offline popularity and co-view evaluator is implemented. There are no real-run comparison results or promoted model artifacts in this checkout. The approved interaction export, integrated serving stack, and ML runtimes are unavailable here.

## Task and data

Rank a shared set of candidate items for a future cart add or demo purchase. A distinct item with either action in the outcome window is a binary positive. The standalone evaluator expects an approved normalized CSV with `event_id`, `session_id`, `product_id`, `event_type`, `occurred_at`, and `browsing_context`. Optional `received_at` captures delayed delivery. Use the event names in [the Phase 2 event contract](sql.md) and ISO 8601 timestamps with offsets. Keep the data export outside version control. Record source permissions, normalization, and the SHA-256 of the evaluated file.

## Split and leakage controls

- Fit both baselines using the period before `train_end`. Validation spans `[train_end, validation_end)` and test spans `[validation_end, test_end)`. Catalog eligibility, training counts, and co-view relationships freeze at `train_end` for both evaluations. The held-out test period is for final reporting after tuning on validation.
- Split and order by availability, the later of occurrence and API receipt when both exist. Public exports without receipt times use occurrence time as an offline approximation. Deduplicate retries and exclude IDs stamped as gift before fitting or evaluation.
- Make one prediction per session and split, five minutes after the first available view. Candidate anchors are up to five distinct items available strictly before prediction. A cart or purchase becomes a label if it occurs at or after prediction and is available within the next 30 minutes. The entire outcome window must fit in the split. The current ranking metrics use only queries with an observed positive, so they do not measure conversion calibration or performance across all visits.
- Each query uses the same shortlist of up to 100 train-catalog items for both baselines. Take up to 50 popular and 50 co-view items, deduplicate, then fill from popularity. Popularity counts views in the seven days before the training cutoff. Co-view scores count distinct training sessions linking the item to an anchor and use popularity to resolve ties. Cold target items stay in the Recall@10 denominator even when the shortlist cannot retrieve them.

## Comparison output

| Metric | Meaning |
| --- | --- |
| Recall@10 | Fraction of the query's positive items retrieved in its first 10 results, averaged across queries. |
| NDCG@10 | Ranking quality relative to the ideal binary relevance order. A positive contributes more near the top. |
| Coverage | Distinct items returned in the top 10 across queries divided by the frozen training catalog size. |
| Shortlist recall | Diagnostic upper bound on the relevance the ranker can recover before the top-10 cutoff. |
| Ranking p95 | 95th percentile of per-query ranking time in milliseconds on the shared shortlist. This benchmark measures ranking compute. Retrieval, feature loading, model startup, and HTTP latency need separate serving measurements. |

Run both baselines with the same export and recorded cutoffs. The command prints its input hash, UTC cutoffs, timing environment, and validation and test rows. Replace these example dates with cutoffs selected for the approved export. The evaluator keeps the selected data in memory, so start with a bounded export.

```powershell
python -B -m ml.evaluate --events '<approved-export.csv>' --train-end '2026-11-15T00:00:00Z' --validation-end '2026-11-22T00:00:00Z' --test-end '2026-11-29T00:00:00Z'
```

## Planned training and serving

1. Evaluate the two baselines before training. Fit item2vec on earlier training-period view sequences and store vectors by `(product_id, embedding_version)` in pgvector. Use the version that matches the deployed model bundle. For ranker training examples, freeze embedding and aggregate features at an earlier training cutoff or compute them from information available before each example. Keep validation and test events out of all fitted artifacts. [pgvector documentation](https://github.com/pgvector/pgvector)
2. Train a small PyTorch ranker for the binary conversion target on a shared shortlist. Compare it with both baselines using the same held-out queries, shortlist and metric code. Log the export hash, time boundaries, code revision, feature schema, seed, dependency versions, hardware, metrics, model artifact, and embedding version in MLflow. [MLflow Model Registry](https://mlflow.org/docs/latest/ml/model-registry/)
3. Use the saved immutable model version and matching embedding version in the Flask process. Give scoring a bounded deadline and keep concurrent work bounded so timeouts cannot accumulate. Fall back to the durable popularity order for unavailable or incompatible artifacts, timeouts, or model errors. Record the actual serving path and fallback reason. Measure serving behavior under failure before enabling the default model.
4. Use held-out NDCG@10 as the proposed primary promotion metric. Agree on the minimum improvement, Recall@10, coverage, and latency limits before opening the test results. Keep the baseline as default without measured improvement over both baselines and passing serving checks. Diagnose a failed promotion using shortlist recall, cold-item performance, and quality and latency deltas.

Historical interactions reflect the original shop's exposure policy. An unobserved action is an implicit negative for training, and these offline scores cannot establish a causal increase in cart adds or purchases.
