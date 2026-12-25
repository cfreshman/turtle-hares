// Browser-visible presentation settings only. No credentials belong here.
const local=globalThis.TH_DEPLOYMENT_PROFILE||{}
export const deploymentProfile=Object.freeze({
 ownerName:typeof local.ownerName==='string'&&local.ownerName.trim()?local.ownerName:'Owner',
 webcastHandle:typeof local.webcastHandle==='string'&&/^[a-z0-9_]{1,15}$/.test(local.webcastHandle)?local.webcastHandle:'',
 libraryPlan:typeof local.libraryPlan==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(local.libraryPlan)?local.libraryPlan:null,
 dotAvatar:typeof local.dotAvatar==='string'&&/^\/[a-zA-Z0-9_.-]+$/.test(local.dotAvatar)?local.dotAvatar:'/icon-192.png'
})
