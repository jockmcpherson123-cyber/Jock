// Tournament import: Volunteers + Shift boards from the KPMG workbook.
// Dry-run by default: reads the xlsx, prints a report, writes nothing to the DB.
// Also writes parsed.json (for the separate load step). Run:
//   node scripts/import-tournament.mjs --file imports/<file>.xlsx --people <existing.json> --out <parsed.json>
import * as XLSXns from 'xlsx'
import fs from 'node:fs'
const XLSX = XLSXns.default || XLSXns

const args = Object.fromEntries(process.argv.slice(2).reduce((a,v,i,arr)=> v.startsWith('--')?[...a,[v.slice(2),arr[i+1]]]:a,[]))
const FILE = args.file
const PEOPLE = args.people ? JSON.parse(fs.readFileSync(args.people,'utf8')) : []
const OUT = args.out || 'scripts/parsed.json'

const trim = (v)=> (v==null?'':String(v)).replace(/ /g,' ').trim()
const squish = (s)=> trim(s).replace(/\s+/g,' ')
const norm = (s)=> squish(s).toLowerCase()
const isP = (v)=> trim(v).toUpperCase()==='P'

const wb = XLSX.read(fs.readFileSync(FILE), { type:'buffer', cellDates:false })
const sheetNames = wb.SheetNames
const gridOf = (name)=>{
  const ws = wb.Sheets[name]
  return XLSX.utils.sheet_to_json(ws, { header:1, defval:'', raw:false, blankrows:true })
}

// ---------- PART 1: Volunteers ----------
const volTabName = sheetNames.find(n => norm(n)==='volunteers')
const vols = []
let volReport = { tab: volTabName || '(not found)', rows:0 }
if (volTabName) {
  const g = gridOf(volTabName)
  // Find the header row (the one with "first name") and map every field by its
  // header label — the sheet's columns are shifted vs. the brief, so never trust
  // fixed letters.
  let hdrIdx = -1
  for (let r=0; r<Math.min(10,g.length); r++){ if ((g[r]||[]).some(c=>norm(c)==='first name')){ hdrIdx=r; break } }
  const hdr = g[hdrIdx] || []
  const find = (re)=> hdr.findIndex(h=>re.test(norm(h)))
  const col = {
    uniform: find(/uniform/), first: hdr.findIndex(h=>norm(h)==='first name'), last: find(/last ?name/),
    club: find(/club|company/), email: find(/email/), phone: find(/number|phone/), shirt: find(/shirt/),
    housing: find(/housing/), carpool: find(/carpool|non.?local/), title: find(/position/), schedule: find(/schedule/), confirmed: find(/confirm/),
  }
  volReport.header = hdrIdx + 1
  const cell = (row,k)=> col[k] >= 0 ? trim(row[col[k]]) : ''
  for (let r=hdrIdx+1; r<g.length; r++){
    const row = g[r] || []
    const first = cell(row,'first'), last = cell(row,'last'), email = cell(row,'email'), club = cell(row,'club')
    if (!first && !last && !email && !club) break   // first fully blank row ends the list
    vols.push({
      firstName:first, lastName:last, name: squish(`${first} ${last}`),
      org: club, email, phone: cell(row,'phone'), shirt: cell(row,'shirt'),
      housing: cell(row,'housing'), carpool: cell(row,'carpool'), title: cell(row,'title'),
      schedule: cell(row,'schedule'), uniformCounted: isP(cell(row,'uniform')), confirmed: isP(cell(row,'confirmed')),
    })
  }
  volReport.rows = vols.length
}

