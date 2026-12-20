"""Optional loopback WorkCraft host. Only KIPRIS API calls receive the server key."""
import getpass
import http.client
import json
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import HTTPRedirectHandler, build_opener
from urllib.parse import parse_qs, urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ADDRESS = "127.0.0.1:8765"
HOST = "plus.kipris.or.kr"
REST = "/openapi/rest/"
GAZETTE = "/kipo-api/kipi/patUtiModInfoSearchSevice/"
LOOKUPS = {
    REST + "patUtiModInfoSearchSevice/openNumberSearchInfo": "openNumber",
    REST + "patUtiModInfoSearchSevice/registrationNumberSearchInfo": "registerNumber",
}
SERVICES = {
    REST + "patUtiModInfoSearchSevice/patentClaimInfo",
    REST + "RelatedDocsonfilePatService/relatedDocsonfileInfo",
    REST + "ClaimsChangeHistoryService/amendmentHistoryInfo",
    REST + "ClaimsChangeHistoryService/amendmentHistoryDetailInfo",
    *(REST + f"IntermediateDocument{kind}Service/pdfInfoV2" for kind in ("OP", "RE", "RG")),
    *(GAZETTE + op for op in ("getPubFullTextInfoSearch", "getAnnFullTextInfoSearch")),
}


def target(url, pdf, key):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc != HOST or parts.fragment:
        raise ValueError()
    if pdf is True:
        return parts.path + ("?" + parts.query if parts.query else "")
    if pdf is not False or parts.path not in SERVICES and parts.path not in LOOKUPS:
        raise ValueError()
    query = parse_qs(parts.query, strict_parsing=True, keep_blank_values=True)
    if parts.path in LOOKUPS:
        field = LOOKUPS[parts.path]
        values = query.get(field, [])
        if len(values) != 1 or query != {field: values, "docsStart": ["1"]}:
            raise ValueError()
        if not re.fullmatch(r"(10|20)[0-9]{11}", values[0]):
            raise ValueError()
        query["accessKey"] = [key]
        return parts.path + "?" + urlencode(query, doseq=True)
    if query.keys() - {"applicationNumber", "pageNo"} or any(len(v) != 1 for v in query.values()):
        raise ValueError()
    if not re.fullmatch(r"(10|20)\d{11}", query["applicationNumber"][0], re.ASCII):
        raise ValueError()
    if not re.fullmatch(r"[1-9]|[12]\d|30", query.get("pageNo", ["1"])[0], re.ASCII):
        raise ValueError()
    query["accessKey" if parts.path.startswith(REST) else "ServiceKey"] = [key]
    return parts.path + "?" + urlencode(query, doseq=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_head(self):
        path = urlsplit(self.path).path
        if self.headers.get("Host") != ADDRESS or path not in self.server.assets:
            self.send_error(404)
            return None
        file = (ROOT / path.lstrip("/")).resolve()
        if not file.is_relative_to(ROOT) or not file.is_file():
            self.send_error(404)
            return None
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(file)))
        self.send_header("Content-Length", str(file.stat().st_size))
        self.end_headers()
        return file.open("rb")

    def do_POST(self):
        if (self.path != "/kipris" or self.headers.get("Host") != ADDRESS
                or self.headers.get("Origin") != "http://" + ADDRESS
                or self.headers.get("Content-Type") != "application/json"):
            return self.send_error(403)
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 16384:
                raise ValueError()
            req = json.loads(self.rfile.read(size))
            pdf = req["pdf"]
            url = "https://" + HOST + target(req["url"], pdf, self.server.key)
            limit = (32 if pdf else 8) * 1024**2
            # Honor system HTTPS proxy settings while rejecting redirects.
            with build_opener(NoRedirect).open(url, timeout=35) as upstream:
                if upstream.status != 200:
                    raise ValueError()
                data = upstream.read(limit + 1)
            if len(data) > limit or (pdf and not data.startswith(b"%PDF-")):
                raise ValueError()
            if not pdf and self.server.key.encode() in data:
                raise ValueError()
        except (OSError, http.client.HTTPException, KeyError, TypeError, ValueError, AttributeError):
            return self.send_error(502)
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/pdf" if pdf else "application/xml")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    files = json.loads((ROOT / "precache.js").read_text(encoding="utf-8").split("WC_PRECACHE = ")[1].strip(";\n"))
    key = (os.getenv("KIPRIS_KEY") or getpass.getpass("KIPRIS PLUS API key: ")).strip()
    if not key:
        raise SystemExit("API key required")
    with ThreadingHTTPServer(("127.0.0.1", 8765), Handler) as server:
        server.assets = {"/" + name for name, digest in files} | {"/precache.js", "/sw.js"}
        server.key = key
        print("http://" + ADDRESS + "/index.html", flush=True)
        server.serve_forever()
