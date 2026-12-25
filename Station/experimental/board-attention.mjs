/** Minimal read-only projection of a non-linked open board card. */
export function boardAttention(board){
 const lanes=new Set(['todo','doing','review']);
 const title=x=>typeof x==='string'&&!/[\u0000-\u001f\u007f]/.test(x)&&!/(?:sk-|gh[pousr]_|github_pat_|bearer |[a-z0-9_-]{36,})/i.test(x)?x.trim().slice(0,110):'';
 const cards=(Array.isArray(board?.cards)?board.cards:[]).filter(c=>!c.archived&&!c.linked&&lanes.has(c.state)&&Number.isFinite(c.updated)&&c.updated>0);
 cards.sort((a,b)=>a.updated-b.updated);
 const old=cards[0];
 return old?{state:old.state,updated:old.updated,title:title(old.title)||'Open board item'}:null;
}
