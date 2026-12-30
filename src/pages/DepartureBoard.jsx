import {useEffect,useMemo,useState} from "react"
import {useDataset} from "../context/DatasetContext"
import {useDataSource} from "../data/dataSource"
import {useDiaSec,useEvent} from "../context/EventContext"
import {alignToWindow,daySec,formatDia} from "../event/eventClock"
import {datasetSiblings} from "../components/shell/navConfig"
import {useFleet} from "../fleet/useFleet"
import {branchDestinations,carsAt,carsLookup,carsOfUnits,passengerCouplings} from "../fleet/trainCars"
import Icon from "../components/shell/Icon.jsx"
import PageHead from "../components/shell/PageHead.jsx"
import Flap from "../components/board/Flap.jsx"
import { setFlapSound } from "../components/board/flapSound"
import { deckOf, DIGIT_DECK } from "../utils/flapDeck"
import { flapDeck, flapFramesOf } from "../utils/flapFrames"
import { BADGE_NEAR_BLACK, NON_REVENUE, badgeLuminance, badgeText, color, destination, flapTypeStyles, isNonRevenue, typeColor } from "../utils/boardColor"
import "./DepartureBoard.css"
import { getWaitAndConnectionRelations } from "../utils/trainRelations"
import { physicalTrains, throughIndex, throughTrain, throughUnitsAt, withFinalEnds } from "../utils/throughTrain"
import { buildSegments, departureRowIndex, headingOf, lineOfTrain } from "../utils/branchLines"
import { hiddenStations, isHiddenStation, passengerTrain, stationSettingsOf } from "../utils/passengerStations"
import { routeInfo, routeMapOf, routesOf, terminalTransfers } from "../utils/boardRoutes"
import { DEFAULT_TEMPLATES, fillText, guideOf as guideSettingsOf, templateParts, templatesOf, tickerOf } from "../utils/boardText"

const sec=v=>{
  const s=String(v??"").replace(/[^0-9]/g,"");if(!s)return -1
  if(s.length<=4)return Number(s.slice(0,-2)||0)*3600+Number(s.slice(-2))*60
  return Number(s.slice(0,-4)||0)*3600+Number(s.slice(-4,-2))*60+Number(s.slice(-2))
}
const fmt=v=>{const n=sec(v);if(n<0)return"--:--";return String(Math.floor(n/3600)).padStart(2,"0")+":"+String(Math.floor(n%3600/60)).padStart(2,"0")}
const match=(s,n)=>[s?.name,s?.shortName,s?.timeName,s?.EkimeiJikokuRyaku].filter(Boolean).map(x=>String(x).replace(/\s/g,"")).includes(String(n).replace(/\s/g,""))

// 待ち合わせ・乗り換えのご案内。発車する駅（fromIndex の行）から先の駅だけにする
// （もう通り過ぎた駅での待ち合わせは案内しない）
// ご案内（黒地にオレンジの文字）の中の種別の色。
// 黒・暗い色・灰色っぽい色はそのままだと背景に溶けて読めないので、周りと同じオレンジにする（白っぽい色はそのまま）
const guideColor=value=>{
  const hex=color(value)
  const m=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if(!value||!m)return undefined
  const [r,g,b]=[m[1],m[2],m[3]].map(x=>parseInt(x,16)/255)
  // 黒地に対する見やすさ（相対輝度）。暗い色（濃い青・黒など）はオレンジに
  const lin=c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4
  const luminance=0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b)
  if(luminance<0.12)return undefined
  // 灰色っぽい色（彩度が低い）も、白に近いもの以外はオレンジに
  const max=Math.max(r,g,b),min=Math.min(r,g,b)
  const sat=max===0?0:(max-min)/max
  if(sat<0.2&&luminance<0.6)return undefined
  return hex
}

// 種別の札の見た目。札は OUD2 の文字色でそのまま塗る（青・灰色・濃い緑なども色を捨てない）。
// 黒に近い色（普通によくある）だけは黒地に溶けて札の形が見えないので、明るい枠線を足す
const badgeStyle=value=>{
  const fill=color(value)
  return{color:badgeText(value),backgroundColor:fill,borderColor:badgeLuminance(value)<BADGE_NEAR_BLACK?"#bbb":fill}
}

// 種別名の文字を、文字数にかかわらず札の中で同じ幅にそろえる（実物の発車標の「普　通」のように）
// 2〜4文字は札いっぱいに間を空けて並べ、5文字以上は横に縮めて4文字分に収める。1文字は真ん中
const TYPE_WIDTH_CHARS=4
function TypeName({text}){
  const chars=[...String(text||"").replace(/\s/g,"")]
  if(chars.length<=1)return<span className="type-name single">{chars.join("")}</span>
  if(chars.length<=TYPE_WIDTH_CHARS)return<span className="type-name spread">{chars.map((c,i)=><span key={i}>{c}</span>)}</span>
  return<span className="type-name squeeze"><span style={{transform:`scaleX(${TYPE_WIDTH_CHARS/chars.length})`}}>{chars.join("")}</span></span>
}

