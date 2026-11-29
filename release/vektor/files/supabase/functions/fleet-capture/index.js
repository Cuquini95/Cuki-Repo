import { captureCommand, CaptureError } from './operations.js';

const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
const reply = (body,status=200) => new Response(JSON.stringify(body),{status,headers});
Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{headers});
  if(req.method!=='POST') return reply({error:'Método no permitido.'},405);
  try {
    const url=Deno.env.get('SUPABASE_URL'), token=req.headers.get('authorization');
    if(!token?.startsWith('Bearer ')) return reply({error:'Inicia sesión.'},401);
    const identity=await fetch(url+'/auth/v1/user',{headers:{authorization:token,apikey:Deno.env.get('SUPABASE_ANON_KEY')}});
    if(!identity.ok) return reply({error:'Sesión vencida.'},401);
    const {id}=await identity.json();
    const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    async function rest(path,body) {
      const r=await fetch(url+'/rest/v1/'+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+secret,apikey:secret,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
      if(!r.ok) throw Error('database');
      return r.json();
    }
    const storage={
      async grant(project,user,kind) {
        const filter='project_id=eq.'+encodeURIComponent(project)+'&user_id=eq.'+encodeURIComponent(user);
        if(kind==='telemetry') {
          const [source]=await rest('vektor_telemetry_sources?select=source_id,bindings&enabled=eq.true&'+filter);
          return source ? {kind,source:{projectId:project,sourceId:source.source_id,bindings:source.bindings}} : null;
        }
        const [member]=await rest('vektor_pilot_members?select=role,display_name&'+filter);
        return member && ['gerencia','jefe_taller','coordinador','operador','supervisor'].includes(member.role) ? {kind,name:member.display_name,role:member.role} : null;
      },
      async read(project) {
        const [row]=await rest('vektor_pilot_fleet?select=revision,snapshot&project_id=eq.'+encodeURIComponent(project));
        return {state:row.snapshot,revision:row.revision};
      },
      async commit(project,user,grant,revision,snapshot) {
        return rest('rpc/vektor_commit_capture',{p_project:project,p_user:user,p_kind:grant.kind,p_source:grant.source?.sourceId||null,
          p_bindings:grant.source?.bindings||null,p_revision:revision,p_snapshot:snapshot});
      }
    };
    let data;
    try { data=await req.json(); } catch { return reply({error:'Solicitud inválida.'},400); }
    return reply(await captureCommand(storage,id,data));
  } catch (e) {
    return e instanceof CaptureError ? reply({error:e.message},e.status) : reply({error:'No se pudo confirmar el registro.'},503);
  }
});