// ---------- PART 2: Shift boards ----------
const TAB_DAY = { '5.18':1,'5.19':2,'5.20':3,'5.21':4,'5.22':5,'5.23':6,'5.24':7,'5.25':8 }
const DOW = ['','Sun','Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const WANT = ['5.18 PM','5.19 AM','5.19 PM','5.20 AM','5.20 PM','5.21 AM','5.21 PM','5.22 AM','5.22 PM','5.23 AM','5.23 PM','5.24 AM','5.24 PM','5.25 AM']
const canonCourse = (n)=>{ const s=squish(n).toLowerCase(); if(s==='front 9')return 'Front 9'; if(s==='back 9')return 'Back 9'; if(s==='gold course')return 'Gold Course'; return null }
// Supervisor sits on the section-marker row, just right of the date (e.g. col G).
// Take the first name-like cell within a few columns of the marker — before the
// side-list rosters that start further right (~col J+).
const nameLike = (v)=> /^[A-Za-z.''-]+(?: [A-Za-z.''-]+)+$/.test(v) && !/rake|roller|blower|mower|par aide|green|orange|shift/i.test(v)
const supFromRow = (row, markerCol)=>{
  for (let c=markerCol+1; c<=markerCol+7 && c<row.length; c++){
    const v=trim(row[c]); if(!v) continue
    if(/shift/i.test(v) || /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(v)) continue
    if(nameLike(v)) return v
  }
  return ''
}

const assignments = []
const perTab = []
const skippedAll = []
let withName = 0
for (const tab of WANT) {
  const real = sheetNames.find(n => trim(n)===tab)
  if (!real) { perTab.push({ tab, missing:true }); continue }
  const day = TAB_DAY[tab.split(' ')[0]]; const half = tab.split(' ')[1]
  const g = gridOf(real)
  let course=null, cols=null, supervisor=''
  const counts = { 'Front 9':0, 'Back 9':0, 'Gold Course':0 }
  const sups = {}
  let skipped = 0
  for (let r=0;r<g.length;r++){
    const row = g[r] || []
    const get = (c)=> trim(row[c])
    // section marker? Only the left columns — the side-list rosters on the right
    // contain literal "Gold Course"/course text that must NOT be read as a marker.
    let markerCol=-1, mName=null
    for (let c=0;c<=4 && c<row.length;c++){ const cc=canonCourse(get(c)); if(cc){ markerCol=c; mName=cc; break } }
    // New course section. Keep the last-known column layout (a tab is internally
    // consistent) so a section without its own Assignment/Personnel header — e.g.
    // Gold Course after a "Morning"/"Evening" label — still reads its rows.
    if (mName){ course=mName; supervisor=supFromRow(row,markerCol); if(supervisor) sups[course]=supervisor; continue }
    // header row? 'Assignment' with 'Personnel' to its right
    let aCol=-1
    for (let c=0;c<row.length;c++){ if(get(c).toLowerCase()==='assignment'){ aCol=c; break } }
    if (aCol>=0){
      let pCol=-1, areaCol=-1, toolsCol=-1
      for (let c=aCol+1;c<row.length;c++){ const v=get(c).toLowerCase(); if(v==='personnel'&&pCol<0)pCol=c; else if(v==='area'&&areaCol<0)areaCol=c; else if(v==='tools'&&toolsCol<0)toolsCol=c }
      if (pCol>=0){ if(areaCol<0)areaCol=aCol+2; if(toolsCol<0)toolsCol=pCol+2; cols={aCol,areaCol,pCol,toolsCol}; continue }
    }
    // assignment row — load as an UNASSIGNED slot (no person names imported).
    if (course && cols){
      const a = get(cols.aCol)
      if (!a) continue
      // Drop label/noise rows that aren't real jobs.
      if (/^(morning|afternoon|evening|assignment)$/i.test(a)) continue
      if (/gold course/i.test(a) || canonCourse(a)) continue
      const hadName = !!get(cols.pCol)   // counted for the report only; not stored
      if (hadName) withName++
      counts[course]++
      assignments.push({ day, half, course, assignment:a, area:get(cols.areaCol), person:'', tools:get(cols.toolsCol), supervisor: sups[course]||'', sourceTab:tab })
    }
  }
  perTab.push({ tab, day, half, counts, skipped, sups })
}

// ---------- Volunteer matching (to the 2 existing records) ----------
const existingByEmail = new Map(PEOPLE.filter(p=>p.email).map(p=>[norm(p.email),p]))
const existingByName  = new Map(PEOPLE.map(p=>[norm(p.name),p]))
let volMatched=0, volNew=0
for (const v of vols){ const m = (v.email && existingByEmail.get(norm(v.email))) || existingByName.get(norm(v.name)); if(m) volMatched++; else volNew++ }

// Distinct job types per course (shape of the board), from all tabs.
const jobTypes = { 'Front 9':new Set(), 'Back 9':new Set(), 'Gold Course':new Set() }
for (const a of assignments) jobTypes[a.course].add(a.assignment)

// ---------- Report ----------
const L=[]
L.push('════════ TOURNAMENT IMPORT · DRY RUN (no writes · NO names imported) ════════')
L.push(`File: ${FILE}`)
L.push('')
L.push('── PART 1 · VOLUNTEERS (loaded into tournament_people) ──')
L.push(`Tab: "${volReport.tab}"   found: ${vols.length}   (new: ${volNew}, already on roster: ${volMatched})`)
L.push('')
L.push('── PART 2 · SHIFT BOARD JOBS (loaded as OPEN slots, no people) ──')
L.push(`Tabs: ${perTab.filter(t=>!t.missing).length}/${WANT.length}   Total job slots: ${assignments.length}   (of these, ${withName} had a name in the sheet — names were NOT imported)`)
const miss = perTab.filter(t=>t.missing).map(t=>t.tab); if(miss.length) L.push(`MISSING tabs: ${miss.join(', ')}`)
L.push('')
L.push('Tab          Day           Front9  Back9  Gold   Supervisors')
for (const t of perTab){ if(t.missing){ L.push(`${t.tab.padEnd(12)} (missing)`); continue }
  const sup = Object.entries(t.sups).map(([c,s])=>`${c.replace(' 9','').replace(' Course','')}:${s}`).join('  ')
  L.push(`${t.tab.padEnd(12)} Day ${t.day} ${DOW[t.day].padEnd(4)} ${String(t.counts['Front 9']).padStart(5)}  ${String(t.counts['Back 9']).padStart(5)}  ${String(t.counts['Gold Course']).padStart(4)}   ${sup}`)
}
L.push('')
L.push('── Distinct job types per course (what a shift card list looks like) ──')
for (const c of ['Front 9','Back 9','Gold Course']){
  L.push(`${c} (${jobTypes[c].size}): ${[...jobTypes[c]].join(' · ')}`)
}
console.log(L.join('\n'))

fs.writeFileSync(OUT, JSON.stringify({ volunteers:vols, assignments, perTab }, null, 2))
