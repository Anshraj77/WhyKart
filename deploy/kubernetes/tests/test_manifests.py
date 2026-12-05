import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def resources(directory):
    for relative in read(directory / "kustomization.yaml").get("resources", []):
        path = directory / relative
        if path.is_dir():
            yield from resources(path)
        else:
            yield read(path)


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.infrastructure = read(ROOT / "infrastructure/kustomization.yaml")
        self.workloads = read(ROOT / "workloads/kustomization.yaml")
        self.secrets = read(ROOT / "overlays/k3d-secrets/kustomization.yaml")
        documents = [
            document for layer in ("infrastructure", "migration", "overlays/k3d")
            for document in resources(ROOT / layer)
        ]
        self.specs = {
            (document["kind"], document["metadata"]["name"]): document.get("spec", {})
            for document in documents
        }
        self.assertEqual(len(self.specs), len(documents))

    def test_services_select_the_correct_pods_and_ports(self):
        for name in ("web", "api", "consumer", "pgbouncer", "postgres", "redis"):
            kind = "StatefulSet" if name in {"postgres", "redis"} else "Deployment"
            service = self.specs["Service", name]
            spec = self.specs[kind, name]
            template = spec["template"]
            self.assertEqual(service["selector"], spec["selector"]["matchLabels"])
            self.assertEqual(service["selector"], template["metadata"]["labels"])
            ports = {port["name"]: port["containerPort"] for port in template["spec"]["containers"][0]["ports"]}
            for port in service["ports"]:
                self.assertEqual(port["port"], ports[port["targetPort"]])
            if kind == "StatefulSet":
                self.assertEqual(service["clusterIP"], "None")
                self.assertEqual(spec["serviceName"], name)
                self.assertEqual(spec["volumeClaimTemplates"][0]["spec"]["storageClassName"], "local-path")

    def test_probes_mounts_resources_and_local_secret_references(self):
        config_maps = {
            config["name"] for layer in (self.infrastructure, self.workloads)
            for config in layer["configMapGenerator"]
        }
        secret_names = {secret["name"] for secret in self.secrets["secretGenerator"]}
        for key, spec in self.specs.items():
            if key[0] not in {"Deployment", "StatefulSet", "Job"}:
                continue
            pod = spec["template"]["spec"]
            volumes = {volume["name"]: volume for volume in pod.get("volumes", [])}
            for claim in spec.get("volumeClaimTemplates", []):
                volumes[claim["metadata"]["name"]] = claim
            for volume in volumes.values():
                if "configMap" in volume:
                    self.assertIn(volume["configMap"]["name"], config_maps)
                if "secret" in volume:
                    self.assertIn(volume["secret"]["secretName"], secret_names)
            self.assertFalse(pod["automountServiceAccountToken"])
            for container in pod["containers"]:
                self.assertTrue(container["resources"]["requests"]["cpu"])
                self.assertTrue(container["resources"]["limits"]["memory"])
                self.assertIn(":", container["image"])
                for ref in container.get("envFrom", []):
                    self.assertIn(ref["configMapRef"]["name"], config_maps)
                for env in container.get("env", []):
                    if "valueFrom" in env:
                        self.assertIn(env["valueFrom"]["secretKeyRef"]["name"], secret_names)
                for mount in container.get("volumeMounts", []):
                    self.assertIn(mount["name"], volumes)
                if key[0] != "Job":
                    for probe in ("startupProbe", "readinessProbe", "livenessProbe"):
                        self.assertIn(probe, container)

    def test_api_rollout_disruption_budget_and_cpu_autoscaling_are_consistent(self):
        api = self.specs["Deployment", "api"]
        budget = self.specs["PodDisruptionBudget", "api"]
        autoscaler = self.specs["HorizontalPodAutoscaler", "api"]
        self.assertNotIn("replicas", api)
        self.assertEqual(api["strategy"]["rollingUpdate"], {"maxUnavailable": 0, "maxSurge": 1})
        self.assertEqual(api["minReadySeconds"], 5)
        self.assertEqual(budget["selector"], api["selector"])
        self.assertEqual(budget["minAvailable"], 1)
        self.assertEqual(autoscaler["scaleTargetRef"]["name"], "api")
        self.assertEqual((autoscaler["minReplicas"], autoscaler["maxReplicas"]), (2, 6))
        self.assertEqual(autoscaler["metrics"][0]["resource"]["name"], "cpu")

    def test_network_policy_allows_both_halves_of_every_database_flow(self):
        def contains_component(selector, component):
            direct = selector.get("matchLabels", {}).get("app")
            return direct == component or any(
                expression["key"] == "app" and expression["operator"] == "In"
                and component in expression["values"]
                for expression in selector.get("matchExpressions", [])
            )

        def permits(policy, direction, component, port):
            peer_key = "from" if direction == "ingress" else "to"
            return any(
                any(spec["port"] == port for spec in rule["ports"])
                and any("namespaceSelector" not in peer and contains_component(peer["podSelector"], component)
                        for peer in rule[peer_key])
                for rule in policy.get(direction, [])
            )

        deny = self.specs["NetworkPolicy", "default-deny"]
        self.assertEqual(deny["podSelector"], {})
        self.assertEqual(set(deny["policyTypes"]), {"Ingress", "Egress"})
        self.assertEqual(deny["ingress"], [])
        self.assertEqual(deny["egress"], [])
        for source, target, port in (
            ("api", "pgbouncer", 6432), ("api", "redis", 6379),
            ("consumer", "postgres", 5432), ("consumer", "redis", 6379),
            ("pgbouncer", "postgres", 5432), ("migration", "postgres", 5432),
        ):
            self.assertTrue(permits(self.specs["NetworkPolicy", source], "egress", target, port))
            self.assertTrue(permits(self.specs["NetworkPolicy", target], "ingress", source, port))
        self.assertFalse(permits(self.specs["NetworkPolicy", "postgres"], "ingress", "api", 5432))

    def test_ingress_priority_migration_tag_and_secret_source_directory(self):
        routes = self.specs["IngressRoute", "whykart"]["routes"]
        self.assertIn("PathPrefix(`/api/`)", routes[0]["match"])
        self.assertGreater(routes[0]["priority"], routes[1]["priority"])
        for route in routes:
            target = route["services"][0]
            self.assertEqual(target["port"], self.specs["Service", target["name"]]["ports"][0]["port"])
        migration = read(ROOT / "migration/kustomization.yaml")
        apps = read(ROOT / "overlays/k3d/kustomization.yaml")
        self.assertEqual(migration["images"][0], apps["images"][0])
        self.assertTrue(self.secrets["generatorOptions"]["disableNameSuffixHash"])
        self.assertEqual((ROOT / "overlays/k3d-secrets/.gitignore").read_text().strip(), "/.local/")
        for secret in self.secrets["secretGenerator"]:
            self.assertNotIn("literals", secret)
            self.assertTrue(all(value.startswith(".local/") for value in secret.get("files", []) + secret.get("envs", [])))

    def test_local_credential_generation_is_consistent_and_idempotent(self):
        with TemporaryDirectory() as directory:
            source = ROOT / "overlays/k3d-secrets/generate_secrets.py"
            generator = Path(directory) / source.name
            shutil.copyfile(source, generator)
            command = [sys.executable, "-B", str(generator)]
            subprocess.run(command, check=True, capture_output=True)
            local = generator.parent / ".local"
            before = {path.name: path.read_text(encoding="utf-8") for path in local.iterdir()}
            subprocess.run(command, check=True, capture_output=True)
            after = {path.name: path.read_text(encoding="utf-8") for path in local.iterdir()}
            self.assertTrue(before == after, "Re-running changed existing credentials")
            self.assertEqual(len(after), 6)
            admin, database = [line.split("=", 1)[1] for line in after["postgres.env"].splitlines()]
            self.assertTrue(admin != database, "Administrator and application credentials should differ")
            self.assertTrue(all(database in after[file] for file in ("app.env", "pgbouncer.env", "userlist.txt")))
            redis = after["redis.env"].strip().split("=", 1)[1]
            self.assertTrue(all(redis in after[file] for file in ("app.env", "users.acl")))
