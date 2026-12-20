import http.client
import threading
import unittest
from unittest.mock import patch, MagicMock
from scripts import kipris_server as server


class RelayTest(unittest.TestCase):
    def test_allowlist(self):
        for path in server.SERVICES:
            url = "https://" + server.HOST + path + "?applicationNumber=1020240000001"
            key = "accessKey" if path.startswith(server.REST) else "ServiceKey"
            self.assertIn(key + "=a%2Bb", server.target(url, False, "a+b"))
            with self.assertRaises(ValueError):
                server.target(url + "&other=1", False, "key")
        for url in ("http://plus.kipris.or.kr/pdf", "https://example.org/pdf", "https://plus.kipris.or.kr@example.org/pdf"):
            with self.assertRaises(ValueError):
                server.target(url, True, "key")
        self.assertEqual(server.target("https://plus.kipris.or.kr/pdf?x=1", True, "key"), "/pdf?x=1")

    def test_reference_lookup(self):
        for path, field in server.LOOKUPS.items():
            url = "https://" + server.HOST + path + "?" + field + "=1020230010262&docsStart=1"
            self.assertIn("accessKey=fixture", server.target(url, False, "fixture"))
            for extra in ("&accessKey=other", "&docsStart=2", "&other=1"):
                with self.assertRaises(ValueError):
                    server.target(url + extra, False, "fixture")

    def test_loopback(self):
        with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as httpd:
            httpd.key = "fake-key"
            httpd.assets = {"/index.html"}
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            self.addCleanup(httpd.shutdown)
            def send(path, origin, data=None):
                conn = http.client.HTTPConnection(*httpd.server_address)
                conn.request("POST" if data else "GET", path, data, {
                    "Host": server.ADDRESS, "Origin": origin, "Content-Type": "application/json"})
                res = conn.getresponse()
                content = res.read()
                conn.close()
                return res.status, content
            origin = "http://" + server.ADDRESS
            self.assertEqual(send("/index.html", origin)[0], 200)
            self.assertEqual(send("/scripts/kipris_server.py", origin)[0], 404)
            data = '{"url":"https://plus.kipris.or.kr/pdf","pdf":true}'
            with patch.object(server, "build_opener") as api:
                self.assertEqual(send("/kipris", "https://example.org", data)[0], 403)
                api.assert_not_called()
                res = MagicMock(status=302)
                api.return_value.open.return_value.__enter__.return_value = res
                self.assertEqual(send("/kipris", origin, data)[0], 502)
                res.status = 200
                res.read.return_value = b"%PDF-1.4"
                self.assertEqual(send("/kipris", origin, data), (200, b"%PDF-1.4"))
                api.return_value.open.assert_called_with("https://plus.kipris.or.kr/pdf", timeout=35)
            httpd.shutdown()
