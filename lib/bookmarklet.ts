/**
 * "Sun Pilates로 보내기" bookmarklet.
 * Run on the StudioMate schedule screen the instructor is already signed in to: it reads only the lesson details
 * that screen has already rendered (each card's detail popover), keeps the configured instructor's lessons,
 * and hands them to the Sun Pilates import page through window.postMessage (nothing goes into a URL).
 * It does not read cookies, tokens or storage and makes no request to StudioMate.
 */
const SOURCE = String.raw`(function(){
var STAFF=__STAFF__,APP=__APP__;
if(!/(^|\.)studiomate\.kr$/.test(location.hostname)){alert('스튜디오메이트 일정 화면에서 눌러 주세요.');return;}
var pops=document.querySelectorAll('.event-item-popover');
if(!pops.length){alert('일정을 찾지 못했습니다. 스튜디오메이트 [일정] 화면에서 수업이 다 보인 뒤 다시 눌러 주세요.');return;}
function tx(e){return e?e.textContent.replace(/\s+/g,' ').trim():'';}
function q(e,c){return tx(e.querySelector(c));}
function p2(n){return ('0'+n).slice(-2);}
var ST={'출석 회원':'attendance','결석 회원':'absence','예약 회원':'booked','예약 대기 회원':'booking_waiting'};
var want=STAFF.replace(/\s+/g,''),out=[],dates=[],keys={};
for(var i=0;i<pops.length;i++){
 var p=pops[i],f=p.querySelectorAll('.event-item-popover__header__first-row span');
 var dm=tx(f[0]).match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})/);if(!dm)continue;
 var date=dm[1]+'-'+p2(dm[2])+'-'+p2(dm[3]);dates.push(date);
 var ins=p.querySelector('.event-item-popover__instructor-name span');
 var staff=tx(ins).replace(/\s+/g,'');if(staff!==want)continue;
 var tm=tx(f[1]).match(/(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})/);if(!tm)continue;
 var st=p2(tm[1])+':'+tm[2],en=p2(tm[3])+':'+tm[4];
 var type=q(p,'.event-item-popover__type-tag'),kind=/프라이빗|개인/.test(type)?'personal':'group';
 var cnt=tx(f[2]).match(/(\d+)\s*\/\s*(\d+)/);
 var mem=[],uls=p.querySelectorAll('.event-item-popover__body ul');
 for(var u=0;u<uls.length;u++){
  var lt=q(uls[u],'.event-item-popover__list_title').replace(/\s*\(.*$/,''),s=ST[lt];if(!s)continue;
  var ns=uls[u].querySelectorAll('.event-item-popover__member_name');
  for(var k=0;k<ns.length;k++){var nm=tx(ns[k]);if(nm)mem.push({name:nm,status:s});}
 }
 var key='dom:'+date+' '+st+' '+kind;keys[key]=(keys[key]||0)+1;if(keys[key]>1)key+=' #'+keys[key];
 out.push({ext_id:key,lecture_date:date,start_time:st,end_time:en,kind:kind,title:q(p,'.event-item-popover__course-title')||null,
  staff_name:tx(ins),room:q(p,'.event-item-popover__room-name')||null,
  max_trainee:cnt?+cnt[2]:null,trainee_count:cnt?+cnt[1]:(kind==='personal'?mem.length:null),members:mem});
}
dates.sort();
var payload={start:dates[0],end:dates[dates.length-1],lectures:out};
var w=window.open(APP+'/studiomate','sunpilates_import');
if(!w){alert('새 창이 차단되었습니다. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');return;}
function on(e){if(e.origin!==APP||!e.data||e.data.type!=='sunpilates-ready')return;
 w.postMessage({type:'sunpilates-studiomate',payload:payload},APP);window.removeEventListener('message',on);}
window.addEventListener('message',on);
})();`;

export function bookmarkletHref(staffName: string, appOrigin: string) {
  const code = SOURCE.replace("__STAFF__", JSON.stringify(staffName)).replace("__APP__", JSON.stringify(appOrigin))
    .split("\n").map((l) => l.trim()).join("");
  return `javascript:${encodeURIComponent(code)}`;
}
