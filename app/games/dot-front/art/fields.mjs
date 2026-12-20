// Offline plate engraving. Compile terrain.ts and config.ts with tsc first.
// Small graphics are all generated from the exact tiles and settlement positions.
import path from 'node:path'
import sharp from 'sharp'
const dir = path.resolve(import.meta.dirname, '../../../../public/dot-front/art')
const { mapIds, getMap } = await import(path.resolve(process.argv[2], 'terrain.js'))
const { WIDTH: w, HEIGHT: h } = await import(path.resolve(process.argv[2], 'config.js'))

async function generate(id) {
  const { tiles, cities } = getMap(id)
  let seed = 19402
  const rnd = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const pick = choices => choices[Math.floor(rnd() * choices.length)]
  const p = n => Math.round(n * 100) / 100
  const point = (x,y) => p(x) + ' ' + p(y)
  const mask = {field:'',water:'',bridge:'',rock:'',forest:''}
  const tile = (x,y) => x >= 0 && y >= 0 && x < w && y < h && tiles[Math.floor(y)*w+Math.floor(x)]
  for(let y=0;y<h;y++) for(let x=0;x<w;) {
    const t = tile(x,y)
    let end=x+1
    while(end<w && tile(end,y)===t) end++
    mask[t]+='M'+x+' '+y+'h'+(end-x)+'v1H'+x+'Z'
    x=end
  }
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="2304" height="1440" viewBox="0 0 '+w+' '+h+'"><defs>'
  for(const t of Object.keys(mask)) if(mask[t]) svg+='<mask id="'+t+'"><path fill="white" d="'+mask[t]+'"/></mask>'
  svg += '<linearGradient id="pasture" x2=".38" y2="1"><stop stop-color="#c7cf66"/><stop offset=".53" stop-color="#a8bd54"/><stop offset="1" stop-color="#83a957"/></linearGradient>'
  svg += '<radialGradient id="sun"><stop stop-color="#fff8b7" stop-opacity=".1"/><stop offset=".75" stop-color="#0b3529" stop-opacity="0"/><stop offset="1" stop-color="#0b3529" stop-opacity=".25"/></radialGradient></defs>'
  const shape=(d,color,opacity=1)=>{ svg+='<path d="'+d+'" fill="'+color+'" fill-opacity="'+p(opacity)+'"/>' }
  const line=(d,color,width,opacity=1)=>{ svg+='<path fill="none" d="'+d+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linejoin="round" stroke-opacity="'+p(opacity)+'"/>' }
  const start=t=>{svg+='<g mask="url(#'+t+')">'}
  const end=()=>{svg+='</g>'}
  const translate=(x,y,s=1,r=0)=>{svg+='<g transform="translate('+point(x,y)+') scale('+p(s)+') rotate('+p(r)+')">'}
  // Agricultural parcels with windrows and winding dirt tracks.
  shape(mask.field,'url(#pasture)')
  start('field')
  translate(72,45,1,-22)
  for(let x=-90;x<90;) {
    const width=2.2+rnd()*6
    for(let y=-78;y<80;) {
      const height=1.4+rnd()*6
      const patch='M'+point(x,y)+'h'+p(width)+'v'+p(height)+'h-'+p(width)+'Z'
      shape(patch,pick(['#597f3d','#7c9f46','#d0b85f','#6c9341','#f4cf70','#dce480']),.1+rnd()*.42)
      if(rnd()<.4) {
        let rows=''
        for(let b=.23;b<width-.05;b+=.26) rows+='M'+point(x+b,y)+'v'+p(height)
        line(rows,'#496139',.08,.19)
      }
      if(rnd()<.54)line(patch,'#495f2e',.07,.17)
      y+=height
    }
    x+=width
  }
  end()
  const roads=[]
  for(const c of cities) for(const other of cities) {
    const dx=other.x-c.x, dy=other.y-c.y
    if(!(dx>0 && dx<=22 && dy===0 || dy>0 && dy<=21 && dx===0))continue
    if(Array.from({length:21},(_,i)=>tile(c.x+dx*i/20,c.y+dy*i/20)).some(t=>t!=='field'))continue
    const m=(rnd()-.5)*4,n=(rnd()-.5)*4
    roads.push('M'+point(c.x,c.y)+'c'+point(dx*.3+(dx?0:m),dy*.3+(dy?0:m))+' '+point(dx*.6+(dx?0:n),dy*.6+(dy?0:n))+' '+point(dx,dy))
  }
  line(roads.join(''),'#55522a',.37,.24)
  line(roads.join(''),'#f1dc9f',.2,.75)
  for(const t of ['water','forest','rock']) if(mask[t]){
    line(mask[t],'#244b2e',1.2,.08)
    line(mask[t],'#344e27',.58,.23)
  }
  // A timber roof and an offset cast shadow. Leave a clear core for the live city token.
  for(const city of cities) {
    translate(city.x,city.y,1,rnd()*60-30)
    for(let y=-2;y<=2;y++) for(let x=-2;x<=2;x++) if(Math.hypot(x,y)>1.25 && rnd()<.7){
      translate(x*.75+rnd()*.13,y*.69+rnd()*.13,.72+rnd()*.65,rnd()<.4?90:0)
      shape('M-.2-.1h.58v.42h-.58Z','#2a3528',.42)
      shape('M-.3-.2h.58v.42h-.58Z','#fff2c6')
      shape('M-.33-.22h.64v.34h-.64Z',pick(['#975533','#7a5548','#724631','#615147','#736958']))
      shape('M-.33-.22h.64v.15h-.64Z','#ffdb98',.52)
      end()
    }
    end()
  }
  end()
  if(mask.water) {
    shape(mask.water,'#248dce'); start('water')
    let shoreline=''
    for (let y=0;y<h;y++) for(let x=0;x<w;x++) if(tile(x,y)==='water') {
      if(tile(x-1,y)!=='water')shoreline+='M'+point(x,y)+'v1'
      if(tile(x+1,y)!=='water')shoreline+='M'+point(x+1,y)+'v1'
      if(tile(x,y-1)!=='water')shoreline+='M'+point(x,y)+'h1'
      if(tile(x,y+1)!=='water')shoreline+='M'+point(x,y+1)+'h1'
    }
    for(const [width,color] of [[3,'#269fdb'],[1.5,'#3dc0de'],[.51,'#8fe6e1'],[.2,'#ecf4db']])line(shoreline,color,width)
    let ripples=''
    for(let i=0;i<tiles.length;i++)if(tiles[i]==='water' && rnd()<.7)ripples+='M'+point(i%w+rnd(),Math.floor(i/w)+rnd())+'l.42-.06'
    line(ripples,'#d2ffff',.065,.52); end()
  }
  if(mask.bridge) {
    shape(mask.bridge,'#b89358'); start('bridge')
    for(let y=0;y<h;y++)if(tiles[y*w+Math.floor(w/2)]==='bridge'){
      for(let x=w/2-6;x<w/2+6;x+=.47)line('M'+point(x,y)+'v1','#453828',.07,.48)
      for(const side of [-1,1])if(tile(w/2,y+side)!=='bridge'){
        const d='M'+point(w/2-6,y+.5+side*.34)+'h12'
        line(d,'#4b3627',.34); line(d,'#f1ce93',.13)
      }
    }
    end()
  }
  for(const type of ['forest','rock']) {
    if(!mask[type])continue
    const woods=type==='forest'
    shape(mask[type],woods?'#296744':'#727671')
    start(type)
    // Paint rows in north-to-south order for a consistent light direction.
    for(let y=0;y<h+1;y+=woods?.57:1.48)for(let x=0;x<w+1;x+=woods?.65:1.62){
      if(![tile(x,y),tile(x-.6,y-.6),tile(x+.6,y+.6),tile(x-.6,y+.6),tile(x+.6,y-.6)].includes(type))continue
      translate(x+rnd()*.4-.2,y+rnd()*.5-.25,.77+rnd()*.57)
      if(woods){
        shape('M0-.62L.65.34L.12.55L-.43.25Z','#122d26',.57)
        shape('M0-.82L-.49.31L.42.31Z',pick(['#27643b','#387f3e','#438838','#397738']))
        shape('M0-.82L-.49.31L-.03.13Z',pick(['#68aa46','#7caa48','#4a993f']))
        shape('M0-.82L.42.31L-.03.13Z','#133f2f',.61)
        shape('M0-.82L-.17-.41L-.02-.53Z','#b4cd71',.76)
      }else{
        shape('M0-1.66L-1.6.7L-.26.96L1.86.76Z','#535b5a')
        shape('M0-1.66L-1.6.7L-.68.22L-.53.42Z','#a7a99c')
        shape('M0-1.66L-.53.42L.12.91L.39.03Z','#858d85')
        shape('M0-1.66L.39.03L1.86.76Z','#49555a')
        shape('M0-1.66L-.77-.52L-.35-.73L-.28-.4L-.1-.95L.21-.76L.13-1.07L.53-.94Z','#e7e6d9',.94)
      }
      end()
    }
    end()
  }
  shape('M0 0H144V90H0Z','url(#sun)')
  svg+='</svg>'
  const data=await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer()
  for(let i=0;i<data.length;i+=3){
    const grit=(rnd()-.5)*11
    for(let j=0;j<3;j++)data[i+j]=Math.max(0,Math.min(data[i+j]+grit,255))
  }
  const plate=sharp(data,{raw:{width:2304,height:1440,channels:3}})
  for(const [suffix,width,q] of [['',2304,82],['-s',1152,80],['-thumb',384,78]]) {
    const {size} = await plate.clone().resize(width).webp({quality:q}).toFile(path.join(dir,id+suffix+'.webp'))
    console.log(id,suffix,size)
  }
}
;(async()=>{ for(const id of process.argv.length > 3 ? process.argv.slice(3) : mapIds) await generate(id) })().catch(error=>{ console.error(error); process.exitCode=1 })
