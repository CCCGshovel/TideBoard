"""Read-only MCP over stdio. No dependencies, browser automation or project file access."""
import argparse
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import subprocess
import sys

VERSION = '0.3.3'
PROTOCOLS = ('2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05')
TOOLS = {
    'get_current_shot': '读取最近同步的播放头、当前及前后各一镜的导演草稿、词句和音轨时间。',
    'get_storyboard': '读取分镜顺序和段落。长片只返回概览，可按区间继续读取。',
    'get_outline': '读取项目大纲和人物约定。',
    'get_range': '读取与区间相交的分镜。无参数使用 I/O，或指定 section 段落名，或同时指定 startSeconds 和 endSeconds。'
}
RANGE = {'section': {'type': 'string', 'minLength': 1},
         'startSeconds': {'type': 'number', 'minimum': 0},
         'endSeconds': {'type': 'number', 'exclusiveMinimum': 0}}


def ticket(port):
    # Same installation, port and OS profile as the editor. Never in Projects or the client config.
    base = Path(os.environ['LOCALAPPDATA']) if os.name == 'nt' else Path.home() / '.local' / 'state'
    tag = hashlib.sha256(os.fsencode(os.path.normcase(str(Path(__file__).resolve())))).hexdigest()[:24]
    return base / 'TideBoard' / f'{tag}-{port}.session'


def command(port):
    return {'command': sys.executable, 'args': ['-I', '-B', str(Path(__file__).resolve()), '--port', str(port)]}


class Unavailable(Exception):
    pass


def get_snapshot(port, name):
    try:
        token = ticket(port).read_text('ascii')
    except OSError:
        raise Unavailable('请在同一用户的潮汐编辑器里打开「导演讨论 → 开启本地 MCP」。')
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=4)
    try:
        conn.request('GET', '/snapshot', headers={'X-Review': token, 'X-Tide-Tool': name})
        response = conn.getresponse()
        if response.status == 409:
            raise Unavailable('编辑页已超过 45 秒未同步，请切回编辑器。')
        if response.status != 200:
            raise Unavailable('本次授权已失效，请重新开启本地 MCP。')
        return json.loads(response.read())
    except (OSError, http.client.HTTPException):
        raise Unavailable('无法连接本机潮汐，请检查启动窗口和端口。')
    finally:
        conn.close()


def interval(data, args):
    if not args:
        if not data['range']:
            raise Unavailable('请先在编辑器标记 I/O，或指定时间或段落。')
        mark = data['range']
        return mark['a'], mark['b']
    if set(args) == {'section'} and isinstance(args['section'], str) and args['section'].strip():
        for item in data['sections']:
            if item['name'] == args['section']:
                return item['a'], item['b']
        raise Unavailable('没有此段落，请用 get_storyboard 查看段落名。')
    if set(args) == {'startSeconds', 'endSeconds'} and all(
            type(v) in (int, float) and 0 <= v <= 7200 and math.isfinite(v) for v in args.values()):
        a, b = (math.floor(args[k] * 24 + 0.5) for k in ('startSeconds', 'endSeconds'))
        if 0 <= a < b <= data['len']:
            return a, b
    raise Unavailable('范围无效。请只指定段落名或一对有效的起止秒数。')


def context(data, name, args):
    shots, frame = data['shots'], data['frame']
    i = next(i for i, s in enumerate(shots) if s['a'] <= frame < s['b'])
    info = {**data['meta'], 'ageSeconds': data['ageSeconds'], 'fps': 24, 'title': data['title'],
            'totalFrames': data['len'], 'frame': frame, 'currentIndex': i + 1,
            'currentTitle': shots[i]['title'], 'receipt': data['receipt']}
    if name == 'get_outline':
        return dict(info, outline=data['outline'])
    a, b = 0, data['len']
    if name == 'get_current_shot':
        a, b = shots[max(0, i-1)]['a'], shots[min(len(shots)-1, i+1)]['b']
    elif name == 'get_range':
        a, b = interval(data, args)
    if name == 'get_storyboard':
        info.update(sections=data['sections'], marks=data['range'])
    def overlaps(item):
        return item['a'] < b and item['b'] > a
    rows = [s for s in shots if overlaps(s)]
    compact = name == 'get_storyboard' and (len(rows) > 30 or sum(
        len(s['notes'].encode('utf-16-le')) for s in rows) > 19000)
    info.update(startFrame=a, endFrame=b, compact=compact,
                shots=[dict({k: v for k, v in s.items() if k != 'i' and not (compact and k == 'notes')},
                            index=s['i']+1) for s in rows])
    if not compact:
        info['lines'] = [s for s in data['lines'] if overlaps(s)]
    info['tracks'] = []
    for track in data['tracks']:
        clips = [s for s in track['clips'] if overlaps(s)]
        if clips:
            info['tracks'].append({'label': track['label'], 'count': len(clips), **({} if compact else {'clips': clips})})
    return info


