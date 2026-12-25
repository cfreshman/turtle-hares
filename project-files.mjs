const MAX_FILE=1048576,MAX_FILES=4000;
const bytes=s=>Buffer.byteLength(s,'utf8');
const must=(ok,msg)=>{if(!ok)throw Error(msg)};
const allowed=/\.(txt|md|markdown|rst|csv|tsv|json|jsonl|yaml|yml|toml|xml|html?|css|scss|sass|less|js|ts|jsx|tsx|mjs|cjs|mts|cts|py|pyi|sql|sh|go|rs|rb|c|h|cpp|hpp|java|cs|swift|kt|lua|php|r|tex|svelte|vue|graphql|gql|proto|dart|scala|ex|exs|zig|mdx|astro|tsx|fish|ps1|fs|fsx|prisma|lock|conf|ini|typ|gradle|kts|bat|cmd|f90)$/i;
const simple=/^(Makefile|Dockerfile|README|LICENSE|CMakeLists.txt|Procfile|Gemfile|go.mod|go.sum)$/i;
const secretPath=/(^|\/)(?:node_modules|__pycache__|dist|venv|credentials?|secrets?|private[_-]?keys?|keyring|id_rsa|id_ed25519|service[-_]?account)(?:[.\/_-]|$)/i;
const suspicious=/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:gh[pousr]_[\w-]{30,}|github_pat_[\w-]{40,}|sk-(?:proj-)?[\w-]{32,}|xox[baprs]-[\w-]{18,}|AKIA[A-Z0-9]{16})\b/i;
export function safePath(path){
  must(typeof path==='string'&&path.length>0&&path.length<=220&&path===path.normalize('NFC'),'Use a short, normalized relative path.');
  const parts=path.split('/');
  must(parts.length<=24&&parts.every(p=>/^[\p{L}\p{N}@_+()[\]-][\p{L}\p{N}@_. +()[\]-]*$/u.test(p)&&
    !/[. ]$/.test(p)&&!/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(p)),
    'Use ordinary relative file names. Hidden and special paths are excluded.');
  must(!secretPath.test(path)&&(allowed.test(path)||simple.test(parts.at(-1))),'Excluded or unsupported file type.');
  return path;
}
export function safeText(s){
  must(typeof s==='string'&&!s.includes('\0')&&s.isWellFormed()&&bytes(s)<=MAX_FILE,'Use well-formed UTF-8 text of at most 1 MiB per file.');
  must(!suspicious.test(s),'Remove potential credentials before sharing any file.');
  return s;
}
export function checkTree(t){
  const all=new Set(),dirs=new Map(),paths=Object.keys(t);
  must(paths.length<=MAX_FILES,'Select a smaller project. Up to 4,000 text files fit in one baseline.');
  for(const path of paths){
    safePath(path);
    const parts=path.split('/');
    const key=path.toLowerCase();
    must(!all.has(key)&&!dirs.has(key),'Conflicting or duplicate file path.');
    all.add(key);
    while(parts.length>1){
      parts.pop();
      const dir=parts.join('/'),fold=dir.toLowerCase();
      must(!all.has(fold)&&(!dirs.has(fold)||dirs.get(fold)===dir),'File and directory names must be unambiguous.');
      dirs.set(fold,dir);
    }
  }
}
