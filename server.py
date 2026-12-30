"""TideBoard: single-writer, loopback-only project store. Python 3.9+, stdlib only."""
import argparse
import sys
from datetime import datetime, timezone
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
import webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = Path(__file__).resolve().parent
# Embeddable Windows Python may omit the script directory.
sys.path.insert(0,str(BASE))
import tide_mcp

ROOT = BASE / 'Projects'
KEY = secrets.token_urlsafe(32)
LOCK = threading.RLock()
OWNER = ''
REVIEW = None
STAMP = 0
MCP_TOKEN = None
LAST_READ = None


def set_mcp(port, token):
    global MCP_TOKEN, LAST_READ
    if token == MCP_TOKEN:
        return
    path = tide_mcp.ticket(port)
    if token:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        atomic(path, lambda f:f.write(token.encode('ascii')))
    else:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass  # Revocation is enforced in memory even if cleanup fails.
    MCP_TOKEN, LAST_READ = token, None


def check(value, message='无效请求', code=400):
    if not value:
        raise Problem(code, message)

class Problem(Exception):
    pass

def ident(s):
    check(isinstance(s, str) and re.fullmatch('[a-f0-9]{32}', s))
    return s

def project(pid):
    d = ROOT / ident(pid)
    check(not d.is_symlink() and d.resolve().parent == ROOT.resolve())
    return d

def media(pid, key):
    d = project(pid)
    m = re.fullmatch(r'(audio|video|image)-[a-f0-9]{32}\.(mp3|wav|ogg|flac|m4a|webm|mp4|mov|jpg|jpeg|png|webp|gif|bin)',key)
    check(m)
    p = d / m[1] / key
    check(p.resolve().parent.parent == d.resolve() and not p.is_symlink())
    return p

