// Owner installation settings. local.json is intentionally ignored.
const fs=require('node:fs'),path=require('node:path');
const defaults=JSON.parse(fs.readFileSync(path.join(__dirname,'machines.example.json'),'utf8'));
const localPath=path.join(__dirname,'local.json');
const local=fs.existsSync(localPath)?JSON.parse(fs.readFileSync(localPath,'utf8')):{};
module.exports=Object.freeze({...defaults,...local});
