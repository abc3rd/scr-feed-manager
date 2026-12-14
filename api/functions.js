// Sovereign serverless layer. Public reads are whitelist-only; orders/users
// are never exposed publicly. Authenticated actions verify the Supabase JWT.
import { createClient } from '@supabase/supabase-js';
const url = process.env.SUPABASE_URL || 'https://nrvxfjnpfiuutuuepjxj.supabase.co';
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY || '');
const TABLES = { Product:'feedmanager_products', Announcement:'feedmanager_announcements', CalendarEvent:'feedmanager_calendar_events', Reward:'feedmanager_rewards' };
const NUMERIC = /(price|total|subtotal|quantity|qty|points|amount|threshold|duration|frames|attempts|discount|expected|reserved|reorder|cost|percent|full_qty|low_at|ai_qty|counted_qty)$/i;
function coerce(k,v){if(v==null)return v;if(v==='true')return true;if(v==='false')return false;if(typeof v==='string'&&(v.startsWith('[')||v.startsWith('{'))){try{return JSON.parse(v)}catch{return v}}if(typeof v==='string'&&NUMERIC.test(k)&&v.trim()!==''&&!Number.isNaN(Number(v)))return Number(v);return v}
function fromRow(row,strip=[]){if(!row)return row;const out={};for(const[k,v]of Object.entries(row)){if(strip.includes(k))continue;if(k==='base44_id')out.id=v;else out[k]=coerce(k,v)}return out}
async function user(req){const t=(req.headers.authorization||'').replace('Bearer ','');if(!t)return null;const{data}=await service.auth.getUser(t);return data?.user||null}
function applyQuery(q,query){for(const[k,v]of Object.entries(query||{})){const col=k==='id'?'base44_id':k;if(v&&typeof v==='object'&&!Array.isArray(v)){if('$in'in v)q=q.in(col,v.$in.map(String));else if('$regex'in v)q=q.ilike(col,`%${String(v.$regex).replace(/[%_\\]/g,' ')}%`);else if('$gt'in v)q=q.gt(col,String(v.$gt));else if('$gte'in v)q=q.gte(col,String(v.$gte));else if('$lt'in v)q=q.lt(col,String(v.$lt));else if('$lte'in v)q=q.lte(col,String(v.$lte));else if('$ne'in v)q=q.neq(col,String(v.$ne))}else if(v===null)q=q.is(col,null);else q=q.eq(col,String(v))}return q}
function applySort(q,sort){if(!sort||typeof sort!=='string')return q;const d=sort.startsWith('-');const f=d?sort.slice(1):sort;return q.order(f==='id'?'base44_id':f,{ascending:!d,nullsFirst:false})}
export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).json({error:'POST only'});
  const {name,payload={}}=req.body||{};
  try{
    if(name==='public-entity'){
      const table=TABLES[payload.entity];if(!table)return res.status(403).json({error:'Entity not public'});
      const strip=['created_by_id','shopify_product_id','shopify_variant_id'];
      if(payload.op==='get'){const{data,error}=await service.from(table).select('*').eq('base44_id',String(payload.id)).maybeSingle();if(error)throw error;if(!data)return res.status(404).json({error:'Not found'});return res.json(fromRow(data,strip))}
      let q=applySort(applyQuery(service.from(table).select('*'),payload.query),payload.sort);
      if(payload.entity==='Product')q=q.eq('is_active','true');
      q=q.limit(Math.min(payload.limit||200,500));
      const{data,error}=await q;if(error)throw error;
      return res.json((data||[]).map(r=>fromRow(r,strip)));
    }
    if(name==='trending-products'){
      const{data,error}=await service.from('feedmanager_products').select('*').eq('is_active','true').order('name').limit(12);
      if(error)throw error;return res.json({products:(data||[]).map(r=>fromRow(r,['created_by_id']))});
    }
    if(name==='availability'){
      const items=payload.items||[];const out=[];
      for(const it of items){const{data}=await service.from('feedmanager_products').select('*').eq('base44_id',String(it.product_id)).maybeSingle();const p=data?fromRow(data):null;out.push({product_id:it.product_id,quantity:it.quantity,available:!!p&&Number(p.stock_quantity||0)>=Number(it.quantity||1),stock_quantity:p?.stock_quantity??0,name:p?.name||null})}
      return res.json({location:payload.location,items:out,ok:out.every(i=>i.available)});
    }
    if(name==='order-receipt'){
      if(payload.order_id){const u=await user(req);if(!u)return res.status(401).json({error:'Sign in required'});}
      const col=payload.order_id?'base44_id':'receipt_token';const val=payload.order_id||payload.token;
      if(!val)return res.status(400).json({error:'Missing receipt token'});
      const{data,error}=await service.from('feedmanager_orders').select('*').eq(col,String(val)).maybeSingle();
      if(error)throw error;if(!data)return res.status(404).json({error:'Receipt not found'});
      return res.json({order:fromRow(data,['receipt_token','stripe_session_id','shopify_customer_id'])});
    }
    if(name==='barn-qr-status'||name==='barn-profile'){
      const code=payload.code||payload.token;if(!code)return res.status(400).json({error:'Missing code'});
      const{data}=await service.from('feedmanager_users').select('full_name,role,location,loyalty_points,membership,loyalty_tier,barn_qr_id').eq('barn_qr_id',String(code)).maybeSingle();
      if(!data)return res.status(404).json({error:'Code not found'});
      return res.json({profile:fromRow(data),status:'active'});
    }
    if(name==='shelf-video-check'&&payload.action==='status')return res.json({send_enabled:false});
    // Everything below requires sign-in.
    const u=await user(req);if(!u)return res.status(401).json({error:'Sign in required'});
    if(name==='submit-count'){
      let updated=0;const lines=payload.lines||[];
      if(!payload.is_test){for(const l of lines){if(l.counted_qty==null)continue;const{error}=await service.from('feedmanager_products').update({stock_quantity:String(l.counted_qty),updated_date:new Date().toISOString()}).eq('base44_id',String(l.product_id));if(!error)updated++}}
      await service.from('feedmanager_shelf_walks').insert({company:'scr',spot_code:payload.spot_code||'',location:payload.location||'',photo_url:payload.photo_url||'',counted_by:u.email,counted_at:new Date().toISOString(),is_test:String(!!payload.is_test),lines:JSON.stringify(lines),base44_id:crypto.randomUUID().replace(/-/g,'').slice(0,24),created_date:new Date().toISOString(),updated_date:new Date().toISOString()});
      return res.json({ok:true,updated,test:!!payload.is_test});
    }
    if(name==='shelf-spot'){
      if(payload.action==='list'){let q=service.from('feedmanager_shelf_spots').select('*');if(payload.location)q=q.eq('location',payload.location);const{data,error}=await q.limit(200);if(error)throw error;return res.json({spots:(data||[]).map(r=>fromRow(r))})}
      if(payload.action==='get'||payload.action==='label'){const{data}=await service.from('feedmanager_shelf_spots').select('*').eq('code',String(payload.code)).maybeSingle();if(!data)return res.status(404).json({error:'Label not on file'});return res.json({spot:fromRow(data)})}
      if(payload.action==='save'){const s=payload.spot||{};const row={company:s.company||'scr',code:s.code,location:s.location||'',label:s.label||'',kind:s.kind||'',products:JSON.stringify(s.products||[]),items:JSON.stringify(s.items||[]),active:String(s.active!==false),base44_id:s.id||crypto.randomUUID().replace(/-/g,'').slice(0,24),created_date:s.created_date||new Date().toISOString(),updated_date:new Date().toISOString()};const{data,error}=await service.from('feedmanager_shelf_spots').upsert(row,{onConflict:'base44_id'}).select().single();if(error)throw error;return res.json({spot:fromRow(data)})}
    }
    if(name==='order-board'){
      if(payload.action==='list'){const{data,error}=await service.from('feedmanager_orders').select('*').order('created_date',{ascending:false}).limit(200);if(error)throw error;return res.json({orders:(data||[]).map(r=>fromRow(r,['receipt_token','stripe_session_id']))})}
      if(payload.action==='get'){const{data}=await service.from('feedmanager_orders').select('*').eq('base44_id',String(payload.order_id)).maybeSingle();if(!data)return res.status(404).json({error:'Order not found'});const{data:ev}=await service.from('feedmanager_order_events').select('*').eq('order_id',String(payload.order_id)).order('created_date');return res.json({order:fromRow(data,['receipt_token','stripe_session_id']),events:(ev||[]).map(r=>fromRow(r))})}
      if(payload.action==='act'){await service.from('feedmanager_order_events').insert({company:'scr',order_id:String(payload.order_id),at:new Date().toISOString(),by:u.id,by_name:u.email,kind:payload.kind||'note',message:payload.message||payload.note||'',data:JSON.stringify(payload),base44_id:crypto.randomUUID().replace(/-/g,'').slice(0,24),created_date:new Date().toISOString(),updated_date:new Date().toISOString()});return res.json({ok:true})}
    }
    if(name==='complete-pick-ticket'){const{error}=await service.from('feedmanager_pick_tickets').update({status:'complete',verified_by:u.email,verified_at:new Date().toISOString()}).eq('base44_id',String(payload.ticket_id||payload.id));if(error)throw error;return res.json({ok:true})}
    if(name==='cancel-order'){const{error}=await service.from('feedmanager_orders').update({status:'cancelled',cancelled_at:new Date().toISOString()}).eq('base44_id',String(payload.order_id));if(error)throw error;return res.json({ok:true})}
    if(name==='create-checkout-session')return res.status(501).json({error:'Online checkout is not turned on yet. No charge was made — please order in store or call us.'});
    return res.status(501).json({error:`${name} is not turned on yet.`});
  }catch(e){return res.status(500).json({error:e.message||'Server error'})}
}
