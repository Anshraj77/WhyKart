"""Prometheus metric definitions for the API and the event consumer."""

from math import nan


HTTP_ROUTES = {"feed", "products", "product_detail", "events", "demo_login", "health"}
HTTP_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5, 10)
MODEL_BUCKETS = (0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5)


class ApiMetrics:
    def __init__(self, client, registry):
        self._requests = client.Counter(
            "whykart_http_requests", "Completed API requests by route and status class.",
            ("route", "status_class"), registry=registry,
        )
        self._latency = client.Histogram(
            "whykart_http_request_duration_seconds", "API request duration in seconds.",
            ("route",), buckets=HTTP_BUCKETS, registry=registry,
        )
        self._cache = client.Counter(
            "whykart_feed_cache_lookups", "Feed cache lookups by result.",
            ("result",), registry=registry,
        )
        self._model = client.Histogram(
            "whykart_model_inference_duration_seconds", "Wall time spent attempting model inference.",
            ("result",), buckets=MODEL_BUCKETS, registry=registry,
        )
        self._fallbacks = client.Counter(
            "whykart_feed_fallbacks", "Feed responses served through a fallback path.",
            ("reason",), registry=registry,
        )

    def observe_request(self, route: str, status_code: int, seconds: float) -> None:
        route = route if route in HTTP_ROUTES else "other"
        self._requests.labels(route, f"{status_code // 100}xx").inc()
        self._latency.labels(route).observe(seconds)

    def record_cache_lookup(self, result: str) -> None:
        label = result if result in {"hit", "miss", "error"} else "other"
        self._cache.labels(label).inc()

    def observe_model_attempt(self, result: str, seconds: float) -> None:
        label = result if result in {"success", "timeout", "error"} else "other"
        self._model.labels(label).observe(seconds)

    def record_fallback(self, reason: str) -> None:
        known = {"cold_start", "cache_unavailable", "model_unavailable", "model_timeout", "model_error"}
        self._fallbacks.labels(reason if reason in known else "other").inc()


class ConsumerMetrics:
    def __init__(self, client, registry):
        self._lag = client.Gauge(
            "whykart_event_stream_lag", "Redis group entries waiting to be delivered.", registry=registry,
        )
        self._pending = client.Gauge(
            "whykart_event_stream_pending", "Redis group entries delivered but unacknowledged.",
            registry=registry,
        )
        self._failures = client.Counter(
            "whykart_event_consumer_failures", "Failed consumer attempts by processing stage.",
            ("stage",), registry=registry,
        )
        self._processing_delay = client.Histogram(
            "whykart_event_processing_delay_seconds", "Time from API acceptance through acknowledgment.",
            buckets=(0.01, 0.05, 0.1, 0.3, 0.5, 1, 2.5, 5, 10, 30, 60, 300), registry=registry,
        )
        self.set_stream_state(lag=None, pending=None)

    def set_stream_state(self, *, lag: int | None, pending: int | None) -> None:
        self._lag.set(lag if lag is not None else nan)
        self._pending.set(pending if pending is not None else nan)

    def record_failure(self, stage: str) -> None:
        known = {"read", "reclaim", "commit", "projection", "ack", "dead_letter"}
        self._failures.labels(stage if stage in known else "other").inc()

    def observe_processing_delay(self, seconds: float) -> None:
        self._processing_delay.observe(seconds)
