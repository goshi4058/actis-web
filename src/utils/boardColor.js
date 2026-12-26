// 発車標の列車の色・行先・回送の判定（発車標と表示の設定で使う）
export const color=v=>{const s=String(v??"").trim().replace(/^0x/i,"");if(/^#[0-9a-f]{6}$/i.test(s))return s;if(/^#[0-9a-f]{3}$/i.test(s))return"#"+[...s.slice(1)].map(c=>c+c).join("");if(/^[0-9a-f]{8}$/i.test(s))return"#"+s.slice(6,8)+s.slice(4,6)+s.slice(2,4);if(/^[0-9a-f]{6}$/i.test(s))return"#"+s;return"#fff"}
export const destination=t=>t?.destination||t?.finalDest||t?.stations?.at(-1)?.name||"—"
export const typeColor=(t,three)=>{if(three){const n=String(t?.type||"普通");if(/特急|快急|急行/.test(n))return"#f00";if(/快速|準急|通急/.test(n))return"#0f0";return"#f90"}return color(t?.trainTypeColor||t?.JikokuhyouMojiColor||t?.typeColor)}

// 種別の札の文字色（札の色が明るいと白い文字が読めないので黒に）
export const badgeText=value=>{
  const hex=color(value).replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i,"#$1$1$2$2$3$3")
  const m=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if(!m)return"#fff"
  const lin=c=>{c=parseInt(c,16)/255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4}
  return 0.2126*lin(m[1])+0.7152*lin(m[2])+0.0722*lin(m[3])>0.45?"#000":"#fff"
}

export const badgeLuminance=value=>{
  const m=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color(value))
  if(!m)return 1
  const lin=c=>{c=parseInt(c,16)/255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4}
  return 0.2126*lin(m[1])+0.7152*lin(m[2])+0.0722*lin(m[3])
}
export const BADGE_NEAR_BLACK=0.03

// お客さまが乗れない種別（回送・試運転など）。発車標では種別・時刻・のりばだけを出す
export const NON_REVENUE=/回送|試運転|試単|試験|入換|入替|配給|甲種|乙種|救援|事業用|単機|送込|送り込み|返却|保守|工臨|検測/
export const isNonRevenue=t=>NON_REVENUE.test(String(t?.type||"")+String(t?.typeShort||""))

/** パタパタの種別の札の色 { [種別]: { color, backgroundColor } }。黒に近い色は、無地の札と同じ黒地に白い文字のまま */
export function flapTypeStyles(trains){
  const styles={}
  for(const t of trains){
    const fill=typeColor(t,false)
    if(badgeLuminance(fill)>=BADGE_NEAR_BLACK)styles[t.type||t.typeShort||"普通"]={color:badgeText(fill)==="#000"?"#000000":"#ffffff",backgroundColor:fill}
  }
  return styles
}
