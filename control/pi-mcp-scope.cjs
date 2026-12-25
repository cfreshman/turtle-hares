// Host-owned authorization metadata for first-party TH MCP definitions.
// Names below are existing bridge operation names, not MCP tool names;
// aliases automatically share the exact same scope. This grants nothing.
const scopes=Object.freeze({
  kiosk_artwork_instructions:'job',kiosk_publish_artwork:'job',automation_manage:'job',station_message:'job',station_report:'job',station_signal:'job',timer_create:'job',alarm_create:'job',timer_list:'job',timer_cancel:'job',timer_rename:'job',timer_sound:'job',talk:'job',
  lights_status:'job',lights_set:'job',lights_spectrum:'job',
  spotify_now_playing:'job',spotify_status:'job',spotify_control:'job',music_status:'job',music_control:'job',
  public_api_research:'job',public_api_image:'job',public_api_analyze:'job',
  recall_chat:'job',read:'id',work_checkpoint:'id',controller_reply:'idReply',
  handoff_status:'id',handler_status:'id',chat_diagnostics:'message',
  phone_messages:'paired',phone_photo:'selectedPhoto',phone_send:'reply',phone_activity:'activity',
  agent_profiles:'paired',board_sync:'workspaceRead'
})
// Server checks current job ownership for job/id operations. Some existing
// helpers have an additional explicit owner intent/ledger check in bridge.
// Reads with cost or state effects are conservatively treated as effects.
const explicitEffect=new Set(['public_api_research','public_api_image','public_api_analyze','lights_spectrum'])
function pairedMcpScope(op,readOnly){
 const scope=scopes[op]
 if(!scope)return undefined
 return {version:1,scope,effect:!readOnly||explicitEffect.has(op)}
}
module.exports={pairedMcpScope}

