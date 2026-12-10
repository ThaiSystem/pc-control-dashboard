import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getDatabase, ref, onValue, query, orderByChild, limitToLast, set, serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js';
import {firebaseConfig,ownerUid} from './config.js';
const $=id=>document.getElementById(id); let captureState=null,captureBusy=false,captureRead=false; let m={},events=[],command=null,sending=false,connected=false,ready=false,allowed=false,offset=0,previous=null,audio=null,sound=false,toastTimer,unsubs=[];
const fields=[['cpu','CPU · PROCESSOR','%'],['ram','RAM · MEMORY','%'],['temp','CPU · TEMPERATURE','°C'],['disk','SSD / DISK','%']];
for(const [k,label,unit] of fields){const el=document.createElement('div');el.className='panel metric';el.innerHTML=`<small>${label}</small><div class="value" id="m-${k}">—</div><small id="n-${k}">รอข้อมูล</small><div class="bar"><i id="b-${k}"></i></div>`;$('metrics').append(el)}
const fmt=t=>Number.isFinite(t)?new Date(t).toLocaleString('th-TH',{dateStyle:'short',timeStyle:'medium'}):'—';
function clock(k,t){$(k).textContent=Number.isFinite(t)?new Date(t).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}):'—';$(k+'Date').textContent=Number.isFinite(t)?new Date(t).toLocaleDateString('th-TH',{dateStyle:'medium'}):'ยังไม่มีข้อมูล'}
function duration(s){s=Math.max(0,Math.floor(s));return `${Math.floor(s/86400)?Math.floor(s/86400)+' วัน ':''}${Math.floor(s%86400/3600)} ชม. ${Math.floor(s%3600/60)} นาที`}
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4000)}
function beep(){if(!sound||!audio)return;try{const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=660;g.gain.setValueAtTime(.08,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.25);o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.3)}catch{}}
const labels={boot:'เปิด Windows',shutdown:'เริ่มปิด Windows',unexpected:'พบการปิดผิดปกติ (ตรวจพบตอนบูต)',online:'Agent กลับมาออนไลน์',command:'Agent รับคำสั่ง'};
function renderEvents(){const f=$('filter').value;const e=events.filter(x=>f==='all'||(f==='power'&&['boot','shutdown','unexpected'].includes(x.kind))||(f==='connection'&&x.kind==='online')||(f==='command'&&x.kind==='command'));$('events').replaceChildren();if(!e.length){$('events').textContent='ยังไม่มีประวัติ';return}for(const x of e){const r=document.createElement('div');r.className='event';r.dataset.kind=x.kind;const b=document.createElement('div'),s=document.createElement('strong'),dot=document.createElement('span'),detail=document.createElement('small'),time=document.createElement('time');dot.className='dot';s.append(dot,document.createTextNode(labels[x.kind]||x.kind));b.append(s);if(x.detail){detail.textContent=x.detail;b.append(detail)}time.textContent=fmt(x.at);r.append(b,time);$('events').append(r)}}
const now=()=>Date.now()+offset;
const age=()=>Number.isFinite(m.heartbeat)?Math.max(0,now()-m.heartbeat):Infinity;
const threshold=()=>m.agentVersion==='2.1'?20000:45000;
function online(){return allowed&&navigator.onLine&&connected&&ready&&Number.isFinite(m.heartbeat)&&age()<=threshold()}
function pending(){return command?.status==='pending'&&Number.isFinite(command.issuedAt)&&now()-command.issuedAt<60000}
function phase(){if(!navigator.onLine||!connected||!ready)return 'unknown';if(!Number.isFinite(m.heartbeat))return 'empty';if(!online())return 'offline';if(m.phase==='shutting_down'||m.phase==='restarting')return m.phase;if((m.agentVersion!=='2.1'||m.heartbeat<=command?.issuedAt+5000)&&command?.status==='accepted'&&command.issuedAt>=m.boot&&now()-command.issuedAt<30000)return command.action==='shutdown'?'shutting_down':'restarting';return 'online'}
const stateLabels={online:'ONLINE',offline:'OFFLINE',unknown:'UNKNOWN',empty:'NO DATA',shutting_down:'SHUTTING DOWN',restarting:'RESTARTING'};
function renderCapture(){
 const c=captureState, fresh=c&&Number.isFinite(c.issuedAt)&&now()-c.issuedAt<120000;
 const pending=fresh&&c.status==='pending'&&now()-c.issuedAt<60000;
 const img=fresh&&c.status==='ready'&&typeof c.jpeg==='string'&&/^[A-Za-z0-9+/=]+$/.test(c.jpeg)&&c.jpeg.length<=400000;
 const show=allowed&&connected&&img;
 const el=$('screenImg'); if(show){const src='data:image/jpeg;base64,'+c.jpeg;if(el.getAttribute('src')!==src)el.src=src}else el.removeAttribute('src');el.hidden=!show;$('screenEmpty').hidden=!!show;
 $('capture').disabled=!online()||phase()!=='online'||pending||captureBusy||!captureRead;
 $('clearScreen').disabled=!connected||!c||captureBusy; $('saveScreen').disabled=!show;
 $('screenBadge').textContent=pending?'WAITING':show?'READY':'ON DEMAND';
 $('screenStatus').textContent=!captureRead?'ยังอ่านข้อมูลไม่ได้ — ตรวจสอบ Rules V2.2':!connected?'Firebase ไม่ได้เชื่อมต่อ':pending?'รอยืนยันบนจอคอม (ไม่เกิน 60 วินาที)':!fresh&&c?'คำขอหมดอายุ — กดลบหรือขอใหม่':c?.status==='ready'?'ได้รับภาพ '+fmt(c.capturedAt):c?.status==='denied'?'ผู้ใช้บนคอมไม่อนุญาตหรือหมดเวลา':c?.status==='error'?'จับภาพไม่ได้ — ตรวจสอบว่าล็อกอิน Windows และเปิด Screen Agent':c?.status==='pending'?'หมดเวลารอ Screen Agent — ตรวจสอบการติดตั้ง':'พร้อมขอภาพเมื่อคอมออนไลน์';
}
function render(){
 if(!allowed)return;
 renderCapture();
 const state=phase(),live=state==='online',reachable=online(),sec=Math.floor(age()/1000);
 $('pcName').textContent=m.hostname||'MY COMPUTER';$('status').className='pill '+state;$('status').textContent=stateLabels[state];$('deviceHero').dataset.state=state;
 $('cloud').textContent=connected?'Firebase connected':'Firebase disconnected';$('cloud').dataset.connected=String(connected);
 $('lastSeen').textContent=Number.isFinite(m.heartbeat)?'อัปเดตล่าสุด '+fmt(m.heartbeat):'กำลังรอข้อมูลจาก Agent';$('seenTime').textContent=fmt(m.heartbeat);
 $('age').textContent=Number.isFinite(sec)?(sec<60?sec+' วินาที':duration(sec)):'—';
 $('agentVersion').textContent='AGENT '+(m.agentVersion||'2.0 / ยังไม่พบเวอร์ชัน');
 $('message').textContent=!navigator.onLine||!connected?'ติดต่อ Firebase ไม่ได้ — ไม่ทราบสถานะจริง':!ready?'กำลังเชื่อมต่อข้อมูล':state==='empty'?'ยังไม่ได้รับข้อมูลจาก Windows Agent':state==='shutting_down'?'Windows Agent รับคำสั่งปิดแล้ว — รอยืนยันการขาดการเชื่อมต่อ':state==='restarting'?'Windows Agent รับคำสั่งรีสตาร์ตแล้ว':state==='offline'?'ขาดการเชื่อมต่อ อาจปิดเครื่อง พักเครื่อง หรือเน็ตหลุด':pending()?'กำลังรอ Agent รับคำสั่ง…':m.agentVersion!=='2.1'?'Agent รุ่นเดิม: อัปเดต Agent เพื่อเปิดใช้งานโหมด 5 วินาที':'';
 $('message').hidden=!$('message').textContent;
 document.querySelectorAll('[data-action]').forEach(b=>b.disabled=b.dataset.action!=='wake'&&(!live||pending()||sending));
 clock('boot',events.find(x=>x.kind==='boot')?.at??m.boot);clock('off',events.find(x=>x.kind==='shutdown')?.at??m.lastShutdown);
 $('requested').textContent=fmt(command?.action==='shutdown'?command.issuedAt:events.find(x=>x.kind==='command'&&String(x.detail).startsWith('shutdown'))?.at);
 $('uptime').textContent=reachable&&Number.isFinite(m.uptime)?duration(m.uptime+Math.max(0,age()/1000)):'—';$('upNote').textContent=reachable?'ตั้งแต่ Windows boot':'แสดงเมื่อออนไลน์';
 $('fresh').textContent=live?(m.agentVersion==='2.1'?'LIVE · เป้าหมาย 5 วินาที':'LIVE · Agent 2.0'):'ไม่แสดงค่าที่ค้าง';
 for(const [k,label,unit] of fields){const v=live?m[k]:null;$('m-'+k).textContent=Number.isFinite(v)?v+unit:'—';$('n-'+k).textContent=!live?'ไม่มีข้อมูลสด':k==='temp'&&!Number.isFinite(v)?'ต้องเปิด LibreHardwareMonitor':k==='ram'&&m.ram_total?m.ram_total+' GB ทั้งหมด':'LIVE';$('b-'+k).style.width=Number.isFinite(v)?Math.max(0,Math.min(100,v))+'%':'0%'}
 $('telegram').textContent='Telegram: '+(m.telegram?'ตั้งค่าใน Agent แล้ว':'ยังไม่ได้ตั้งค่า');
 if(previous!==null&&state!==previous&&['online','offline'].includes(state)&&m.heartbeat){toast(state==='online'?'คอมกลับมาออนไลน์':'คอมขาดการเชื่อมต่อ');beep()}previous=state;
}

