from datetime import UTC, datetime, timedelta
import unittest

from backend.feed_ranking import Candidate, RankingSignal, SessionEvent, build_pages, rank_candidates


class FeedRankingTests(unittest.TestCase):
    now = datetime(2026, 11, 29, 12, tzinfo=UTC)
    popular = frozenset({"popularity"})

    def test_recent_views_shift_the_first_page_and_record_the_real_signal(self):
        candidates = [
            Candidate("kettle", "kitchen", self.popular, recent_views=18),
            Candidate("earbuds", "electronics", self.popular, recent_views=4),
        ]
        before = build_pages(rank_candidates(candidates, [], as_of=self.now), page_size=1)
        events = [
            SessionEvent(product, "electronics", "view", self.now - timedelta(minutes=minute))
            for minute, product in enumerate(("laptop", "monitor", "mouse"), start=1)
        ]
        after = build_pages(rank_candidates(candidates, events, as_of=self.now), page_size=1)

        self.assertEqual(before[0][0].product_id, "kettle")
        self.assertEqual(after[0][0].product_id, "earbuds")
        self.assertEqual(after[0][0].score, 28)
        self.assertEqual(
            after[0][0].scoring_signals,
            (RankingSignal("popularity", 4, 4), RankingSignal("category_affinity", 3, 24)),
        )

    def test_new_session_uses_only_popularity_and_keeps_raw_count_tiebreak(self):
        candidates = [
            Candidate("a", "kitchen", self.popular, recent_views=30),
            Candidate("b", "kitchen", self.popular | {"co_view"}, 40, 100),
            Candidate("c", "electronics", frozenset({"category_affinity"})),
        ]

        ranked = rank_candidates(candidates, [], as_of=self.now)

        self.assertEqual([item.product_id for item in ranked], ["b", "a"])
        self.assertEqual(ranked[0].candidate_sources, ("popularity",))
        self.assertEqual(ranked[0].scoring_signals, (RankingSignal("popularity", 40, 20),))

    def test_duplicate_candidates_merge_sources_without_double_counting_aggregates(self):
        candidates = [
            Candidate("mouse", "electronics", self.popular, recent_views=3),
            Candidate("mouse", "electronics", frozenset({"co_view"}), 3, 12),
            Candidate("mouse", "electronics", frozenset({"category_affinity"})),
        ]
        events = [SessionEvent("keyboard", "electronics", "view", self.now)]

        (item,) = rank_candidates(candidates, events, as_of=self.now)

        self.assertEqual(item.candidate_sources, ("category_affinity", "co_view", "popularity"))
        self.assertEqual(item.scoring_signals[-1], RankingSignal("co_view", 12, 20))
        self.assertEqual(item.score, 31)

    def test_only_recent_events_in_the_requested_context_can_change_the_feed(self):
        candidates = [
            Candidate("earbuds", "electronics", self.popular, recent_views=4),
            Candidate("kettle", "kitchen", self.popular, recent_views=18),
        ]
        events = [
            SessionEvent("kettle", "kitchen", "skip", self.now, "gift"),
            SessionEvent("earbuds", "electronics", "demo_purchase", self.now, "gift"),
            SessionEvent("earbuds", "electronics", "demo_purchase", self.now + timedelta(seconds=1)),
            SessionEvent("earbuds", "electronics", "demo_purchase", self.now - timedelta(minutes=31)),
        ]

        regular = rank_candidates(candidates, events, as_of=self.now)
        gift = rank_candidates(candidates, events, as_of=self.now, browsing_context="gift")

        self.assertEqual([item.product_id for item in regular], ["kettle", "earbuds"])
        self.assertEqual([item.product_id for item in gift], ["earbuds"])
        self.assertEqual(gift[0].score, 28)

    def test_diversity_defers_excess_items_without_repeats_or_drops(self):
        candidates = [Candidate(f"a{index}", None, self.popular, 10) for index in range(5)]
        candidates += [Candidate("b1", "books", self.popular, 3)]

        ranked = rank_candidates(candidates, [], as_of=self.now)
        pages = build_pages(ranked, page_size=4, category_limit=2)

        self.assertEqual(
            [[item.product_id for item in page] for page in pages],
            [["a0", "a1", "b1"], ["a2", "a3"], ["a4"]],
        )

    def test_empty_shortlist_and_invalid_page_sizes(self):
        self.assertEqual(build_pages([]), ())
        for options in ({"page_size": 0}, {"category_limit": 0}):
            with self.subTest(options=options), self.assertRaises(ValueError):
                build_pages([], **options)
