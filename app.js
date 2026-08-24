// ─────────────────────────────────────────────────────────────────────────────
//  SalesPulse · app.js  — Interactive Edition
//  API shape: POST /rpc/get_sale_dashboard {report_date}
//  → [ { daily_metrics: [{order_date,no_of_sales,total_revenue}]|null,
//        monthly_metrics: [{year,month,no_of_sales}]|null } ]
// ─────────────────────────────────────────────────────────────────────────────

const SUPABASE_URL = 'https://dwmsmobvmyzveajlzmzo.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XZ_2WEQ7t9pWxztUeJI_nA_2W9EcCim';
const FALLBACK_DATES = ['2026-05-20','2026-05-31','2026-04-30','2026-03-31','2026-02-28','2026-01-31','2025-12-31'];

// ── Helpers ───────────────────────────────────────────────────────────────────
const $      = id => document.getElementById(id);
const fmt    = n  => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
const fmtS   = n  => n>=1e6?`$${(n/1e6).toFixed(1)}M`:n>=1e3?`$${(n/1e3).toFixed(1)}K`:`$${n}`;
const fmtD   = s  => new Date(s+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
const monLbl = (y,m) => new Date(y,m-1,1).toLocaleString('en-US',{month:'short'})+' '+y;
const mean   = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0;

// ── State ─────────────────────────────────────────────────────────────────────
let dailyRows=[], monthlyRows=[], visibleRows=[];
let charts={};
let activeRange='all';

// ── RPC ───────────────────────────────────────────────────────────────────────
async function callRPC(report_date){
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_sale_dashboard`,{
    method:'POST',
    headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':`Bearer ${SUPABASE_KEY}`},
    body:JSON.stringify({report_date}),
  });
  const text=await r.text();
  let json; try{json=JSON.parse(text);}catch{json={_raw:text};}
  console.log(`[RPC] ${report_date} → ${r.status}`,JSON.stringify(json).slice(0,300));
  return {ok:r.ok,status:r.status,json};
}

function parseResponse(json){
  const w=Array.isArray(json)?json[0]:json;
  if(!w||typeof w!=='object') return {daily:[],monthly:[]};
  return {
    daily:  Array.isArray(w.daily_metrics)  ?w.daily_metrics  :[],
    monthly:Array.isArray(w.monthly_metrics)?w.monthly_metrics:[],
  };
}

function normDaily(rows){
  return rows.map(r=>({
    order_date:   String(r.order_date??'').trim(),
    no_of_sales:  Number(r.no_of_sales??0),
    total_revenue:Number(r.total_revenue??0),
  })).filter(r=>r.order_date).sort((a,b)=>a.order_date.localeCompare(b.order_date));
}
function normMonthly(rows){
  return rows.map(r=>({
    year:Number(r.year), month:Number(r.month),
    no_of_sales:Number(r.no_of_sales??0),
    revenue:Number(r.total_revenue??r.revenue??0),
  })).sort((a,b)=>a.year!==b.year?a.year-b.year:a.month-b.month);
}

async function loadData(chosenDate){
  const dates=[chosenDate,...FALLBACK_DATES.filter(d=>d!==chosenDate)];
  for(const d of dates){
    const {ok,status,json}=await callRPC(d);
    if(!ok){if([401,403,404].includes(status))throw new Error(json?.message||`HTTP ${status}`);continue;}
    const {daily,monthly}=parseResponse(json);
    const nd=normDaily(daily), nm=normMonthly(monthly);
    if(nd.length>0) return {daily:nd,monthly:nm,usedDate:d};
    if(nm.length>0&&d===dates[dates.length-1]) return {daily:[],monthly:nm,usedDate:d};
  }
  const {json:last}=await callRPC(chosenDate);
  showDebug(chosenDate,last);
  return {daily:[],monthly:[],usedDate:chosenDate};
}

// ── Date range filter ─────────────────────────────────────────────────────────
function applyRange(range){
  activeRange=range;
  document.querySelectorAll('.range-btn').forEach(b=>b.classList.toggle('active',b.dataset.range===range));
  if(!dailyRows.length){visibleRows=[];return;}
  const dates=dailyRows.map(r=>r.order_date).sort();
  const last=new Date(dates[dates.length-1]+'T00:00:00');
  let cutoff=null;
  if(range==='7d'){cutoff=new Date(last);cutoff.setDate(cutoff.getDate()-6);}
  else if(range==='14d'){cutoff=new Date(last);cutoff.setDate(cutoff.getDate()-13);}
  else if(range==='30d'){cutoff=new Date(last);cutoff.setDate(cutoff.getDate()-29);}
  visibleRows=cutoff
    ? dailyRows.filter(r=>new Date(r.order_date+'T00:00:00')>=cutoff)
    : [...dailyRows];
  refreshAllCharts();
  renderKpis();
  renderDailyTable();
}

// ── Chart helpers ─────────────────────────────────────────────────────────────
const GRID='rgba(27,36,32,0.10)';
const TICK={color:'#6B7570',font:{size:11,family:"'IBM Plex Mono',monospace"}};

function destroyChart(key){if(charts[key]){charts[key].destroy();delete charts[key];}}

function makeTip(lines){
  // lines: fn(dp) => [{color, label, value}]
  return {
    enabled:false,
    external({chart,tooltip}){
      let el=chart.canvas.parentNode.querySelector('.chtip');
      if(!el){el=document.createElement('div');el.className='chtip';chart.canvas.parentNode.appendChild(el);}
      if(tooltip.opacity===0){el.style.opacity=0;return;}
      const dp=tooltip.dataPoints?.[0]; if(!dp)return;
      const rows=lines(dp);
      el.innerHTML=`<div class="tip-date">${dp.label}</div>`
        +rows.map(r=>`<div class="tip-row"><span class="tip-dot" style="background:${r.color}"></span>
          <span class="tip-name">${r.label}</span><span class="tip-val">${r.value}</span></div>`).join('');
      el.style.opacity=1;
      el.style.left=chart.canvas.offsetLeft+tooltip.caretX+14+'px';
      el.style.top =chart.canvas.offsetTop +tooltip.caretY-24+'px';
    }
  };
}

// ── 1. Revenue Area Chart (with 7-day rolling average overlay) ───────────────
function buildRevenueChart(){
  destroyChart('rev');
  if(!visibleRows.length){$('chartsGrid').style.display='none';return;}
  $('chartsGrid').style.display='grid';
  const rc=$('revenueCanvas').getContext('2d');
  const rg=rc.createLinearGradient(0,0,0,240);
  rg.addColorStop(0.05,'rgba(194,121,15,.32)');
  rg.addColorStop(0.95,'rgba(194,121,15,.00)');

  // 7-day rolling average
  const revs=visibleRows.map(r=>r.total_revenue);
  const rolling=revs.map((_,i)=>{
    const slice=revs.slice(Math.max(0,i-6),i+1);
    return Math.round(slice.reduce((a,b)=>a+b,0)/slice.length);
  });

  charts.rev=new Chart(rc,{
    type:'line',
    data:{
      labels:visibleRows.map(r=>fmtD(r.order_date)),
      datasets:[
        {label:'Revenue',data:revs,borderColor:'#C2790F',borderWidth:2.5,
         backgroundColor:rg,fill:true,tension:0.4,
         pointRadius:0,pointHoverRadius:6,pointHoverBackgroundColor:'#C2790F',
         pointHoverBorderColor:'#FBF8EF',pointHoverBorderWidth:2},
        {label:'7-day avg',data:rolling,borderColor:'rgba(107,74,122,.85)',
         borderWidth:1.5,borderDash:[4,3],fill:false,tension:0.4,
         pointRadius:0,pointHoverRadius:0},
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:makeTip(dp=>[
          {color:'#C2790F',label:'Revenue',value:fmtS(dp.dataset.data[dp.dataIndex])},
          {color:'rgba(107,74,122,.85)',label:'7d avg',value:fmtS(rolling[dp.dataIndex])},
        ])
      },
      scales:{
        x:{ticks:{...TICK,maxTicksLimit:8},grid:{display:false},border:{display:false}},
        y:{ticks:{...TICK,callback:v=>fmtS(v)},grid:{color:GRID},border:{display:false}},
      }
    }
  });
}

// ── 2. Sales Bar Chart (with colour gradient by value) ────────────────────────
function buildSalesChart(){
  destroyChart('sal');
  if(!visibleRows.length) return;
  const sc=$('salesCanvas').getContext('2d');
  const maxSale=Math.max(...visibleRows.map(r=>r.no_of_sales));

  charts.sal=new Chart(sc,{
    type:'bar',
    data:{
      labels:visibleRows.map(r=>fmtD(r.order_date)),
      datasets:[{
        label:'Sales',
        data:visibleRows.map(r=>r.no_of_sales),
        backgroundColor:visibleRows.map(r=>{
          const t=r.no_of_sales/maxSale;
          return `rgba(76,122,82,${0.35+t*0.6})`;
        }),
        borderRadius:{topLeft:4,topRight:4},borderSkipped:false,
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:makeTip(dp=>[{color:'#4C7A52',label:'Orders',value:dp.raw.toLocaleString()}])
      },
      scales:{
        x:{ticks:{...TICK,maxTicksLimit:8},grid:{display:false},border:{display:false}},
        y:{ticks:{...TICK},grid:{color:GRID},border:{display:false}},
      }
    }
  });
}

// ── 3. AOV Line Chart (Average Order Value per day) ───────────────────────────
function buildAovChart(){
  destroyChart('aov');
  if(!visibleRows.length) return;
  const aovData=visibleRows.map(r=>r.no_of_sales>0?+(r.total_revenue/r.no_of_sales).toFixed(2):0);
  const ac=$('aovCanvas').getContext('2d');
  const ag=ac.createLinearGradient(0,0,0,200);
  ag.addColorStop(0.05,'rgba(184,134,11,.28)');
  ag.addColorStop(0.95,'rgba(184,134,11,.00)');

  charts.aov=new Chart(ac,{
    type:'line',
    data:{
      labels:visibleRows.map(r=>fmtD(r.order_date)),
      datasets:[{
        label:'AOV',data:aovData,borderColor:'#B8860B',borderWidth:2.5,
        backgroundColor:ag,fill:true,tension:0.4,
        pointRadius:0,pointHoverRadius:6,
        pointHoverBackgroundColor:'#B8860B',
        pointHoverBorderColor:'#FBF8EF',pointHoverBorderWidth:2,
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:makeTip(dp=>[{color:'#B8860B',label:'Avg Order',value:fmt(dp.raw)}])
      },
      scales:{
        x:{ticks:{...TICK,maxTicksLimit:8},grid:{display:false},border:{display:false}},
        y:{ticks:{...TICK,callback:v=>fmtS(v)},grid:{color:GRID},border:{display:false}},
      }
    }
  });
}

// ── 4. Revenue vs Sales Dual-Axis Combo Chart ─────────────────────────────────
function buildComboChart(){
  destroyChart('combo');
  if(!visibleRows.length) return;
  const cc=$('comboCanvas').getContext('2d');
  const cg=cc.createLinearGradient(0,0,0,200);
  cg.addColorStop(0,'rgba(194,121,15,.20)');
  cg.addColorStop(1,'rgba(194,121,15,.00)');

  charts.combo=new Chart(cc,{
    type:'bar',
    data:{
      labels:visibleRows.map(r=>fmtD(r.order_date)),
      datasets:[
        {type:'bar',label:'Sales',data:visibleRows.map(r=>r.no_of_sales),
         backgroundColor:'rgba(76,122,82,.5)',
         borderRadius:{topLeft:3,topRight:3},borderSkipped:false,
         yAxisID:'ySales',order:2},
        {type:'line',label:'Revenue',data:visibleRows.map(r=>r.total_revenue),
         borderColor:'#C2790F',borderWidth:2.5,backgroundColor:cg,
         fill:true,tension:0.4,pointRadius:0,pointHoverRadius:5,
         pointHoverBackgroundColor:'#C2790F',yAxisID:'yRev',order:1},
      ]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:makeTip(dp=>[
          {color:'#C2790F',label:'Revenue',value:fmtS(visibleRows[dp.dataIndex]?.total_revenue??0)},
          {color:'#4C7A52',label:'Sales',  value:(visibleRows[dp.dataIndex]?.no_of_sales??0).toLocaleString()},
        ])
      },
      scales:{
        x:{ticks:{...TICK,maxTicksLimit:8},grid:{display:false},border:{display:false}},
        yRev:   {type:'linear',position:'left', ticks:{...TICK,callback:v=>fmtS(v)},grid:{color:GRID},border:{display:false}},
        ySales: {type:'linear',position:'right',ticks:{...TICK},grid:{display:false},border:{display:false}},
      }
    }
  });
}

// ── 5. Monthly bar chart ──────────────────────────────────────────────────────
function buildMonthlyChart(){
  destroyChart('mon');
  if(!monthlyRows.length){$('monthlySection').style.display='none';return;}
  $('monthlySection').style.display='block';
  const mc=$('monthlyCanvas').getContext('2d');
  const mg=mc.createLinearGradient(0,0,0,240);
  mg.addColorStop(0,'rgba(107,74,122,.85)');
  mg.addColorStop(1,'rgba(107,74,122,.20)');

  charts.mon=new Chart(mc,{
    type:'bar',
    data:{
      labels:monthlyRows.map(r=>monLbl(r.year,r.month)),
      datasets:[{
        label:'Sales',data:monthlyRows.map(r=>r.no_of_sales),
        backgroundColor:mg,borderRadius:{topLeft:5,topRight:5},borderSkipped:false,
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:false},
        tooltip:makeTip(dp=>[{color:'#6B4A7A',label:'Sales',value:dp.raw.toLocaleString()}])
      },
      scales:{
        x:{ticks:{...TICK},grid:{display:false},border:{display:false}},
        y:{ticks:{...TICK},grid:{color:GRID},border:{display:false}},
      },
      onClick:(evt,elements)=>{
        if(!elements.length) return;
        const idx=elements[0].index;
        const {year,month}=monthlyRows[idx];
        visibleRows=dailyRows.filter(r=>{
          const d=new Date(r.order_date+'T00:00:00');
          return d.getFullYear()===year && d.getMonth()+1===month;
        });
        renderDailyTable();
        refreshAllCharts();
      }
    }
  });
}

function refreshAllCharts(){
  buildRevenueChart();
  buildSalesChart();
  buildAovChart();
  buildComboChart();
}

// ── KPIs ──────────────────────────────────────────────────────────────────────
function renderKpis(){
  const rows=visibleRows;
  const totRev =rows.reduce((s,d)=>s+d.total_revenue,0);
  const totSale=rows.reduce((s,d)=>s+d.no_of_sales,0);
  const avgRev =rows.length?totRev/rows.length:0;
  const avgAOV =totSale>0?totRev/totSale:0;
  const peak   =rows.length?rows.reduce((a,b)=>b.total_revenue>a.total_revenue?b:a):null;

  // Growth vs previous equal period
  const half=Math.floor(rows.length/2);
  const prev=rows.slice(0,half), curr=rows.slice(half);
  const prevRev=prev.reduce((s,d)=>s+d.total_revenue,0);
  const currRev=curr.reduce((s,d)=>s+d.total_revenue,0);
  const growth=prevRev>0?((currRev-prevRev)/prevRev*100):0;

  $('kpiRevenue').textContent=fmtS(totRev);
  $('kpiRevSub').textContent=`${rows.length} days · ${growth>=0?'▲':'▼'} ${Math.abs(growth).toFixed(1)}% vs prior period`;
  $('kpiRevSub').style.color=growth>=0?'#4C7A52':'#A23B2E';

  $('kpiSales').textContent=totSale.toLocaleString();
  $('kpiSalesSub').textContent=`${(totSale/Math.max(rows.length,1)).toFixed(1)} avg/day`;

  $('kpiAvg').textContent=fmtS(avgRev);
  $('kpiAvgSub').textContent='per trading day';

  $('kpiAov').textContent=fmt(avgAOV);
  $('kpiAovSub').textContent='avg order value';

  $('kpiPeak').textContent=peak?fmtS(peak.total_revenue):'—';
  $('kpiPeakSub').textContent=peak?fmtD(peak.order_date):'';

  // Spark numbers
  $('sparkRevenue').textContent=fmtS(totRev);
  $('sparkSales').textContent=totSale.toLocaleString();
  return {totRev,totSale};
}

// ── Daily table with sort ─────────────────────────────────────────────────────
let sortCol='order_date', sortDir=1;
function renderDailyTable(){
  const rows=[...visibleRows].sort((a,b)=>{
    const av = sortCol==='aov'?(a.no_of_sales>0?a.total_revenue/a.no_of_sales:0):a[sortCol];
    const bv = sortCol==='aov'?(b.no_of_sales>0?b.total_revenue/b.no_of_sales:0):b[sortCol];
    return typeof av==='string'?av.localeCompare(bv)*sortDir:(av-bv)*sortDir;
  });

  $('tableCount').textContent=`${rows.length} records`;
  const tb=$('tableBody'),tf=$('tableFoot');

  if(!rows.length){
    tb.innerHTML='<tr><td colspan="4" class="empty">No records for this period.</td></tr>';
    tf.innerHTML=''; return;
  }

  const totRev=rows.reduce((s,r)=>s+r.total_revenue,0);
  const totSale=rows.reduce((s,r)=>s+r.no_of_sales,0);
  const maxRev=Math.max(...rows.map(r=>r.total_revenue));

  tb.innerHTML=rows.map(r=>{
    const aov=r.no_of_sales>0?r.total_revenue/r.no_of_sales:0;
    const barW=maxRev>0?Math.round(r.total_revenue/maxRev*100):0;
    return `<tr>
      <td><span class="dp">${fmtD(r.order_date)}</span><span class="dr">${r.order_date}</span></td>
      <td class="mono">${r.no_of_sales.toLocaleString()}</td>
      <td>
        <div class="rev-cell">
          <span class="green">${fmt(r.total_revenue)}</span>
          <div class="rev-bar-wrap"><div class="rev-bar" style="width:${barW}%"></div></div>
        </div>
      </td>
      <td class="dim">${fmt(aov)}</td>
    </tr>`;
  }).join('');

  tf.innerHTML=`<tr>
    <td>Total (${rows.length} days)</td>
    <td class="mono">${totSale.toLocaleString()}</td>
    <td class="green">${fmt(totRev)}</td>
    <td class="dim">${fmt(totSale>0?totRev/totSale:0)}</td>
  </tr>`;

  // Highlight sort col
  document.querySelectorAll('th[data-sort]').forEach(th=>{
    th.classList.toggle('sorted',th.dataset.sort===sortCol);
    th.querySelector('.sort-arrow').textContent=th.dataset.sort===sortCol?(sortDir===1?'↑':'↓'):'';
  });
}

// ── Monthly table ─────────────────────────────────────────────────────────────
function renderMonthlyTable(){
  const el=$('monthlyTable');
  if(!monthlyRows.length){el.style.display='none';return;}
  el.style.display='block';
  $('monthlyCount').textContent=`${monthlyRows.length} months`;
  const maxS=Math.max(...monthlyRows.map(r=>r.no_of_sales));
  $('monthlyBody').innerHTML=monthlyRows.map(r=>{
    const barW=maxS>0?Math.round(r.no_of_sales/maxS*100):0;
    return `<tr>
      <td><span class="dp">${monLbl(r.year,r.month)}</span></td>
      <td>
        <div class="rev-cell">
          <span class="mono">${r.no_of_sales.toLocaleString()}</span>
          <div class="rev-bar-wrap"><div class="rev-bar" style="width:${barW}%;background:#6B4A7A"></div></div>
        </div>
      </td>
    </tr>`;
  }).join('');
  $('monthlyFoot').innerHTML=`<tr>
    <td>Total</td>
    <td class="mono">${monthlyRows.reduce((s,r)=>s+r.no_of_sales,0).toLocaleString()}</td>
  </tr>`;
}

// ── Search / filter ───────────────────────────────────────────────────────────
function applySearch(q){
  if(!q.trim()){visibleRows=[...dailyRows];renderDailyTable();return;}
  visibleRows=dailyRows.filter(r=>r.order_date.includes(q)||fmtD(r.order_date).toLowerCase().includes(q.toLowerCase()));
  renderDailyTable();
}

// ── Export CSV ────────────────────────────────────────────────────────────────
function exportCSV(){
  const header='Date,Sales,Revenue,AOV';
  const rows=visibleRows.map(r=>{
    const aov=r.no_of_sales>0?(r.total_revenue/r.no_of_sales).toFixed(2):'0';
    return `${r.order_date},${r.no_of_sales},${r.total_revenue.toFixed(2)},${aov}`;
  });
  const blob=new Blob([[header,...rows].join('\n')],{type:'text/csv'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=`salespulse_${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
}

// ── UI helpers ────────────────────────────────────────────────────────────────
function setLoading(on){
  $('btnRefresh').disabled=on;
  $('refreshIcon').classList.toggle('spin',on);
  $('skeletonCharts').style.display=on?'grid':'none';
  if(on){
    $('chartsGrid').style.display='none';
    $('extraCharts').style.display='none';
    $('monthlySection').style.display='none';
    $('monthlyTable').style.display='none';
    $('tableBody').innerHTML='<tr><td colspan="4" class="empty">Loading…</td></tr>';
    $('tableFoot').innerHTML='';
  }
}
function showBanner(msg,isErr=false){
  const el=$('infoBanner');
  if(!msg){el.style.display='none';return;}
  el.textContent=(isErr?'⚠  ':' ℹ️  ')+msg;
  el.className=isErr?'error-banner':'info-banner';
  el.style.display='block';
}
function showDebug(date,json){
  const el=$('debugPanel');el.style.display='block';
  el.innerHTML=`<strong>⚠ 0 rows returned</strong> for <code>"${date}"</code><br>Raw response:<br><pre>${JSON.stringify(json,null,2)}</pre>`;
}

// ── Main load ─────────────────────────────────────────────────────────────────
async function load(){
  const date=$('dateInput').value;
  setLoading(true);
  showBanner(null);
  $('debugPanel').style.display='none';

  try{
    const {daily,monthly,usedDate}=await loadData(date);
    dailyRows=daily; monthlyRows=monthly;
    visibleRows=[...dailyRows];

    renderKpis();
    renderDailyTable();
    renderMonthlyTable();

    if(dailyRows.length){
      refreshAllCharts();
      $('extraCharts').style.display='grid';
      if(date!==usedDate) showBanner(`No data for ${date} — showing ${usedDate}`);
    } else {
      $('chartsGrid').style.display='none';
      $('extraCharts').style.display='none';
    }
    buildMonthlyChart();

    // Reset range buttons
    document.querySelectorAll('.range-btn').forEach(b=>b.classList.toggle('active',b.dataset.range==='all'));
    activeRange='all';

    $('lastUpdated').textContent=`Updated ${new Date().toLocaleTimeString()} · ${dailyRows.length} daily · ${monthlyRows.length} monthly`;
  }catch(e){
    console.error(e);
    showBanner(e.message??'Failed to load data',true);
    dailyRows=[];monthlyRows=[];visibleRows=[];
    renderKpis();renderDailyTable();
  }finally{
    setLoading(false);
  }
}

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded',()=>{
  $('dateInput').value='2026-05-20';

  $('btnRefresh').addEventListener('click',load);
  $('dateInput').addEventListener('change',load);

  // Range buttons
  document.querySelectorAll('.range-btn').forEach(btn=>{
    btn.addEventListener('click',()=>applyRange(btn.dataset.range));
  });

  // Table sort
  document.querySelectorAll('th[data-sort]').forEach(th=>{
    th.addEventListener('click',()=>{
      if(sortCol===th.dataset.sort) sortDir*=-1;
      else{sortCol=th.dataset.sort;sortDir=1;}
      renderDailyTable();
    });
  });

  // Search
  $('searchInput').addEventListener('input',e=>applySearch(e.target.value));

  // Export
  $('btnExport').addEventListener('click',exportCSV);

  // Auto-refresh toggle
  const autoToggle=$('autoRefreshToggle');
  if(autoToggle){
    autoToggle.addEventListener('change',e=>toggleAutoRefresh(e.target.checked));
  }

  load();
});

// ── Auto-refresh ──────────────────────────────────────────────────────────────
let autoRefreshTimer=null;
function toggleAutoRefresh(on){
  clearInterval(autoRefreshTimer);
  autoRefreshTimer=on?setInterval(load,300000):null; // every 5 min
}

