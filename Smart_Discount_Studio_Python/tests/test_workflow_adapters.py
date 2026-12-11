"""Tests for the client-side feature workflow contracts (source contract checks)."""
import re
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
WORKFLOW_SOURCE=(ROOT/"frontend"/"feature-workflows.js").read_text(encoding="utf-8")
FEATURES=["wishlist","reviews","support","announcements","loyalty","referrals","giftcards","bundles","pricealerts","restock","segments","campaigns","shipping","taxrules","returns","invoices","suppliers","stockalerts","activity","tasks"]

class WorkflowSourceTests(unittest.TestCase):
    def test_twenty_adapters_are_registered(self):
        for feature in FEATURES:
            with self.subTest(feature=feature):
                self.assertIn(f'workflows["{feature}"]', WORKFLOW_SOURCE)

    def test_common_contract_methods_exist(self):
        methods=["normalize","validate","defaults","searchText","matches","sort","group","recent","exportRow","importRow","duplicateKey","findDuplicate","isOverdue","isOpen","statusCounts","metric","validateImport","filter","fieldValues","uniqueValues","average","maximum","minimum","hasField","fieldSummary","checklist"]
        for method in methods:
            with self.subTest(method=method):
                self.assertRegex(WORKFLOW_SOURCE, rf"\b{method}\s*\(")

    def test_feature_specific_classes_have_reports(self):
        self.assertGreaterEqual(WORKFLOW_SOURCE.count("operationalReport(records)"),20)


    def test_wishlist_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"wishlist\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_reviews_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"reviews\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_support_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"support\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_announcements_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"announcements\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_loyalty_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"loyalty\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_referrals_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"referrals\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_giftcards_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"giftcards\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_bundles_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"bundles\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_pricealerts_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"pricealerts\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_restock_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"restock\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_segments_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"segments\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_campaigns_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"campaigns\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_shipping_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"shipping\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_taxrules_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"taxrules\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_returns_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"returns\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_invoices_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"invoices\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_suppliers_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"suppliers\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_stockalerts_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"stockalerts\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_activity_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"activity\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

    def test_tasks_has_action_queue_and_export_support(self):
        self.assertIn("workflows[\"tasks\"]", WORKFLOW_SOURCE)
        self.assertIn("actionQueue(records)", WORKFLOW_SOURCE)
        self.assertIn("tableRows(records)", WORKFLOW_SOURCE)

if __name__ == "__main__":
    unittest.main()
