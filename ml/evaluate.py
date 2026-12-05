"""Compare frozen popularity and co-view baselines on a normalized event export."""

import argparse
from collections import Counter, defaultdict
from collections.abc import Iterator
import csv
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
import hashlib
from itertools import chain, islice
from math import ceil, log2
from pathlib import Path
import platform
from statistics import fmean
from time import perf_counter_ns


TOP_K = 10
CANDIDATE_LIMIT = 100
CONTEXT_WINDOW = timedelta(minutes=5)
OUTCOME_WINDOW = timedelta(minutes=30)
CONVERSION_EVENTS = {"cart_add", "demo_purchase"}
EVENT_TYPES = CONVERSION_EVENTS | {"impression", "view", "dwell", "click", "skip"}
REQUIRED_COLUMNS = {
    "event_id", "session_id", "product_id", "event_type", "occurred_at", "browsing_context"
}


@dataclass(frozen=True)
class Event:
    event_id: str
    session_id: str
    product_id: str
    event_type: str
    occurred_at: datetime
    available_at: datetime


@dataclass(frozen=True)
class Result:
    split: str
    baseline: str
    queries: int
    recall: float
    ndcg: float
    coverage: float
    shortlist_recall: float
    p95_ms: float


def parse_time(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    if parsed.utcoffset() is None:
        raise ValueError("timestamps must include a UTC offset")
    return parsed.astimezone(UTC)


def load_events(path: Path) -> list[Event]:
    """Exclude gift activity and collapse retries to first availability."""
    by_id: dict[str, Event] = {}
    gift_ids: set[str] = set()
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.DictReader(file)
        missing = REQUIRED_COLUMNS - set(rows.fieldnames or ())
        if missing:
            raise ValueError(f"missing columns: {', '.join(sorted(missing))}")
        for row in rows:
            scope = row["browsing_context"]
            if scope == "gift" or (row.get("gift_profile_id") or "").strip():
                if event_id := row["event_id"]:
                    gift_ids.add(event_id)
                continue
            try:
                if scope != "regular":
                    raise ValueError("browsing_context must be regular or gift")
                if any(not row[column] or not row[column].strip() for column in REQUIRED_COLUMNS):
                    raise ValueError("required event fields cannot be blank")
                event_type = row["event_type"]
                if event_type not in EVENT_TYPES:
                    raise ValueError(f"unknown event_type: {event_type}")
                occurred_at = parse_time(row["occurred_at"])
                received_at = parse_time(row["received_at"]) if row.get("received_at") else occurred_at
                event = Event(
                    row["event_id"], row["session_id"], row["product_id"], event_type,
                    occurred_at, max(occurred_at, received_at),
                )
                previous = by_id.get(event.event_id)
                if previous is not None and (
                    previous.session_id, previous.product_id, previous.event_type, previous.occurred_at
                ) != (event.session_id, event.product_id, event.event_type, event.occurred_at):
                    raise ValueError("conflicting payload for a repeated event_id")
                if previous is None or event.available_at < previous.available_at:
                    by_id[event.event_id] = event
            except ValueError as error:
                raise ValueError(f"line {rows.line_num}: {error}") from error
    return sorted(
        (event for event in by_id.values() if event.event_id not in gift_ids),
        key=lambda event: (event.available_at, event.event_id),
    )


def build_queries(
    events: list[Event], split_end: datetime
) -> Iterator[tuple[tuple[str, ...], set[str]]]:
    sessions: dict[str, list[Event]] = defaultdict(list)
    for event in events:
        sessions[event.session_id].append(event)

    for session in sessions.values():
        views = sorted(
            (event for event in session if event.event_type == "view"),
            key=lambda event: (event.available_at, event.event_id),
        )
        if not views:
            continue
        prediction_at = views[0].available_at + CONTEXT_WINDOW
        outcome_end = prediction_at + OUTCOME_WINDOW
        if outcome_end > split_end:
            continue
        anchors = tuple(islice(dict.fromkeys(
            event.product_id for event in reversed(views) if event.available_at < prediction_at
        ), 5))
        relevant = {
            event.product_id for event in session
            if event.event_type in CONVERSION_EVENTS
            and prediction_at <= event.occurred_at
            and event.available_at < outcome_end
        }
        if relevant:
            yield anchors, relevant


def co_view_counts(
    anchors: tuple[str, ...],
    views_by_session: dict[str, set[str]],
    sessions_by_item: dict[str, set[str]],
) -> Counter[str]:
    matches: dict[str, set[str]] = defaultdict(set)
    for item in anchors:
        for session_id in sessions_by_item.get(item, ()):
            matches[session_id].add(item)

    counts: Counter[str] = Counter()
    for session_id, matched_anchors in matches.items():
        viewed = views_by_session[session_id]
        counts.update(viewed - matched_anchors if len(matched_anchors) == 1 else viewed)
    return counts


def quality(ranked: list[str], relevant: set[str]) -> tuple[float, float]:
    discounts = [1 / log2(position + 2) for position, item in enumerate(ranked) if item in relevant]
    ideal = sum(1 / log2(position + 2) for position in range(min(TOP_K, len(relevant))))
    return len(discounts) / len(relevant), sum(discounts) / ideal


def compare(
    events: list[Event], train_end: datetime, validation_end: datetime, test_end: datetime
) -> list[Result]:
    if not train_end < validation_end < test_end:
        raise ValueError("expected train_end < validation_end < test_end")
    train = [event for event in events if event.available_at < train_end]
    if not train:
        raise ValueError("training split has no eligible events")

    catalog = {event.product_id for event in train}
    popularity: Counter[str] = Counter()
    views_by_session: dict[str, set[str]] = defaultdict(set)
    sessions_by_item: dict[str, set[str]] = defaultdict(set)
    popularity_start = train_end - timedelta(days=7)
    for event in train:
        if event.event_type != "view":
            continue
        views_by_session[event.session_id].add(event.product_id)
        sessions_by_item[event.product_id].add(event.session_id)
        if event.available_at >= popularity_start:
            popularity[event.product_id] += 1

    popularity_order = sorted(catalog, key=lambda item: (-popularity[item], item))[:CANDIDATE_LIMIT]
    results = []
    for split, start, end in (
        ("validation", train_end, validation_end), ("test", validation_end, test_end)
    ):
        by_model = {"popularity": [], "co_view": []}
        covered = {name: set() for name in by_model}
        shortlist_recalls = []
        split_events = [event for event in events if start <= event.available_at < end]
        for anchors, relevant in build_queries(split_events, end):
            co_views = co_view_counts(anchors, views_by_session, sessions_by_item)
            co_view_order = sorted(co_views, key=lambda item: (-co_views[item], -popularity[item], item))
            shortlist = list(islice(dict.fromkeys(chain(
                popularity_order[: CANDIDATE_LIMIT // 2],
                co_view_order[: CANDIDATE_LIMIT // 2],
                popularity_order,
            )), CANDIDATE_LIMIT))
            shortlist_recalls.append(len(relevant.intersection(shortlist)) / len(relevant))
            for name, score in (("popularity", Counter()), ("co_view", co_views)):
                started = perf_counter_ns()
                ranked = sorted(shortlist, key=lambda item: (-score[item], -popularity[item], item))[:TOP_K]
                elapsed = (perf_counter_ns() - started) / 1_000_000
                recall, ndcg = quality(ranked, relevant)
                by_model[name].append((recall, ndcg, elapsed))
                covered[name].update(ranked)

        if not shortlist_recalls:
            raise ValueError(f"{split} split has no complete sessions with a cart or purchase outcome")
        for name, observations in by_model.items():
            recall, ndcg, latency = zip(*observations)
            results.append(Result(
                split, name, len(observations), fmean(recall), fmean(ndcg),
                len(covered[name]) / len(catalog), fmean(shortlist_recalls),
                sorted(latency)[ceil(0.95 * len(latency)) - 1],
            ))
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--events", type=Path, required=True, help="approved normalized CSV export")
    parser.add_argument("--train-end", type=parse_time, required=True)
    parser.add_argument("--validation-end", type=parse_time, required=True)
    parser.add_argument("--test-end", type=parse_time, required=True)
    args = parser.parse_args()
    try:
        events = load_events(args.events)
        results = compare(events, args.train_end, args.validation_end, args.test_end)
        with args.events.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
    except (OSError, ValueError) as error:
        parser.exit(2, f"Evaluation failed: {error}\n")

    print(f"Normalized CSV SHA-256 {digest}")
    print(f"UTC cutoffs {args.train_end.isoformat()}, {args.validation_end.isoformat()}, {args.test_end.isoformat()}")
    print(f"Timing environment {platform.platform()}, {platform.machine()}, Python {platform.python_version()}")
    print("| Split | Baseline | Queries | Recall@10 | NDCG@10 | Coverage | Shortlist recall | Ranking p95 (ms) |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for result in results:
        print(
            f"| {result.split} | {result.baseline} | {result.queries} | {result.recall:.6f} | "
            f"{result.ndcg:.6f} | {result.coverage:.6f} | {result.shortlist_recall:.6f} | {result.p95_ms:.6f} |"
        )


if __name__ == "__main__":
    main()