def result(text, error=False):
    return {'content': [{'type': 'text', 'text': text}], 'isError': error}


def call(port, params):
    name, args = params.get('name'), params.get('arguments', {})
    if not isinstance(name, str) or name not in TOOLS or not isinstance(args, dict) or (name != 'get_range' and args):
        return result('未知工具或多余参数。', True)
    try:
        d = context(get_snapshot(port, name), name, args)
        note = '本机最近同步的已保存快照，可能不含正在编辑的内容。帧区间 [a,b)，镜序从 1 开始。仅文本和时间，无原始音画。'
        if d['ageSeconds'] > 12:
            note += ' 同步延迟，请核对时间。'
        return result(note + '\n' + json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    except Unavailable as exc:
        return result(str(exc), True)
    except (KeyError, TypeError, ValueError, StopIteration, IndexError):
        return result('无法解析快照，请核对本机程序版本。', True)


def dispatch(port, req):
    if not isinstance(req, dict) or req.get('jsonrpc') != '2.0' or not isinstance(req.get('method'), str):
        return {'jsonrpc':'2.0', 'id':None, 'error':{'code':-32600, 'message':'Invalid Request'}}
    if 'id' not in req:
        return None
    res = {'jsonrpc':'2.0', 'id':req['id']}
    method, p = req['method'], req.get('params', {})
    if not isinstance(p, dict):
        res['error'] = {'code':-32602, 'message':'Invalid params'}
    elif method == 'initialize':
        v = p.get('protocolVersion')
        res['result'] = {'protocolVersion': v if v in PROTOCOLS else PROTOCOLS[0],
                         'capabilities': {'tools': {'listChanged':False}},
                         'serverInfo': {'name':'tideboard', 'version':VERSION}}
    elif method == 'ping':
        res['result'] = {}
    elif method == 'tools/list':
        res['result'] = {'tools':[{'name':n, 'description':desc,
            'inputSchema':{'type':'object', 'properties':RANGE if n=='get_range' else {}, 'additionalProperties':False},
            'annotations':{'readOnlyHint':True, 'destructiveHint':False, 'openWorldHint':False}}
            for n, desc in TOOLS.items()]}
    elif method == 'tools/call':
        res['result'] = call(port, p)
    else:
        res['error'] = {'code':-32601, 'message':'Method not found'}
    return res


def serve(port):
    for line in sys.stdin.buffer:
        try:
            res = dispatch(port, json.loads(line))
        except (ValueError, RecursionError):
            res = {'jsonrpc':'2.0', 'id':None, 'error':{'code':-32700, 'message':'Parse error'}}
        if res is not None:
            sys.stdout.buffer.write((json.dumps(res, ensure_ascii=False)+'\n').encode('utf8', 'backslashreplace'))
            sys.stdout.buffer.flush()


def probe(port):
    """Exercise a real child process without a model. Return metadata only."""
    cfg = command(port)
    def rpc(method, seq=None, **params):
        return json.dumps({'jsonrpc':'2.0', 'method':method, 'params':params, **({} if seq is None else {'id':seq})})+'\n'
    payload = rpc('initialize',1, protocolVersion=PROTOCOLS[0], capabilities={}, clientInfo={'name':'self-test','version':VERSION})
    payload += rpc('notifications/initialized') + rpc('tools/list',2) + rpc('tools/call',3,name='get_current_shot',arguments={})
    try:
        child = subprocess.run([cfg['command'], *cfg['args']], input=payload.encode(), capture_output=True,
                               timeout=7, check=True, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        init, tools, current = [json.loads(line)['result'] for line in child.stdout.splitlines()]
        if init['serverInfo']['version'] != VERSION or {t['name'] for t in tools['tools']} != set(TOOLS):
            return {'error':'MCP 版本或工具列表不符'}
        text = current['content'][0]['text']
        if current['isError']:
            return {'error':text}
        d = json.loads(text.split('\n',1)[1])
        return {k:d[k] for k in ('projectId','revision','frame','receipt','currentTitle','ageSeconds')}
    except (OSError, subprocess.SubprocessError, KeyError, ValueError, IndexError, TypeError):
        return {'error':'自检失败。请确认 tide_mcp.py 与 server.py 在同一目录，且 Python 可执行。'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8260)
    serve(parser.parse_args().port)
