"""Feature catalog contract tests without importing the Flask runtime."""
import re
import unittest
from pathlib import Path

SOURCE = (Path(__file__).resolve().parents[1] / "backend" / "advanced_api.py").read_text(encoding="utf-8")
FEATURE_BLOCK = SOURCE.split('FEATURES = {', 1)[1].split('}', 1)[0]
FEATURES = dict(re.findall(r'"([a-z]+)"\s*:\s*"([^"]+)"', FEATURE_BLOCK))

class FeatureCatalogTests(unittest.TestCase):
    def test_catalog_has_twenty_entries(self):
        self.assertEqual(len(FEATURES), 20)

    def test_labels_are_readable(self):
        for key, label in FEATURES.items():
            with self.subTest(feature=key):
                self.assertTrue(key.isidentifier())
                self.assertTrue(label.strip())

    def test_feature_keys_are_unique(self):
        self.assertEqual(len(FEATURES), len(set(FEATURES)))

    def test_wishlist_is_registered(self):
        self.assertIn("wishlist", FEATURES)

    def test_reviews_is_registered(self):
        self.assertIn("reviews", FEATURES)

    def test_support_is_registered(self):
        self.assertIn("support", FEATURES)

    def test_announcements_is_registered(self):
        self.assertIn("announcements", FEATURES)

    def test_loyalty_is_registered(self):
        self.assertIn("loyalty", FEATURES)

    def test_referrals_is_registered(self):
        self.assertIn("referrals", FEATURES)

    def test_giftcards_is_registered(self):
        self.assertIn("giftcards", FEATURES)

    def test_bundles_is_registered(self):
        self.assertIn("bundles", FEATURES)

    def test_pricealerts_is_registered(self):
        self.assertIn("pricealerts", FEATURES)

    def test_restock_is_registered(self):
        self.assertIn("restock", FEATURES)

    def test_segments_is_registered(self):
        self.assertIn("segments", FEATURES)

    def test_campaigns_is_registered(self):
        self.assertIn("campaigns", FEATURES)

    def test_shipping_is_registered(self):
        self.assertIn("shipping", FEATURES)

    def test_taxrules_is_registered(self):
        self.assertIn("taxrules", FEATURES)

    def test_returns_is_registered(self):
        self.assertIn("returns", FEATURES)

    def test_invoices_is_registered(self):
        self.assertIn("invoices", FEATURES)

    def test_suppliers_is_registered(self):
        self.assertIn("suppliers", FEATURES)

    def test_stockalerts_is_registered(self):
        self.assertIn("stockalerts", FEATURES)

    def test_activity_is_registered(self):
        self.assertIn("activity", FEATURES)

    def test_tasks_is_registered(self):
        self.assertIn("tasks", FEATURES)

if __name__ == "__main__":
    unittest.main()
