"""Exercise the PostgreSQL and Redis primitives on disposable CI services."""

from pathlib import Path
import os
import subprocess
import unittest
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[2]


def docker_exec(container: str, *command: str, input_text: str | None = None) -> str:
    result = subprocess.run(
        ["docker", "exec", "-i", container, *command], input=input_text,
        capture_output=True, text=True, check=True, timeout=25,
    )
    return result.stdout.strip()


class ServicesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.postgres = os.environ["WHYKART_TEST_POSTGRES"]
        cls.redis = os.environ["WHYKART_TEST_REDIS"]
        if not cls.postgres or not cls.redis:
            raise RuntimeError("CI service IDs must point to disposable containers")
        bootstrap = (ROOT / "deploy/kubernetes/infrastructure/initialize.sql").read_text(encoding="utf-8")
        docker_exec(cls.postgres, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
                    input_text=bootstrap)

    def sql(self, sql: str) -> str:
        return docker_exec(
            self.postgres, "sh", "-ec",
            'PGPASSWORD="$WHYKART_DB_PASSWORD" exec psql -XqAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U whykart -d whykart',
            input_text=sql,
        )

    def stream(self, *command: str) -> str:
        return docker_exec(self.redis, "redis-cli", "-e", "--raw", *command)

    def test_postgres_bootstrap_enables_pgvector_for_a_non_superuser(self):
        self.assertEqual(self.sql("SELECT rolsuper FROM pg_roles WHERE rolname = current_user;"), "f")
        self.assertEqual(self.sql("SELECT '[1,0]'::vector <=> '[1,0]'::vector;"), "0")

    def test_reclaimed_redis_event_can_be_stored_once_and_acknowledged(self):
        event_id = str(uuid4())
        key = f"whykart-ci:{event_id}"
        self.addCleanup(self.stream, "DEL", key)
        self.stream("XGROUP", "CREATE", key, "events", "0", "MKSTREAM")
        message_id = self.stream("XADD", key, "*", "event_id", event_id)
        first = self.stream("XREADGROUP", "GROUP", "events", "original", "COUNT", "1", "STREAMS", key, ">")
        self.assertIn(message_id, first)
        self.assertIn(event_id, first)
        self.assertIn("original", self.stream("XPENDING", key, "events", "-", "+", "1"))
        claimed = self.stream("XAUTOCLAIM", key, "events", "replacement", "0", "0-0", "COUNT", "1")
        self.assertIn(message_id, claimed)
        self.assertIn(event_id, claimed)
        self.assertIn("replacement", self.stream("XPENDING", key, "events", "-", "+", "1"))

        rows = self.sql(f"""
            CREATE TEMP TABLE ci_events(event_id uuid PRIMARY KEY);
            INSERT INTO ci_events VALUES ('{event_id}');
            INSERT INTO ci_events VALUES ('{event_id}') ON CONFLICT (event_id) DO NOTHING;
            SELECT COUNT(*) FROM ci_events;
        """)
        self.assertEqual(rows, "1")
        self.assertEqual(self.stream("XACK", key, "events", message_id), "1")
        self.assertEqual(self.stream("XPENDING", key, "events", "-", "+", "1"), "")
