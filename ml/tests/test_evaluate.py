import csv
from datetime import UTC, datetime, timedelta
from math import log2
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from ml.evaluate import Event, build_queries, co_view_counts, compare, load_events, quality


START = datetime(2026, 11, 1, tzinfo=UTC)
COLUMNS = (
    "event_id", "session_id", "product_id", "event_type",
    "occurred_at", "browsing_context", "received_at",
)


def sample_event(event_id, session, product, day, minute, kind="view"):
    timestamp = START + timedelta(days=day, minutes=minute)
    return Event(event_id, session, product, kind, timestamp, timestamp)


def write_export(path, rows):
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(COLUMNS)
        writer.writerows(rows)


class EvaluationTests(unittest.TestCase):
    def test_gift_ids_and_retry_availability(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "events.csv"
            write_export(path, [
                ("a", "s", "p", "view", "2026-11-01T00:00Z", "regular", "2026-11-01T00:03Z"),
                ("a", "s", "p", "view", "2026-11-01T00:00Z", "regular", "2026-11-01T00:02Z"),
                ("b", "s", "p", "view", "2026-11-01T00:00Z", "regular", ""),
                ("b", "s", "p", "view", "2026-11-01T00:00Z", "gift", ""),
            ])
            (event,) = load_events(path)
            self.assertEqual(event.event_id, "a")
            self.assertEqual(event.available_at, START + timedelta(minutes=2))

    def test_conflicting_regular_retry_is_rejected(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "events.csv"
            write_export(path, [
                ("a", "s", "p", "view", "2026-11-01T00:00Z", "regular", ""),
                ("a", "s", "different", "view", "2026-11-01T00:00Z", "regular", ""),
            ])
            with self.assertRaisesRegex(ValueError, "conflicting payload"):
                load_events(path)

    def test_context_uses_prior_views_and_requires_complete_outcome_window(self):
        events = [
            sample_event("1", "s", "anchor", 1, 0),
            sample_event("2", "s", "known", 1, 4),
            sample_event("3", "s", "future-view", 1, 5),
            sample_event("4", "s", "too-early", 1, 4, "cart_add"),
            sample_event("5", "s", "target", 1, 5, "cart_add"),
            sample_event("6", "s", "too-late", 1, 35, "demo_purchase"),
            sample_event("7", "truncated", "anchor", 1, 10),
            sample_event("8", "truncated", "target", 1, 20, "cart_add"),
            Event(
                "9", "s", "late-receipt", "cart_add", START + timedelta(days=1, minutes=4),
                START + timedelta(days=1, minutes=6),
            ),
        ]

        split_end = START + timedelta(days=1, minutes=35)
        self.assertEqual(list(build_queries(events, split_end)), [(('known', 'anchor'), {'target'})])

    def test_co_view_counts_each_supporting_session_once_across_anchors(self):
        counts = co_view_counts(
            ("a", "b"),
            {"one": {"a", "b", "c"}, "two": {"a", "d"}},
            {"a": {"one", "two"}, "b": {"one"}},
        )
        self.assertEqual(counts, {"a": 1, "b": 1, "c": 1, "d": 1})

    def test_validation_events_never_update_test_baselines_or_catalog(self):
        events = [sample_event("anchor", "pair", "anchor", 0, 0),
                  sample_event("target", "pair", "target", 0, 1)]
        events += [
            sample_event(f"popular-{product}-{repeat}", f"popular-{product}", f"other-{product}", 0, repeat)
            for product in range(11) for repeat in range(2)
        ]
        events += [
            sample_event("val-anchor", "val", "anchor", 1, 0),
            sample_event("val-target", "val", "target", 1, 7, "cart_add"),
            sample_event("val-new", "val", "new", 1, 8),
            sample_event("test-anchor", "test", "anchor", 2, 0),
            sample_event("test-new", "test", "new", 2, 7, "demo_purchase"),
        ]

        results = compare(events, START + timedelta(days=1), START + timedelta(days=2), START + timedelta(days=3))
        val_pop, val_co_view, test_pop, test_co_view = results
        self.assertEqual((val_pop.recall, val_co_view.recall), (0.0, 1.0))
        self.assertEqual((test_pop.shortlist_recall, test_co_view.shortlist_recall), (0.0, 0.0))
        self.assertEqual((test_pop.recall, test_co_view.recall), (0.0, 0.0))
        self.assertAlmostEqual(val_co_view.coverage, 10 / 13)

    def test_binary_ndcg_and_recall_include_unretrieved_target(self):
        recall, ndcg = quality(["miss", "hit"], {"hit", "cold-item"})
        self.assertEqual(recall, 0.5)
        self.assertAlmostEqual(ndcg, (1 / log2(3)) / (1 + 1 / log2(3)))

    def test_command_prints_both_baselines_and_input_fingerprint(self):
        events = [
            sample_event("1", "fit", "anchor", 0, 0),
            sample_event("2", "fit", "target", 0, 1),
            sample_event("3", "val", "anchor", 1, 0),
            sample_event("4", "val", "target", 1, 10, "cart_add"),
            sample_event("5", "test", "anchor", 2, 0),
            sample_event("6", "test", "target", 2, 10, "demo_purchase"),
        ]
        with TemporaryDirectory() as directory:
            path = Path(directory) / "events.csv"
            write_export(path, [
                (event.event_id, event.session_id, event.product_id, event.event_type,
                 event.occurred_at.isoformat(), "regular", "")
                for event in events
            ])
            completed = subprocess.run([
                sys.executable, "-B", "-m", "ml.evaluate", "--events", str(path),
                "--train-end", "2026-11-02T00:00Z", "--validation-end", "2026-11-03T00:00Z",
                "--test-end", "2026-11-04T00:00Z",
            ], capture_output=True, text=True, check=True)

        self.assertRegex(completed.stdout, r"Normalized CSV SHA-256 [a-f0-9]{64}")
        self.assertIn("| validation | popularity | 1 |", completed.stdout)
        self.assertIn("| test | co_view | 1 |", completed.stdout)
