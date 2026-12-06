import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app import server
from app.allocator import DatasetError, Session, parse_dataset

DATA = ROOT / "data"


def load(path):
    return json.loads((DATA / path).read_text(encoding="utf-8"))


def make_session(obj):
    stock, reqs = parse_dataset(json.dumps(obj).encode("utf-8"))
    return Session(stock, reqs)


class AllocatorTests(unittest.TestCase):
    def test_demo_before_cancel_matches_reference(self):
        s = Session(*parse_dataset((DATA / "demo.json").read_bytes()))
        self.assertEqual(s.export(), load("expected/expected_before_cancel.json"))

    def test_demo_after_cancel_matches_reference(self):
        s = Session(*parse_dataset((DATA / "demo.json").read_bytes()))
        s.cancel("R101")
        self.assertEqual(s.export(), load("expected/expected_after_cancel_R101.json"))

    def test_no_partial_reservation(self):
        s = make_session({"stock": {"A": 5}, "requests": [
            {"id": "R1", "priority": 1, "items": {"A": 6}}]})
        e = s.export()
        self.assertEqual(e["requests"][0]["status"], "waiting")
        self.assertEqual(e["free_stock"], {"A": 5})

    def test_priority_then_number(self):
        s = make_session({"stock": {"A": 1}, "requests": [
            {"id": "R10", "priority": 2, "items": {"A": 1}},
            {"id": "R9", "priority": 2, "items": {"A": 1}},
            {"id": "R50", "priority": 1, "items": {"A": 1}}]})
        st = {r["id"]: r["status"] for r in s.export()["requests"]}
        self.assertEqual(st, {"R9": "waiting", "R10": "waiting", "R50": "reserved"})
        s.cancel("R50")
        st = {r["id"]: r["status"] for r in s.export()["requests"]}
        self.assertEqual(st["R9"], "reserved")
        self.assertEqual(st["R10"], "waiting")

    def test_waiting_does_not_block_lower_priority(self):
        s = make_session({"stock": {"A": 2}, "requests": [
            {"id": "R1", "priority": 1, "items": {"A": 3}},
            {"id": "R2", "priority": 3, "items": {"A": 2}}]})
        st = {r["id"]: r["status"] for r in s.export()["requests"]}
        self.assertEqual(st, {"R1": "waiting", "R2": "reserved"})

    def test_cancel_errors(self):
        s = Session(*parse_dataset((DATA / "demo.json").read_bytes()))
        with self.assertRaises(Exception):
            s.cancel("R102")  
        with self.assertRaises(Exception):
            s.cancel("NOPE")
        s.cancel("R101")
        with self.assertRaises(Exception):
            s.cancel("R101") 

    def test_deterministic(self):
        raw = (DATA / "demo.json").read_bytes()
        a = Session(*parse_dataset(raw)).export()
        b = Session(*parse_dataset(raw)).export()
        self.assertEqual(a, b)


class ValidationTests(unittest.TestCase):
    def bad(self, obj_or_bytes):
        raw = obj_or_bytes if isinstance(obj_or_bytes, bytes) else json.dumps(obj_or_bytes).encode()
        with self.assertRaises(DatasetError):
            parse_dataset(raw)

    def test_bad_inputs(self):
        ok_req = {"id": "R1", "priority": 1, "items": {"A": 1}}
        self.bad(b"{not json")
        self.bad("{}".encode("utf-16"))
        self.bad([])
        self.bad({"stock": {}})
        self.bad({"stock": {"A": -1}, "requests": []})
        self.bad({"stock": {"A": 1.5}, "requests": []})
        self.bad({"stock": {"A": True}, "requests": []})
        self.bad({"stock": {"A": 1}, "requests": [ok_req, ok_req]})
        self.bad({"stock": {"A": 1}, "requests": [{**ok_req, "priority": 7}]})
        self.bad({"stock": {"A": 1}, "requests": [{**ok_req, "items": {}}]})
        self.bad({"stock": {"A": 1}, "requests": [{**ok_req, "items": {"A": 0}}]})
        self.bad({"stock": {"A": 1}, "requests": [{"id": "R1", "priority": 1}]})
        self.bad({"stock": {"A": 1}, "requests": [
            {"id": f"R{i}", "priority": 1, "items": {"A": 1}} for i in range(501)]})

    def test_limits_ok(self):
        stock = {f"M{i}": 1 for i in range(100)}
        reqs = [{"id": f"R{i}", "priority": 1, "items": {f"M{j}": 1 for j in range(20)}}
                for i in range(500)]
        s = make_session({"stock": stock, "requests": reqs})
        self.assertTrue(all(v >= 0 for v in s.free_stock().values()))


class ApiTests(unittest.TestCase):
    def setUp(self):
        server._session = None
        self.c = server.app.test_client()
        self.demo = (DATA / "demo.json").read_bytes()

    def test_full_demo_scenario(self):
        r = self.c.post("/api/import", data=self.demo)
        self.assertEqual(r.status_code, 200)
        r = self.c.get("/api/export")
        self.assertEqual(json.loads(r.data), load("expected/expected_before_cancel.json"))
        self.assertIn("attachment", r.headers["Content-Disposition"])
        r = self.c.post("/api/requests/R101/cancel")
        self.assertEqual(r.status_code, 200)
        r = self.c.get("/api/export")
        self.assertEqual(json.loads(r.data), load("expected/expected_after_cancel_R101.json"))

    def test_failed_import_keeps_previous_set(self):
        self.c.post("/api/import", data=self.demo)
        r = self.c.post("/api/import", data=b'{"stock": {"A": -5}, "requests": []}')
        self.assertEqual(r.status_code, 400)
        self.assertIn("message", r.get_json()["error"])
        st = self.c.get("/api/state").get_json()
        self.assertEqual(len(st["requests"]), 4)

    def test_no_data_and_filters(self):
        self.assertEqual(self.c.get("/api/state").get_json(), {"loaded": False})
        self.assertEqual(self.c.get("/api/export").status_code, 409)
        self.assertEqual(self.c.post("/api/requests/R1/cancel").status_code, 409)
        self.c.post("/api/import", data=self.demo)
        w = self.c.get("/api/state?status=waiting").get_json()["requests"]
        self.assertEqual([r["id"] for r in w], ["R102"])
        m = self.c.get("/api/state?material=ONT").get_json()["requests"]
        self.assertEqual([r["id"] for r in m], ["R101", "R102", "R103"])
        self.assertEqual(self.c.post("/api/requests/R999/cancel").status_code, 404)
        self.assertEqual(self.c.post("/api/requests/R102/cancel").status_code, 409)


if __name__ == "__main__":
    unittest.main()
