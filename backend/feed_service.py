"""Read candidate evidence and save the exact feed returned to the shopper."""

from collections import Counter
from dataclasses import asdict, replace
from datetime import datetime, timedelta
import json
from uuid import uuid4

from redis.exceptions import RedisError

from .feed_ranking import (
    AFFINITY_WEIGHTS, SESSION_LOOKBACK, Candidate, SessionEvent,
    build_pages, explain_recommendation, rank_candidates,
)
from .runtime import CATEGORY, PRODUCT_FIELDS, dump, product, query


def scoped_events(connection, session_id, scope, at):
    rows = query(
        connection, '''SELECT e.product_id, COALESCE(p.category_code, p.category_id) AS category,
                        e.event_type, e.occurred_at, e.browsing_context, e.gift_profile_id
                    FROM interaction_events e JOIN products p ON p.id=e.product_id
                    WHERE session_id=:session AND gift_profile_id=:scope AND occurred_at BETWEEN :cutoff AND :at
                      AND event_type IN ('view','cart_add','demo_purchase','skip')
                    ORDER BY occurred_at DESC, event_id DESC LIMIT 500''',
        session=session_id, scope=scope, cutoff=at-SESSION_LOOKBACK, at=at)
    return [SessionEvent(str(row.product_id), row.category, row.event_type, row.occurred_at,
                         row.browsing_context, row.gift_profile_id or None) for row in rows]


def recent_events(connection, session_id, profile, at):
    return scoped_events(connection, session_id, profile.gift_profile_id or '', at)


def session_key(session_id, scope):
    return f'whykart:session:{session_id}:{scope}'


def projected_events(redis, session_id, scope, version, at):
    projection = redis.hgetall(session_key(session_id, scope))
    if projection.get('revision') != str(version):
        return None
    events = []
    for row in json.loads(projection['events']):
        row['occurred_at'] = datetime.fromisoformat(row['occurred_at'])
        if at - SESSION_LOOKBACK <= row['occurred_at'] <= at:
            events.append(SessionEvent(**row))
    return events


def interest_details(events, profile):
    weights = Counter()
    latest = {}
    for event in events:
        if event.category and event.event_type in AFFINITY_WEIGHTS and profile.permits_event(
            event.category, event.occurred_at, event.browsing_context, event.gift_profile_id
        ):
            weights[event.category] += AFFINITY_WEIGHTS[event.event_type]
            latest[event.category] = max(event.occurred_at, latest.get(event.category, event.occurred_at))
    return weights, latest


def shortlist(connection, events, profile, at):
    cutoff = at - timedelta(days=7)
    weights, _ = interest_details(events, profile)
    categories = list((weights | Counter(profile.overrides)).most_common(12))
    popular = query(connection, f'''WITH popularity AS (
        SELECT product_id, count(*) AS views FROM interaction_events
        WHERE browsing_context='regular' AND event_type='view' AND occurred_at>=:cutoff GROUP BY product_id
    ) SELECT {PRODUCT_FIELDS}, COALESCE(views, 0) AS views
      FROM products LEFT JOIN popularity ON popularity.product_id=products.id
      ORDER BY views DESC, id LIMIT 180''', cutoff=cutoff).mappings().all()
    by_id = {row['id']: row for row in popular}
    category_ids = set()
    if categories:
        rows = query(connection, f'''SELECT * FROM (
            SELECT {PRODUCT_FIELDS}, 0 AS views, row_number() OVER (PARTITION BY {CATEGORY} ORDER BY id) AS position
            FROM products WHERE {CATEGORY}=ANY(:categories)
        ) per_category WHERE position<=20''', categories=[key for key, _ in categories]).mappings()
        for row in rows:
            category_ids.add(row['id'])
            by_id.setdefault(row['id'], row)

    anchors = list(dict.fromkeys(int(event.product_id) for event in events if event.event_type == 'view'
        and profile.permits_event(event.category, event.occurred_at, event.browsing_context, event.gift_profile_id)))[:10]
    co_views = {}
    if anchors:
        rows = query(connection, '''WITH matching AS (
            SELECT DISTINCT session_id, product_id FROM interaction_events
            WHERE event_type='view' AND browsing_context='regular' AND occurred_at>=:cutoff
                AND product_id=ANY(:anchors)
        ) SELECT e.product_id, count(DISTINCT e.session_id) AS sessions,
                 array_agg(DISTINCT matching.product_id) AS anchors
          FROM matching JOIN interaction_events e USING (session_id)
          WHERE e.event_type='view' AND e.browsing_context='regular' AND e.occurred_at>=:cutoff
            AND NOT (e.product_id=ANY(:anchors))
          GROUP BY e.product_id ORDER BY sessions DESC, e.product_id LIMIT 60''', cutoff=cutoff, anchors=anchors)
        co_views = {row.product_id: (row.sessions, frozenset(map(str, row.anchors))) for row in rows}
        if co_views:
            rows = query(connection, f'SELECT {PRODUCT_FIELDS}, 0 AS views FROM products WHERE id=ANY(:ids)',
                         ids=list(co_views)).mappings()
            for row in rows:
                by_id.setdefault(row['id'], row)

    popular_ids = {row['id'] for row in popular}
    candidates = []
    for key, row in by_id.items():
        sources = set()
        if key in popular_ids:
            sources.add('popularity')
        if key in category_ids:
            sources.add('category_affinity')
        sessions, evidence = co_views.get(key, (0, frozenset()))
        if sessions:
            sources.add('co_view')
        candidates.append(Candidate(str(key), row['category'], frozenset(sources), row['views'], sessions, evidence))
    return candidates, {str(key): product({field: val for field, val in row.items()
                                         if field not in {'views', 'position'}}) for key, row in by_id.items()}


