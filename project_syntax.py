"""Parse Python text without importing the project or running any of it."""
import ast,json,sys
for row in json.loads(sys.stdin.buffer.read().decode('utf-8')):
    try:
        ast.parse(row['source'],filename=row['path'])
    except SyntaxError as e:
        print(json.dumps(dict(path=row['path'],message=e.msg,line=e.lineno,column=e.offset)))
        sys.exit(1)