const relationMessage=(train,trains,fromIndex=0)=>{
  const relations=getWaitAndConnectionRelations(train,trains)
  const ahead=new Set((Array.isArray(train?.stations)?train.stations:[]).slice(Math.max(0,fromIndex)).map(s=>String(s?.name||"").trim()))
  const all=Object.entries(relations).filter(([name])=>ahead.has(String(name).trim())).flatMap(([,items])=>items)
  const waits=all.filter(x=>x.kind==="wait"||x.kind==="wait-pass")
  // 回送など乗れない列車への乗り換えは案内しない
  const connections=all.filter(x=>x.kind==="connection"&&!NON_REVENUE.test(x.trainType))
  const makeWait=(items)=>items.map(x=>({
    station:x.stationName,
    type:x.trainType||"普通",
    color:x.trainTypeColor||"",
    dest:x.destination||"—",
    pass:x.kind==="wait-pass"
  }))
  const waitParts=makeWait(waits)
  const connectionParts=connections.map(x=>({
    station:x.stationName,
    type:x.trainType||"普通",
    color:x.trainTypeColor||"",
    dest:x.destination||"—",
    trainId:x.trainId
  }))
  return {waitParts,connectionParts}
}
const isStop=s=>{
  if(!s)return false;
  if(s.isPass===true)return false;
  const type=String(s.stopType??"1");
  if(type==="0"||type==="2"||type==="3")return false;
  return Boolean(s.arrival||s.departure||s.single);
}
const isRouteStation=s=>{
  if(!s)return false;
  const type=String(s.stopType??"1");
  return type!=="0"&&type!=="3";
}
const nextMessage=(t,n,rowIndex=-1,tpl=DEFAULT_TEMPLATES)=>{
  const guide=Array.isArray(t?.stopGuide)?t.stopGuide:[]
  const route=Array.isArray(t?.stations)?t.stations:[]
  if(!guide.length)return""

  // 発車標で選択している駅を「列車の実際の駅順」から特定する。
  // stopGuide側の同名駅を単純にfindIndexすると、途中駅で案内の起点が
  // ずれる可能性があるため、まず列車のstationsを基準にする。
  // 分岐駅（同じ駅が2行ある）では、発車する行（rowIndex）を使う。
  let stationIndex=rowIndex>=0?rowIndex:route.findIndex(s=>match(s,n))
  let guideIndex=-1

  // stopGuide は OUD2 の行の順（rawIndex）なので、発車する行の rawIndex がそのまま位置になる
  const rawIndex=Number(route[stationIndex]?.rawIndex)
  if(stationIndex>=0&&Number.isInteger(rawIndex)&&match(guide[rawIndex],n)){
    guideIndex=rawIndex
  }else if(stationIndex>=0){
    // stopGuideとstationsが同じ駅順で対応している場合は、その位置を優先。
    if(stationIndex<guide.length && match(guide[stationIndex],n)){
      guideIndex=stationIndex
    }else{
      // 対応位置がずれるデータでは、現在駅より前の候補を除外して検索する。
      guideIndex=guide.findIndex((s,i)=>i>=stationIndex&&match(s,n))
    }
  }

  if(guideIndex<0){
    guideIndex=guide.findIndex(s=>match(s,n))
  }
  if(guideIndex<0)return""

  // 現在駅より前の駅は案内対象に絶対に含めない。
  let endIndex=-1
  for(let j=guide.length-1;j>guideIndex;j--){
    if(isRouteStation(guide[j])){endIndex=j;break}
  }
  if(endIndex<=guideIndex)return""

  // 走らない行（支線の別の区間など）を除き、分岐駅の2行（同じ駅名が続く）は1駅にまとめる
  const future=[]
  for(const item of guide.slice(guideIndex+1,endIndex+1)){
    if(!isRouteStation(item))continue
    const previous=future.length?future[future.length-1]:{name:n}
    if(match(previous,item.name)||match(item,previous.name)){
      if(future.length&&isStop(item)&&!isStop(previous))future[future.length-1]=item
      continue
    }
    future.push(item)
  }
  if(!future.length)return""
  const stopFlags=future.map(isStop)
  const stopCount=stopFlags.filter(Boolean).length
  if(!stopCount)return""
  if(stopCount===future.length)return tpl.allStops

  const runs=[]
  let runStart=0
  for(let j=0;j<stopFlags.length;j++){
    if(j===stopFlags.length-1||stopFlags[j+1]!==stopFlags[j]){
      runs.push({stop:stopFlags[j],start:runStart,end:j,length:j-runStart+1})
      runStart=j+1
    }
  }

  const firstRun=runs[0]?.stop?runs[0]:null
  const lastRun=runs[runs.length-1]?.stop?runs[runs.length-1]:null
  const prefix3=firstRun&&firstRun.start===0&&firstRun.length>=3
  const suffix3=lastRun&&lastRun.end===future.length-1&&lastRun.length>=3

  const stopNames=future.filter(isStop).map(s=>s.name||s.timeName||"").filter(Boolean)

  if(prefix3&&!suffix3){
    const prefixNames=future.slice(firstRun.start,firstRun.end+1).filter(isStop).map(s=>s.name||s.timeName||"").filter(Boolean)
    const afterNames=future.slice(firstRun.end+1).filter(isStop).map(s=>s.name||s.timeName||"").filter(Boolean)
    const prefixEnd=prefixNames.at(-1)
    return afterNames.length
      ?fillText(tpl.stopsUntilAnd,{駅:prefixEnd,停車駅:afterNames.join(tpl.separator)})
      :fillText(tpl.stopsUntil,{駅:prefixEnd})
  }

  if(suffix3&&!prefix3){
    const beforeNames=future.slice(0,lastRun.start).filter(isStop).map(s=>s.name||s.timeName||"").filter(Boolean)
    const suffixNames=future.slice(lastRun.start).filter(isStop).map(s=>s.name||s.timeName||"").filter(Boolean)
    const suffixStart=suffixNames[0]
    return beforeNames.length
      ?fillText(tpl.stopsFromAnd,{停車駅:beforeNames.join(tpl.separator),駅:suffixStart})
      :fillText(tpl.stopsFrom,{駅:suffixStart})
  }

  return fillText(tpl.stopsList,{停車駅:stopNames.join(tpl.separator)})
}