try{
 if(firebaseConfig.apiKey.startsWith('PASTE')||ownerUid==='OWNER_UID')throw Error('กรอก Firebase config และ ownerUid ใน config.js ก่อน');
 const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getDatabase(app);
 const deny=e=>{ready=false;toast('Firebase: '+e.message);render()};
 $('connect').onclick=async()=>{ $('connect').disabled=true;try{await signInWithEmailAndPassword(auth,$('email').value.trim(),$('token').value);$('token').value='';$('error').textContent=''}catch(e){$('error').textContent=e.message}finally{$('connect').disabled=false}};
 $('token').onkeydown=e=>{if(e.key==='Enter')$('connect').click()};$('logout').onclick=()=>signOut(auth);
 onAuthStateChanged(auth,async user=>{unsubs.forEach(f=>f());unsubs=[];allowed=false;ready=false;connected=false;m={};events=[];command=null;captureState=null;captureRead=false;captureBusy=false;$('screenImg').removeAttribute('src');$('screenImg').hidden=true;previous=null;$('login').hidden=false;$('dash').hidden=true;if(!user)return;if(user.uid!==ownerUid){$('error').textContent='บัญชีนี้ไม่มีสิทธิ์เข้าถึง Dashboard';await signOut(auth);return}allowed=true;$('login').hidden=true;$('dash').hidden=false;unsubs.push(onValue(ref(db,'.info/connected'),s=>{connected=s.val()===true;render()}),onValue(ref(db,'.info/serverTimeOffset'),s=>{offset=s.val()||0;render()}),onValue(ref(db,'pc/metrics'),s=>{m=s.val()||{};ready=true;render()},deny),onValue(query(ref(db,'pc/history'),orderByChild('at'),limitToLast(150)),s=>{events=Object.values(s.val()||{}).sort((a,b)=>b.at-a.at);renderEvents();render()},deny),onValue(ref(db,'pc/command'),s=>{command=s.val();render()},deny),onValue(ref(db,'pc/screen'),s=>{captureState=s.val();captureRead=true;renderCapture()},()=>{captureRead=false;renderCapture()}));renderEvents();render()});
 $('capture').onclick=async()=>{if($('capture').disabled)return;if(!confirm('ขอภาพหน้าจอจอหลัก? ผู้ใช้บนคอมต้องอนุญาตก่อนส่งภาพ'))return;captureBusy=true;renderCapture();try{await set(ref(db,'pc/screen'),{id:crypto.randomUUID(),status:'pending',issuedAt:serverTimestamp()});toast('ส่งคำขอภาพแล้ว')}catch(e){toast('ส่งคำขอไม่ได้: '+e.message)}finally{captureBusy=false;renderCapture()}};
 $('clearScreen').onclick=async()=>{if($('clearScreen').disabled)return;captureBusy=true;renderCapture();try{await set(ref(db,'pc/screen'),null);toast('ลบภาพหรือยกเลิกคำขอแล้ว')}catch(e){toast('ลบไม่ได้: '+e.message)}finally{captureBusy=false;renderCapture()}};
 $('saveScreen').onclick=()=>{if($('saveScreen').disabled)return;const a=document.createElement('a');a.href=$('screenImg').src;a.download='pc-screen-'+Date.now()+'.jpg';a.click()};
 $('filter').onchange=renderEvents;$('alerts').onclick=async()=>{try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();await audio.resume();sound=!sound;$('alerts').textContent=sound?'ปิดเสียงแจ้งเตือน':'เปิดเสียงแจ้งเตือน';beep()}catch{toast('อุปกรณ์ไม่รองรับเสียง')}};
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{const a=b.dataset.action;if(a==='wake'){location.href='shortcuts://run-shortcut?name='+encodeURIComponent('Open');return}if(phase()!=='online'||pending()||sending)return;if(!confirm((a==='shutdown'?'ปิดเครื่อง':'รีสตาร์ต')+'? กรุณาบันทึกงานก่อน'))return;sending=true;render();try{await set(ref(db,'pc/command'),{id:crypto.randomUUID(),action:a,status:'pending',issuedAt:serverTimestamp()});toast('ส่งคำสั่งแล้ว รอ Agent รับ')}catch(e){toast('ส่งไม่ได้: '+e.message)}finally{sending=false;render()}});setInterval(render,1000); document.addEventListener("visibilitychange",()=>{if(!document.hidden)render()});window.addEventListener("pageshow",render);window.addEventListener("online",render);window.addEventListener("offline",render);
}catch(e){$('error').textContent=e.message;$('connect').disabled=true}
