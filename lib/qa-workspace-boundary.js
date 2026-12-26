'use strict';
// Explicitly scoped, development-only status qualification. The project and
// issuer must be admitted by the deployment owner; no defaults or credentials
// are inherited from production. Never grants execution or billing authority.
// Current customer QA project binding is intentionally null until independent acceptance.
const APPROVED_CUSTOMER_QA_PROJECT_REF = null;
const FORBIDDEN = new Set(['wewznejqpnsmiwkbozgw','kkhnczalxgkjysuhfpmh','weloxwusdqegxtltjphf','swnrptgxtejdlkfpsmtg','fndhppjfqbqtugyivlmt']);
const HOLDS = ['AD_ASTRA_ENABLE_LIVE_AI','AD_ASTRA_SPEND_BUDGET_VERIFIED','AD_ASTRA_DURABLE_RATE_LIMIT_VERIFIED','AD_ASTRA_RUNTIME_AUTH_REVIEWED','AD_ASTRA_SECURITY_REVIEW_APPROVED','AD_ASTRA_CUSTOMER_RUNTIME_ENABLED'];
function requested(env=process.env) {
  return ['staging','isolated-qa'].includes(env.VERCEL_TARGET_ENV) || Object.keys(env).some(key=>key==='AD_ASTRA_QA_WORKSPACE_STATUS_ONLY' || key.startsWith('AD_ASTRA_STAGING_'));
}
function configuration(env=process.env) {
  const ref=env.AD_ASTRA_STAGING_WORKSPACE_PROJECT_REF;
  // Do not read bridge credentials or resolve a host unless the independently
  // admitted source binding is present and agrees exactly with environment.
  if (APPROVED_CUSTOMER_QA_PROJECT_REF === null || ref !== APPROVED_CUSTOMER_QA_PROJECT_REF || FORBIDDEN.has(ref)) throw Error('qa_configuration');
  const host=env.VERCEL_URL,issuer=env.AD_ASTRA_STAGING_AUTH_ISSUER;
  const secret=env.AD_ASTRA_STAGING_WORKSPACE_BRIDGE_SECRET;
  if(env.AD_ASTRA_QA_WORKSPACE_STATUS_ONLY!=='true' || env.VERCEL!=='1' || env.VERCEL_ENV!=='preview' ||
    env.VERCEL_TARGET_ENV!=='isolated-qa' || env.AD_ASTRA_SUBSCRIPTION_ENVIRONMENT!=='development' ||
    env.AD_ASTRA_ACCESS_MODE!=='authenticated' || env.VERCEL_ORG_ID!=='team_IfWG0oxCyAGP7Cg86T6aWFqX' ||
    env.VERCEL_PROJECT_ID!=='prj_FX8QO3TIqUNAfFR4enz0bALmjeg1' ||
    HOLDS.some(flag=>env[flag]==='true') ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(host||'') ||
    env.AD_ASTRA_STAGING_AUTH_ORIGIN!==undefined ||
    !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clerk\.accounts\.dev$/.test(issuer||'') ||
    !/^[a-z0-9]{20}$/.test(ref||'') || FORBIDDEN.has(ref) ||
    typeof secret!=='string' || secret.length<32 || secret.length>512 || /[\s\x00-\x1f]/.test(secret) ||
    secret===env.AD_ASTRA_CUSTOMER_WORKSPACE_SECRET) throw Error('qa_configuration');
  return {issuer,audience:'ad-astra-workspace-staging',jwks:issuer+'/.well-known/jwks.json',party:'https://'+host,
    environment:'development',secret,url:'https://'+ref+'.supabase.co/functions/v1/astra-customer-workspace-development'};
}
module.exports={requested,configuration};