// テンプレートの1件分を描く（{種別} だけ種別の色にする）
function TemplateLine({template,vars,typeColor}){
  return templateParts(template).map((part,i)=>part.name
    ?(part.name==="種別"
      ?<span key={i} style={typeColor?{color:typeColor}:undefined}>{vars[part.name]??""}</span>
      :<span key={i}>{vars[part.name]??`{${part.name}}`}</span>)
    :<span key={i}>{part.text}</span>)
}

// 最下段に流す案内
function Ticker({ticker}){
  const messages=ticker.messages.filter(m=>m.on&&String(m.text).trim())
  if(!ticker.enabled||!messages.length)return null
  const text=messages.map(m=>m.text.trim()).join("　　　　")
  // 長さに合わせて速さ（1秒あたりの文字数の目安）を保つ
  const duration=Math.max(8,(text.length*18+800)/ticker.speed)
  return<div className="departure-ticker" aria-label="ご案内">
    <span className="departure-ticker-track" style={{animationDuration:duration+"s"}}>{text}</span>
  </div>
}

// 方面ごとに出す列車の数。画面の大きさは見る人ごとに違うので、端末に覚えておく
const ROW_COUNT_KEY="actis.board.rows"
const ROW_COUNT_MAX=10
const savedRowCount=()=>{
  try{
    const n=Number(localStorage.getItem(ROW_COUNT_KEY))
    return Number.isInteger(n)&&n>=1&&n<=ROW_COUNT_MAX?n:3
  }catch{return 3}
}

