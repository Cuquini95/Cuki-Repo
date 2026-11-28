import {deskState,deskQueue,runDeskCommand} from './operations.js';

const headers = {
  'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS', 'Cache-Control':'no-store', 'Content-Type':'application/json',
};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function commandHash(command) {
  const canonical = JSON.stringify(command, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers});
  if(req.method!=='POST')return reply({error:'Método no permitido.'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL');
    const authorization=req.headers.get('authorization')||'';
    if(!authorization.startsWith('Bearer '))return reply({error:'Requiere una sesión vigente.'},401);
    const identity=await fetch(url+'/auth/v1/user',{headers:{Authorization:authorization,apikey:Deno.env.get('SUPABASE_ANON_KEY')}});
    if(!identity.ok)return reply({error:'Requiere una sesión vigente.'},401);
    const {id}=await identity.json();
    if(!uuid.test(id))return reply({error:'Cuenta inválida.'},401);
    const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const rest=async(path,body)=>{
      const res=await fetch(url+'/rest/v1/'+path,{method:body?'POST':'GET',
        headers:{Authorization:'Bearer '+secret,apikey:secret,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
      if(!res.ok)throw Error('database');
      return res.json();
    };
    const {day,command,requestId,project='tmf-panama'}=await req.json();
    if(typeof project!=='string' || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(project))return reply({error:'Proyecto inválido.'},400);
    const memberFilter='project_id=eq.'+project+'&user_id=eq.'+id;
    const [actor]=await rest('vektor_shift_assignments?select=user_id,role,display_name,can_close&'+memberFilter);
    if(!actor)return reply({error:'Sin asignación operativa.'},403);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return reply({error:'Fecha inválida.'},400);
    if(command && !uuid.test(requestId))return reply({error:'Falta el identificador de la operación.'},400);
    const [f]=await rest('vektor_pilot_fleet?select=snapshot,revision&project_id=eq.'+project);
    const state=deskState(f.snapshot,actor,project);
    if(!command)return reply(deskQueue(state,actor,day));
    if(command.action==='close' && command.day!==day)return reply({error:'La fecha de cierre cambió.'},400);
    const hash=await commandHash(command);
    const target=command.id || command.day;
    const [prior]=await rest('vektor_shift_receipts?select=request_id,action,target,payload_hash&'+memberFilter+'&request_id=eq.'+requestId);
    if(prior)return prior.action===command.action && prior.target===target && prior.payload_hash===hash ? reply({confirmed:true}) : reply({error:'El identificador corresponde a otra operación.'},409);
    let next;
    try{next=runDeskCommand(state,actor,command,new Date().toISOString());}
    catch(e){return reply({error:e.message},422);}
    const result=await rest('rpc/vektor_commit_project_shift',{p_project:project,p_user:id,p_request:requestId,p_role:actor.role,p_action:command.action,p_target:target,
      p_hash:hash,p_revision:f.revision,p_snapshot:{...next,settings:f.snapshot.settings}});
    return result==='confirmed'?reply({confirmed:true}):reply({error:'El registro cambió. Actualiza la lista antes de repetir la acción.'},409);
  }catch{return reply({error:'No se pudo confirmar la operación.'},503);}
});
