import json
from math import isnan
from pathlib import Path
import re
import unittest

from backend.metrics import ApiMetrics, ConsumerMetrics


class CapturedMetric:
    def __init__(self, labels):
        self.label_names = labels
        self.samples = {}

    def labels(self, *values):
        if len(values) != len(self.label_names):
            raise ValueError("wrong number of labels")
        return self.samples.setdefault(values, CapturedMetric(()))

    def inc(self):
        self.samples[()] = self.samples.get((), 0) + 1

    def observe(self, value):
        self.samples.setdefault((), []).append(value)

    def set(self, value):
        self.samples[()] = value


class CapturedClient:
    @staticmethod
    def Counter(name, description, labels=(), *, registry):
        registry[name + "_total"] = CapturedMetric(labels)
        return registry[name + "_total"]

    @staticmethod
    def Histogram(name, description, labels=(), *, buckets, registry):
        registry[name + "_bucket"] = CapturedMetric(labels)
        return registry[name + "_bucket"]

    @staticmethod
    def Gauge(name, description, *, registry):
        registry[name] = CapturedMetric(())
        return registry[name]


class MetricContractTests(unittest.TestCase):
    def test_api_observes_errors_cache_model_and_fallback_with_bounded_labels(self):
        registry = {}
        metrics = ApiMetrics(CapturedClient, registry)
        metrics.observe_request("feed", 503, 0.305)
        metrics.observe_request("/products/private-id", 200, 0.1)
        metrics.record_cache_lookup("hit")
        metrics.observe_model_attempt("timeout", 0.2)
        metrics.record_fallback("model_timeout")

        self.assertEqual(registry["whykart_http_requests_total"].samples[("feed", "5xx")].samples[()], 1)
        self.assertEqual(registry["whykart_http_requests_total"].samples[("other", "2xx")].samples[()], 1)
        self.assertEqual(registry["whykart_http_request_duration_seconds_bucket"].samples[("feed",)].samples[()], [0.305])
        self.assertEqual(registry["whykart_feed_cache_lookups_total"].samples[("hit",)].samples[()], 1)
        self.assertEqual(registry["whykart_model_inference_duration_seconds_bucket"].samples[("timeout",)].samples[()], [0.2])
        self.assertEqual(registry["whykart_feed_fallbacks_total"].samples[("model_timeout",)].samples[()], 1)

    def test_consumer_records_pending_independently_and_keeps_unknown_lag_unknown(self):
        registry = {}
        metrics = ConsumerMetrics(CapturedClient, registry)
        self.assertTrue(isnan(registry["whykart_event_stream_lag"].samples[()]))
        metrics.set_stream_state(lag=18, pending=2)
        self.assertEqual(registry["whykart_event_stream_lag"].samples[()], 18)
        metrics.set_stream_state(lag=None, pending=3)
        metrics.record_failure("commit")
        metrics.observe_processing_delay(0.42)
        self.assertTrue(isnan(registry["whykart_event_stream_lag"].samples[()]))
        self.assertEqual(registry["whykart_event_stream_pending"].samples[()], 3)
        self.assertEqual(registry["whykart_event_consumer_failures_total"].samples[("commit",)].samples[()], 1)
        self.assertEqual(registry["whykart_event_processing_delay_seconds_bucket"].samples[()], [0.42])

    def test_grafana_queries_use_all_declared_metric_names_and_provisioned_source(self):
        registry = {}
        ApiMetrics(CapturedClient, registry)
        ConsumerMetrics(CapturedClient, registry)
        root = Path(__file__).resolve().parents[2] / "deploy" / "monitoring" / "grafana"
        dashboard = json.loads((root / "dashboards" / "performance.json").read_text(encoding="utf-8"))
        datasource = (root / "provisioning" / "datasources" / "prometheus.yml").read_text(encoding="utf-8")
        referenced = set()
        for panel in dashboard["panels"]:
            self.assertIn(f"uid: {panel['datasource']['uid']}\n", datasource)
            for target in panel["targets"]:
                referenced.update(re.findall(r"\bwhykart_\w+", target["expr"]))
        self.assertEqual(referenced, set(registry))
