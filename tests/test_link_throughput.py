import hashlib
import http.client
import json
import ssl
import tempfile
import threading
import unittest
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import mobile_link as link


class LinkThroughputTests(unittest.TestCase):
    def test_counters_keep_directions_separate_and_decay_to_idle(self):
        now = [100.0]
        meter = link.LinkTraffic(clock=lambda: now[0])
        meter.select("phone")
        meter.record("phone",1,3000)
        meter.record("phone",2,6000)
        meter.record("other",1,3000)
        self.assertEqual(meter.sample("phone"),{"toComputer":1000,"toPhone":2000,"windowSeconds":3})
        now[0] += 3.5
        self.assertEqual(meter.sample("phone")["toPhone"],0)
        meter.select(None)
        meter.record("phone",2,9000)
        self.assertEqual(meter.sample("phone")["toPhone"],0)

    def test_qr_only_join_then_logout_requires_fresh_qr(self):
        import time
        from test_qr_enrollment import DesktopRequest

        class Fixture(BaseHTTPRequestHandler):
            def do_GET(self): self.serve(True)
            def do_POST(self): self.serve(False)
            def do_HEAD(self): self.serve(False)
            def log_message(self,*_): pass

        token = "a4"*32
        proof = "d2"*16
        identity = hashlib.sha256(token.encode()).hexdigest()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link,PAIR=Path(tmp),devices={},last_seen={},connections=set(),candidates={},retired={},
                enrollment_receipt=None,download=None,qr_ticket=proof,expires=time.monotonic()+60,traffic=link.LinkTraffic()):
            link.ensure_certificate()
            tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(link.PAIR/"cert",link.PAIR/"key")
            discovery=f"B1-pair2 {identity} Phone".ljust(1400).encode()
            self.assertIsNone(link.discovery_reply(discovery,"127.0.0.1"))
            with ThreadingHTTPServer(("127.0.0.1",0),link.mobile_handler(Fixture,8743)) as server:
                server.socket=tls.wrap_socket(server.socket,server_side=True)
                worker=threading.Thread(target=server.serve_forever,daemon=True)
                worker.start()
                client=ssl.create_default_context(cafile=str(link.PAIR/"cert"))
                client.check_hostname=False
                def request(method,path,qr=proof):
                    hdr={"X-Deutsch-Link":token,"X-Deutsch-QR":qr,"X-Deutsch-Profile":"1","X-Deutsch-Device":"Phone"}
                    with closing(http.client.HTTPSConnection("127.0.0.1",server.server_port,context=client,timeout=4)) as conn:
                        conn.request(method,path,b"" if method=="POST" else None,headers=hdr)
                        response=conn.getresponse()
                        response.read()
                        return response.status
                try:
                    self.assertEqual(link.candidates,{})
                    self.assertEqual(request("POST","/api/pair/join",qr="7c"*16),403)
                    self.assertEqual(request("POST","/api/pair/join"),204)
                    self.assertEqual(request("HEAD","/api/pair/confirm"),409)
                    approve=DesktopRequest({"action":"approve","id":identity})
                    link.desktop(approve)
                    self.assertEqual(approve.status,200)
                    self.assertEqual(request("HEAD","/api/pair/confirm"),204)
                    self.assertEqual(request("GET","/api/link-throughput"),200)
                    self.assertEqual(request("POST","/api/link/logout"),204)
                    status=DesktopRequest({"action":"status"})
                    link.desktop(status)
                    self.assertEqual(json.loads(status.wfile.getvalue())["devices"],{})
                    self.assertEqual(json.loads(status.wfile.getvalue())["pairQr"],"")
                    self.assertIsNone(link.discovery_reply(discovery,"127.0.0.1"))
                    self.assertEqual(request("GET","/api/link-throughput"),403)
                    self.assertEqual(request("POST","/api/pair/join"),403)
                    with link.lock:
                        self.assertTrue(link.restart_enrollment(time.monotonic(),qr_only=True))
                    self.assertNotEqual(link.qr_ticket,proof)
                    self.assertEqual(request("POST","/api/pair/join"),403)
                finally:
                    server.shutdown()
                    worker.join(2)

    def test_authenticated_tls_counts_payload_only_not_the_meter_itself(self):
        class Fixture(BaseHTTPRequestHandler):
            def do_POST(self):
                self.serve(False)
            def do_GET(self):
                self.serve(True)
            def serve(self, body):
                payload=self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200)
                self.send_header("Content-Length",str(2*len(payload)))
                self.end_headers()
                self.wfile.write(payload*2)
            def log_message(self,*_):
                pass

        secret="82"*32
        identity=hashlib.sha256(secret.encode()).hexdigest()
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
                link,PAIR=Path(tmp),devices={identity:"Phone"},last_seen={},connections=set(),
                traffic=link.LinkTraffic(clock=lambda:100.0)):
            link.ensure_certificate()
            tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(link.PAIR/"cert",link.PAIR/"key")
            with ThreadingHTTPServer(("127.0.0.1",0),link.mobile_handler(Fixture,8743)) as server:
                server.socket=tls.wrap_socket(server.socket,server_side=True)
                worker=threading.Thread(target=server.serve_forever,daemon=True)
                worker.start()
                client=ssl.create_default_context(cafile=str(link.PAIR/"cert"))
                client.check_hostname=False
                def request(method,path,body=None,approved=True):
                    hdr={"X-Deutsch-Link":secret} if approved else {}
                    hdr["X-Deutsch-Profile"]="1"
                    with closing(http.client.HTTPSConnection("127.0.0.1",server.server_port,context=client,timeout=4)) as conn:
                        conn.request(method,path,body,headers=hdr)
                        response=conn.getresponse()
                        return response.status,response.read()
                try:
                    self.assertEqual(request("GET","/api/link-throughput",approved=False)[0],403)
                    self.assertEqual(request("POST","/api/study-profile",b"x"*90000),(200,b"x"*180000))
                    expected={"toComputer":30000,"toPhone":60000,"windowSeconds":3}
                    for _ in range(2):
                        code, raw=request("GET","/api/link-throughput")
                        self.assertEqual(code,200)
                        self.assertEqual(json.loads(raw),expected)
                    # A phone can only release its own approved pairing.
                    path="/api/link/logout"
                    self.assertEqual(request("POST",path,b"",approved=False)[0],403)
                    self.assertIn(identity,link.devices)
                    with patch.object(link,"enrollment_receipt",None):
                        self.assertEqual(request("POST",path,b"")[0],204)
                        self.assertEqual(json.loads((link.PAIR/"devices.json").read_text()),{})
                        self.assertEqual(request("GET","/api/link-throughput")[0],403)

                finally:
                    server.shutdown()
                    worker.join(2)
