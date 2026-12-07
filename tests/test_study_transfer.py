import hashlib
import http.client
import json
import ssl
import tempfile
import threading
import unittest
from contextlib import ExitStack, closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import mobile_link as link
import movie_server as platform
import platform_profile as profile


class StudyTransferTests(unittest.TestCase):
    def test_real_authenticated_mobile_exchange_drives_desktop_signals(self):
        token = "a6" * 32
        identity = hashlib.sha256(token.encode()).hexdigest()
        with tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
            root = Path(tmp)
            stack.enter_context(patch.object(profile, "DATABASE", root / "study.db"))
            stack.enter_context(patch.object(platform, "study_transfers", platform.StudyTransferSignals()))
            stack.enter_context(patch.multiple(link, PAIR=root, devices={identity:"Test phone"},
                last_seen={}, connections=set(), traffic=link.LinkTraffic(), enrollment_receipt=None))
            desktop = stack.enter_context(ThreadingHTTPServer(("127.0.0.1",0),platform.Handler))
            stack.enter_context(patch.object(platform, "PORT", desktop.server_port))
            mobile = stack.enter_context(ThreadingHTTPServer(("127.0.0.1",0),
                link.mobile_handler(platform.Handler,desktop.server_port)))
            link.ensure_certificate()
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(root/"cert",root/"key")
            mobile.socket = tls.wrap_socket(mobile.socket,server_side=True)
            trust = ssl.create_default_context(cafile=str(root/"cert"))
            trust.check_hostname = False
            for server in (desktop,mobile):
                threading.Thread(target=server.serve_forever,daemon=True).start()
                stack.callback(server.shutdown)

            def call(who, method, path, payload=None, extra=None):
                headers = {"X-Deutsch-Profile":"1", "Content-Type":"application/json"}
                if who == "mobile":
                    headers["X-Deutsch-Link"] = token
                    conn = http.client.HTTPSConnection("127.0.0.1",mobile.server_port,context=trust,timeout=3)
                else:
                    conn = http.client.HTTPConnection("127.0.0.1",desktop.server_port,timeout=3)
                headers.update(extra or {})
                with closing(conn):
                    conn.request(method,path,json.dumps(payload) if payload is not None else None,headers)
                    response = conn.getresponse()
                    body = response.read()
                    return response.status, json.loads(body) if response.status == 200 and body else None

            def events(cursor=""):
                status, data = call("desktop","GET","/api/study-transfer?since="+quote(cursor,safe=""))
                self.assertEqual(status,200)
                return data

            initial = events()
            self.assertEqual(initial["receivePolicy"],"content-v2")
            self.assertEqual(initial["directions"],[])
            self.assertEqual(call("mobile","GET","/api/study-transfer")[0],403)
            self.assertEqual(call("desktop","GET","/api/study-transfer",extra={"Origin":"https://foreign.test"})[0],403)

            update = {"token":"phone1","changes":[{"path":["state","favoriteWords"],"value":["example"]}]}
            self.assertEqual(call("mobile","POST","/api/study-profile",update,{"X-Deutsch-Link":"invalid"})[0],403)
            self.assertEqual(events(initial["cursor"])["directions"],[])
            self.assertEqual(call("mobile","POST","/api/study-profile",update)[0],200)
            self.assertEqual(events(initial["cursor"])["directions"],[])
            lesson = {"token":"phone-lesson","changes":[{"path":["state","customLessons"],"value":[
                {"id":13,"title":"Die Welle","level":"A2.1","words":[]}]}]}
            self.assertEqual(call("mobile","POST","/api/study-profile",lesson)[0],200)
            received = events(initial["cursor"])
            self.assertEqual(received["directions"],["receive"])
            self.assertEqual(received["received"],["lesson"])
            self.assertEqual(call("mobile","POST","/api/study-profile",update)[0],200)
            self.assertEqual(call("mobile","POST","/api/study-profile",{**lesson,"token":"same-value"})[0],200)
            self.assertEqual(call("mobile","HEAD","/api/study-profile")[0],200)
            self.assertEqual(call("desktop","GET","/api/study-profile")[0],200)
            self.assertEqual(events(received["cursor"])["directions"],[])

            status, data = call("mobile","GET","/api/study-profile?library=")
            self.assertEqual(status,200)
            self.assertEqual(data["library"]["customLessons"][0]["id"],13)
            downloaded = events(received["cursor"])
            self.assertEqual(downloaded["directions"],["send"])
            received = downloaded
            call("desktop","POST","/api/study-profile",{"token":"desktop1","changes":[
                {"path":["state","customWords"],"value":[{"id":"w1","de":"Wasser","uz":"suv"}]}]})
            self.assertEqual(events(received["cursor"])["directions"],[])
            status, data = call("mobile","GET","/api/study-profile?library=")
            self.assertEqual(data["library"]["customWords"][0]["de"],"Wasser")
            sent = events(received["cursor"])
            self.assertEqual(sent["directions"],["send"])
            self.assertEqual(call("mobile","GET","/api/study-profile?library="+data["revision"])[1],
                             {"revision":data["revision"]})
            self.assertEqual(events(sent["cursor"])["directions"],[])
            self.assertEqual(events()["directions"],[])

            subtitle = {"token":"subtitles","changes":[{"path":["subtitles","test-video"],
                        "value":{"name":"test.srt","text":"1\n00:00:00,000 --> 00:00:01,000\nWasser"}}]}
            self.assertEqual(call("mobile","POST","/api/study-profile",subtitle)[0],200)
            sub = events(sent["cursor"])
            self.assertEqual(sub["directions"],["receive"])
            self.assertEqual(sub["received"],["subtitle"])
            with patch.multiple(platform,MOVIES=root,TV_DRAFTS=root / "drafts"), patch.object(platform,"save_tv_clip") as save:
                meta = json.dumps({"ext":"webm","channel":"Test","cues":[]}).encode()
                raw = meta + b"test video bytes"
                path = "/api/tv-recordings/" + "1"*32
                with closing(http.client.HTTPSConnection("127.0.0.1",mobile.server_port,context=trust,timeout=3)) as conn:
                    conn.request("POST",path+"/0",raw,{"X-Deutsch-Link":token,"X-TV-Metadata":str(len(meta))})
                    self.assertEqual(conn.getresponse().status,204)
                self.assertEqual(events(sub["cursor"])["directions"],[])
                self.assertEqual(call("mobile","POST",path+"/finish")[0],204)
                video = events(sub["cursor"])
                self.assertEqual(video["directions"],["receive"])
                self.assertEqual(video["received"],["video"])
                combined = events(sent["cursor"])
                self.assertEqual(combined["received"],["subtitle","video"])
                self.assertEqual(call("mobile","POST",path+"/finish")[0],204)
                self.assertEqual(events(video["cursor"])["directions"],[])
                save.assert_called_once()
