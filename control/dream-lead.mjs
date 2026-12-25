import {inspire} from './dream-runner.mjs'
import {similarity} from './novelty.mjs'
import {repetitive,relatedScene} from './dream-quality.mjs'
import {validIdea} from './dream-context.mjs'

export async function draftDream({runtime,focus,previous=[],signal,record=()=>{},invoke=inspire,compare=similarity}){
 if(!focus.turns.length)return null
 const accept=async(idea,scene)=>{
   if(!validIdea(idea,scene))return false
   if(repetitive(idea,previous)){record({paraphrase:true});return false}
   const inputs=focus.turns.map(t=>t.text)
   if(await compare(idea,previous,signal)>=.60){record({paraphrase:true});return false}
   const grounding=await compare(idea,inputs,signal)
   if(grounding<.14||grounding>.86)return false
   const connected=await relatedScene(idea,scene,focus.turns,signal,compare)
   record({grounded:connected,score:Math.round(grounding*100)/100})
   return connected
 }
 const direction='Find one new useful possibility that could change what work is worth doing. Start from a real outcome. Give a specific example that a person can understand without software jargon. No made-up numbers, no status update, no dashboard, no more reports. For the separate picture use one vivid subject with a clear connection to the idea. Avoid typography, numbers, clocks, calendars, exact markings and diagrams.'
 return invoke(runtime,focus.turns,previous.slice(-3),signal,direction,accept)
}