def snapshot(connection, redis, metrics, session_id, profile, at):
    scope = profile.gift_profile_id or ''
    version = query(connection, 'SELECT revision FROM scope_versions WHERE session_id=:id AND scope=:scope',
                    id=session_id, scope=scope).scalar() or 0
    key = f'whykart:feed:{session_id}:{scope}:{profile.revision}:{version}:{int(at.timestamp()) // 60}'
    fallback = False
    events = None
    try:
        cached_id = redis.get(key)
        metrics.record_cache_lookup('hit' if cached_id else 'miss')
        if cached_id:
            stored = query(connection, 'SELECT id,pages FROM feed_snapshots WHERE id=:id AND expires_at>:at',
                           id=cached_id, at=at).mappings().one_or_none()
            if stored:
                return stored['id'], stored['pages']
        if version:
            events = projected_events(redis, session_id, scope, version, at)
    except RedisError:
        metrics.record_cache_lookup('error')
        metrics.record_fallback('cache_unavailable')
        fallback = True
        key += ':fallback'

    if events is None:
        events = recent_events(connection, session_id, profile, at)
    if fallback:
        events = [event for event in events if event.event_type == 'skip']
        profile = replace(profile, overrides={})
    weights, _ = interest_details(events, profile)
    if not fallback and not (weights or any(profile.overrides.values())):
        metrics.record_fallback('cold_start')
    candidates, products = shortlist(connection, events, profile, at)
    ranked = rank_candidates(candidates, events, as_of=at, profile=profile)
    pages = []
    for page in build_pages(ranked):
        items = []
        for recommendation in page:
            reasons = explain_recommendation(recommendation)
            if not reasons and 'popularity' in recommendation.candidate_sources:
                reasons = ('This product was included from the catalog before it had recent views.',)
            items.append({**products[recommendation.product_id], 'reasons': reasons,
                          'ranking': asdict(recommendation)})
        pages.append(items)

    query(connection, '''DELETE FROM feed_snapshots WHERE id IN (
        SELECT id FROM feed_snapshots WHERE expires_at<=:at ORDER BY expires_at LIMIT 50
    )''', at=at)
    row = query(connection, '''INSERT INTO feed_snapshots(id,session_id,scope,profile_revision,cache_key,pages,expires_at)
        VALUES (:id,:session,:scope,:revision,:key,CAST(:pages AS jsonb),:expires)
        ON CONFLICT (cache_key) DO UPDATE SET cache_key=EXCLUDED.cache_key RETURNING id,pages''',
        id=uuid4().hex, session=session_id, scope=scope, revision=profile.revision,
        key=key, pages=dump(pages), expires=at + timedelta(minutes=10)).mappings().one()
    if not fallback:
        try:
            redis.set(key, row['id'], ex=60)
        except RedisError:
            metrics.record_cache_lookup('error')
    return row['id'], row['pages']
