// Apply to the current owner message only. Keep hints out of the user's words.
export const dictationHint='Part or all of this message was dictated. Use context and your best judgment to interpret likely transcription errors. Respect corrections, intentional repetition and exact wording requested for a script.'
export function dictated(message){
 return message?.author==='you'&&(message.dictated===true||Array.isArray(message.dictations)&&message.dictations.length>0)
}
