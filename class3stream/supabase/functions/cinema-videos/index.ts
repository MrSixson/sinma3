import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(URL, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } });
const auth = createClient(URL, ANON, { auth: { autoRefreshToken: false, persistSession: false } });
const allowedOrigins = new Set(["https://mrsixson.github.io","http://localhost:5173","http://127.0.0.1:5173"]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://mrsixson.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
});
const reply = (data: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
type Profile = { id:number; display_name:string; role:"admin"|"student" };
async function profileFor(token:string):Promise<Profile|null>{
  const {data:{user},error}=await auth.auth.getUser(token);
  if(error || !user) return null;
  const {data}=await db.from("cinema_users").select("id,display_name,role").eq("auth_user_id",user.id).maybeSingle();
  return data as Profile|null;
}
async function videoDto(row:any, viewerId:number|null){
  const [{count:likes},{data:liked},signedResult] = await Promise.all([
    db.from("cinema_video_likes").select("*",{count:"exact",head:true}).eq("video_id",row.id),
    viewerId ? db.from("cinema_video_likes").select("video_id").eq("video_id",row.id).eq("user_id",viewerId).maybeSingle() : Promise.resolve({data:null}),
    db.storage.from("cinema-videos").createSignedUrl(row.video_path,3600)
  ]);
  let coverUrl = "";
  if(row.cover_path){
    if(row.cover_path.startsWith("http://") || row.cover_path.startsWith("https://") || row.cover_path.startsWith("/")) coverUrl=row.cover_path;
    else { const c=await db.storage.from("cinema-covers").getPublicUrl(row.cover_path); coverUrl=c.data.publicUrl; }
  }
  return { id:row.id,title:row.title,description:row.description,subject:row.subject,lessonNumber:row.lesson_number,
    durationLabel:row.duration_label,coverUrl,streamUrl:signedResult?.data?.signedUrl ?? "",viewsCount:Number(row.views_count||0),
    likesCount:likes||0,likedByMe:Boolean(liked),authorName:row.author_name||"آموزگار",createdAt:row.created_at };
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin");
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors(origin)});
 if(req.method!=="POST") return reply({error:"متد نامعتبر است."},405,origin);
 try{
  const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"")||"";
  let profile:Profile|null=null;
  if(token) profile=await profileFor(token);
  const body=await req.json();
  const action=String(body.action||"");
  const requireAdmin=()=>{ if(!profile) throw new Error("برای انجام این کار وارد حساب شوید."); if(profile.role!=="admin") throw new Error("فقط معلم اجازه مدیریت فیلم‌ها را دارد."); };
  if(action==="list"){
    const {data,error}=await db.from("cinema_videos").select("*").order("created_at",{ascending:false}).limit(100);
    if(error) throw error;
    const rows=data||[];
    if(!rows.length) return reply({videos:[]},200,origin);
    const ids=rows.map(v=>v.id);
    const paths=rows.map(v=>v.video_path);
    const [{data:signedRows,error:signedError},{data:likes,error:likesError}]=await Promise.all([
      db.storage.from("cinema-videos").createSignedUrls(paths,3600),
      db.from("cinema_video_likes").select("video_id,user_id").in("video_id",ids)
    ]);
    if(signedError) throw signedError;
    if(likesError) throw likesError;
    const signedMap=new Map((signedRows||[]).map(x=>[x.path,x.signedUrl]));
    const counts=new Map<string,number>();
    const likedSet=new Set<number>();
    for(const like of likes||[]){
      counts.set(like.video_id,(counts.get(like.video_id)||0)+1);
      if(profile && Number(like.user_id)===profile.id) likedSet.add(like.video_id);
    }
    const videos=rows.map(row=>{
      let coverUrl="";
      if(row.cover_path){
        if(row.cover_path.startsWith("http://")||row.cover_path.startsWith("https://")||row.cover_path.startsWith("/")) coverUrl=row.cover_path;
        else coverUrl=db.storage.from("cinema-covers").getPublicUrl(row.cover_path).data.publicUrl;
      }
      return {id:row.id,title:row.title,description:row.description,subject:row.subject,lessonNumber:row.lesson_number,
        durationLabel:row.duration_label,coverUrl,streamUrl:signedMap.get(row.video_path)||"",viewsCount:Number(row.views_count||0),
        likesCount:counts.get(row.id)||0,likedByMe:likedSet.has(row.id),authorName:"آموزگار",createdAt:row.created_at};
    });
    return reply({videos},200,origin);
  }
  if(action==="prepare-upload"){
    requireAdmin();
    const kind=body.kind==="cover"?"cover":"video";
    const fileName=String(body.fileName||"").slice(0,160);
    const mime=String(body.mime||"");
    const size=Number(body.size||0);
    const allowed=kind==="video"?["video/mp4","video/webm","video/quicktime"]:["image/jpeg","image/png","image/webp"];
    const limit=kind==="video"?250*1024*1024:10*1024*1024;
    if(!fileName||!allowed.includes(mime)||!Number.isFinite(size)||size<=0||size>limit) throw new Error("فرمت یا حجم فایل مجاز نیست.");
    const ext=(fileName.split(".").pop()||"bin").toLowerCase().replace(/[^a-z0-9]/g,"");
    const path=`${profile!.id}/${crypto.randomUUID()}.${ext}`;
    const bucket=kind==="video"?"cinema-videos":"cinema-covers";
    const {data,error}=await db.storage.from(bucket).createSignedUploadUrl(path);
    if(error) throw error;
    return reply({path,token:data.token,bucket},200,origin);
  }
  if(action==="publish"){
    requireAdmin();
    const title=String(body.title||"").trim().slice(0,180);
    const description=String(body.description||"").trim().slice(0,3000);
    const subject=String(body.subject||"").trim().slice(0,80);
    const lesson=String(body.lessonNumber||"درس آموزشی").trim().slice(0,80);
    const duration=String(body.durationLabel||"فیلم آموزشی").trim().slice(0,40);
    const videoPath=String(body.videoPath||"");
    const coverPath=body.coverPath?String(body.coverPath):(body.coverUrl?String(body.coverUrl):null);
    if(!title||!description||!subject||!videoPath.startsWith(`${profile!.id}/`)) throw new Error("اطلاعات فیلم ناقص یا نامعتبر است.");
    const {data:objects,error:objectError}=await db.storage.from("cinema-videos").list(profile!.id,{search:videoPath.split("/").pop(),limit:10});
    if(objectError||!objects?.some(x=>`${profile!.id}/${x.name}`===videoPath)) throw new Error("فایل ویدیو در فضای ذخیره‌سازی پیدا نشد.");
    if(coverPath&&!coverPath.startsWith(`${profile!.id}/`)&&!coverPath.startsWith("http://")&&!coverPath.startsWith("https://")&&!coverPath.startsWith("/")) throw new Error("مسیر کاور نامعتبر است.");
    const id=crypto.randomUUID();
    const {data,error}=await db.from("cinema_videos").insert({id,title,description,subject,lesson_number:lesson,duration_label:duration,video_path:videoPath,video_mime:String(body.videoMime||"video/mp4"),cover_path:coverPath,created_by:profile!.id}).select("*").single();
    if(error) throw error;
    return reply({video:await videoDto(data,profile!.id)},201,origin);
  }
  if(action==="edit"){
    requireAdmin();
    const id=String(body.id||"");
    const patch:any={title:String(body.title||"").trim().slice(0,180),description:String(body.description||"").trim().slice(0,3000),subject:String(body.subject||"").trim().slice(0,80),lesson_number:String(body.lessonNumber||"درس آموزشی").trim().slice(0,80),duration_label:String(body.durationLabel||"فیلم آموزشی").trim().slice(0,40)};
    if(body.coverPath) { if(!String(body.coverPath).startsWith(`${profile!.id}/`)) throw new Error("مسیر کاور نامعتبر است."); patch.cover_path=body.coverPath; }
    const {data,error}=await db.from("cinema_videos").update(patch).eq("id",id).select("*").single();
    if(error) throw error;
    return reply({video:await videoDto(data,profile!.id)},200,origin);
  }
  if(action==="delete"){
    requireAdmin();
    const id=String(body.id||"");
    const {data,error}=await db.from("cinema_videos").select("video_path,cover_path").eq("id",id).single();
    if(error) throw error;
    const {error:delError}=await db.from("cinema_videos").delete().eq("id",id);
    if(delError) throw delError;
    const files=[data.video_path].filter(Boolean);
    if(files.length) await db.storage.from("cinema-videos").remove(files);
    if(data.cover_path) await db.storage.from("cinema-covers").remove([data.cover_path]);
    return reply({ok:true},200,origin);
  }
  if(action==="like"){
    if(!profile) throw new Error("برای پسندیدن فیلم وارد حساب شوید.");
    const id=String(body.id||"");
    const {data:existing}=await db.from("cinema_video_likes").select("video_id").eq("video_id",id).eq("user_id",profile.id).maybeSingle();
    if(existing) await db.from("cinema_video_likes").delete().eq("video_id",id).eq("user_id",profile.id);
    else { const {error}=await db.from("cinema_video_likes").insert({video_id:id,user_id:profile.id}); if(error) throw error; }
    const {count,error}=await db.from("cinema_video_likes").select("*",{count:"exact",head:true}).eq("video_id",id);
    if(error) throw error;
    return reply({liked:!existing,likesCount:count||0},200,origin);
  }
  if(action==="view"){
    const id=String(body.id||"");
    if(!id) throw new Error("شناسه فیلم نامعتبر است.");
    const {data,error}=await db.rpc("increment_cinema_video_view",{p_video_id:id});
    if(error) throw error;
    if(data===null || data===undefined) throw new Error("فیلم پیدا نشد.");
    return reply({viewsCount:Number(data)},200,origin);
  }
  return reply({error:"درخواست نامعتبر است."},400,origin);
 }catch(e){
  console.error("cinema-videos:",e);
  return reply({error:e instanceof Error?e.message:"خطا در سرویس فیلم‌ها."},400,origin);
 }
});