def atomic(path, write):
    path.parent.mkdir(parents=True,exist_ok=True)
    f = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    try:
        with f:
            write(f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(f.name,path)
    finally:
        Path(f.name).unlink(missing_ok=True)

def encode(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False).encode()

def read_project(pid):
    p = project(pid)/'project.json'
    check(p.is_file() and not p.is_symlink(),'找不到工程',404)
    return json.loads(p.read_bytes())

def save_state(data):
    pid=ident(data['projectId'])
    p=project(pid)/'project.json'
    prev=read_project(pid) if p.exists() else None
    rev=prev['revision'] if prev else 0
    check(rev==data['baseRevision'] and data['revision']==rev+1,'版本冲突，已停止覆盖。请先导出副本。',409)
    check(data['P']['shots'][0]['start']==0 and data['P']['len']>0)
    for item in data['info']:
        file=media(pid,item['key'])
        check(file.is_file() and file.stat().st_size==item['size'],'素材缺失，未覆盖已存工程',422)
    raw=encode(data)
    atomic(p,lambda f:f.write(raw))
    return {'revision':rev+1}

def list_projects():
    items=[]
    for path in ROOT.glob('*/project.json'):
        try:
            pid=path.parent.name
            data=read_project(pid)
            items.append(dict(id=pid,title=data['P']['title'],modified=data['lastModified']))
        except (Problem,ValueError,OSError,KeyError,TypeError):
            continue
    return sorted(items,key=lambda v:v['modified'],reverse=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def send(self,code,body,typ='application/json; charset=utf-8'):
        stream=hasattr(body,'read')
        if not stream and not isinstance(body,bytes):
            body=encode(body)
        self.send_response(code)
        self.send_header('Content-Type',typ)
        self.send_header('Content-Length',str(os.fstat(body.fileno()).st_size if stream else len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        if stream:
            shutil.copyfileobj(body,self.wfile,1024*1024)
        else:
            self.wfile.write(body)

    def handle_api(self):
        global OWNER, REVIEW, STAMP, LAST_READ
        port=self.server.server_port
        req=self.path
        post=self.command=='POST'
        host='127.0.0.1:'+str(self.server.server_port)
        check(self.headers.get('Host')==host and self.headers.get('Origin','http://'+host)=='http://'+host,'仅限本机同源请求',403)
        if not post and req in ('/','/review'):
            return self.send(200,(BASE/'dist'/('index.html' if req=='/' else 'review.html')).read_bytes(),'text/html; charset=utf-8')
        if not post and req=='/snapshot':
            with LOCK:
                check(REVIEW and secrets.compare_digest(self.headers.get('X-Review',''),REVIEW[0]),'尚未开启讨论，或链接已失效。请从编辑器重新复制。',403)
                age=time.monotonic()-STAMP
                check(age<45,'编辑页连接已中断，请回到编辑页再试。',409)
                result={**REVIEW[1],'ageSeconds':round(age,1)}
                name=self.headers.get('X-Tide-Tool')
                if name in tide_mcp.TOOLS and MCP_TOKEN == REVIEW[0]:
                    receipt='M-'+secrets.token_hex(4)
                    result['receipt']=receipt
                    LAST_READ={'receipt':receipt,'name':name,'frame':result['frame']}
            return self.send(200,result)
        check(secrets.compare_digest(self.headers.get('X-Editor',''),KEY),'请从本机启动窗口打开编辑器。',403)
        page=ident(self.headers.get('X-Page',''))
        length=int(self.headers.get('Content-Length','0'))
        check(0<=length<=8*1024**3 and 'Transfer-Encoding' not in self.headers)
        parts=req.split('/')
        if len(parts)==4 and parts[1]=='asset':
            with LOCK:
                check(page==OWNER,'另一页面已接管编辑',409)
            p=media(parts[2],parts[3])
            if post:
                def store(f):
                    remaining=length
                    while remaining:
                        chunk=self.rfile.read(min(remaining,1024*1024))
                        check(chunk,'素材传输中断')
                        f.write(chunk)
                        remaining-=len(chunk)
                if not p.exists():
                    atomic(p,store)
                check(p.stat().st_size==length,'素材长度不符',409)
                return self.send(200,{'ok':True})
            with p.open('rb') as f:
                return self.send(200,f,'application/octet-stream')
        check(post and 0<length<=32*1024**2,'工程描述过大或为空')
        data=json.loads(self.rfile.read(length))
        if req in ('/mcp-config','/mcp-test'):
            with LOCK:
                check(OWNER==page,'另一页面已接管',409)
                if req=='/mcp-config':
                    return self.send(200,{'config':tide_mcp.command(port),'last':LAST_READ})
                check(MCP_TOKEN,'请先开启本地 MCP',400)
            # The probe makes another loopback request. Never wait while holding LOCK.
            return self.send(200,tide_mcp.probe(port))
        with LOCK:
            if req=='/claim':
                if OWNER and OWNER!=page and data.get('takeover') is not True:
                    result={'occupied':True}
                else:
                    set_mcp(port,None)
                    OWNER,REVIEW=page,None
                    last=ROOT/'last.txt'
                    result={'current':last.read_text('ascii') if last.exists() else ''}
            else:
                check(OWNER==page,'另一页面已接管。请导出未保存副本。',409)
                if req=='/state':
                    result=save_state(data)
                elif req=='/active':
                    pid=ident(data['id'])
                    read_project(pid)
                    atomic(ROOT/'last.txt',lambda f:f.write(pid.encode()))
                    result={}
                elif req=='/list':
                    result=list_projects()
                elif req=='/load':
                    result=read_project(data['id'])
                    cursor=project(data['id'])/'cursor.json'
                    if cursor.is_file() and not cursor.is_symlink():
                        try:
                            view=json.loads(cursor.read_bytes())
                            if view['revision']==result['revision']:
                                result['frame']=view['frame']
                        except (ValueError,KeyError,TypeError):
                            pass
                elif req=='/cursor':
                    path=project(data['id'])/'cursor.json'
                    check(type(data['frame']) is int and 0<=data['frame']<7200*24)
                    atomic(path,lambda f:f.write(encode(data)))
                    result={}
                elif req=='/publish':
                    new=(ident(data['token']),data['snapshot']) if data.get('token') else None
                    if new:
                        new[1]['meta']['publishedAt']=datetime.now(timezone.utc).isoformat()
                    set_mcp(port,new[0] if new and data.get('mcp') is True else None)
                    REVIEW=new
                    STAMP=time.monotonic()
                    result={}
                else:
                    raise Problem(404,'未知操作')
        self.send(200,result)

    def do_GET(self):
        try:
            self.handle_api()
        except Problem as e:
            self.send(e.args[0],{'error':e.args[1]})
        except (KeyError,TypeError,ValueError,IndexError):
            self.send(400,{'error':'数据格式不正确'})
        except (BrokenPipeError,ConnectionResetError):
            pass
        except OSError:
            self.send(500,{'error':'本机文件读写失败，请检查磁盘空间、素材与目录权限。'})
    do_POST=do_GET

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8260)
    parser.add_argument('--no-browser',action='store_true')
    parser.add_argument('--data',type=Path,default=ROOT)
    args=parser.parse_args()
    ROOT=args.data.resolve()
    ROOT.mkdir(exist_ok=True,parents=True)
    with ThreadingHTTPServer(('127.0.0.1',args.port),Handler) as httpd:
        url='http://127.0.0.1:%d/#%s'%(httpd.server_port,KEY)
        print(url,flush=True)
        print('TideBoard 0.3.3 | Private editor URL above. Do not share it. Keep this window open. Ctrl+C to exit.',flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            with LOCK:
                set_mcp(httpd.server_port,None)
