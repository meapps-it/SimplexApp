// Bounded CSV parser, quoted cells and escaped double quotes are supported.
export function parseProductsCsv(text) {
 const rows=[];let row=[],cell='',quoted=false
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
  else if(!quoted&&c===','){row.push(cell);cell=''}
  else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}
  else cell+=c
 }
 if(quoted)throw Error('CSV: virgolette non chiuse')
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row)
 const headers=(rows.shift()||[]).map(x=>x.trim().replace(/^\uFEFF/,'').toLowerCase())
 if(!headers.includes('name')||!headers.includes('price')||rows.length>500||!rows.length)throw Error('CSV: servono name e price, da 1 a 500 righe')
 return rows.map((r,i)=>{
  const value=Object.fromEntries(headers.map((h,n)=>[h,(r[n]||'').trim()]))
  const price=Number(value.price)
  if(!value.name||value.name.length>120||!value.price||!Number.isFinite(price)||price<0||price>999999.99)throw Error('CSV: dati non validi alla riga '+(i+2))
  return {name:value.name,price_minor:Math.round(price*100),category:(value.category||'').slice(0,80),brand:(value.brand||'').slice(0,120),sku:(value.sku||'').slice(0,80),published:false}
 })
}
export function margin(price,cost){return cost===''?null:Math.round((Number(price)-Number(cost))*100)}
