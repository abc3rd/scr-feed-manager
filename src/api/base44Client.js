// Sovereign data layer (Base44 exit, 2026-12-12). Same `base44` surface the
// app already calls, backed by Supabase feedmanager_* tables. Public shop
// reads go through /api/functions (serverless whitelist); orders/users and
// everything else require a signed-in session (RLS authenticated-only).
import { createClient } from '@supabase/supabase-js';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://nrvxfjnpfiuutuuepjxj.supabase.co';
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON);
const TABLES = {Announcement:'feedmanager_announcements',CalendarEvent:'feedmanager_calendar_events',Order:'feedmanager_orders',OrderEvent:'feedmanager_order_events',PaymentCapture:'feedmanager_payment_captures',PickTicket:'feedmanager_pick_tickets',Product:'feedmanager_products',Reservation:'feedmanager_reservations',Reward:'feedmanager_rewards',ShelfSpot:'feedmanager_shelf_spots',ShelfWalk:'feedmanager_shelf_walks',StarsMember:'feedmanager_stars_members',StockIncoming:'feedmanager_stock_incoming',User:'feedmanager_users',VideoWalk:'feedmanager_video_walks'};
const PUBLIC_ENTITIES = new Set(['Product','Announcement','CalendarEvent','Reward']);
const NUMERIC = /(price|total|subtotal|quantity|qty|points|amount|threshold|duration|frames|attempts|discount|expected|reserved|reorder|cost|percent|full_qty|low_at|ai_qty|counted_qty)$/i;
function coerce(k,v){if(v==null)return v;if(v==='true')return true;if(v==='false')return false;if(typeof v==='string'&&(v.startsWith('[')||v.startsWith('{'))){try{return JSON.parse(v)}catch{return v}}if(typeof v==='string'&&NUMERIC.test(k)&&v.trim()!==''&&!Number.isNaN(Number(v)))return Number(v);return v}
function fromRow(row){if(!row)return row;const out={};for(const[k,v]of Object.entries(row)){if(k==='base44_id')out.id=v;else out[k]=coerce(k,v)}if(!out.id&&row.email)out.id=row.email;return out}
function toRow(obj){const out={};for(const[k,v]of Object.entries(obj||{})){if(v===undefined)continue;out[k==='id'?'base44_id':k]=v===null?null:(typeof v==='object'?JSON.stringify(v):String(v))}return out}
const newId=()=>crypto.randomUUID().replace(/-/g,'').slice(0,24);
const nowIso=()=>new Date().toISOString();
async function session(){const{data}=await supabase.auth.getSession();return data?.session||null}
async function callFunction(name,payload){const s=await session();const res=await fetch('/api/functions',{method:'POST',headers:{'Content-Type':'application/json',...(s?{Authorization:`Bearer ${s.access_token}`}:{})},body:JSON.stringify({name,payload})});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||`Function ${name} failed (${res.status})`);return{data}}
function applyQuery(q,query){for(const[k,v]of Object.entries(query||{})){const col=k==='id'?'base44_id':k;if(v&&typeof v==='object'&&!Array.isArray(v)){if('$in'in v)q=q.in(col,v.$in.map(String));else if('$regex'in v)q=q.ilike(col,`%${String(v.$regex).replace(/[%_\\]/g,' ')}%`);else if('$gt'in v)q=q.gt(col,String(v.$gt));else if('$gte'in v)q=q.gte(col,String(v.$gte));else if('$lt'in v)q=q.lt(col,String(v.$lt));else if('$lte'in v)q=q.lte(col,String(v.$lte));else if('$ne'in v)q=q.neq(col,String(v.$ne))}else if(v===null)q=q.is(col,null);else q=q.eq(col,String(v))}return q}
function applySort(q,sort){if(!sort||typeof sort!=='string')return q;const desc=sort.startsWith('-');const f=desc?sort.slice(1):sort;return q.order(f==='id'?'base44_id':f,{ascending:!desc,nullsFirst:false})}
function entityApi(name){const table=TABLES[name];const pub=async(op,args)=>(await callFunction('public-entity',{entity:name,op,...args})).data;const api={
 async list(sort,limit){if(sort&&typeof sort==='object'){limit=sort.limit;sort=sort.sort}if(PUBLIC_ENTITIES.has(name)&&!(await session()))return pub('list',{sort,limit});let q=applySort(supabase.from(table).select('*'),sort);if(limit)q=q.limit(limit);const{data,error}=await q;if(error)throw error;return(data||[]).map(fromRow)},
 async filter(query={},sort,limit){if(PUBLIC_ENTITIES.has(name)&&!(await session()))return pub('filter',{query,sort,limit});let q=applySort(applyQuery(supabase.from(table).select('*'),query),sort);if(limit)q=q.limit(limit);const{data,error}=await q;if(error)throw error;return(data||[]).map(fromRow)},
 async get(id){if(PUBLIC_ENTITIES.has(name)&&!(await session()))return pub('get',{id});const col=name==='User'?'email':'base44_id';const{data,error}=await supabase.from(table).select('*').eq(col,String(id)).maybeSingle();if(error)throw error;if(!data)throw new Error(`${name} not found`);return fromRow(data)},
 async create(obj){const row=toRow({id:obj.id||newId(),created_date:nowIso(),updated_date:nowIso(),...obj});if(name==='User')delete row.base44_id;const{data,error}=await supabase.from(table).insert(row).select().single();if(error)throw error;return fromRow(data)},
 async bulkCreate(objs){const rows=objs.map(o=>{const r=toRow({id:o.id||newId(),created_date:nowIso(),updated_date:nowIso(),...o});if(name==='User')delete r.base44_id;return r});const{data,error}=await supabase.from(table).insert(rows).select();if(error)throw error;return(data||[]).map(fromRow)},
 async update(id,obj){const col=name==='User'?'email':'base44_id';const row=toRow({...obj,updated_date:nowIso()});delete row.base44_id;const{data,error}=await supabase.from(table).update(row).eq(col,String(id)).select().single();if(error)throw error;return fromRow(data)},
 async bulkUpdate(items){const out=[];for(const it of items)out.push(await api.update(it.id,it));return out},
 async delete(id){const col=name==='User'?'email':'base44_id';const{error}=await supabase.from(table).delete().eq(col,String(id));if(error)throw error;return true},
 subscribe(cb){const ch=supabase.channel(`fm-${table}-${Math.random()}`).on('postgres_changes',{event:'*',schema:'public',table},p=>cb({id:p.new?.base44_id||p.old?.base44_id,type:p.eventType,data:fromRow(p.new)})).subscribe();return()=>supabase.removeChannel(ch)}};return api}
