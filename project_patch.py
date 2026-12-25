"""Write Git-compatible UTF-8 patches from in-memory text. No project paths are opened."""
import difflib,hashlib,json,sys
def blob(s):
    if s is None:
        return "0" * 40
    data = s.encode("utf-8")
    return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\x00"+data).hexdigest()
def lines(s):
    if not s:
        return []
    parts=s.split("\n")
    return [line+"\n" for line in parts[:-1]] + ([parts[-1]] if parts[-1] else [])
def gitname(s):
    if s.isascii():
        return s
    quoted="".join(chr(c) if 32<=c<127 else "\\%03o"%c for c in s.encode("utf-8"))
    return '"'+quoted+'"'
def render(row):
    old,new=row['old'],row['next']
    a,b=gitname('a/'+row['path']),gitname('b/'+row['path'])
    yield 'diff --git '+a+' '+b+'\n'
    if old is None:yield 'new file mode 100644\n'
    if new is None:yield 'deleted file mode 100644\n'
    yield 'index '+blob(old)+'..'+blob(new)+(' 100644' if old is not None and new is not None else '')+'\n'
    aa=a if old is not None else '/dev/null'
    bb=b if new is not None else '/dev/null'
    for i,line in enumerate(difflib.unified_diff(lines(old),lines(new),aa,bb,n=3)):
        if i<2 and " " in line[4:] and not line[4:].startswith('"'):
            line=line[:-1]+'\t\n'
        yield line
        if not line.endswith("\n"):
            yield '\n\\ No newline at end of file\n'
for row in json.loads(sys.stdin.buffer.read().decode('utf-8')):
    for text in render(row):
        sys.stdout.buffer.write(text.encode('utf-8'))
