// Public copy and scoring levels travel together. Judge a message, never a person.
export const character={
 cool:['Cool','How cool is the idea or turn of phrase?', 'Routine wording','A little flair','A neat angle','Memorable and stylish','A showstopper you would tell someone about'],
 funny:['Funny','How funny is the message?', 'Entirely straight','A little playful','An amusing line','A good joke or comic twist','The humor carries the whole message'],
 odd:['Weird','How delightfully unusual is the message?', 'Ordinary','Slightly unexpected','An unusual connection','A strange and original premise','Surreal or wonderfully bizarre'],
 bold:['Bold','How bold a move is the message proposing?', 'No proposed change','A small adjustment','A clear new direction','A big or unconventional bet','A radical change in what is possible'],
 curious:['Curious','How much does the message explore possibilities?', 'Closed statement','A hint of interest','An open question','Active exploration','An inventive question that opens several directions'],
 warm:['Warm','How much warmth comes through in the wording?', 'No sign of warmth','A friendly touch','Some appreciation or care','Clear encouragement','Exceptionally generous or supportive'],
 vivid:['Vivid','How strongly does the message evoke a picture?', 'Abstract','A concrete detail','A clear image','A vivid scene','Rich sensory detail'],
 useful:['Useful','How immediately useful is the message to the person reading it?', 'No practical help','A hint','An actionable idea','A specific next step with context','Directly solves a concrete need']
}

export const axes=Object.keys(character)
// Jev evaluates each question in parallel against the same text. Importance
// is separate from the numerical strength of the trait.
export const highlightQuestions=Object.fromEntries(axes.map(key=>['show_'+key,{
 type:'noul',instructions:'Would a reader single out '+character[key][0].toLowerCase()+' as an unusually distinctive quality of this particular message? '+character[key][1]+' The trait should stand out enough to be worth pointing out in a tiny badge. Ordinary or routine wording can have no highlights. Judge only the message.'
}]))
export function highlights(answers){
 const values=axes.map(k=>answers?.['show_'+k])
 if(values.some(v=>v?.type!=='noul'||!Number.isFinite(v.noul)||v.noul<0||v.noul>1))return
 return values.map(v=>Math.round(100*v.noul))
}
export function badges(data){
 const judged=Array.isArray(data.highlights)&&data.highlights.length===axes.length
 const strength=i=>judged?data.highlights[i]:data.ratings[i][0]
 return axes.map((_,i)=>i)
   .filter(i=>strength(i)>=(judged?65:80)&&data.ratings[i][0]>=50)
   .sort((a,b)=>strength(b)-strength(a)||data.ratings[b][0]-data.ratings[a][0])
   .slice(0,4)
}
export const scoreQuestions=Object.fromEntries(axes.map(key=>{
 const [,question,...criteria]=character[key]
 return [key,{type:'score',instructions:question+' Judge only the words in message.',criteria}]
}))
export function ratings(answers){
 const p=[]
 for(const key of axes){
   const a=answers?.[key]
   if(a?.type!=='score'||!Number.isFinite(a.score)||a.score<0||a.score>4||!Number.isFinite(a.confidence)||a.confidence<0||a.confidence>1)return
   p.push([Math.round(a.score*25),Math.round(a.confidence*100)])
 }
 return p
}
