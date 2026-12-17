from django.test import SimpleTestCase, override_settings

from .casing import from_wire, to_wire


class CasingTests(SimpleTestCase):
    def test_round_trip(self):
        data = {"task_id": 1, "items": [{"due_date": None, "id": "x"}], "status": "in_progress"}
        wire = to_wire(data)
        self.assertEqual(wire["taskId"], 1)
        self.assertEqual(wire["items"][0], {"dueDate": None, "id": "x"})
        self.assertEqual(wire["status"], "in_progress")  # values are never changed
        self.assertEqual(from_wire(wire), data)

    @override_settings(WS_KEY_CASE="pascal")
    def test_pascal(self):
        self.assertEqual(to_wire({"task_id": 1, "id": 2}), {"TaskId": 1, "Id": 2})
        self.assertEqual(from_wire({"TaskId": 1, "Id": 2}), {"task_id": 1, "id": 2})

    @override_settings(WS_KEY_CASE="snake")
    def test_snake(self):
        self.assertEqual(to_wire({"task_id": 1}), {"task_id": 1})
