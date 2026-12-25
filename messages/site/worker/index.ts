import handler from "vinext/server/fetch-handler";
import { chat } from "./chat.js";
import shell from "../shell.html?raw";
import connectPage from "../connect.html?raw";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const path=new URL(request.url).pathname;
    if(path.startsWith('/v1/')||path==='/healthz')return chat(request,env,path);
    const setup=path==='/connect'||path==='/connect/';
    if((setup||path==='/'||path==='/index.html')&&['GET','HEAD'].includes(request.method)){
      return new Response(request.method==='HEAD'?null:setup?connectPage:shell,{headers:{
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
        'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
        'Permissions-Policy':'camera=(self), microphone=(self), geolocation=(), payment=()',
        'Content-Security-Policy':"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; worker-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' blob:"+(setup?"":" https://i.scdn.co/image/")+"; media-src 'self' blob:; form-action 'none'; style-src 'self' 'unsafe-inline'"
      }});
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
