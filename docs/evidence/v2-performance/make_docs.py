"""Creates 100 FICTIONAL transcripts and altered copies. No real person, university or record is used."""
import random, os, subprocess, json, sys
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from pypdf import PdfReader, PdfWriter
R=random.Random(20261229); out=sys.argv[1]; os.makedirs(out,exist_ok=True)
G=['A','B+','B','C+','C','D+','D','E']; P={'A':4,'B+':3.5,'B':3,'C+':2.5,'C':2,'D+':1.5,'D':1,'E':0}
def render(path,r,extra_page=False):
    c=canvas.Canvas(path,pagesize=A4,invariant=1); c.setTitle('Fictional transcript '+r['id'])
    y=800
    for l in ['FICTIONAL TEST DOCUMENT - NOT AN ACADEMIC RECORD','Institution A (pilot)','Name: '+r['name'],'Index number: '+r['id'],'Programme: '+r['prog'],'Date issued: '+r['date']]: c.drawString(60,y,l); y-=20
    for k,(code,cr,g) in enumerate(r['courses']): c.drawString(60,y,f'{code}   {cr} credits   {g}'); y-=16
    c.drawString(60,y-10,'CGPA: '+r['cgpa']); c.showPage()
    if extra_page: c.drawString(60,800,'Additional award: First Class Honours'); c.showPage()
    c.save()
def cg(cs): return f"{sum(P[g]*n for _,n,g in cs)/sum(n for _,n,_ in cs):.2f}"
man=[]
for i in range(100):
    cs=[(f'TST{100+k}',R.choice([2,3]),R.choice(G[1:])) for k in range(R.randint(20,34))]
    r=dict(name=f'Test Person {i:03d}',id=f'FICT-{i:04d}',prog='Example Programme',date='2026-12-29',courses=cs); r['cgpa']=cg(cs)
    d=f'{out}/{i:03d}'; os.makedirs(d,exist_ok=True); o=f'{d}/original.pdf'; render(o,r); b=open(o,'rb').read()
    k=R.randrange(len(cs)); c2=list(cs); c2[k]=(cs[k][0],cs[k][1],'A')
    render(f'{d}/x_grade.pdf',{**r,'courses':c2})
    render(f'{d}/x_grade_and_cgpa.pdf',{**r,'courses':c2,'cgpa':cg(c2)})
    render(f'{d}/x_cgpa.pdf',{**r,'cgpa':'3.90'}); render(f'{d}/x_name.pdf',{**r,'name':'Another Person'})
    render(f'{d}/x_date.pdf',{**r,'date':'2025-12-29'}); render(f'{d}/x_page_added.pdf',r,True)
    j=R.randrange(len(b)); open(f'{d}/x_one_bit.pdf','wb').write(b[:j]+bytes([b[j]^(1<<R.randrange(8))])+b[j+1:])
    open(f'{d}/x_truncated.pdf','wb').write(b[:-1])
    w=PdfWriter(clone_from=PdfReader(o)); w.add_metadata({'/Author':'edited'}); w.write(f'{d}/x_metadata.pdf')
    open(f'{d}/ok_copy_renamed.pdf','wb').write(b)
    subprocess.run(['qpdf','--linearize',o,f'{d}/benign_resaved.pdf'],check=True)
    subprocess.run(['pdftocairo','-pdf',o,f'{d}/benign_reprinted.pdf'],check=True)
    man.append(len(b))
print('originals',len(man),'bytes min/median/max',min(man),sorted(man)[50],max(man))