const ROLE_SYNONYMS={owner:'owner',admin:'admin',administrator:'admin',manager:'admin',staff:'staff',employee:'staff',crew:'staff',customer:'customer',member:'customer',user:'customer'};
export function normalizeRole(r){return ROLE_SYNONYMS[String(r||'').trim().toLowerCase()]||'customer'}
async function me(){const s=await session();if(!s?.user)throw Object.assign(new Error('Not signed in'),{status:401});const email=(s.user.email||'').toLowerCase();let profile=null;const{data,error}=await supabase.from('feedmanager_users').select('*').ilike('email',email).maybeSingle();if(error)console.warn('profile lookup failed',error.message);profile=data?fromRow(data):null;if(!profile){try{const row={email:s.user.email,full_name:s.user.user_metadata?.full_name||email,role:'customer',created_date:nowIso(),updated_date:nowIso()};const{data:ins}=await supabase.from('feedmanager_users').insert(row).select().maybeSingle();if(ins)profile=fromRow(ins)}catch{}}const role=normalizeRole(profile?.role);return{...(profile||{}),id:s.user.id,email,full_name:profile?.full_name||s.user.user_metadata?.full_name||email,role,location:profile?.location||null,profile_missing:!profile}}
export const base44={entities:Object.fromEntries(Object.keys(TABLES).map(n=>[n,entityApi(n)])),
 auth:{me,isAuthenticated:async()=>!!(await session()),setToken:()=>{},
  logout:async(redirect)=>{await supabase.auth.signOut();if(redirect)window.location.href='/login'},
  redirectToLogin:(returnTo)=>{window.location.href=`/login${returnTo?`?returnTo=${encodeURIComponent(new URL(returnTo).pathname)}`:''}`},
  loginWithProvider:async(provider,returnTo)=>{const dest=`/login?returnTo=${encodeURIComponent(returnTo||'/')}`;const{error}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo:new URL(dest,window.location.origin).href}});if(error)throw error},
  register:async({email,password})=>{const{data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+'/login'}});if(error)throw error;return data},
  verifyOtp:async({email,otpCode})=>{const{data,error}=await supabase.auth.verifyOtp({email,token:otpCode,type:'signup'});if(error)throw error;return{access_token:data.session?.access_token}},
  resendOtp:async(email)=>{const{error}=await supabase.auth.resend({type:'signup',email});if(error)throw error},
  resetPasswordRequest:async(email)=>{const{error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+'/reset-password'});if(error)throw error},
  resetPassword:async({newPassword})=>{const{error}=await supabase.auth.updateUser({password:newPassword});if(error)throw error},
  loginWithPassword:async(email,password)=>{const{data,error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;return{access_token:data.session?.access_token}},
  loginWithMagicLink:async(email,returnTo)=>{const dest=`/login?returnTo=${encodeURIComponent(returnTo||'/')}`;const{error}=await supabase.auth.signInWithOtp({email:email.trim().toLowerCase(),options:{emailRedirectTo:new URL(dest,window.location.origin).href}});if(error)throw error;return{sent:true}}},
 functions:{invoke:callFunction},
 integrations:{Core:{
  UploadFile:async({file})=>{const path=`${Date.now()}-${file.name||'upload'}`;const{error}=await supabase.storage.from('feedmanager-uploads').upload(path,file);if(error)throw new Error(`Upload failed: ${error.message}`);return{file_url:supabase.storage.from('feedmanager-uploads').getPublicUrl(path).data.publicUrl}},
  SendEmail:async()=>{throw new Error('Email sending is not turned on yet.')},
  InvokeLLM:async()=>{throw new Error('AI assist is not turned on yet.')}}},
 analytics:{track:()=>{}}};
