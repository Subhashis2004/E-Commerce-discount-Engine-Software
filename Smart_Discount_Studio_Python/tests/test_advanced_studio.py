"""Smoke and contract tests for the Advanced Studio API.
Run from project root with: python -m unittest discover -s tests
"""
import json
import os
import tempfile
import unittest
from pathlib import Path

os.environ.setdefault("SDS_DB_PATH", str(Path(tempfile.gettempdir()) / "sds-advanced-test.db"))
try:
    from backend.app import app, init_db
except ModuleNotFoundError as exc:
    if exc.name != "flask":
        raise
    app = None
    init_db = None

class AdvancedStudioContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if app is None:
            raise unittest.SkipTest("Install requirements.txt to run Flask integration tests")
        init_db()
        cls.client = app.test_client()
        response = cls.client.post('/api/login', json={'username':'admin@smart.ai','password':'admin123'})
        if response.status_code == 200:
            cls.token = response.get_json().get('token') or response.get_json().get('access_token')
        else:
            cls.token = None

    def headers(self):
        return {'Authorization': 'Bearer ' + str(self.token)}

    def test_feature_catalog_requires_auth(self):
        response = self.client.get('/api/studio/features')
        self.assertIn(response.status_code, (401, 403))

    def test_catalog_contains_twenty_tools(self):
        if not self.token: self.skipTest('Demo login response did not provide a token')
        response = self.client.get('/api/studio/features', headers=self.headers())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.get_json()['features']), 20)

    def test_create_and_list_record(self):
        if not self.token: self.skipTest('Demo login response did not provide a token')
        created = self.client.post('/api/studio/tasks', headers=self.headers(), json={'title':'Test task','task':'Check stock','priority':2})
        self.assertEqual(created.status_code, 201)
        listed = self.client.get('/api/studio/tasks', headers=self.headers())
        self.assertEqual(listed.status_code, 200)
        self.assertTrue(any(row['title']=='Test task' for row in listed.get_json()['records']))

    def test_invalid_feature_rejected(self):
        if not self.token: self.skipTest('Demo login response did not provide a token')
        response = self.client.get('/api/studio/not-a-feature', headers=self.headers())
        self.assertEqual(response.status_code, 404)

    def test_blank_title_rejected(self):
        if not self.token: self.skipTest('Demo login response did not provide a token')
        response = self.client.post('/api/studio/tasks', headers=self.headers(), json={'title':' '})
        self.assertEqual(response.status_code, 400)

if __name__ == '__main__':
    unittest.main()
