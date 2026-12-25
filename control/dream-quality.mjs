import {similarity} from './novelty.mjs'

const sensitive=/\b(?:api[ _-]?key|secret|password|token|bearer|credential|access code|private key|sk-|gh[pousr]_|github_pat_|https?:|[\w.-]+@)\b/i
const safe=s=>typeof s==='string'&&!sensitive.test(s)&&!/[<>]|\d{7}/.test(s)
export function repetitive(idea,earlier){
  const words=s=>new Set(s.toLowerCase().match(/[a-z]{4,}/g)?.filter(t=>!['what','that','with','could','would','this','from','your','when','they'].includes(t)))
  const current=words(idea)
  return earlier.some(other=>{
    const old=words(other)
    const overlap=[...current].filter(t=>old.has(t)).length
    return idea===other||overlap>=4&&overlap>=.68*Math.min(old.size,current.size)
  })
}

// Check the part of the prompt most likely to survive the image encoder's
// token limit. Both the suggestion and the ongoing task need a visual anchor.
export async function relatedScene(idea,scene,turns,signal,compare=similarity){
  if(!safe(scene)||!scene.trim())return false
  const subject=scene.trim().split(/\s+/).slice(0,40).join(' ')
  const proposal=await compare(subject,[idea],signal)
  if(proposal<.16)return false
  const context=await compare(subject,turns.slice(-10).map(m=>m.text),signal)
  return context>=.12&&proposal+context>=.36
}