export default function DepartureBoard(){
  const {datasets,selectedDatasetId,selectedDataset}=useDataset()
  const tpl=useMemo(()=>templatesOf(selectedDataset?.boardSettings),[selectedDataset])
  const ticker=useMemo(()=>tickerOf(selectedDataset?.boardSettings),[selectedDataset])
  const guide=useMemo(()=>guideSettingsOf(selectedDataset?.boardSettings),[selectedDataset])
  const source=useDataSource()
  // 運転会では、端末の時刻ではなく共通の時計（ダイヤ時刻）で動かす
  const {eventId,clock,meta}=useEvent()
  const eventSec=useDiaSec()
  // 運用ごとの両数。共有ダイヤでは編成表を読めないので、運用の両数だけを使う
  const siblings=useMemo(()=>datasetSiblings(datasets,selectedDataset),[datasets,selectedDataset])
  const fleetState=useFleet(source.isShared?null:selectedDataset,siblings)
  const {fleet:fleetData,assign:fleetAssign}=fleetState
  const opCars=source.isShared?selectedDataset?.opCars:fleetState.opCars
  const carsOf=useMemo(()=>carsLookup({fleet:fleetData,assign:fleetAssign,opCars}),[fleetData,fleetAssign,opCars])
  const [lines,setLines]=useState([])
  const [trains,setTrains]=useState([])
  const [station,setStation]=useState("")
  const [dir,setDir]=useState("ALL")
  const [led,setLed]=useState("full")
  const flapMode=led==="flap"
  const [sound,setSound]=useState(false)
  // 音はパタパタを出しているあいだだけ
  useEffect(()=>{setFlapSound(sound&&flapMode);return()=>setFlapSound(false)},[sound,flapMode])
  const [cars,setCars]=useState(true)
  const [rowCount,setRowCountValue]=useState(savedRowCount)
  const setRowCount=value=>{
    setRowCountValue(value)
    try{localStorage.setItem(ROW_COUNT_KEY,String(value))}catch{/* 保存できない環境では、このページの間だけ効く */}
  }
  // 仮想時刻: 入れた時刻で止まり、「再生」でそこから実際と同じ速さで進む。playingFrom は再生を始めた時刻（止まっているときは 0）
  const [virtual,setVirtualValue]=useState("")
  const [playingFrom,setPlayingFrom]=useState(0)
  const setVirtual=value=>{setVirtualValue(value);setPlayingFrom(0)}
  const [now,setNow]=useState(new Date())
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState("")

  useEffect(()=>{
    let stop=false
    ;(async()=>{
      try{
        const [a,b]=await Promise.all([source.read("lines"),source.read("trains")])
        if(!a||!b){
          setError("ACTISアカウントにログインしてください。")
          return
        }
        const ls=a.exists()?a.val():{}
        const ts=b.exists()?b.val():{}
        if(stop)return
        setLines(Object.entries(ls).map(([id,v])=>({id,...v})).filter(x=>!selectedDatasetId||String(x.datasetId)===String(selectedDatasetId)))
        setTrains(Object.entries(ts).map(([id,v])=>({id,...v})).filter(x=>!selectedDatasetId||String(x.datasetId)===String(selectedDatasetId)))
      }catch(e){
        if(!stop)setError("発車標データを取得できませんでした："+e.message)
      }finally{
        if(!stop)setLoading(false)
      }
    })()
    return()=>{stop=true}
  },[selectedDatasetId,source])

  useEffect(()=>{
    const i=setInterval(()=>setNow(new Date()),1000)
    return()=>clearInterval(i)
  },[])

  const clockSec=useMemo(()=>{
    if(!virtual)return now.getHours()*3600+now.getMinutes()*60+now.getSeconds()
    const [h=0,m=0,x=0]=virtual.split(":").map(Number)
    const passed=playingFrom?Math.max(0,Math.floor((now.getTime()-playingFrom)/1000)):0
    return(h*3600+m*60+x+passed)%86400
  },[now,virtual,playingFrom])
  const playVirtual=()=>{const at=new Date();setNow(at);setPlayingFrom(at.getTime())}
  // 止めた時刻を入力欄に入れておき、次の再生はそこから続ける
  const pauseVirtual=()=>setVirtual(formatDia(clockSec).padStart(8,"0"))
  const nowSec=eventId?eventSec??0:clockSec
  const eventEnd=eventId?Number(meta?.diaEnd??Infinity):Infinity
  // 運転会の時計を読み込むまでと、終了したあとは列車を出さない
  const boardOff=Boolean(eventId)&&(eventSec===null||clock?.state==="ended")

  // 信号場・車庫など、旅客案内に使わない駅（駅名からの推定＋表示の設定）
  const hidden=useMemo(()=>hiddenStations(
    lines.flatMap(l=>(l.stations||[]).map(s=>s?.name||"")),
    stationSettingsOf(selectedDataset?.boardSettings)
  ),[lines,selectedDataset])

  const stations=useMemo(()=>{
    const result=[],seen=new Set()
    lines.forEach(l=>(l.stations||[]).forEach(s=>{
      const n=s?.name
      if(n&&!seen.has(n)&&!isHiddenStation(hidden,n)){
        seen.add(n)
        result.push(n)
      }
    }))
    return result
  },[lines,hidden])

  // passenger: 案内に使わない駅を除いた列車（停車駅・行先・待ち合わせ・方面の計算用）
  // board: 発車標に並べる列車。回送などは行先を出さないので、車庫への発車も元のまま並べる
  const passenger=useMemo(()=>trains.map(t=>passengerTrain(t,hidden)),[trains,hidden])
  const board=useMemo(()=>trains.map((t,i)=>isNonRevenue(t)?t:passenger[i]),[trains,passenger])

  // 種別変更や併合で番号が変わっても乗ったまま行ける列車は、終点まで通した列車で行先・ご案内を作る。
  // 発車標に並べる列車（board）はそのまま。続きの列車は、番号が変わる駅から自分の行で出る
  const run=useMemo(()=>{
    const index=throughIndex(trains)
    const map=new Map(board.map((t,i)=>[t,isNonRevenue(t)?t:passengerTrain(withFinalEnds(throughTrain(trains[i],index),index),hidden)]))
    return{map,others:physicalTrains(trains,index).map(t=>passengerTrain(t,hidden))}
  },[trains,board,hidden])

  // 支線（分岐駅）: 路線ごとに区間（本線・各支線）を求めておく
  const lineInfo=useMemo(()=>{
    const byTrain=new Map(),segments=new Map()
    trains.forEach((t,i)=>{const l=lineOfTrain(t,lines);if(l){byTrain.set(board[i],l);byTrain.set(passenger[i],l);byTrain.set(run.map.get(board[i]),l)}})
    run.others.forEach(t=>{const l=lineOfTrain(t,lines);if(l)byTrain.set(t,l)})
    lines.forEach(l=>segments.set(l,buildSegments(l,passenger.filter(t=>byTrain.get(t)===l))))
    return{byTrain,segments}
  },[trains,board,passenger,lines,run])

  useEffect(()=>{
    if(!station&&stations[0])setStation(stations[0])
    else if(station&&!stations.includes(station))setStation(stations[0]||"")
  },[stations,station])

  const routes=useMemo(()=>routesOf(selectedDataset?.boardSettings),[selectedDataset])
  const routeMaps=useMemo(()=>new Map(lines.map(l=>[l,routeMapOf(routes,l,lineInfo.segments.get(l))])),[lines,routes,lineInfo])
  // 列車がその駅を出てすぐ走る路線の名前と、直通先（路線名を付けていなければ空）
  const routeAt=(t,rowIndex)=>{
    const line=lineInfo.byTrain.get(t)
    return routeInfo(t,rowIndex,line,lineInfo.segments.get(line),routeMaps.get(line))
  }

  // その駅から出る列車（方面つき）。時刻に関係なく1日分
  const departures=useMemo(()=>board.map(t=>{
    const rowIndex=departureRowIndex(t,s=>match(s,station))
    const s=t.stations?.[rowIndex]
    if(!s||s.isPass||String(s.stopType??"1")==="2")return null
    // 終着駅（車庫まで走る列車の最後の旅客駅も）は発車ではない
    if(rowIndex===t.stations.length-1)return null
    const line=lineInfo.byTrain.get(t)
    const heading=line?headingOf(t,rowIndex,line,lineInfo.segments.get(line)):null
    // 車庫へ向かう回送は「〇〇車庫方面」を作らず、下の upcoming で同じ向きの方面に入れる
    return{t,s,rowIndex,run:run.map.get(t)||t,heading:heading&&isHiddenStation(hidden,heading.end)?null:heading}
  }).filter(Boolean),[board,station,lineInfo,hidden,run])

  // 方面が3つ以上ある駅（分岐駅）は、上り・下りではなく方面ごとに分けて出す
  const headings=useMemo(()=>{
    const map=new Map()
    departures.forEach(({t,rowIndex,heading})=>{
      if(!heading)return
      const line=lineInfo.byTrain.get(t)
      const item=map.get(heading.key)||{key:heading.key,label:heading.label,route:routeInfo(t,rowIndex,line,lineInfo.segments.get(line),routeMaps.get(line)).route,count:0,down:0}
      item.count++
      if(t.direction==="Kudari")item.down++
      map.set(heading.key,item)
    })
    // 下りの多い方面を先に（同じなら区間の順）
    return[...map.values()].sort((a,b)=>(b.down/b.count)-(a.down/a.count)||a.key.localeCompare(b.key))
  },[departures,lineInfo,routeMaps])
  const byHeading=headings.length>2

  useEffect(()=>{
    if(dir!=="ALL"&&dir!=="Kudari"&&dir!=="Nobori"&&!headings.some(h=>h.key===dir))setDir("ALL")
  },[headings,dir])

  const upcoming=useMemo(()=>departures
    .map(item=>item.heading?item:{...item,heading:headings.find(h=>(h.down*2>=h.count)===(item.t.direction==="Kudari"))||null})
    .filter(({t,heading})=>dir==="ALL"||(byHeading?heading?.key===dir:t.direction===dir))
    .map(({t,s,rowIndex,heading,run:whole})=>{
      const raw=s.departure||s.single
      const n=sec(raw)
      if(n<0)return null
      let actual=n
      if(eventId){
        // 運転会は1回きりなので、発車した列車を翌日の分として出し直さない
        actual=alignToWindow(daySec(raw),meta)
        if(boardOff||actual-nowSec<-5||actual>eventEnd)return null
      }else while(actual-nowSec<-5)actual+=86400
      return{
        id:t.id||t.trainNo,
        t,
        run:whole,
        type:t.type||t.typeShort||"普通",
        time:fmt(raw),
        actual,
        diff:actual-nowSec,
        dest:destination(whole),
        // 途中で分かれる列車は、分割先の行先も並べる（パタパタの札は本体の行先だけ）
        branches:branchDestinations(whole,s.rawIndex).filter(name=>name!==destination(whole)),
        track:s.track||s.trackName||"",
        // その駅を発車するときの両数（増結・解結のあと）
        cars:carsAt(t,s.rawIndex,carsOf)||"",
        rowIndex,
        nonRevenue:isNonRevenue(t),
        heading:heading?.key||"",
        color:typeColor(t,led==="3color")
      }
    })
    .filter(Boolean)
    .sort((a,b)=>a.actual-b.actual),
    [departures,headings,dir,byHeading,nowSec,led,eventId,eventEnd,boardOff,meta,carsOf]
  )

  // ご案内（停車駅・待ち合わせ・乗り換え）は重いので、表示する列車の分だけ求めて使い回す
  const guideCache=useMemo(()=>({trains:run.others,station,tpl,lineInfo,routeMaps,minutes:guide.terminalMinutes,riders:run.others.filter(t=>!isNonRevenue(t)),map:new Map()}),[run,station,tpl,lineInfo,routeMaps,guide.terminalMinutes])
  const routeOfId=(trainId,name)=>{
    const t=run.others.find(item=>String(item.id||"")===trainId)
    return t?routeAt(t,departureRowIndex(t,s=>match(s,name))).route:""
  }
  const guideOf=x=>{
    if(x.nonRevenue)return{msg:"",relations:{waitParts:[],connectionParts:[]},terminalParts:[],through:[]}
    const key=(x.t.id||x.t.trainNo)+"@"+x.rowIndex
    const {map}=guideCache
    if(!map.has(key)){
      const relations=relationMessage(x.run,guideCache.trains,x.rowIndex)
      relations.connectionParts.forEach(part=>{part.route=routeOfId(part.trainId,part.station)})
      const terminalParts=terminalTransfers(x.run,guideCache.riders,t=>{
        const line=lineInfo.byTrain.get(t)
        return line?{line,segments:lineInfo.segments.get(line)}:null
      },guideCache.minutes).map(item=>({
        station:item.station,
        type:item.train.type||item.train.typeShort||"普通",
        color:item.train.trainTypeColor||"",
        dest:destination(item.train),
        time:fmt(item.time),
        route:routeAt(item.train,item.rowIndex).route
      }))
      map.set(key,{msg:nextMessage(x.run,guideCache.station,x.rowIndex,guideCache.tpl),relations,terminalParts,through:routeAt(x.run,x.rowIndex).through})
    }
    return map.get(key)
  }

  // 表示している列車（各方面の先頭 rowCount 本）。これが変わったらご案内を流すかどうかを測り直す
  const shownKey=useMemo(()=>{
    const keys=byHeading?headings.map(h=>h.key):["Nobori","Kudari"]
    return keys.map(key=>upcoming.filter(x=>byHeading?x.heading===key:x.t.direction===key).slice(0,rowCount).map(x=>x.id+"@"+x.rowIndex).join(",")).join("|")
  },[upcoming,byHeading,headings,rowCount])

  useEffect(()=>{
    const update=()=>{
      document.querySelectorAll(".departure-message").forEach(el=>{
        const track=el.querySelector(".departure-message-track")
        if(!track)return
        el.classList.remove("is-scrolling")
        el.style.removeProperty("--message-distance")
        el.style.removeProperty("--message-start")
        el.style.removeProperty("--message-end")
        el.style.removeProperty("--message-duration")
        const trackWidth=track.scrollWidth
        const boxWidth=el.clientWidth
        const distance=trackWidth+boxWidth
        if(trackWidth<=boxWidth+1)return
        el.style.setProperty("--message-start",boxWidth+"px")
        el.style.setProperty("--message-end",-trackWidth+"px")
        // 速さは表示の設定（ご案内の流れる速さ）。短い文が速くなりすぎないよう、最短の時間も速さに合わせる
        const speed=guide.speed||55
        const duration=Math.max(7.5*55/speed,(distance/speed)+0.3)
        el.style.setProperty("--message-duration",duration+"s")
        el.classList.add("is-scrolling")
      })
    }
    const id=requestAnimationFrame(update)
    const onResize=()=>requestAnimationFrame(update)
    window.addEventListener("resize",onResize)
    return()=>{
      cancelAnimationFrame(id)
      window.removeEventListener("resize",onResize)
    }
  },[shownKey,cars,station,dir,led,tpl,guide])

  const guideText=x=>{
    // ご案内の文を、表示の設定の順番で並べる
    const hasRelation = x.relations.waitParts.length > 0 || x.relations.connectionParts.length > 0
    const parts = guide.order.filter(item => item.on).map(item => {
      if (item.key === "stops") return x.msg && (!guide.stopsOnlyAlone || !hasRelation) ? <span key="stops">{x.msg}</span> : null
      if (item.key === "change") {
        const changes = x.nonRevenue ? [] : (x.run.changes || [])
        return changes.length > 0 ? (
          <span key="change">{changes.map((change, i) => (
            <TemplateLine key={i} template={tpl.change} vars={{ 駅: change.station, 種別: change.type }} typeColor={guideColor(change.color)} />
          ))}</span>
        ) : null
      }
      if (item.key === "coupling") {
        const changes = x.nonRevenue ? [] : passengerCouplings(x.run, x.t.stations?.[x.rowIndex]?.rawIndex)
        const countOf = units => (cars ? carsOfUnits(units, carsOf) : null)
        const withCars = (end, units) => `${end}行き${countOf(units) ? `（${countOf(units)}両）` : ""}`
        // 同じ駅で3つ以上に分かれる・2本以上を連結するときは、1つの文にまとめる
        const groups = []
        for (const change of changes) {
          const group = groups.find(entry => entry[0].mode === change.mode && entry[0].rawIndex === change.rawIndex)
          if (group) group.push(change)
          else groups.push([change])
        }
        return groups.length > 0 ? (
          <span key="coupling">{groups.map(group => fillText({ branch: tpl.split, cut: tpl.cut, join: tpl.join }[group[0].mode], {
            駅: group[0].station === station ? tpl.here : group[0].station,
            行先: withCars(x.dest, throughUnitsAt(x.run, group[0].rawIndex)),
            分割先: group.map(change => withCars(change.end, change.units)).join("と"),
            始発: [...new Set(group.map(change => change.end))].join("と"),
            両数: countOf(group.flatMap(change => change.units)) ? `${countOf(group.flatMap(change => change.units))}両` : "一部の車両",
          })).join("")}</span>
        ) : null
      }
      if (item.key === "through") return x.through.length > 0 ? <span key="through">{fillText(tpl.through, { 路線: x.through.join("・") })}</span> : null
      if (item.key === "wait") return x.relations.waitParts.length > 0 ? (
        <span key="wait" className="departure-relation-text">
      {x.relations.waitParts.map((item, i) => (
        <span key={`wait-${i}`}>
          {i > 0 ? tpl.separator : ""}
          <TemplateLine
            template={item.pass ? tpl.waitPass : tpl.waitStop}
            vars={{ 駅: item.station === station ? tpl.here : item.station, 種別: item.type, 行先: item.dest }}
            typeColor={guideColor(item.color)}
          />
        </span>
      ))}
      <span>{tpl.waitEnd}</span>
    </span>
      ) : null
      if (item.key === "connection") return x.relations.connectionParts.length > 0 ? (
        <span key="connection" className="departure-relation-text">
      {x.relations.connectionParts.map((item, i) => (
        <span key={`connection-${i}`}>
          {i > 0 ? tpl.separator : ""}
          <TemplateLine
            template={tpl.connection}
            vars={{ 駅: item.station === station ? tpl.here : item.station, 路線: item.route ? `${item.route} ` : "", 種別: item.type, 行先: item.dest }}
            typeColor={guideColor(item.color)}
          />
        </span>
      ))}
      <span>{tpl.connectionEnd}</span>
    </span>
      ) : null
      if (item.key === "terminal") return x.terminalParts.length > 0 ? (
        <span key="terminal" className="departure-relation-text">
          <TemplateLine template={tpl.terminalStart} vars={{ 駅: x.terminalParts[0].station }} />
          {x.terminalParts.map((item, i) => (
            <span key={`terminal-${i}`}>
              {i > 0 ? tpl.separator : ""}
              <TemplateLine
                template={tpl.terminal}
                vars={{ 路線: item.route ? `${item.route} ` : "", 種別: item.type, 行先: item.dest, 時刻: item.time }}
                typeColor={guideColor(item.color)}
              />
            </span>
          ))}
          <span>{tpl.terminalEnd}</span>
        </span>
      ) : null
      return null
    }).filter(Boolean)
    return parts.flatMap((part, i) => (i > 0 ? [<span key={`j${i}`}>{guide.joiner}</span>, part] : [part]))
  }

  // パタパタの札の並び。その駅を出る列車の種別・行先・のりば・両数から作る
  const frames=useMemo(()=>flapFramesOf(selectedDataset?.boardSettings),[selectedDataset])
  const decks=useMemo(()=>{
    const types=departures.map(({t})=>t.type||t.typeShort||"普通")
    return{
      type:flapDeck(frames.type,types,flapTypeStyles(departures.map(({t})=>t))),
      dest:flapDeck(frames.dest,departures.filter(({t})=>!isNonRevenue(t)).map(({run:whole})=>destination(whole))),
      track:deckOf(departures.map(({s})=>s.track||s.trackName||"")),
      cars:deckOf(departures.map(({t,s})=>carsAt(t,s.rawIndex,carsOf)||""))
    }
  },[departures,frames,carsOf])

  const allGroups=byHeading
    ?headings.map(h=>[h.key,h.label,h.route])
    :[["Nobori","上り"],["Kudari","下り"]].map(([key,label])=>{
      // 上り・下りで出す駅は、その向きの路線名が1つに決まるときだけ付ける
      const names=[...new Set(headings.filter(h=>(h.down*2>=h.count)===(key==="Kudari")).map(h=>h.route))]
      return[key,label,names.length===1?names[0]:""]
    })
  const groups=dir==="ALL"?allGroups:allGroups.filter(([key])=>key===dir)
  const rowsOf=key=>upcoming.filter(x=>byHeading?x.heading===key:x.t.direction===key)

  const head=<PageHead
    crumbs={["閲覧"]}
    title={station?`${station} 駅発車標`:"駅発車標"}
    description={eventId?"運転会の時計に合わせて自動で更新されます。":"現在時刻（または仮想時刻）に合わせて自動で更新されます。"}
    actions={<button type="button" className="ax-btn" onClick={()=>document.querySelector(".departure-board")?.requestFullscreen?.()}><Icon name="board" size={16}/>全画面</button>}
  />

  if(loading||error)return<div className="departure-board-page">{head}<div className="ax-card ax-empty">{loading?"読み込み中…":error}</div></div>

  return<div className="departure-board-page">
    {head}
    <div className="ax-card ax-board-controls">
      <div className="ax-toolbar">
        <select className="ax-select" aria-label="駅" value={station} onChange={e=>setStation(e.target.value)}>{stations.map(x=><option key={x}>{x}</option>)}</select>
        <div className="ax-seg" role="group" aria-label="方面">
          {[["ALL","すべて"],...(byHeading?headings.map(h=>[h.key,h.label]):[["Kudari","下り"],["Nobori","上り"]])].map(([v,l])=><button type="button" key={v} className={dir===v?"on":""} onClick={()=>setDir(v)}>{l}</button>)}
        </div>
        <div className="ax-seg" role="group" aria-label="表示">
          {[["full","フルカラー"],["3color","3色LED"],["flap","パタパタ"]].map(([v,l])=><button type="button" key={v} className={led===v?"on":""} onClick={()=>setLed(v)}>{l}</button>)}
        </div>
        {flapMode&&<button type="button" className="ax-btn sm" aria-pressed={sound} onClick={()=>setSound(!sound)}>めくれる音: {sound?"入":"切"}</button>}
        <label>列車の数 <select className="ax-select" value={rowCount} onChange={e=>setRowCount(Number(e.target.value))}>{Array.from({length:ROW_COUNT_MAX},(_,i)=><option key={i} value={i+1}>{i+1}本</option>)}</select></label>
        <label><input type="checkbox" checked={cars} onChange={e=>setCars(e.target.checked)}/> 両数</label>
        {!eventId&&<label style={{marginLeft:"auto"}}>仮想時刻 <input type="time" step="1" value={virtual} onChange={e=>setVirtual(e.target.value)}/></label>}
        {!eventId&&virtual&&<button type="button" className="ax-btn sm" onClick={playingFrom?pauseVirtual:playVirtual}>{playingFrom?"⏸ 一時停止":"▶ 再生"}</button>}
        {!eventId&&virtual&&<button type="button" className="ax-btn sm" onClick={()=>setVirtual("")}>解除</button>}
      </div>
    </div>

    <div className={"departure-board"+(flapMode?" flap-board":"")}>
      <div className="departure-clock">
        {eventId?formatDia(eventSec??NaN).padStart(8,"0"):formatDia(clockSec).padStart(8,"0")}
      </div>
      {eventId&&clock?.state==="ready"&&<p className="departure-event-note">運転開始までお待ちください</p>}
      {eventId&&clock?.state==="ended"&&<p className="departure-event-note">本日の運転は終了しました</p>}
      {groups.map(([key,title,route])=>{
        const rows=rowsOf(key).slice(0,rowCount).map(x=>({...x,...guideOf(x)}))
        const heading=[route,dir==="ALL"||byHeading?title:""].filter(Boolean).join("　")
        if(flapMode)return<section key={key}>
          <h2>{heading}</h2>
          <div className={"flap-line flap-head"+(cars?" cars":"")}>
            <span>種別</span><span>発時刻</span><span>行先</span>{cars&&<span>両数</span>}<span>のりば</span>
          </div>
          {/* 札は段ごとに置いたまま、列車が繰り上がると中身だけめくれる */}
          {Array.from({length:rowCount},(_,i)=>{
            const x=rows[i]
            const digits=x?x.time.replace(":",""):""
            return<div className="flap-row" key={i}>
              <div className={"flap-line"+(cars?" cars":"")}>
                <Flap value={x?.type} {...decks.type}/>
                <span className="flap-time">
                  <Flap value={digits[0]} deck={DIGIT_DECK}/><Flap value={digits[1]} deck={DIGIT_DECK}/>
                  <span>:</span>
                  <Flap value={digits[2]} deck={DIGIT_DECK}/><Flap value={digits[3]} deck={DIGIT_DECK}/>
                </span>
                <Flap value={!x||x.nonRevenue?"":x.dest} {...decks.dest}/>
                {cars&&<Flap value={!x||x.nonRevenue?"":x.cars} deck={decks.cars}/>}
                <Flap value={x?.track} deck={decks.track}/>
              </div>
              <div className="flap-guide">
                <span className="departure-message"><span className="departure-message-track">{x?guideText(x):""}</span></span>
              </div>
            </div>
          })}
        </section>
        return<section key={key}>
          <h2>{heading}</h2>
          <div className={"departure-head "+(cars?"cars":"")}>
            <span>種別</span><span>発時刻</span><span>行先</span>
            {cars&&<span>両数</span>}
            <span>のりば</span><span>ご案内</span>
          </div>
          {rows.map(x=><div className={"departure-row "+(cars?"cars ":"")+(x.diff<=5&&x.diff>=-5?"blink":"")} key={x.id}>
            <b style={badgeStyle(x.color)} title={x.type}><TypeName text={x.type}/></b>
            <strong>{x.time}</strong>
            <span className={x.branches.length&&!x.nonRevenue?"dest-branches":undefined}>{x.nonRevenue?"":[x.dest,...x.branches].join("・")}</span>
            {cars&&<span>{x.nonRevenue?"":x.cars||"—"}</span>}
            <span>{x.track||"—"}</span>
            <span className="departure-message">
              <span className="departure-message-track">
                {guideText(x)}
              </span>
            </span>
          </div>)}
          {Array.from({length:rowCount-rows.length},(_,i)=><div className={"departure-row blank "+(cars?"cars":"")} key={i}/>)}
        </section>
      })}
      <Ticker ticker={ticker}/>
    </div>
  </div>
}
