import datetime as dt
import importlib.util
import pathlib
import unittest

MODULE_PATH = pathlib.Path(__file__).with_name("check_image_vulns.py")
spec = importlib.util.spec_from_file_location("check_image_vulns", MODULE_PATH)
policy = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(policy)

TODAY = dt.date(2026, 12, 16)


def report(*vulns):
    return {"Results": [{"Target": "app", "Type": "node-pkg", "Vulnerabilities": list(vulns)}]}


def vuln(vid, pkg, severity, installed="1.0.0", fixed="1.0.1"):
    return {
        "VulnerabilityID": vid,
        "PkgName": pkg,
        "InstalledVersion": installed,
        "FixedVersion": fixed,
        "Severity": severity,
        "Status": "fixed",
        "Title": "test",
    }


def exception(vid, pkg, **overrides):
    entry = {
        "id": vid,
        "package": pkg,
        "severity": "HIGH",
        "justification": "Not reachable in the server process; reviewed for v0.1.0.",
        "owner": "release-manager",
        "reviewBy": "2027-01-15",
    }
    entry.update(overrides)
    return entry


class ImageVulnPolicyTests(unittest.TestCase):
    def test_clean_report_passes(self):
        result = policy.evaluate(report(), [], TODAY)
        self.assertTrue(result["passed"])
        self.assertEqual(result["counts"], {"CRITICAL": 0, "HIGH": 0})

    def test_high_without_exception_blocks(self):
        result = policy.evaluate(report(vuln("CVE-1", "pkg", "HIGH")), [], TODAY)
        self.assertFalse(result["passed"])
        self.assertEqual(len(result["blocking"]), 1)

    def test_critical_is_never_excepted(self):
        exceptions = [exception("CVE-2", "pkg", severity="HIGH")]
        result = policy.evaluate(report(vuln("CVE-2", "pkg", "CRITICAL")), exceptions, TODAY)
        self.assertFalse(result["passed"])
        self.assertIn("never excepted", result["blocking"][0]["reason"])

    def test_specific_active_high_exception_is_accepted(self):
        exceptions = [exception("CVE-3", "pkg", installedVersion="1.0.0")]
        result = policy.evaluate(report(vuln("CVE-3", "pkg", "HIGH")), exceptions, TODAY)
        self.assertTrue(result["passed"])
        self.assertEqual(len(result["accepted"]), 1)
        self.assertEqual(result["unusedExceptions"], [])

    def test_exception_matching_wrong_package_or_version_does_not_apply(self):
        result = policy.evaluate(
            report(vuln("CVE-4", "pkg", "HIGH", installed="1.0.0")),
            [exception("CVE-4", "other-pkg"), exception("CVE-4", "pkg", installedVersion="0.9.0")],
            TODAY,
        )
        self.assertFalse(result["passed"])
        self.assertEqual(len(result["unusedExceptions"]), 2)

    def test_expired_or_invalid_exception_is_rejected(self):
        with self.assertRaises(policy.PolicyInputError):
            policy.load_exceptions_from_data(
                [exception("CVE-5", "pkg", reviewBy="2026-12-01")], TODAY
            )
        with self.assertRaises(policy.PolicyInputError):
            policy.load_exceptions_from_data([exception("CVE-5", "pkg", owner="")], TODAY)
        with self.assertRaises(policy.PolicyInputError):
            policy.load_exceptions_from_data(
                [exception("CVE-5", "pkg", severity="CRITICAL")], TODAY
            )


if __name__ == "__main__":
    unittest.main()
