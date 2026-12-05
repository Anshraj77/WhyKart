"""Score and page a bounded catalog shortlist using recent session activity."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Literal

from .shopper_controls import BrowsingContext, MAX_INTEREST_WEIGHT, ShopperProfile


CandidateSource = Literal["popularity", "category_affinity", "co_view"]
SignalName = CandidateSource | Literal["interest_override"]
SESSION_LOOKBACK = timedelta(minutes=30)
AFFINITY_WEIGHTS = {"view": 1, "cart_add": 2, "demo_purchase": 3}


@dataclass(frozen=True)
class Candidate:
    product_id: str
    category: str | None
    sources: frozenset[CandidateSource]
    recent_views: int = 0
    co_view_sessions: int = 0
    co_view_anchors: frozenset[str] = frozenset()


@dataclass(frozen=True)
class SessionEvent:
    product_id: str
    category: str | None
    event_type: str
    occurred_at: datetime
    browsing_context: BrowsingContext = "regular"
    gift_profile_id: str | None = None


@dataclass(frozen=True)
class RankingSignal:
    name: SignalName
    value: int
    points: int


@dataclass(frozen=True)
class Recommendation:
    product_id: str
    category: str | None
    score: int
    candidate_sources: tuple[CandidateSource, ...]
    scoring_signals: tuple[RankingSignal, ...]


def rank_candidates(
    candidates: Iterable[Candidate],
    session_events: Iterable[SessionEvent],
    *,
    as_of: datetime,
    browsing_context: BrowsingContext | None = None,
    profile: ShopperProfile | None = None,
) -> list[Recommendation]:
    """Return one recommendation per product with its scoring evidence."""
    context = browsing_context or (profile.browsing_context if profile is not None else "regular")
    if profile is not None:
        if context != profile.browsing_context:
            raise ValueError("browsing context does not match the profile")
        if profile.expires_at is not None and as_of >= profile.expires_at:
            raise ValueError("gift profile has expired")

    cutoff = as_of - SESSION_LOOKBACK
    affinity: Counter[str] = Counter()
    skipped = set(profile.hidden_products) if profile is not None else set()
    eligible_anchors: set[str] = set()
    has_recent_interest = False
    for event in session_events:
        if (
            event.browsing_context != context
            or not cutoff <= event.occurred_at <= as_of
        ):
            continue
        if profile is not None:
            if not profile.permits_event(
                event.category, event.occurred_at, event.browsing_context, event.gift_profile_id
            ):
                continue
        elif event.gift_profile_id is not None:
            continue

        if event.event_type == "skip":
            skipped.add(event.product_id)
        if event.event_type == "view":
            eligible_anchors.add(event.product_id)
        weight = AFFINITY_WEIGHTS.get(event.event_type, 0)
        if weight:
            has_recent_interest = True
            if event.category is not None:
                affinity[event.category] += weight

    overrides = profile.overrides if profile is not None else {}
    has_recent_interest = has_recent_interest or any(overrides.values())
    unique: dict[str, Candidate] = {}
    for candidate in candidates:
        if candidate.product_id in skipped:
            continue
        if profile is not None:
            sources = candidate.sources
            category = candidate.category
            category_weight = overrides.get(category, affinity[category]) if category is not None else 0
            if category_weight == 0:
                sources = sources - {"category_affinity"}
            if not candidate.co_view_anchors or not candidate.co_view_anchors <= eligible_anchors:
                sources = sources - {"co_view"}
                candidate = replace(candidate, co_view_sessions=0)
            if not sources:
                continue
            candidate = replace(candidate, sources=sources)

        previous = unique.get(candidate.product_id)
        if previous is None:
            unique[candidate.product_id] = candidate
            continue
        if previous.category != candidate.category:
            raise ValueError(f"Inconsistent catalog category for product {candidate.product_id}")
        unique[candidate.product_id] = Candidate(
            product_id=candidate.product_id,
            category=candidate.category,
            sources=previous.sources | candidate.sources,
            recent_views=max(previous.recent_views, candidate.recent_views),
            co_view_sessions=max(previous.co_view_sessions, candidate.co_view_sessions),
        )

    recommendations = []
    for candidate in unique.values():
        sources = candidate.sources
        co_view_sessions = candidate.co_view_sessions
        if not has_recent_interest:
            if "popularity" not in sources:
                continue
            sources = frozenset({"popularity"})
            co_view_sessions = 0

        category_name: SignalName = "category_affinity"
        category_weight = affinity[candidate.category] if candidate.category is not None else 0
        if candidate.category is not None and candidate.category in overrides:
            category_name = "interest_override"
            category_weight = overrides[candidate.category]
        signals = (
            RankingSignal("popularity", candidate.recent_views, min(candidate.recent_views, 20)),
            RankingSignal(category_name, category_weight, 8 * min(category_weight, MAX_INTEREST_WEIGHT)),
            RankingSignal("co_view", co_view_sessions, 2 * min(co_view_sessions, 10)),
        )
        recommendations.append(
            Recommendation(
                product_id=candidate.product_id,
                category=candidate.category,
                score=sum(signal.points for signal in signals),
                candidate_sources=tuple(sorted(sources)),
                scoring_signals=tuple(signal for signal in signals if signal.points),
            )
        )

    return sorted(
        recommendations,
        key=lambda item: (-item.score, -unique[item.product_id].recent_views, item.product_id),
    )


def explain_recommendation(recommendation: Recommendation) -> tuple[str, ...]:
    """Render the evidence saved with a recommendation."""
    reasons = []
    for signal in recommendation.scoring_signals:
        if signal.name == "popularity" and signal.points > 0:
            noun = "view" if signal.value == 1 else "views"
            reasons.append(f"This product had {signal.value} recent {noun}.")
        elif signal.name == "category_affinity" and signal.points > 0:
            reasons.append("Recent activity in this category contributed to its score.")
        elif signal.name == "co_view" and signal.points > 0:
            reasons.append("Shoppers viewed this product in sessions with items you recently viewed.")
        elif signal.name == "interest_override" and signal.points > 0:
            reasons.append(f"Your interest setting for this category was {signal.value} out of 8.")
    return tuple(reasons)


def build_pages(
    ranked: Iterable[Recommendation], *, page_size: int = 12, category_limit: int = 3
) -> tuple[tuple[Recommendation, ...], ...]:
    """Build immutable pages, deferring excess products to the next page."""
    if page_size < 1 or category_limit < 1:
        raise ValueError("page_size and category_limit must be positive")

    remaining = list(ranked)
    pages = []
    while remaining:
        counts: Counter[str | None] = Counter()
        page = []
        deferred = []
        for item in remaining:
            if len(page) == page_size or counts[item.category] == category_limit:
                deferred.append(item)
                continue
            page.append(item)
            counts[item.category] += 1
        pages.append(tuple(page))
        remaining = deferred
    return tuple(pages)
