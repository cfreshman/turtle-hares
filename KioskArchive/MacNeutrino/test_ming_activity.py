import unittest
from ming_activity import classify_ming_processes, ming_status

class TestMingActivity(unittest.TestCase):
    def test_exact_process(self):
        python = "/fixture/renderer/.venv/bin/python"
        model = "/fixture/renderer/ming"
        command = python + " -B -s -m scripts.ming_image.run --model " + model + " --steps 12"
        self.assertEqual(classify_ming_processes("R " + command, python, model), "rendering")
        self.assertEqual(classify_ming_processes("S " + command, python, model), "rendering")
        self.assertEqual(classify_ming_processes("T " + command + "\nZ " + command, python, model), "idle")
        self.assertEqual(classify_ming_processes("S /other/python -m scripts.ming_image.run --model " + model, python, model), "idle")
        self.assertEqual(classify_ming_processes("R " + python + " -m scripts.other.run --model " + model, python, model), "idle")
        self.assertEqual(classify_ming_processes("R " + python + " -m scripts.ming_image.run --model " + model + "-unrelated", python, model), "idle")
        self.assertEqual(classify_ming_processes("", python, model), "idle")
        self.assertEqual(ming_status("/nonexistent/renderer"), "unknown")

if __name__ == "__main__":
    unittest.main()
