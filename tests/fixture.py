"""Local HTTPS media fixture for disposable browser profiles only.

Browser resolver rules map www.youtube.com to this ephemeral server. This also
intercepts the first request of tabs opened by the extension itself, which can
precede Playwright's page routing. No system DNS or personal profiles change.
"""
import io
import ssl
import subprocess
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

class FixtureServer:
    def __init__(self, directory):
        directory=Path(directory)
        cert=directory/'fixture-cert.pem';key=directory/'fixture-key.pem'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(key),'-out',str(cert),'-days','1','-subj','/CN=www.youtube.com'],check=True,capture_output=True)
        audio=io.BytesIO()
        with wave.open(audio,'wb') as wav:
            wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(8000);wav.writeframes(b'\0\0'*8000*60)
        movie=audio.getvalue()
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                path=urlsplit(self.path).path
                if path=='/fixture.wav':
                    data=movie;status=200;headers={'Content-Type':'audio/wav','Accept-Ranges':'bytes'}
                    requested=self.headers.get('Range')
                    if requested:
                        start,end=requested.replace('bytes=','').split('-');start=int(start or 0);end=min(int(end) if end else len(data)-1,len(data)-1)
                        headers['Content-Range']=f'bytes {start}-{end}/{len(data)}';data=data[start:end+1];status=206
                else:
                    data=b'<!doctype html><title>Together integration movie</title><body style="background:#171820;color:white"><h1>Integration movie</h1><video id="movie" style="width:640px;height:360px" controls preload="auto" src="/fixture.wav"></video></body>'
                    status=200;headers={'Content-Type':'text/html'}
                self.send_response(status)
                for name,value in headers.items():self.send_header(name,value)
                self.send_header('Content-Length',str(len(data)));self.end_headers()
                try:self.wfile.write(data)
                except (BrokenPipeError,ConnectionResetError):pass
        self.server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(cert,key)
        self.server.socket=tls.wrap_socket(self.server.socket,server_side=True)
        self.port=self.server.server_address[1]
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
    def close(self):self.server.shutdown();self.server.server_close();self.thread.join()
