import csv
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backend.feed_ranking import Candidate, SessionEvent, explain_recommendation, rank_candidates
from backend.shopper_controls import ShopperProfile
from ml.evaluate import load_events


class ShopperControlsTests(unittest.TestCase):
    now = datetime(2026, 11, 29, 12, tzinfo=UTC)
    popular = frozenset({"popularity"})

    def setUp(self):
        self.profile = ShopperProfile()
        self.candidates = [
            Candidate("kettle", "kitchen", self.popular, 18),
            Candidate("earbuds", "electronics", self.popular | {"category_affinity"}, 3),
            Candidate("speaker", "electronics", frozenset({"co_view"}), 0, 10, frozenset({"phone"})),
        ]
        self.view = SessionEvent("phone", "electronics", "view", self.now - timedelta(minutes=3))

    def test_deleted_interest_requires_consent_and_new_activity(self):
        old_events = [self.view] + [
            SessionEvent(product, "electronics", "view", self.now - timedelta(minutes=minute))
            for minute, product in ((2, "laptop"), (1, "mouse"))
        ]
        initial = rank_candidates(self.candidates, old_events, as_of=self.now, profile=self.profile)
        self.assertEqual(initial[0].product_id, "speaker")
        self.profile.delete_interest("electronics")
        with self.assertRaisesRegex(ValueError, "new activity"):
            self.profile.set_weight("electronics", 8, last_activity_at=self.view.occurred_at)

        blocked = rank_candidates(self.candidates, old_events, as_of=self.now, profile=self.profile)
        self.assertEqual([item.product_id for item in blocked], ["kettle", "earbuds"])
        self.assertEqual(blocked[1].candidate_sources, ("popularity",))
        self.assertEqual(explain_recommendation(blocked[1]), ("This product had 3 recent views.",))

        consent_at = self.now + timedelta(minutes=1)
        self.profile.allow_learning("electronics", consent_at)
        with self.assertRaisesRegex(ValueError, "new activity"):
            self.profile.set_weight("electronics", 8, last_activity_at=consent_at)
        at_consent = SessionEvent("phone", "electronics", "demo_purchase", consent_at)
        after_consent = consent_at + timedelta(seconds=1)
        self.assertEqual(
            rank_candidates(self.candidates, old_events + [at_consent], as_of=after_consent, profile=self.profile),
            blocked,
        )

        new_view = SessionEvent("phone", "electronics", "view", after_consent)
        learned = rank_candidates(self.candidates, old_events + [new_view], as_of=after_consent, profile=self.profile)
        self.assertEqual(learned[0].product_id, "speaker")
        self.assertEqual(learned[0].score, 28)

    def test_sliders_hide_and_reset_take_effect_on_next_ranking(self):
        self.profile.set_weight("electronics", 8)
        boosted = rank_candidates(self.candidates, [self.view], as_of=self.now, profile=self.profile)
        self.assertEqual([item.product_id for item in boosted], ["speaker", "earbuds", "kettle"])
        weight_reason = "Your interest setting for this category was 8 out of 8."
        self.assertIn(weight_reason, explain_recommendation(boosted[1]))

        self.profile.set_weight("electronics", 0)
        lowered = rank_candidates(self.candidates, [self.view], as_of=self.now, profile=self.profile)
        self.assertEqual([item.product_id for item in lowered], ["speaker", "kettle", "earbuds"])
        self.assertEqual(lowered[2].score, 3)
        self.profile.hide_product("kettle")
        hidden = rank_candidates(self.candidates, [], as_of=self.now, profile=self.profile)
        self.assertEqual([item.product_id for item in hidden], ["earbuds"])
        self.assertEqual(self.profile.revision, 3)

        self.profile.delete_interest("appliances")
        self.profile.reset(self.now)
        reset = rank_candidates(self.candidates, [self.view], as_of=self.now, profile=self.profile)
        self.assertEqual([item.product_id for item in reset], ["kettle", "earbuds"])
        self.assertEqual(self.profile.overrides, {})
        self.assertEqual(self.profile.learning_after, {"appliances": None})
        self.assertIn(weight_reason, explain_recommendation(boosted[1]))

    def test_gift_activity_leaves_main_ranking_and_training_input_unchanged(self):
        gift = ShopperProfile.start_gift(self.now)
        gift.hide_product("kettle")
        unchanged = deepcopy(self.profile)
        stamped_gift = SessionEvent("phone", "electronics", "demo_purchase", self.now, "gift", gift.gift_profile_id)
        replay = SessionEvent("phone", "electronics", "demo_purchase", self.now, "regular", gift.gift_profile_id)
        events = [self.view, stamped_gift, replay]

        before = rank_candidates(self.candidates, [self.view], as_of=self.now, profile=self.profile)
        during = rank_candidates(self.candidates, events, as_of=self.now, profile=gift)
        after = rank_candidates(self.candidates, events, as_of=self.now, profile=self.profile)
        self.assertEqual(during[0].product_id, "earbuds")
        self.assertEqual(during[0].score, 27)
        self.assertEqual(after, before)
        self.assertEqual(self.profile, unchanged)

        with TemporaryDirectory() as directory:
            path = Path(directory) / "events.csv"
            with path.open("w", encoding="utf-8", newline="") as file:
                writer = csv.writer(file)
                writer.writerow(("event_id", "session_id", "product_id", "event_type", "occurred_at",
                                 "browsing_context", "gift_profile_id"))
                writer.writerow(("main", "session", "phone", "view", self.view.occurred_at.isoformat(), "regular", ""))
            training_before = load_events(path)
            with path.open("a", encoding="utf-8", newline="") as file:
                writer = csv.writer(file)
                for event in (stamped_gift, replay):
                    writer.writerow(("gift", "session", event.product_id, event.event_type,
                                     event.occurred_at.isoformat(), event.browsing_context, event.gift_profile_id))
            self.assertEqual(load_events(path), training_before)

    def test_reopened_gift_profile_starts_empty_and_old_one_expires(self):
        gift = ShopperProfile.start_gift(self.now)
        event = SessionEvent("phone", "electronics", "demo_purchase", self.now, "gift", gift.gift_profile_id)
        new_gift = ShopperProfile.start_gift(self.now + timedelta(minutes=1))
        self.assertNotEqual(gift.gift_profile_id, new_gift.gift_profile_id)
        current = rank_candidates(self.candidates, [event], as_of=self.now + timedelta(minutes=1), profile=new_gift)
        self.assertEqual(current[0].product_id, "kettle")
        with self.assertRaisesRegex(ValueError, "expired"):
            rank_candidates(self.candidates, [event], as_of=self.now + timedelta(hours=1), profile=gift)

    def test_explanations_require_recorded_scoring_evidence(self):
        candidate = Candidate("sample", "kitchen", self.popular)
        (item,) = rank_candidates([candidate], [], as_of=self.now, profile=self.profile)
        self.assertEqual(item.candidate_sources, ("popularity",))
        self.assertEqual(explain_recommendation(item), ())
