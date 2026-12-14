import json
import math
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer

from server import Handler, run_strategy


def bars(count=320):
    out = []
    price = 100.0
    for index in range(count):
        price += math.sin(index / 7.0) * 1.4 + 0.03
        out.append(
            {
                "time": 1_700_000_000_000 + index * 86_400_000,
                "open": price - 0.4,
                "high": price + 0.9,
                "low": price - 0.9,
                "close": price,
                "volume": 1000 + index,
            }
        )
    return out


class PyneCoreHttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f'http://127.0.0.1:{cls.server.server_port}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def test_health_and_cors(self):
        request = urllib.request.Request(
            f'{self.base}/health', headers={'Origin': 'http://127.0.0.1:5173'}
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            body = json.load(response)
            self.assertTrue(body['ok'])
            self.assertEqual(
                response.headers.get('Access-Control-Allow-Origin'),
                'http://127.0.0.1:5173',
            )

    def test_run_endpoint_returns_metrics(self):
        body = json.dumps(
            {'strategy': 'sma_cross', 'symbol': 'BTC', 'timeframe': '5m', 'bars': bars()}
        ).encode()
        request = urllib.request.Request(
            f'{self.base}/run',
            data=body,
            headers={'Content-Type': 'application/json'},
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.load(response)
        self.assertTrue(result['ok'])
        self.assertGreater(result['metrics']['trades'], 0)


class PyneCoreSidecarTest(unittest.TestCase):
    def test_runs_a_real_strategy_and_returns_trades(self):
        result = run_strategy("sma_cross", bars(), symbol="BTC", timeframe="1D")
        self.assertTrue(result["ok"])
        self.assertEqual(result["bars"], 320)
        self.assertGreater(result["metrics"]["trades"], 0)
        self.assertIn("winRatePct", result["metrics"])
        self.assertTrue(result["trades"])
        self.assertIn("entryTime", result["trades"][0])

    def test_rejects_unknown_strategy_and_short_data(self):
        with self.assertRaises(ValueError):
            run_strategy("unknown", bars())
        with self.assertRaises(ValueError):
            run_strategy("sma_cross", bars(20))

    def test_accepts_input_overrides(self):
        result = run_strategy(
            "sma_cross",
            bars(),
            symbol="AAPL",
            timeframe="5m",
            inputs={"fast": 5, "slow": 13},
        )
        self.assertEqual(result["inputs"]["fast"], 5)
        self.assertEqual(result["inputs"]["slow"], 13)


if __name__ == "__main__":
    unittest.main()
