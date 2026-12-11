"""Offline security fixtures. No scraper dependency, network, credentials or listener."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import types
import unittest
from unittest.mock import patch


fake_scraper = types.ModuleType("facebook_gql_scraper")
fake_scraper.ProfileNotFoundError = type("ProfileNotFoundError", (Exception,), {})
with patch.dict(sys.modules, {"facebook_gql_scraper": fake_scraper}):
    spec = importlib.util.spec_from_file_location("collector_security_fixture", Path(__file__).with_name("collector.py"))
    collector = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(collector)


class CollectorSecurityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.state_patch = patch.object(collector, "DEFAULT_STATE_DIR", self.directory.name)
        self.state_patch.start()
        self.env_patch = patch.dict(os.environ, {}, clear=False)
        self.env_patch.start()
        os.environ.pop("FB_COLLECTOR_PROXY", None)
        self.contexts = []

        def context(**kwargs):
            ctx = types.SimpleNamespace(session=types.SimpleNamespace(verify=False), **kwargs)
            self.contexts.append(ctx)
            return ctx

        fake_scraper.FacebookContext = context
        fake_scraper.Profile = types.SimpleNamespace(from_username=lambda *_args, **_kwargs: types.SimpleNamespace(
            id="synthetic", display_name="Synthetic Page", username="synthetic", followers_count=None, url=None,
        ))

    def tearDown(self):
        self.state_patch.stop()
        self.env_patch.stop()
        self.directory.cleanup()

    def payload(self, **changes):
        return {"organizationId": "org-a", "mode": "verify", "target": "synthetic", **changes}

    def test_state_identity_isolates_org_credential_revision_and_operation(self):
        one = collector.resolve_isolated_state_file("org-a", True, "credential-revision-1", "1" * 32)
        other_credential = collector.resolve_isolated_state_file("org-a", True, "credential-revision-2", "1" * 32)
        other_org = collector.resolve_isolated_state_file("org-b", True, "credential-revision-1", "1" * 32)
        other_operation = collector.resolve_isolated_state_file("org-a", True, "credential-revision-1", "2" * 32)
        self.assertEqual(4, len({one, other_credential, other_org, other_operation}))
        self.assertNotIn("credential", one)
        with self.assertRaisesRegex(ValueError, "credential identity"):
            collector.resolve_isolated_state_file("org-a", True)

    def test_authenticated_and_proxy_modes_are_disabled_before_dependency_use(self):
        with self.assertRaisesRegex(ValueError, "Authenticated collector mode is disabled"):
            collector.run_collection(self.payload(cookies="synthetic-secret"))
        os.environ["FB_COLLECTOR_PROXY"] = "http://synthetic-proxy:8888"
        with self.assertRaisesRegex(ValueError, "proxy mode is disabled"):
            collector.run_collection(self.payload())
        self.assertEqual([], self.contexts)

    def test_anonymous_connectivity_does_not_claim_authenticated_identity(self):
        result = collector.run_collection(self.payload())
        self.assertEqual("anonymous_public", result["authMode"])
        self.assertTrue(self.contexts[0].session.verify)
        self.assertEqual([], list(Path(self.directory.name).glob("state_*.json")))

    def test_missing_public_page_returns_a_safe_actionable_reason(self):
        def missing(*_args, **_kwargs):
            raise fake_scraper.ProfileNotFoundError("private upstream detail")

        fake_scraper.Profile.from_username = missing
        result = collector.run_collection(self.payload())
        self.assertFalse(result["ok"])
        self.assertIn("numeric Page ID", result["error"])
        self.assertNotIn("private upstream detail", result["error"])
        self.assertEqual([], list(Path(self.directory.name).glob("state_*.json")))

    def test_concurrent_operations_have_separate_state_and_clean_both(self):
        barrier = threading.Barrier(2)
        def profile(*_args, **_kwargs):
            barrier.wait(timeout=5)
            return types.SimpleNamespace(id="synthetic", display_name="Synthetic Page")
        fake_scraper.Profile.from_username = profile
        failures = []
        def collect():
            try:
                collector.run_collection(self.payload())
            except Exception as error:
                failures.append(error)
        threads = [threading.Thread(target=collect) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=6)
        self.assertEqual([], failures)
        self.assertEqual(2, len({context.state_file for context in self.contexts}))
        self.assertEqual([], list(Path(self.directory.name).glob("state_*.json")))

    def test_purge_mode_removes_only_requested_org_legacy_and_revision_states(self):
        target = Path(collector.resolve_isolated_state_file("org-a", True, "revision"))
        other = Path(collector.resolve_isolated_state_file("org-b", True, "revision"))
        legacy = Path(self.directory.name) / ("state_auth_" + collector.hashlib.sha256(b"auth:org-a").hexdigest()[:24] + ".json")
        for file in [target, other, legacy]:
            file.write_text("{}")
        self.assertTrue(collector.run_collection(self.payload(mode="purge_state"))["ok"])
        self.assertFalse(target.exists())
        self.assertFalse(legacy.exists())
        self.assertTrue(other.exists())

    def test_purge_failure_is_observable(self):
        file = Path(collector.resolve_isolated_state_file("org-a", True, "revision"))
        file.write_text("{}")
        with patch.object(collector.os, "remove", side_effect=PermissionError("synthetic-sensitive-path")):
            with self.assertRaisesRegex(RuntimeError, "operator attention") as result:
                collector.purge_org_auth_state("org-a")
        self.assertNotIn("synthetic-sensitive-path", str(result.exception))

    def test_cli_failure_does_not_emit_upstream_content_or_session_data(self):
        def fail(*_args, **_kwargs):
            raise ValueError("synthetic-personal-content c_user=secret-user")
        fake_scraper.Profile.from_username = fail
        output = io.StringIO()
        with patch.object(sys, "argv", ["collector.py", "--stdin-json"]), patch.object(sys, "stdin", io.StringIO(json.dumps(self.payload()))), contextlib.redirect_stdout(output):
            self.assertEqual(1, collector.main())
        body = json.loads(output.getvalue())
        self.assertFalse(body["ok"])
        self.assertNotIn("synthetic-personal-content", output.getvalue())
        self.assertNotIn("secret-user", output.getvalue())
        self.assertEqual([], list(Path(self.directory.name).glob("state_*.json")))


if __name__ == "__main__":
    unittest.main()
