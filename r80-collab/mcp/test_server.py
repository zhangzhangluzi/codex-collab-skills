import unittest, tempfile, os
from pathlib import Path
from client import call
from server import SITES



import sqlite3, time, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

URLS=['https://gemini.google.com/app/fresh',
      'https://quick.aws.com/sn/account/123/start/chat?conversationId=fresh',
      'https://muse.ai/thread/fresh']


def receipt(ids,answer='7'):
    return {i:dict(text=answer,footer='match',interval_ms=0) for i in ids}


def request(plan,n=0,urls=URLS,session='fixture'):
    ids,body,_=plan['steps'][n]
    return dict(run=plan['run'],ids=ids,session=session,
                bodies=dict(zip(ids,body if type(body)==list else [body]*3)),
                targets=dict(zip(ids,urls)))


class Fixtures(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.env=dict(HOME=tmp.name,PATH=os.environ['PATH'])
        self.ctx=dict(project=tmp.name,thread='first')
        self.path=Path(tmp.name)/'.codex/collab-r80/state.sqlite'

    def do(self,op,**kw):
        return call({**self.ctx,'op':op,'approved':True,'verified':True,**kw},env=self.env)

    def lookup(self,**kw):
        return call({**self.ctx,**kw},env=self.env,tool='lookup')

    def plan(self,run='base',**kw):
        return self.do('plan',run=run,**{'rounds':[dict(body='sum',expect='7')],**kw})

    def commit(self,req,**ctx):
        prep=self.do('prepare',**req,**ctx)
        return self.do('commit',**req,**ctx,generations=prep['generations'])

    def bind(self,plan,urls=URLS,**ctx):
        ids=plan['steps'][0][0]
        return self.do('bind',run=plan['run'],urls=urls,anchors=[[i] for i in ids],**ctx)


class FirstUse(Fixtures):
    def test_assess_empty_readonly(self):
        for args,mode in [({},'待命'),({'intent':'build'},'分工开发'),({'blocked':True},'故障排查'),({'disputed':True},'交叉验证')]:
            result=call(args,env=self.env,tool='assess')
            self.assertEqual((result['sent'],result['mode'],result['version']),(False,mode,'0.9.1'))
        self.assertEqual(self.lookup()['route'],'unbound')
        self.assertEqual(self.do('recover')['runs'],[])
        for op in ['status','profile']:
            with self.assertRaisesRegex(ValueError,'empty_ledger'):self.do(op,run='x')
        self.assertFalse(self.path.exists())

    def test_binding_validation(self):
        for change in [dict(verified=False),dict(approved=False),dict(rounds=[]),
                       dict(rounds=[dict(body='x')]*2)]:
            with self.assertRaises(ValueError):self.plan(**change)
        plan=self.plan()
        ids=plan['steps'][0][0]
        self.assertEqual(self.lookup(thread='second')['route'],'unbound')
        self.assertEqual(self.lookup()['open_runs'],['base'])
        self.assertEqual(self.bind(plan,receipts=receipt(ids))['received'],0)
        self.commit(request(plan))
        for change in [dict(thread='other'),dict(verified=False),dict(urls=URLS[::-1])]:
            with self.assertRaises(ValueError):self.bind(plan,**change)
        result=self.bind(plan,receipts=receipt(ids[:2]))
        self.assertFalse(result['bound'])
        self.assertEqual(result['received'],2)
        self.assertEqual(self.lookup()['route'],'unbound')
        self.assertTrue(self.bind(plan,receipts=receipt(ids[2:]))['bound'])
        self.assertEqual(self.lookup(thread='second')['route'],'project')
        self.assertEqual(self.lookup()['anchors'],[[i] for i in ids])
        with self.assertRaises(ValueError):self.bind(plan)

    def test_interleaved(self):
        plans=[self.plan('a'),self.plan('b',thread='other'),self.plan('c')]
        for p in reversed(plans):
            urls=[u+p['run'] for u in URLS]
            ctx=dict(thread='other' if p['run']=='b' else 'first')
            ids=self.commit(request(p,urls=urls),**ctx)['ids']
            r=self.bind(p,urls,receipts=receipt(ids),**ctx)
            self.assertEqual(r['archived'],p['run']!='c')
        self.assertEqual(self.lookup()['urls'],[u+'c' for u in URLS])

    def test_overlapping_projects(self):
        p=self.plan()
        sub=str(self.path.parent)
        other=self.plan(project=sub)
        self.assertNotEqual(p['run'],other['run'])
        for plan,root in [(p,self.ctx['project']),(other,sub)]:
            urls=[u+plan['run'] for u in URLS]
            ids=self.commit(request(plan,urls=urls),project=root)['ids']
            self.assertTrue(self.bind(plan,urls,project=root,receipts=receipt(ids))['bound'])
        self.assertNotEqual(self.lookup()['urls'],self.lookup(project=sub)['urls'])

    def test_no_cross_project_reuse(self):
        p=self.plan()
        self.bind(p,receipts=receipt(self.commit(request(p))['ids']))
        sub=str(self.path.parent)
        op=self.plan('other',project=sub)
        with self.assertRaisesRegex(ValueError,'url_already_bound'):
            self.bind(op,project=sub)

    def test_shared_and_legacy_bind(self):
        bind=dict(urls=URLS,anchors=[[c+'-1',c+'-2'] for c in SITES])
        def legacy(op,**kw):return call(dict(op=op,scope='test',verified=True,**kw),env=self.env)
        legacy('bind',**bind)
        with self.assertRaises(ValueError):legacy('bind',**bind)
        with self.assertRaises(ValueError):legacy('share',project=self.env['HOME'])
        legacy('share',project=self.env['HOME'],approved=True)
        self.assertEqual(self.lookup()['route'],'project')


class Independent(Fixtures):
    def setUp(self):
        super().setUp()
        self.do('bind',urls=URLS,anchors=[[c+'-1',c+'-2'] for c in SITES])

    def test_duplicate_and_independent(self):
        self.plan(authorization='message1')
        for run,auth in [('base','message2'),('next','message1')]:
            with self.assertRaisesRegex(ValueError,'duplicate_run'):self.plan(run,authorization=auth)
        self.assertEqual(self.plan('next')['similar_runs'],['base'])
        self.assertEqual(self.plan('fresh',fresh=True)['route'],'bootstrap')
        self.assertEqual(len(self.do('recover',thread='other')['runs']),3)
        self.assertEqual(self.plan('z'*64)['route'],'chat')

    def test_receipt_isolation(self):
        p=self.plan()
        ids=self.commit(request(p))['ids']
        r=self.do('settle',run='base',receipts={**receipt(ids),ids[1]:['8','match',0]})
        self.assertEqual((r['received'],r['errors']),(2,{ids[1]:'review_mismatch'}))
        r=self.do('settle',run='base',receipts={ids[0]:['7','match','0'],ids[1]:['8','absent','1999'],ids[2]:['3','match',0]})
        self.assertEqual(r['errors'][ids[2]],'conflicting_receipt')
        self.assertEqual(r['errors'][ids[1]],'invalid_footer_or_stability_interval')
        r=self.do('settle',run='base',receipts={ids[1]:['8','absent',700000]},reviewed=True)
        self.assertEqual((r['received'],r['passed'],r['mismatches']),(3,2,[ids[1]]))
        self.assertEqual(self.do('status',run='base')['state'],'closed')

    def test_review_and_long_text(self):
        p=self.plan(rounds=[dict(body='review')])
        ids=self.commit(request(p))['ids']
        q=receipt(ids,'文'*80000)
        self.assertEqual(self.do('settle',run='base',receipts=q)['received'],0)
        self.assertEqual(self.do('settle',run='base',receipts=q,reviewed=True)['received'],3)

    def test_handoff_and_cancel(self):
        p=self.plan()
        r=request(p)
        with self.assertRaisesRegex(ValueError,'wrong_project'):
            self.do('status',project=str(self.path.parent),run='base')
        with self.assertRaisesRegex(ValueError,'verify_original'):
            self.do('prepare',thread='other',**r)
        b=dict(thread='other',handoff=True)
        prep=self.do('prepare',**r)
        self.assertEqual(self.do('commit',generations=prep['generations'],**r,**b)['ids'],[])
        ids=self.commit({**r,'ids':r['ids'][:2]},**b)['ids']
        self.do('settle',run='base',receipts=receipt(ids[:1]))
        with self.assertRaisesRegex(ValueError,'approval'):self.do('cancel',run='base',approved=False)
        status=self.do('cancel',run='base',**b)
        self.assertEqual(status['possibly_sent'],ids[1:])
        with self.assertRaisesRegex(ValueError,'run_closed'):self.do('commit',**r,generations=prep['generations'])
        late=self.do('settle',run='base',receipts=receipt(ids[1:]))
        self.assertEqual((late['state'],late['received']),('cancelled',2))

    def test_multi_round_and_dependency(self):
        for deps in [[1],[2],[0],['1']]:
            with self.assertRaisesRegex(ValueError,'dependency'):
                self.plan(rounds=[dict(body='x',depends=deps)])
        p=self.plan(rounds=[dict(body='sum',expect='7'),dict(body='sum',expect='7'),dict(body='x',depends=[])])
        later=request(p,1)
        self.assertEqual(self.do('prepare',**later)['ids'],[])
        self.assertEqual(len(self.commit(request(p,2))['ids']),3)
        first=self.commit(request(p))['ids']
        self.do('settle',run='base',receipts=receipt(first))
        self.assertEqual(len(self.commit(later)['ids']),3)

    def test_ready_and_commit_checks(self):
        p=self.plan(rounds=[dict(tasks=[dict(body=c,expect='7') for c in SITES])])
        q=request(p)
        bad={**q,'ids':[q['ids'][0],'Q-missing-1']}
        self.assertEqual(len(self.do('prepare',**bad)['ids']),1)
        a=self.do('prepare',**q)
        b=self.do('prepare',**q)
        self.assertEqual(self.do('commit',**q,generations=a['generations'])['ids'],[])
        for override in [dict(session='other'),dict(targets={k:'https://muse.ai/bad' for k in q['ids']}),
                         dict(bodies={k:'wrong' for k in q['ids']})]:
            self.assertEqual(self.do('commit',**{**q,**override},generations=b['generations'])['ids'],[])
        self.assertEqual(self.do('commit',**q,generations=b['generations'])['ids'],q['ids'])
        self.assertEqual(self.do('commit',**q,generations=b['generations'])['ids'],[])

    def test_expiry_and_renewal(self):
        q=request(self.plan())
        a=self.do('prepare',**q)
        with sqlite3.connect(self.path) as db:db.execute('UPDATE batches SET expires=1')
        db.close()
        with self.assertRaisesRegex(ValueError,'plan_expired'):self.do('commit',**q,generations=a['generations'])
        self.do('renew',run='base')
        self.assertEqual(self.do('commit',**q,generations=a['generations'])['ids'],[])
        self.assertEqual(len(self.commit(q)['ids']),3)
        self.do('renew',run='base')
        self.assertEqual(self.do('prepare',**q)['ids'],[])

    def test_parallel_commit(self):
        q=request(self.plan())
        prep=self.do('prepare',**q)
        def commit(_):
            return self.do('commit',**q,generations=prep['generations'])['ids']
        with ThreadPoolExecutor(max_workers=12) as pool:
            results=list(pool.map(commit,range(12)))
        self.assertEqual(sum(map(len,results)),3)
        self.assertEqual(sum(bool(r) for r in results),1)

    def test_quota(self):
        q=request(self.plan())
        key=q['ids'][1]
        self.do('observe',run='base',id=key,issue='quota_exhausted',reset_hint='tomorrow',retry_at=int(time.time())+60)
        a=self.commit(q)
        self.assertEqual(a['ids'],[q['ids'][0],q['ids'][2]])
        self.assertFalse(self.do('status',run='base')['sites'][key]['recheck_due'])
        self.do('observe',run='base',id=key,issue='clear')
        self.assertEqual(self.commit(q)['ids'],[key])
        self.do('observe',run='base',id=key,issue='rate_limited')
        self.do('observe',run='base',id=key,issue='clear')
        self.assertFalse(self.commit(q)['ids'])

    def test_old_rows_and_old_client(self):
        q=request(self.plan())
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("UPDATE dispatch SET issued=1 WHERE issued IS NULL").rowcount,0)
            db.execute("DELETE FROM actions9")
            db.execute("CREATE TABLE locks(url TEXT PRIMARY KEY,run TEXT)")
            db.execute("INSERT INTO locks VALUES('old','base')")
        db.close()
        self.assertEqual(self.do('status',run='base')['unissued'],[])
        self.assertEqual(self.do('prepare',**q)['ids'],[])
        self.assertEqual(self.plan('new',thread='other')['route'],'project')
        self.assertEqual(self.do('settle',run='base',receipts=receipt(q['ids']))['passed'],3)

    def test_writer(self):
        self.plan()
        db=sqlite3.connect(self.path)
        try:
            db.execute("BEGIN IMMEDIATE")
            start=time.monotonic()
            self.assertEqual(self.do('status',run='base')['received'],0)
            self.assertEqual(self.do('profile')['route'],'chat')
            self.assertEqual(self.lookup()['route'],'chat')
            self.assertLess(time.monotonic()-start,1)
            start=time.monotonic()
            with self.assertRaisesRegex(ValueError,'db_busy'):self.plan('new')
            self.assertLess(time.monotonic()-start,2)
        finally:
            db.rollback()
            db.close()
        self.assertEqual(self.plan('new')['route'],'chat')

    def test_browser_protocol(self):
        import json, subprocess
        plan=self.plan('browser')
        source=self.do('adapter')['source']
        script=source+'\nconst plan='+json.dumps(plan)+r'''
const assert=require('node:assert/strict')
;(async()=>{
 const hits=[0,0,0]
 const tabs=plan.urls.map((url,i)=>{
  let draft=''
  const base='当前模式为“Neon” acct\n'+plan.anchors[i].map(id=>'- paragraph: '+r80Policy.header(i,id)).join('\n')
  const box={evaluate:async()=>draft,fill:async d=>{draft=d}}
  const b={and:()=>b,waitFor:async()=>{},isEnabled:async()=>true,click:async()=>{hits[i]++;draft=''},first:()=>b,filter:()=>b}
  return {url:async()=>url,getJsDialog:async()=>null,playwright:{
   domSnapshot:async()=>base+(draft?'\n- textbox '+draft.split('\n')[0]+(i===2?'\n- button "'+draft.split('\n')[0]:''):''),
   getByRole:r=>r==='textbox'?box:b,getByText:()=>b,locator:()=>b}}
 })
 r80Driver.read=async j=>[j.expect,'match',0]
 const pre=await r80Series.run(plan,['acct','acct','acct'],tabs)
 console.log(JSON.stringify((await r80Series.draft(plan.run,pre.ready)).request))
 const rl=require('node:readline').createInterface({input:process.stdin})
 for await(const line of rl){
  const permit=JSON.parse(line)
  await r80Series.dispatch(permit)
  const out=await r80Series.resume(plan.run)
  await r80Series.dispatch(permit)
  assert.deepEqual(hits,[1,1,1])
  console.log(JSON.stringify(out.receipts))
  break
 }
})().catch(e=>{console.error(e);process.exitCode=1})
'''
        with subprocess.Popen(['node','-e',script],env=self.env,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as p:
            try:
                ready=json.loads(p.stdout.readline())
                prep=self.do('prepare',**ready)
                claim=self.do('commit',**ready,generations=prep['generations'])
                out,_=p.communicate(input=json.dumps(claim)+'\n',timeout=10)
                self.assertEqual(p.returncode,0)
                self.assertEqual(self.do('settle',run='browser',receipts=json.loads(out))['passed'],3)
            finally:
                if p.poll() is None:
                    p.kill()

class Resilience(Fixtures):
    def setUp(self):
        super().setUp()
        self.do('bind',urls=URLS,anchors=[[c+'-1',c+'-2'] for c in SITES])

    def test_32_runs(self):
        def launch(i):
            name='test'+str(i)
            q=request(self.plan(name))
            ids=self.do('prepare',**q)
            self.assertEqual(self.do('commit',**q,generations=ids['generations'])['ids'],q['ids'])
            good=q['ids'].copy()
            if i%2:good.pop(i%3)
            ack=self.do('settle',run=name,receipts=receipt(good))
            return ack['received']
        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(list(pool.map(launch,range(32))),[3,2]*16)
        with sqlite3.connect(self.path) as db:
            self.assertEqual(db.execute("SELECT count(distinct id),count(committed) FROM actions9").fetchone(),(96,96))
            self.assertEqual(db.execute("SELECT count(proof) FROM jobs").fetchone()[0],80)
        db.close()

    def test_cancel_both_orders_100(self):
        import server
        def invoke(op,**kw):
            return server.call(dict(**self.ctx,op=op,verified=True,approved=True,**kw),self.path.parent)
        for i in range(100):
            for first in [True,False]:
                name='order'+str(i)+str(first)
                q=request(invoke('plan',run=name,rounds=[dict(body='test')]))
                token=invoke('prepare',**q)['generations']
                if first:
                    invoke('cancel',run=name)
                    with self.assertRaisesRegex(ValueError,'run_closed'):
                        invoke('commit',**q,generations=token)
                else:
                    self.assertEqual(invoke('commit',**q,generations=token)['ids'],q['ids'])
                    self.assertEqual(invoke('cancel',run=name)['possibly_sent'],q['ids'])
                self.assertEqual(invoke('status',run=name)['state'],'cancelled')

    def test_db_errors(self):
        import server
        q=request(self.plan())
        prep=self.do('prepare',**q)
        db=sqlite3.connect(self.path)
        try:
            db.execute("PRAGMA query_only=ON")
            with self.assertRaises(sqlite3.OperationalError) as read:
                db.execute('BEGIN IMMEDIATE')
            self.assertEqual(server.db_reason(read.exception),'db_readonly')
            db.execute('PRAGMA query_only=OFF')
            limit=db.execute('pragma page_count').fetchone()[0]
            db.execute(f'pragma max_page_count={limit}')
            with self.assertRaises(sqlite3.OperationalError) as full:
                with db:
                    db.execute("INSERT INTO evidence9 VALUES('test',zeroblob(1048576),'test',0)")
            self.assertEqual(server.db_reason(full.exception),'db_full')
            db.execute('BEGIN IMMEDIATE')
            db.execute("UPDATE actions9 SET committed=1")
        finally:
            db.close()
        self.assertEqual(self.do('commit',**q,generations=prep['generations'])['ids'],q['ids'])

    def test_cold_start_and_old_proof(self):
        q=request(self.plan())
        prep=self.do('prepare',**q)
        self.assertEqual(len(self.do('status',run='base')['unissued']),3)
        with sqlite3.connect(self.path) as db:
            with self.assertRaises(sqlite3.IntegrityError):db.execute("UPDATE jobs SET proof='legacy'")
        db.close()
        self.do('commit',**q,generations=prep['generations'])
        self.assertEqual(self.do('status',run='base')['possibly_sent'],q['ids'])
        self.assertEqual(self.do('prepare',**q)['ids'],[])
        self.assertEqual(self.do('settle',run='base',receipts=receipt(q['ids']))['passed'],3)
        self.assertEqual(self.do('status',run='base')['state'],'closed')

    def test_temporary_one_site(self):
        q=request(self.plan(),urls=[URLS[0],URLS[1]+'alternate',URLS[2]])
        ids=self.commit(q,temporary=True)['ids']
        written=self.do('settle',run='base',receipts=receipt(ids))
        self.assertEqual(written['received'],3)
        self.assertNotIn(ids[1],self.lookup()['anchors'][1])
        self.assertEqual(self.lookup()['urls'],URLS)

    def test_recovery_only(self):
        q=request(self.plan())
        self.commit(q)
        cmd=[sys.executable,'-I','-B',str(Path(__file__).with_name('server.py')),'--recovery']
        def rpc(op,**kw):
            return call(dict(self.ctx,op=op,**kw),env=self.env,cmd=cmd)
        for op in ('plan','prepare','commit','renew','adapter'):
            with self.assertRaisesRegex(ValueError,'recovery_only'):rpc(op,**q)
        self.assertEqual(rpc('status',run='base')['possibly_sent'],q['ids'])
        self.assertEqual(rpc('settle',run='base',receipts=receipt(q['ids']))['passed'],3)
        self.assertEqual(self.do('status',run='base')['state'],'closed')

class ReleaseChecks(Fixtures):
    def test_mixed_binding_keeps_other_receipts(self):
        q=request(self.plan())
        ids=self.commit(q)['ids']
        links=[URLS[0],'https://example.invalid',URLS[2]]
        a=self.do('bind',run=q['run'],urls=links,anchors=[[i] for i in ids],receipts=receipt(ids))
        self.assertEqual(a['errors'],{ids[1]:'invalid_site_url'})
        self.assertEqual(a['accepted'],[ids[0],ids[2]])
        self.assertEqual(self.lookup()['route'],'unbound')
        self.assertEqual(self.do('status',run=q['run'])['received'],2)
        self.assertTrue(self.do('bind',run=q['run'],urls=URLS,anchors=[[i] for i in ids],
                                receipts=receipt([ids[1]]))['bound'])

    def test_independent_actions_and_recovery(self):
        self.do('bind',urls=URLS,anchors=[[c+'-1',c+'-2'] for c in SITES])
        for bad in [['G-1'],[1],['X-1'],['G-0']]:
            with self.assertRaisesRegex(ValueError,'dependency'):
                self.plan(rounds=[dict(body='sum',requires=bad)])
        p=self.plan(authorization='task1',rounds=[dict(body='sum',expect='7'),
            dict(tasks=[dict(body='next',expect='7',requires=items) for items in [['G-1'],['Q-1'],[]]])])
        a,b=request(p),request(p,1)
        self.assertEqual(self.do('recover')['runs'][0]['authorization'],'task1')
        keys=a['ids']
        partial=self.commit(dict(a,ids=[keys[0],keys[0],keys[2]]))
        self.assertEqual(partial['ids'],[keys[0],keys[2]])
        status=self.do('settle',run=p['run'],receipts=receipt(partial['ids']))
        self.assertEqual(status['sites'][b['ids'][1]]['waiting_for'],[keys[1]])
        grant=self.commit(b)
        self.assertEqual(grant['ids'],[b['ids'][0],b['ids'][2]])
        self.assertEqual(grant['skipped'],{b['ids'][1]:'prior_round_unverified'})

    def test_exit_at_transaction_and_browser_boundaries(self):
        # Terminate without normal cleanup before and after durable writes.
        script="""
import json,os,sys,server
args=json.load(sys.stdin)
if sys.argv[1]=='inside':
    step=server.step
    def crash(*a):
        step(*a)
        os._exit(73)
    server.step=crash
if sys.argv[1]=='click':
    with (server.HOME/'simulated-click').open('x') as marker:
        marker.write(args['id'])
else:
    server.call(args)
os._exit(73)
"""
        def crash(phase,op,**kw):
            args=dict(self.ctx,op=op,verified=True,approved=True,**kw)
            proc=subprocess.run([sys.executable,'-B','-c',script,phase],input=json.dumps(args),
                 text=True,env=self.env,cwd=Path(__file__).resolve().parent,timeout=5)
            self.assertEqual(proc.returncode,73)

        run='crash'
        args=dict(run=run,rounds=[dict(body='sum',expect='7')])
        crash('inside','plan',**args)
        self.assertEqual(self.do('recover')['runs'],[])
        crash('after','plan',**args)
        def status():
            return self.do('status',run=run)
        ids=status()['unissued']
        self.assertEqual(len(ids),3)
        q=dict(run=run,ids=ids,session='trial',bodies=dict.fromkeys(ids,'sum'),targets=dict(zip(ids,URLS)))
        crash('inside','prepare',**q)
        self.assertEqual(status()['sites'][ids[0]]['state'],'unissued')
        crash('after','prepare',**q)
        self.assertEqual(status()['sites'][ids[0]]['state'],'prepared')
        gen=self.do('prepare',**q)['generations']
        crash('inside','commit',generations=gen,**q)
        self.assertEqual(status()['possibly_sent'],[])
        crash('after','commit',generations=gen,**q)
        self.assertEqual(status()['possibly_sent'],ids)
        self.assertEqual(self.do('commit',**q,generations=gen)['ids'],[])
        crash('click','simulate',id=ids[0])
        self.assertEqual((self.path.parent/'simulated-click').read_text(),ids[0])
        self.assertEqual(self.commit(q)['ids'],[])
        self.do('observe',run=run,id=ids[0],issue='seen')
        self.assertEqual(status()['sites'][ids[0]]['state'],'seen')
        crash('inside','settle',run=run,receipts=receipt(ids[:1]))
        self.assertEqual(status()['received'],0)
        crash('after','settle',run=run,receipts=receipt(ids[:1]))
        self.assertEqual(status()['received'],1)
        self.assertEqual(self.do('settle',run=run,receipts=receipt(ids[:1]))['accepted'],[])
        self.assertFalse(self.commit(q)['ids'])

    def test_interleaved_handoff_and_notice(self):
        q=request(self.plan())
        key=q['ids'][1]
        original=self.do('prepare',**q)['generations']
        other=dict(thread='handoff',handoff=True)
        secondary=self.do('prepare',**dict(q,ids=[key]),**other)['generations']
        sent=self.do('commit',**q,generations=original)
        self.assertEqual(sent['ids'],[q['ids'][0],q['ids'][2]])
        self.assertEqual(sent['skipped'][key],'stale_preparation')
        self.do('observe',run=q['run'],id=key,issue='quota_exhausted',**other)
        self.do('observe',run=q['run'],id=key,issue='clear',**other)
        self.assertFalse(self.do('commit',**q,generations=secondary,**other)['ids'])
        replacement=self.do('prepare',**q,**other)['generations']
        self.do('observe',run=q['run'],id=key,issue='clear',**other)
        self.assertEqual(self.do('commit',**q,generations=replacement,**other)['ids'],[key])
        self.assertFalse(self.commit(q)['ids'])
